import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import type { ChannelModel } from 'amqplib';
import { AMQP_CONFIG, type AmqpConfig } from '../config/amqp.config';
import { TrackingEventHandler } from '../tracking/tracking-event.handler';
import { createTrackingProcessor } from './tracking-processor';
import { TRACKING_STORE, type TrackingStore } from '../tracking/tracking.store';
import { openConnection, redactUrl } from './amqp-connection';
import { ConnectionSupervisor } from './connection-supervisor';
import { ContractValidator } from './contract-validator';
import { EventConsumer } from './event-consumer';
import { RpcServer } from './rpc-server';
import { assertTopology } from './topology';

/**
 * Ciclo de vida de la mensajería: conecta, declara la topología e inicia el servidor RPC
 * y el consumidor de eventos en canales separados. `ConnectionSupervisor` reconecta y
 * reactiva todo si el broker se reinicia. Cierra todo al apagar la aplicación.
 */
@Injectable()
export class MessagingService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Mensajeria');
  private supervisor?: ConnectionSupervisor;
  private rpcServer?: RpcServer;
  private eventConsumer?: EventConsumer;

  constructor(
    @Inject(AMQP_CONFIG) private readonly config: AmqpConfig,
    @Inject(TRACKING_STORE) private readonly store: TrackingStore,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.supervisor = new ConnectionSupervisor(
      () => openConnection(this.config.url, 'scamradar-tracking'),
      (connection) => this.activate(connection),
      this.logger,
    );
    await this.supervisor.start();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.rpcServer?.stop().catch(() => undefined);
    await this.eventConsumer?.stop().catch(() => undefined);
    await this.supervisor?.stop();
    this.logger.log('Mensajería detenida.');
  }

  /** Declara la topología y crea canales y consumidores nuevos; se repite en cada reconexión. */
  private async activate(connection: ChannelModel): Promise<void> {
    this.logger.log(`Conectado a ${redactUrl(this.config.url)}`);
    const validator = new ContractValidator();
    const setupChannel = await connection.createChannel();
    await assertTopology(setupChannel);
    await setupChannel.close();

    this.rpcServer = new RpcServer(await connection.createChannel(),
      createTrackingProcessor(this.store, validator, this.logger));
    await this.rpcServer.start(this.config.prefetch);

    const eventHandler = new TrackingEventHandler(this.store);
    this.eventConsumer = new EventConsumer(await connection.createChannel(), validator, (ev) => eventHandler.handle(ev), this.logger);
    await this.eventConsumer.start(this.config.prefetch);

    this.logger.log('Servidor de petición/respuesta y consumidor de eventos activos.');
  }
}
