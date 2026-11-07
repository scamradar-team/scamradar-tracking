import { Module } from '@nestjs/common';
import { AMQP_CONFIG, loadAmqpConfig } from './config/amqp.config';
import { MessagingService } from './messaging/messaging.service';
import { InMemoryTrackingStore } from './tracking/in-memory-tracking.store';
import { TRACKING_STORE } from './tracking/tracking.store';

/**
 * Módulo raíz. Tracking no expone HTTP: solo se comunica por RabbitMQ.
 * TRACKING_STORE usa memoria hasta que SR-T011 agregue Prisma y PostgreSQL.
 */
@Module({
  providers: [
    { provide: AMQP_CONFIG, useFactory: () => loadAmqpConfig() },
    { provide: TRACKING_STORE, useClass: InMemoryTrackingStore },
    MessagingService,
  ],
})
export class AppModule {}
