import { ContractValidator } from '../../src/messaging/contract-validator';
import { RpcTimeoutError } from '../../src/messaging/rpc-client';
import { startBroker, stopBroker, type BrokerEnv } from './broker';

const actor = { userId: 'user_int', role: 'user' as const };
const validator = new ContractValidator();

describe('Petición/respuesta por RabbitMQ real', () => {
  let env: BrokerEnv;

  beforeAll(async () => {
    env = await startBroker();
  });

  afterAll(async () => {
    await stopBroker(env);
  });

  it('FollowDomain cruza el broker y recibe una respuesta correlacionada y válida', async () => {
    const response = await env.client.request('FollowDomain', actor, { domain: 'https://www.Ofertas-Ejemplo.cl/x' }, 'trace-int-1');
    expect(response).toMatchObject({
      correlationId: 'trace-int-1',
      status: 'ok',
      data: { normalizedDomain: 'ofertas-ejemplo.cl', alreadyFollowing: false },
    });
    expect(validator.validateRpcResponse(response)).toEqual({ valid: true });
  });

  it('empareja correctamente peticiones concurrentes', async () => {
    const domains = Array.from({ length: 20 }, (_, i) => `sitio-${i}.cl`);
    const responses = await Promise.all(domains.map((domain) => env.client.request('FollowDomain', actor, { domain }, `trace-${domain}`)));
    responses.forEach((response, i) => {
      expect(response.correlationId).toBe(`trace-${domains[i]}`);
      expect(response).toMatchObject({ status: 'ok', data: { normalizedDomain: domains[i] } });
    });
    expect(env.client.pendingCount).toBe(0);
  });

  it('devuelve un error de contrato sin dejar la petición sin respuesta', async () => {
    const response = await env.client.request('FollowDomain', actor, { domain: 'ejemplo.cl', userId: 'intruso' });
    expect(response).toMatchObject({ status: 'error', error: { code: 'VALIDATION_ERROR' } });
  });

  it('falla por timeout si tracking no está consumiendo', async () => {
    await env.server.stop();
    const started = Date.now();
    await expect(env.client.request('ListNotifications', actor, {})).rejects.toBeInstanceOf(RpcTimeoutError);
    expect(Date.now() - started).toBeGreaterThanOrEqual(env.timeoutMs - 50);

    await new Promise((resolve) => setTimeout(resolve, 300));
    const queue = await env.inspector.checkQueue('tracking.rpc');
    expect(queue.messageCount).toBe(0);
    await env.server.start(10);
  });
});
