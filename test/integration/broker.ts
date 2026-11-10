import type { Channel, ChannelModel, ConfirmChannel } from 'amqplib';
import { loadAmqpConfig } from '../../src/config/amqp.config';
import { openConnection } from '../../src/messaging/amqp-connection';
import { ContractValidator } from '../../src/messaging/contract-validator';
import { EventConsumer } from '../../src/messaging/event-consumer';
import { RpcClient } from '../../src/messaging/rpc-client';
import { RpcServer } from '../../src/messaging/rpc-server';
import { assertTopology, Queues } from '../../src/messaging/topology';
import { InMemoryTrackingStore } from '../../src/tracking/in-memory-tracking.store';
import { TrackingEventHandler } from '../../src/tracking/tracking-event.handler';
import { TrackingRpcHandlers } from '../../src/tracking/tracking-rpc.handlers';
import { MemoryLogger } from '../support/fake-channel';

/** Entorno de integración contra un RabbitMQ real definido en RABBITMQ_URL. */
export interface BrokerEnv {
  connection: ChannelModel;
  server: RpcServer;
  consumer: EventConsumer;
  client: RpcClient;
  publisher: ConfirmChannel;
  inspector: Channel;
  store: InMemoryTrackingStore;
  logger: MemoryLogger;
  timeoutMs: number;
}

export async function startBroker(timeoutMs = 2000): Promise<BrokerEnv> {
  if (!process.env.RABBITMQ_URL) {
    throw new Error('Las pruebas de integración requieren RABBITMQ_URL apuntando a un RabbitMQ real (docker compose up -d rabbitmq).');
  }
  const config = loadAmqpConfig();
  const connection = await openConnection(config.url, 'scamradar-tracking-tests');
  const inspector = await connection.createChannel();
  await assertTopology(inspector);
  for (const queue of Object.values(Queues)) await inspector.purgeQueue(queue);

  const validator = new ContractValidator();
  const store = new InMemoryTrackingStore();
  const logger = new MemoryLogger();
  const rpcHandlers = new TrackingRpcHandlers(store);
  const server = new RpcServer(await connection.createChannel(), {
    validator,
    handler: (r) => rpcHandlers.handle(r),
    logger,
    dedup: store,
  });
  await server.start(config.prefetch);
  const eventHandler = new TrackingEventHandler(store);
  const consumer = new EventConsumer(await connection.createChannel(), validator, (e) => eventHandler.handle(e), logger, () => 50);
  await consumer.start(config.prefetch);

  const client = new RpcClient(await connection.createChannel(), timeoutMs);
  await client.start();
  const publisher = await connection.createConfirmChannel();
  return { connection, server, consumer, client, publisher, inspector, store, logger, timeoutMs };
}

export async function stopBroker(env: BrokerEnv): Promise<void> {
  env.client.close();
  await env.server.stop();
  await env.consumer.stop();
  await env.connection.close();
}

/** Reintenta `check` hasta que devuelva un valor o se agote el plazo. */
export async function waitFor<T>(check: () => Promise<T | undefined>, timeoutMs = 3000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await check();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('La condición esperada no se cumplió a tiempo.');
}
