import { randomUUID } from 'node:crypto';
import type { AnalysisCompletedPayload, EventEnvelope, ReportValidatedPayload } from '../messaging/messages';
import type { TrackingStore } from './tracking.store';

/**
 * Convierte eventos de dominio en notificaciones internas.
 * - AnalysisCompleted: notifica solo al dueño del caso.
 * - ReportValidated: notifica a quienes siguen el dominio; no expone quién reportó.
 * Versión mínima (SR-T005): sin deduplicación persistente por eventId, que llega en SR-T011.
 */
export class TrackingEventHandler {
  constructor(private readonly store: TrackingStore) {}

  async handle(event: EventEnvelope): Promise<void> {
    if (event.eventType === 'AnalysisCompleted') {
      await this.onAnalysisCompleted(event.payload as unknown as AnalysisCompletedPayload, event.occurredAt);
    } else if (event.eventType === 'ReportValidated') {
      await this.onReportValidated(event.payload as unknown as ReportValidatedPayload, event.occurredAt);
    }
  }

  private async onAnalysisCompleted(payload: AnalysisCompletedPayload, occurredAt: string): Promise<void> {
    await this.store.addNotification({
      notificationId: randomUUID(),
      userId: payload.ownerUserId,
      type: 'ANALYSIS_COMPLETED',
      message: 'El análisis de tu caso está listo.',
      caseId: payload.caseId,
      ...(payload.normalizedDomain ? { normalizedDomain: payload.normalizedDomain } : {}),
      createdAt: occurredAt,
      readAt: null,
    });
  }

  private async onReportValidated(payload: ReportValidatedPayload, occurredAt: string): Promise<void> {
    const subscribers = await this.store.findSubscribers(payload.normalizedDomain);
    for (const userId of subscribers) {
      await this.store.addNotification({
        notificationId: randomUUID(),
        userId,
        type: 'DOMAIN_REPORT_VALIDATED',
        message: 'Se validó un reporte sobre un dominio que sigues.',
        normalizedDomain: payload.normalizedDomain,
        createdAt: occurredAt,
        readAt: null,
      });
    }
  }
}
