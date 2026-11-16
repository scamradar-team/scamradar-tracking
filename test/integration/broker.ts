import type { Channel, ChannelModel, ConfirmChannel } from 'amqplib';
import { loadAmqpConfig } from '../../src/config/amqp.config';
import { openConnection } from '../../src/messaging/amqp-connection';
import { ContractValidator } from '../../src/messaging/contract-validator';
import { EventConsumer } from '../../src/messaging/event-consumer';
import { RpcClient } from '../../src/messaging/rpc-client';
import { RpcServer } from '../../src/messaging/rpc-server';
import { assertTopology, Queues } from '../../src/messaging/topology';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { PrismaTrackingStore } from '../../src/tracking/prisma-tracking.store';
import { openTestDatabase } from './database';
import { TrackingEventHandler } from '../../src/tracking/tracking-event.handler';
import { TrackingRpcHandlers } from '../../src/tracking/tracking-rpc.handlers';
import { MemoryLogger } from '../support/fake-channel';

/** Entorno de integración contra RabbitMQ (RABBITMQ_URL) y PostgreSQL (DATABASE_URL) reales. */
export interface BrokerEnv {
  connection: ChannelModel;
  server: RpcServer;
  consumer: EventConsumer;
  client: RpcClient;
  publisher: ConfirmChannel;
  inspector: Channel;
  store: PrismaTrackingStore;
  db: PrismaClient;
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
  const db = await openTestDatabase();
  const store = new PrismaTrackingStore(db);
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
  return { connection, server, consumer, client, publisher, inspector, store, db, logger, timeoutMs };
}

export async function stopBroker(env: BrokerEnv | undefined): Promise<void> {
  if (!env) return; // startBroker falló: no hay nada que cerrar.
  env.client.close();
  await env.server.stop();
  await env.consumer.stop();
  await env.connection.close();
  await env.db.$disconnect();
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
