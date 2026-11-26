import { randomUUID } from 'node:crypto';
import { RpcClient } from '../../src/messaging/rpc-client';
import { buildRequest } from '../support/builders';
import { startBroker, stopBroker, type BrokerEnv } from './broker';

describe('Idempotencia transaccional con PostgreSQL y RabbitMQ reales', () => {
  let env: BrokerEnv;
  let other: RpcClient;
  beforeAll(async () => {
    env = await startBroker(5000);
    other = new RpcClient(await env.connection.createChannel(), 5000);
    await other.start();
  });
  afterAll(async () => { other?.close(); await stopBroker(env); });

  it('dos reenvíos concurrentes reciben el primer resultado y no repiten el efecto', async () => {
    const caller = { subjectId: randomUUID(), role: 'USER' as const };
    await env.client.request('FollowDomain', caller, { domain: 'carrera.example' });
    const request = buildRequest('UnfollowDomain', { domain: 'carrera.example' });
    request.identity.subjectId = caller.subjectId;
    const [first, second] = await Promise.all([env.client.send(request), other.send(request)]);
    expect(first.error).toBeNull();
    expect(first.data).toEqual({ domain: 'carrera.example', removed: true });
    expect(second).toEqual(first);
    expect(await env.db.processedRequest.count({ where: { requestId: request.requestId } })).toBe(1);
  });

  it('seguir el mismo dominio con claves diferentes conserva una sola suscripción', async () => {
    const caller = { subjectId: randomUUID(), role: 'USER' as const };
    const responses = await Promise.all(Array.from({ length: 5 }, () =>
      env.client.request('FollowDomain', caller, { domain: 'suscripcion.example' })));
    expect(responses.every((response) => response.error === null)).toBe(true);
    expect(new Set(responses.map((response) => response.data?.id)).size).toBe(1);
    expect(await env.db.subscription.count({ where: { subjectId: caller.subjectId } })).toBe(1);
  });

  it('una clave con contenido distinto responde CONFLICT sin sustituir el resultado previo', async () => {
    const request = buildRequest('FollowDomain', { domain: 'original.example' });
    const first = await env.client.send(request);
    const conflict = await env.client.send({ ...request, payload: { domain: 'distinto.example' } });
    expect(conflict.error?.code).toBe('CONFLICT');
    expect(await env.client.send(request)).toEqual(first);
    expect(await env.db.subscription.count({ where: { subjectId: request.identity.subjectId, domain: 'distinto.example' } })).toBe(0);
  });

  it('conserva respuestas históricas sin huella durante su plazo original', async () => {
    const request = buildRequest('UnfollowDomain', { domain: 'anterior.example' });
    const previous = { schemaVersion: 1, requestId: request.requestId, correlationId: request.correlationId,
      data: { domain: 'anterior.example', removed: true }, error: null };
    await env.store.saveProcessedResponse(request.identity.subjectId, request.requestId, previous);
    expect(await env.client.send(request)).toEqual(previous);
    expect((await env.db.processedRequest.findFirst({ where: { requestId: request.requestId } }))?.fingerprint).toBeNull();
  });

  it('un fallo al guardar la respuesta revierte también la suscripción', async () => {
    await env.db.$executeRawUnsafe("ALTER TABLE processed_requests ADD CONSTRAINT response_fault CHECK (subject_id <> 'fault-subject')");
    try {
      const response = await env.client.request('FollowDomain', { subjectId: 'fault-subject', role: 'USER' }, { domain: 'fallo.example' });
      expect(response.error).toEqual({ code: 'INTERNAL_ERROR', retryable: true });
      expect(await env.db.subscription.count({ where: { subjectId: 'fault-subject' } })).toBe(0);
      expect(await env.db.processedRequest.count({ where: { subjectId: 'fault-subject' } })).toBe(0);
    } finally {
      await env.db.$executeRawUnsafe('ALTER TABLE processed_requests DROP CONSTRAINT response_fault');
    }
  });
});
