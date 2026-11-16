import { Module } from '@nestjs/common';
import { AMQP_CONFIG, loadAmqpConfig } from './config/amqp.config';
import { loadDatabaseConfig } from './config/database.config';
import { PrismaClient } from './generated/prisma/client';
import { MessagingService } from './messaging/messaging.service';
import { MaintenanceService } from './tracking/maintenance.service';
import { PrismaTrackingStore } from './tracking/prisma-tracking.store';
import { createPrismaClient, PrismaLifecycle } from './tracking/prisma.service';
import { TRACKING_STORE } from './tracking/tracking.store';

/**
 * Módulo raíz. Tracking no expone HTTP: se comunica por RabbitMQ y persiste en su PostgreSQL.
 */
@Module({
  providers: [
    { provide: AMQP_CONFIG, useFactory: () => loadAmqpConfig() },
    { provide: PrismaClient, useFactory: () => createPrismaClient(loadDatabaseConfig().url) },
    { provide: TRACKING_STORE, useFactory: (db: PrismaClient) => new PrismaTrackingStore(db), inject: [PrismaClient] },
    PrismaLifecycle,
    MaintenanceService,
    MessagingService,
  ],
})
export class AppModule {}
