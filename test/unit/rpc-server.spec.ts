import { ContractValidator } from '../../src/messaging/contract-validator';
import { RpcServer } from '../../src/messaging/rpc-server';
import { InMemoryTrackingStore } from '../../src/tracking/in-memory-tracking.store';
import { buildRequest } from '../support/builders';
import { FakeChannel, MemoryLogger } from '../support/fake-channel';

async function setup(handler = async () => ({ nodes: [], pageInfo: { endCursor: null, hasNextPage: false } })) {
  const channel = new FakeChannel();
  const logger = new MemoryLogger();
  const deps = { validator: new ContractValidator(), handler, logger, dedup: new InMemoryTrackingStore() };
  const server = new RpcServer(channel.asChannel(), deps);
  await server.start(5);
  return { channel, logger, server };
}

describe('RpcServer', () => {
  it('responde en reply_to con el mismo correlation_id y confirma la petición', async () => {
    const { channel } = await setup();
    const request = buildRequest('ListNotifications', {});
    await channel.deliver(request, { replyTo: 'cola-bff', correlationId: request.requestId });
    const [reply] = channel.published;
    expect(reply.routingKey).toBe('cola-bff');
    expect(reply.options).toMatchObject({ correlationId: request.requestId, contentType: 'application/json' });
    expect(JSON.parse(reply.content.toString())).toMatchObject({ requestId: request.requestId, error: null });
    expect(channel.acked).toHaveLength(1);
  });

  it('confirma sin responder una petición vencida', async () => {
    const { channel } = await setup();
    const request = buildRequest('ListNotifications', {}, { deadlineAt: '2020-01-01T00:00:00Z' });
    await channel.deliver(request, { replyTo: 'cola-bff', correlationId: request.requestId });
    expect(channel.published).toHaveLength(0);
    expect(channel.acked).toHaveLength(1);
  });

  it('envía a la cola de errores una petición sin reply_to', async () => {
    const { channel, logger } = await setup();
    await channel.deliver(buildRequest('ListNotifications', {}), { correlationId: 'x' });
    expect(channel.nacked).toEqual([expect.objectContaining({ requeue: false })]);
    expect(logger.warnings[0]).toContain('reply_to');
  });

  it('descarta la petición si no puede publicar la respuesta', async () => {
    const { channel, logger } = await setup();
    channel.sendToQueue = () => {
      throw new Error('canal cerrado');
    };
    const request = buildRequest('ListNotifications', {});
    await channel.deliver(request, { replyTo: 'r', correlationId: request.requestId });
    expect(channel.nacked).toHaveLength(1);
    expect(logger.errors[0]).toContain('canal cerrado');
  });

  it('deja de consumir al detenerse', async () => {
    const { channel, server } = await setup();
    await server.stop();
    await server.stop();
    expect(channel.cancelled).toEqual(['tag-1']);
  });
});
