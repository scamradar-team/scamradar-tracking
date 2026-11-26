import { ContractValidator } from '../../src/messaging/contract-validator';
import { decideEvent, EventConsumer, retryDelayMs, type EventHandler } from '../../src/messaging/event-consumer';
import { buildAnalysisCompleted, buildReportValidated } from '../support/builders';
import { FakeChannel, MemoryLogger } from '../support/fake-channel';

const validator = new ContractValidator();
const okHandler: EventHandler = async () => undefined;
const toBuffer = (value: object) => Buffer.from(JSON.stringify(value));

describe('decideEvent', () => {
  it('confirma un evento válido después de procesarlo', async () => {
    const handler = jest.fn(okHandler);
    const event = buildReportValidated();
    await expect(decideEvent(toBuffer(event), validator, handler)).resolves.toEqual({ action: 'ack' });
    expect(handler).toHaveBeenCalledWith(event);
  });

  it.each([
    ['JSON inválido', Buffer.from('{')],
    ['sobre inválido', toBuffer({ ...buildReportValidated(), eventId: 'no-uuid' })],
    ['versión no soportada', toBuffer({ ...buildReportValidated(), schemaVersion: 2 })],
    ['payload inválido', toBuffer({ ...buildAnalysisCompleted(), payload: { caseId: 'c' } })],
    ['dominio con URL', toBuffer(buildReportValidated('https://tienda.cl'))],
  ])('rechaza sin reintentar: %s', async (_name, body) => {
    const handler = jest.fn(okHandler);
    const decision = await decideEvent(body, validator, handler);
    expect(decision.action).toBe('reject');
    expect(handler).not.toHaveBeenCalled();
  });

  it('pide reintento ante un error del manejador', async () => {
    const failing: EventHandler = async () => {
      throw new Error('base no disponible');
    };
    await expect(decideEvent(toBuffer(buildReportValidated()), validator, failing)).resolves.toEqual({
      action: 'retry',
      reason: 'base no disponible',
    });
  });
});

describe('EventConsumer', () => {
  it('no confirma antes de terminar la persistencia', async () => {
    let finish!: () => void;
    const persisted = new Promise<void>((resolve) => { finish = resolve; });
    const channel = new FakeChannel();
    const consumer = new EventConsumer(channel.asChannel(), validator, async () => persisted, new MemoryLogger());
    await consumer.start(1);
    await channel.deliver(buildReportValidated(), {});
    expect(channel.acked).toHaveLength(0);
    finish();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(channel.acked).toHaveLength(1);
    await consumer.stop();
  });

  async function setup(handler: EventHandler = okHandler) {
    const channel = new FakeChannel();
    const consumer = new EventConsumer(channel.asChannel(), validator, handler, new MemoryLogger(), () => 0);
    await consumer.start(5);
    return { channel, consumer };
  }

  it('hace ack, nack sin reencolar o nack con reencolado según la decisión', async () => {
    let fail = false;
    const { channel } = await setup(async () => {
      if (fail) throw new Error('temporal');
    });
    await channel.deliver(buildReportValidated(), { messageId: 'e1' });
    await channel.deliver(Buffer.from('x'), { messageId: 'e2' });
    fail = true;
    await channel.deliver(buildReportValidated(), {});
    expect(channel.acked).toHaveLength(1);
    expect(channel.nacked.map((n) => n.requeue)).toEqual([false, true]);
  });

  it('cancela el consumidor al detenerse', async () => {
    const { channel, consumer } = await setup();
    await consumer.stop();
    expect(channel.cancelled).toEqual(['tag-1']);
  });
});

describe('retryDelayMs', () => {
  it('crece exponencialmente con tope de 2 s', () => {
    expect([0, 1, 2, 3, 10].map(retryDelayMs)).toEqual([250, 500, 1000, 2000, 2000]);
  });
});
