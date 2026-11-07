import type { Channel } from 'amqplib';

/** Nombres de exchanges, colas y routing keys acordados en contracts/README.md. */
export const Exchanges = {
  events: 'scamradar.events',
  rpc: 'scamradar.rpc',
  deadLetter: 'scamradar.dlx',
} as const;

export const Queues = {
  events: 'tracking.events',
  eventsDeadLetter: 'tracking.events.dlq',
  rpc: 'tracking.rpc',
  rpcDeadLetter: 'tracking.rpc.dlq',
} as const;

export const RoutingKeys = {
  analysisCompleted: 'analysis.completed.v1',
  reportValidated: 'report.validated.v1',
  trackingRequest: 'tracking.request.v1',
} as const;

/** Reintentos de un evento (además de la entrega inicial) antes de enviarlo a la cola de errores. */
export const EVENT_DELIVERY_LIMIT = 3;

/**
 * Declara de forma idempotente toda la topología que usa tracking.
 * Puede ejecutarse en cada arranque: RabbitMQ no cambia recursos ya existentes con los mismos argumentos.
 * @param channel canal AMQP abierto.
 */
export async function assertTopology(channel: Channel): Promise<void> {
  await channel.assertExchange(Exchanges.events, 'topic', { durable: true });
  await channel.assertExchange(Exchanges.rpc, 'direct', { durable: true });
  await channel.assertExchange(Exchanges.deadLetter, 'direct', { durable: true });

  await channel.assertQueue(Queues.eventsDeadLetter, {
    durable: true,
    arguments: { 'x-queue-type': 'quorum' },
  });
  await channel.assertQueue(Queues.events, {
    durable: true,
    arguments: {
      'x-queue-type': 'quorum',
      'x-delivery-limit': EVENT_DELIVERY_LIMIT,
      'x-dead-letter-exchange': Exchanges.deadLetter,
      'x-dead-letter-routing-key': Queues.events,
    },
  });
  await channel.bindQueue(Queues.events, Exchanges.events, RoutingKeys.analysisCompleted);
  await channel.bindQueue(Queues.events, Exchanges.events, RoutingKeys.reportValidated);
  await channel.bindQueue(Queues.eventsDeadLetter, Exchanges.deadLetter, Queues.events);

  await channel.assertQueue(Queues.rpcDeadLetter, { durable: true });
  await channel.assertQueue(Queues.rpc, {
    durable: true,
    arguments: {
      'x-dead-letter-exchange': Exchanges.deadLetter,
      'x-dead-letter-routing-key': Queues.rpc,
    },
  });
  await channel.bindQueue(Queues.rpc, Exchanges.rpc, RoutingKeys.trackingRequest);
  await channel.bindQueue(Queues.rpcDeadLetter, Exchanges.deadLetter, Queues.rpc);
}
