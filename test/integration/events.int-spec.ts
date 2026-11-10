import { ContractValidator } from '../../src/messaging/contract-validator';
import { EventConsumer } from '../../src/messaging/event-consumer';
import { EVENT_DELIVERY_LIMIT, Exchanges, Queues, RoutingKeys } from '../../src/messaging/topology';
import { buildReportValidated } from '../support/builders';
import { MemoryLogger } from '../support/fake-channel';
import { startBroker, stopBroker, waitFor, type BrokerEnv } from './broker';

const caller = { subjectId: 'cuenta-ev', role: 'USER' as const };

describe('Eventos por RabbitMQ real', () => {
  let env: BrokerEnv;

  beforeAll(async () => {
    env = await startBroker();
  });

  afterAll(async () => {
    await stopBroker(env);
  });

  it('ReportValidated publicado con confirmación genera una notificación consultable por RPC', async () => {
    await env.client.request('FollowDomain', caller, { domain: 'estafa-ejemplo.cl' });
    const event = buildReportValidated('estafa-ejemplo.cl');
    env.publisher.publish(Exchanges.events, RoutingKeys.reportValidated, Buffer.from(JSON.stringify(event)), {
      persistent: true,
      messageId: event.eventId,
      type: event.eventType,
      correlationId: event.correlationId,
      contentType: 'application/json',
    });
    // El mismo evento entregado dos veces no debe duplicar la notificación.
    env.publisher.publish(Exchanges.events, RoutingKeys.reportValidated, Buffer.from(JSON.stringify(event)), { persistent: true });
    await env.publisher.waitForConfirms();

    const notification = await waitFor(async () => {
      const response = await env.client.request('ListNotifications', caller, { unreadOnly: true });
      const nodes = (response.data?.nodes ?? []) as { id: string }[];
      return nodes[0];
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    const all = await env.client.request('ListNotifications', caller, {});
    expect(all.data?.nodes).toHaveLength(1);

    const read = await env.client.request('MarkNotificationRead', caller, { id: notification.id });
    expect(read).toMatchObject({ error: null, data: { id: notification.id } });

    const other = await env.client.request('MarkNotificationRead', { subjectId: 'otra', role: 'USER' }, { id: notification.id });
    expect(other).toMatchObject({ data: null, error: { code: 'NOT_FOUND' } });
  });

  it('un evento inválido termina en la cola de errores', async () => {
    env.publisher.publish(Exchanges.events, RoutingKeys.analysisCompleted, Buffer.from('{"eventType":"AnalysisCompleted"}'), {
      persistent: true,
    });
    await env.publisher.waitForConfirms();
    const dlq = await waitFor(async () => {
      const queue = await env.inspector.checkQueue(Queues.eventsDeadLetter);
      return queue.messageCount > 0 ? queue : undefined;
    });
    expect(dlq.messageCount).toBe(1);
  });

  it(`un error persistente se reintenta ${EVENT_DELIVERY_LIMIT} veces (además de la entrega inicial) y luego va a la cola de errores`, async () => {
    await env.inspector.purgeQueue(Queues.eventsDeadLetter);
    await env.consumer.stop();
    let attempts = 0;
    const failing = new EventConsumer(await env.connection.createChannel(), new ContractValidator(), async () => {
      attempts += 1;
      throw new Error('fallo simulado');
    }, new MemoryLogger(), () => 10);
    await failing.start(1);

    const event = buildReportValidated('reintento.cl');
    env.publisher.publish(Exchanges.events, RoutingKeys.reportValidated, Buffer.from(JSON.stringify(event)), { persistent: true });
    await env.publisher.waitForConfirms();
    await waitFor(async () => {
      const queue = await env.inspector.checkQueue(Queues.eventsDeadLetter);
      return queue.messageCount > 0 ? queue : undefined;
    }, 5000);

    expect(attempts).toBe(EVENT_DELIVERY_LIMIT + 1);
    await failing.stop();
    await env.consumer.start(10);
  });
});
