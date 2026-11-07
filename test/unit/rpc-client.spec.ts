import { RpcClient, RpcTimeoutError } from '../../src/messaging/rpc-client';
import { Exchanges, RoutingKeys } from '../../src/messaging/topology';
import { FakeChannel } from '../support/fake-channel';

const actor = { userId: 'user_01', role: 'user' as const };

const clients: RpcClient[] = [];

async function setup(timeoutMs = 1000) {
  const channel = new FakeChannel();
  const client = new RpcClient(channel.asChannel(), timeoutMs);
  clients.push(client);
  await client.start();
  return { channel, client };
}

describe('RpcClient', () => {
  afterEach(() => {
    jest.useRealTimers();
    clients.splice(0).forEach((client) => client.close());
  });

  it('close rechaza las peticiones pendientes', async () => {
    const { client } = await setup();
    const pending = client.request('ListNotifications', actor, {});
    client.close();
    await expect(pending).rejects.toThrow('Cliente cerrado');
    expect(client.pendingCount).toBe(0);
  });

  it('publica con correlation_id, reply_to y expiration según el contrato', async () => {
    const { channel, client } = await setup(2500);
    void client.request('FollowDomain', actor, { domain: 'ejemplo.cl' }, 'trace-9').catch(() => undefined);
    const [sent] = channel.published;
    const body = JSON.parse(sent.content.toString());
    expect(sent.exchange).toBe(Exchanges.rpc);
    expect(sent.routingKey).toBe(RoutingKeys.trackingRequest);
    expect(sent.options).toMatchObject({
      correlationId: body.requestId,
      replyTo: 'amq.rabbitmq.reply-to',
      expiration: '2500',
      contentType: 'application/json',
    });
    expect(body).toMatchObject({ operation: 'FollowDomain', correlationId: 'trace-9', actor, schemaVersion: 1 });
  });

  it('resuelve solo con la respuesta cuyo correlation_id coincide', async () => {
    const { channel, client } = await setup();
    const pending = client.request('ListNotifications', actor, {});
    const { requestId } = JSON.parse(channel.published[0].content.toString());

    await channel.deliver({ requestId: 'otra', status: 'ok', data: {} }, { correlationId: 'otra' });
    expect(client.pendingCount).toBe(1);

    const reply = { requestId, correlationId: 'x', schemaVersion: 1, status: 'ok', data: { items: [], nextCursor: null } };
    await channel.deliver(reply, { correlationId: requestId });
    await expect(pending).resolves.toEqual(reply);
    expect(client.pendingCount).toBe(0);
  });

  it('ignora respuestas sin correlation_id', async () => {
    const { channel, client } = await setup();
    void client.request('ListNotifications', actor, {}).catch(() => undefined);
    await channel.deliver({ status: 'ok' }, {});
    expect(client.pendingCount).toBe(1);
  });

  it('falla con RpcTimeoutError si no llega respuesta y libera la petición', async () => {
    jest.useFakeTimers();
    const { client } = await setup(300);
    const pending = client.request('FollowDomain', actor, { domain: 'ejemplo.cl' });
    jest.advanceTimersByTime(301);
    await expect(pending).rejects.toBeInstanceOf(RpcTimeoutError);
    expect(client.pendingCount).toBe(0);
  });

  it('descarta una respuesta que llega después del timeout', async () => {
    jest.useFakeTimers();
    const { channel, client } = await setup(100);
    const pending = client.request('FollowDomain', actor, { domain: 'ejemplo.cl' });
    const { requestId } = JSON.parse(channel.published[0].content.toString());
    jest.advanceTimersByTime(101);
    await expect(pending).rejects.toThrow('Sin respuesta');
    jest.useRealTimers();
    await channel.deliver({ requestId, status: 'ok', data: {} }, { correlationId: requestId });
    expect(client.pendingCount).toBe(0);
  });

  it('rechaza si la respuesta no es JSON', async () => {
    const { channel, client } = await setup();
    const pending = client.request('ListNotifications', actor, {});
    const { requestId } = JSON.parse(channel.published[0].content.toString());
    const assertion = expect(pending).rejects.toThrow('Respuesta no válida');
    await channel.deliver(Buffer.from('{roto'), { correlationId: requestId });
    await assertion;
  });
});
