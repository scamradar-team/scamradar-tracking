import { ContractValidator } from '../../src/messaging/contract-validator';
import { RpcTimeoutError } from '../../src/messaging/rpc-client';
import { Exchanges, RoutingKeys } from '../../src/messaging/topology';
import type { ConsumeMessage } from 'amqplib';
import { buildRequest } from '../support/builders';
import { startBroker, stopBroker, type BrokerEnv } from './broker';

const caller = { subjectId: 'cuenta-int', role: 'USER' as const };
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
    const response = await env.client.request('FollowDomain', caller, { domain: 'Tienda.Example.TEST' });
    expect(response).toMatchObject({ error: null, data: { domain: 'tienda.example.test' } });
    expect(validator.validateRpcResponse(response)).toEqual({ valid: true });
    expect(validator.validateOperationPayload('FollowDomain', 'response', response.data)).toEqual({ valid: true });
  });

  it('acepta JSON AMQP sin cliente NestJS y conserva ambas correlaciones', async () => {
    const request = buildRequest('FollowDomain', { domain: 'directo.example.test' });
    const { queue } = await env.inspector.assertQueue('', { exclusive: true, durable: false });
    const reply = new Promise<ConsumeMessage>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('No llegó la respuesta AMQP.')), 2000);
      void env.inspector.consume(queue, (message) => {
        if (message) { clearTimeout(timer); resolve(message); }
      }, { noAck: true }).catch((error) => { clearTimeout(timer); reject(error); });
    });
    env.inspector.publish(Exchanges.rpc, RoutingKeys.trackingRequest, Buffer.from(JSON.stringify(request)), {
      messageId: request.requestId, correlationId: request.requestId, replyTo: queue,
      contentType: 'application/json', expiration: '2000',
    });
    const message = await reply;
    const body = JSON.parse(message.content.toString('utf8'));
    expect(message.properties.correlationId).toBe(request.requestId);
    expect(body).toMatchObject({ requestId: request.requestId, correlationId: request.correlationId,
      schemaVersion: 1, error: null, data: { domain: 'directo.example.test' } });
    expect(validator.validateRpcResponse(body)).toEqual({ valid: true });
    await env.inspector.deleteQueue(queue);
  });

  it('empareja correctamente peticiones concurrentes', async () => {
    const domains = Array.from({ length: 20 }, (_, i) => `sitio-${i}.cl`);
    const responses = await Promise.all(domains.map((domain) => env.client.request('FollowDomain', caller, { domain })));
    responses.forEach((response, i) => expect(response.data).toMatchObject({ domain: domains[i] }));
    const listed = await env.client.request('ListFollowedDomains', caller, { page: { first: 100 } });
    expect((listed.data?.nodes as unknown[]).length).toBe(21);
  });

  it('un reenvío del mismo requestId devuelve la misma respuesta sin repetir el efecto', async () => {
    await env.client.request('FollowDomain', caller, { domain: 'repetido.cl' });
    const request = buildRequest('UnfollowDomain', { domain: 'repetido.cl' });
    request.identity = { ...request.identity, subjectId: caller.subjectId };
    const first = await env.client.send(request);
    const second = await env.client.send(request);
    expect(first.data).toEqual({ domain: 'repetido.cl', removed: true });
    expect(second).toEqual(first);
  });

  it('devuelve BAD_USER_INPUT sin dejar la petición sin respuesta', async () => {
    const response = await env.client.request('FollowDomain', caller, { domain: 'https://tienda.cl/promo' });
    expect(response).toMatchObject({ data: null, error: { code: 'BAD_USER_INPUT', retryable: false } });
  });

  it('no responde peticiones vencidas: el cliente termina por timeout', async () => {
    const request = buildRequest('ListNotifications', {}, { deadlineAt: new Date(Date.now() - 1000).toISOString() });
    await expect(env.client.send(request)).rejects.toBeInstanceOf(RpcTimeoutError);
    expect(env.logger.warnings.some((w) => w.includes('vencida'))).toBe(true);
  });

  it('falla por timeout si tracking no está consumiendo y la petición expira en la cola', async () => {
    await env.server.stop();
    await expect(env.client.request('ListNotifications', caller, {})).rejects.toBeInstanceOf(RpcTimeoutError);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect((await env.inspector.checkQueue('tracking.rpc')).messageCount).toBe(0);
    await env.server.start(10);
  });
});
