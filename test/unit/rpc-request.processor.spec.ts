import { ContractValidator } from '../../src/messaging/contract-validator';
import { RpcFailure, type RpcRequest } from '../../src/messaging/messages';
import { processRpcRequest, type RpcHandler } from '../../src/messaging/rpc-request.processor';
import { InMemoryTrackingStore } from '../../src/tracking/in-memory-tracking.store';
import { buildRequest } from '../support/builders';
import { MemoryLogger } from '../support/fake-channel';

const validator = new ContractValidator();
const okHandler: RpcHandler = async () => ({ nodes: [], pageInfo: { endCursor: null, hasNextPage: false } });

async function run(request: object | Buffer, handler: RpcHandler = okHandler, amqpId?: string, dedup = new InMemoryTrackingStore()) {
  const body = Buffer.isBuffer(request) ? request : Buffer.from(JSON.stringify(request));
  const id = amqpId ?? (request as { requestId?: string }).requestId ?? 'amqp-id';
  const logger = new MemoryLogger();
  return { response: await processRpcRequest(body, id, { validator, handler, logger, dedup }), logger };
}

describe('processRpcRequest', () => {
  it('rechaza reutilizar un requestId con otro contenido sin sobrescribir el resultado original', async () => {
    const store = new InMemoryTrackingStore();
    const handler = jest.fn(async () => ({ domain: 'original.cl' }));
    const request = buildRequest('FollowDomain', { domain: 'original.cl' });
    const first = await run(request, handler, undefined, store);
    const conflict = await run({ ...request, payload: { domain: 'otro.cl' } }, handler, undefined, store);
    expect(conflict.response?.error?.code).toBe('CONFLICT');
    expect((await run({ ...request, operation: 'UnfollowDomain' }, handler, undefined, store)).response?.error?.code).toBe('CONFLICT');
    expect((await run(request, handler, undefined, store)).response).toEqual(first.response);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('reutiliza el resultado con la correlación de la solicitud actual', async () => {
    const store = new InMemoryTrackingStore();
    const request = buildRequest('FollowDomain', { domain: 'original.cl' });
    const first = await run(request, okHandler, undefined, store);
    const correlationId = '11111111-1111-4111-8111-111111111111';
    const next = { ...request, correlationId, identity: { ...request.identity, correlationId } };
    const second = await run(next, okHandler, undefined, store);
    expect(second.response).toEqual({ ...first.response, correlationId });
  });

  it('responde data con error null y una respuesta válida', async () => {
    const request = buildRequest('ListNotifications', {});
    const { response } = await run(request);
    expect(response).toMatchObject({ requestId: request.requestId, correlationId: request.correlationId, error: null });
    expect(validator.validateRpcResponse(response)).toEqual({ valid: true });
  });

  it.each<[string, object | Buffer, string | undefined]>([
    ['JSON inválido', Buffer.from('nope'), 'amqp-1'],
    ['sobre sin identidad', { ...buildRequest('ListNotifications', {}), identity: undefined }, undefined],
    ['requestId distinto de correlation_id', buildRequest('ListNotifications', {}), 'otro'],
    ['correlationId distinto en la identidad', { ...buildRequest('ListNotifications', {}), correlationId: '0b2d4f6a-8c0e-4a2c-9e4a-6c8e0a2c4e61' }, undefined],
    ['payload con campos extra', buildRequest('FollowDomain', { domain: 'x.cl', subjectId: 'otro' }), undefined],
  ])('responde BAD_USER_INPUT: %s', async (_name, request, amqpId) => {
    const { response } = await run(request, okHandler, amqpId);
    expect(response).toMatchObject({ data: null, error: { code: 'BAD_USER_INPUT', retryable: false } });
  });

  it('rechaza versiones y operaciones desconocidas', async () => {
    expect((await run(buildRequest('ListNotifications', {}, { schemaVersion: 2 }))).response?.error?.code).toBe('UNSUPPORTED_VERSION');
    expect((await run(buildRequest('Borrar' as never, {}))).response?.error?.code).toBe('UNSUPPORTED_OPERATION');
  });

  it('no ejecuta ni responde peticiones vencidas', async () => {
    const handler = jest.fn(okHandler);
    const { response, logger } = await run(buildRequest('FollowDomain', { domain: 'x.cl' }, { deadlineAt: '2020-01-01T00:00:00Z' }), handler);
    expect(response).toBeNull();
    expect(handler).not.toHaveBeenCalled();
    expect(logger.warnings[0]).toContain('vencida');
  });

  it('deduplica mutaciones por sujeto y requestId', async () => {
    const dedup = new InMemoryTrackingStore();
    const handler = jest.fn(async (r: RpcRequest) => ({ id: 'f1', domain: String(r.payload.domain), createdAt: 'x' }));
    const request = buildRequest('FollowDomain', { domain: 'x.cl' });
    const first = await run(request, handler, undefined, dedup);
    const second = await run(request, handler, undefined, dedup);
    expect(second.response).toEqual(first.response);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('no deduplica consultas', async () => {
    const dedup = new InMemoryTrackingStore();
    const handler = jest.fn(okHandler);
    const request = buildRequest('ListNotifications', {});
    await run(request, handler, undefined, dedup);
    await run(request, handler, undefined, dedup);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('traduce RpcFailure y oculta errores inesperados', async () => {
    const notFound: RpcHandler = async () => {
      throw new RpcFailure('NOT_FOUND', 'x');
    };
    const crash: RpcHandler = async () => {
      throw new Error('password=secreto');
    };
    expect((await run(buildRequest('MarkNotificationRead', { id: 'n1' }), notFound)).response?.error).toEqual({ code: 'NOT_FOUND', retryable: false });
    const { response, logger } = await run(buildRequest('ListNotifications', {}), crash);
    expect(response?.error).toEqual({ code: 'INTERNAL_ERROR', retryable: true });
    expect(JSON.stringify(response)).not.toContain('secreto');
    expect(logger.errors[0]).toContain('ListNotifications');
  });
});
