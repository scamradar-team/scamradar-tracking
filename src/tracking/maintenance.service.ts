import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { PrismaTrackingStore } from './prisma-tracking.store';
import { TRACKING_STORE, type TrackingStore } from './tracking.store';

/** Cada cuánto se eliminan respuestas de deduplicación vencidas. */
export const PURGE_INTERVAL_MS = 60 * 60 * 1000;

/** Tarea periódica que limpia las respuestas guardadas para idempotencia una vez vencidas. */
@Injectable()
export class MaintenanceService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('Mantenimiento');
  private timer?: NodeJS.Timeout;

  constructor(@Inject(TRACKING_STORE) private readonly store: TrackingStore) {}

  onApplicationBootstrap(): void {
    if (!(this.store instanceof PrismaTrackingStore)) return;
    this.timer = setInterval(() => void this.purge(), PURGE_INTERVAL_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Ejecuta una limpieza; los errores se registran sin detener el servicio. */
  async purge(): Promise<number> {
    if (!(this.store instanceof PrismaTrackingStore)) return 0;
    try {
      const removed = await this.store.purgeExpiredResponses();
      if (removed > 0) this.logger.log(`Respuestas vencidas eliminadas: ${removed}`);
      return removed;
    } catch (err) {
      this.logger.error(`No se pudieron limpiar respuestas vencidas: ${(err as Error).message}`);
      return 0;
    }
  }
}
