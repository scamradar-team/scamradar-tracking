import { RpcClient, RpcTimeoutError } from '../../src/messaging/rpc-client';
import { Exchanges, RoutingKeys } from '../../src/messaging/topology';
import { buildRequest } from '../support/builders';
import { FakeChannel } from '../support/fake-channel';

const caller = { subjectId: 'account-demo-1', role: 'USER' as const };
const clients: RpcClient[] = [];

async function setup(timeoutMs = 1000) {
  const channel = new FakeChannel();
  const client = new RpcClient(channel.asChannel(), timeoutMs);
  clients.push(client);
  await client.start();
  return { channel, client };
}

const sentBody = (channel: FakeChannel, index = 0) => JSON.parse(channel.published[index].content.toString());

describe('RpcClient', () => {
  afterEach(() => {
    jest.useRealTimers();
    clients.splice(0).forEach((client) => client.close());
  });

  it('publica según la propuesta del BFF: ids, cola privada, deadline e identidad', async () => {
    const { channel, client } = await setup(2500);
    void client.request('FollowDomain', caller, { domain: 'tienda.example.test' }).catch(() => undefined);
    const [sent] = channel.published;
    const body = sentBody(channel);
    expect(sent).toMatchObject({ exchange: Exchanges.rpc, routingKey: RoutingKeys.trackingRequest });
    expect(sent.options).toMatchObject({
      messageId: body.requestId,
      correlationId: body.requestId,
      replyTo: 'amq.gen-respuestas',
      expiration: '2500',
    });
    expect(body.identity).toEqual({ ...caller, correlationId: body.correlationId, authVersion: 1 });
    expect(Date.parse(body.deadlineAt) - Date.now()).toBeGreaterThan(2000);
  });

  it('resuelve solo con la respuesta cuyo correlation_id coincide', async () => {
    const { channel, client } = await setup();
    const pending = client.request('ListNotifications', caller, {});
    const { requestId } = sentBody(channel);
    await channel.deliver({ requestId: 'otra' }, { correlationId: 'otra' });
    expect(client.pendingCount).toBe(1);
    const reply = { schemaVersion: 1, requestId, correlationId: 'c', data: { nodes: [] }, error: null };
    await channel.deliver(reply, { correlationId: requestId });
    await expect(pending).resolves.toEqual(reply);
  });

  it('ignora respuestas sin correlation_id', async () => {
    const { channel, client } = await setup();
    void client.request('ListNotifications', caller, {}).catch(() => undefined);
    await channel.deliver({}, {});
    expect(client.pendingCount).toBe(1);
  });

  it('falla con RpcTimeoutError, libera la petición y descarta la respuesta tardía', async () => {
    jest.useFakeTimers();
    const { channel, client } = await setup(300);
    const pending = client.request('FollowDomain', caller, { domain: 'x.cl' });
    const { requestId } = sentBody(channel);
    jest.advanceTimersByTime(301);
    await expect(pending).rejects.toBeInstanceOf(RpcTimeoutError);
    jest.useRealTimers();
    await channel.deliver({ requestId }, { correlationId: requestId });
    expect(client.pendingCount).toBe(0);
  });

  it('send reutiliza el requestId dado y exige start()', async () => {
    const { channel, client } = await setup();
    const request = buildRequest('MarkNotificationRead', { id: 'n1' });
    void client.send(request).catch(() => undefined);
    expect(sentBody(channel).requestId).toBe(request.requestId);
    await expect(new RpcClient(new FakeChannel().asChannel(), 100).send(request)).rejects.toThrow('start()');
  });

  it('rechaza si la respuesta no es JSON y close rechaza pendientes', async () => {
    const { channel, client } = await setup();
    const bad = client.request('ListNotifications', caller, {});
    const assertion = expect(bad).rejects.toThrow('Respuesta no válida');
    await channel.deliver(Buffer.from('{roto'), { correlationId: sentBody(channel).requestId });
    await assertion;
    const pending = client.request('ListNotifications', caller, {});
    client.close();
    await expect(pending).rejects.toThrow('Cliente cerrado');
  });
});
