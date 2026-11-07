import { ContractValidator } from '../../src/messaging/contract-validator';
import { RpcServer } from '../../src/messaging/rpc-server';
import { buildRequest } from '../support/builders';
import { FakeChannel, MemoryLogger } from '../support/fake-channel';

async function setup(handler = async () => ({ items: [], nextCursor: null })) {
  const channel = new FakeChannel();
  const logger = new MemoryLogger();
  const server = new RpcServer(channel.asChannel(), new ContractValidator(), handler, logger);
  await server.start(5);
  return { channel, logger, server };
}

describe('RpcServer', () => {
  it('responde en reply_to con el mismo correlation_id y confirma la petición', async () => {
    const { channel } = await setup();
    const request = buildRequest('ListNotifications', {});
    await channel.deliver(request, { replyTo: 'cola-respuesta', correlationId: request.requestId });

    expect(channel.published).toHaveLength(1);
    const [reply] = channel.published;
    expect(reply.routingKey).toBe('cola-respuesta');
    expect(reply.options).toMatchObject({ correlationId: request.requestId, contentType: 'application/json' });
    expect(JSON.parse(reply.content.toString())).toMatchObject({ requestId: request.requestId, status: 'ok' });
    expect(channel.acked).toHaveLength(1);
  });

  it('envía a la cola de errores una petición sin reply_to', async () => {
    const { channel, logger } = await setup();
    await channel.deliver(buildRequest('ListNotifications', {}), { correlationId: 'x' });
    expect(channel.published).toHaveLength(0);
    expect(channel.nacked).toEqual([expect.objectContaining({ requeue: false })]);
    expect(logger.warnings[0]).toContain('reply_to');
  });

  it('responde con error de validación sin descartar la petición', async () => {
    const { channel } = await setup();
    await channel.deliver({ basura: true }, { replyTo: 'r', correlationId: 'c-1' });
    const reply = JSON.parse(channel.published[0].content.toString());
    expect(reply).toMatchObject({ requestId: 'c-1', status: 'error', error: { code: 'VALIDATION_ERROR' } });
    expect(channel.acked).toHaveLength(1);
  });

  it('deja de consumir al detenerse', async () => {
    const { channel, server } = await setup();
    await server.stop();
    await server.stop();
    expect(channel.cancelled).toEqual(['tag-1']);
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
});
