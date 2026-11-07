import { ContractValidator } from '../../src/messaging/contract-validator';
import { RpcFailure } from '../../src/messaging/messages';
import { processRpcRequest, type RpcHandler } from '../../src/messaging/rpc-request.processor';
import { buildRequest } from '../support/builders';
import { MemoryLogger } from '../support/fake-channel';

const validator = new ContractValidator();
const okHandler: RpcHandler = async () => ({ items: [], nextCursor: null });

async function run(request: object | Buffer, handler: RpcHandler = okHandler, amqpId?: string) {
  const body = Buffer.isBuffer(request) ? request : Buffer.from(JSON.stringify(request));
  const id = amqpId ?? (request as { requestId?: string }).requestId ?? 'amqp-id';
  const logger = new MemoryLogger();
  return { response: await processRpcRequest(body, id, validator, handler, logger), logger };
}

describe('processRpcRequest', () => {
  it('responde ok conservando requestId y correlationId', async () => {
    const request = buildRequest('ListNotifications', {});
    const { response } = await run(request);
    expect(response).toEqual({
      requestId: request.requestId,
      correlationId: 'trace-1',
      schemaVersion: 1,
      status: 'ok',
      data: { items: [], nextCursor: null },
    });
    expect(validator.validateRpcResponse(response)).toEqual({ valid: true });
  });

  it('responde VALIDATION_ERROR si el cuerpo no es JSON', async () => {
    const { response } = await run(Buffer.from('nope'), okHandler, 'amqp-1');
    expect(response).toMatchObject({ requestId: 'amqp-1', status: 'error', error: { code: 'VALIDATION_ERROR' } });
  });

  it('responde VALIDATION_ERROR si el sobre no cumple el contrato', async () => {
    const { response, logger } = await run({ ...buildRequest('ListNotifications', {}), actor: undefined });
    expect(response).toMatchObject({ status: 'error', error: { code: 'VALIDATION_ERROR' } });
    expect(logger.warnings).toHaveLength(1);
  });

  it('rechaza si requestId no coincide con correlation_id', async () => {
    const { response } = await run(buildRequest('ListNotifications', {}), okHandler, 'otro-id');
    expect(response).toMatchObject({ status: 'error', error: { message: expect.stringContaining('correlation_id') } });
  });

  it('responde UNSUPPORTED_VERSION ante otra versión', async () => {
    const { response } = await run(buildRequest('ListNotifications', {}, { schemaVersion: 2 }));
    expect(response).toMatchObject({ status: 'error', error: { code: 'UNSUPPORTED_VERSION' } });
  });

  it('valida el payload de la operación', async () => {
    const { response } = await run(buildRequest('FollowDomain', { domain: 'x.cl', extra: true }));
    expect(response).toMatchObject({ status: 'error', error: { code: 'VALIDATION_ERROR' } });
  });

  it('traduce RpcFailure a una respuesta de error', async () => {
    const handler: RpcHandler = async () => {
      throw new RpcFailure('NOT_FOUND', 'La notificación no existe.');
    };
    const { response } = await run(buildRequest('MarkNotificationRead', { notificationId: 'n1' }), handler);
    expect(response).toMatchObject({ status: 'error', error: { code: 'NOT_FOUND', message: 'La notificación no existe.' } });
  });

  it('oculta el detalle de errores inesperados', async () => {
    const handler: RpcHandler = async () => {
      throw new Error('password=secreto en la base');
    };
    const { response, logger } = await run(buildRequest('ListNotifications', {}), handler);
    expect(response).toMatchObject({ status: 'error', error: { code: 'INTERNAL_ERROR' } });
    expect(JSON.stringify(response)).not.toContain('secreto');
    expect(logger.errors[0]).toContain('ListNotifications');
  });
});
