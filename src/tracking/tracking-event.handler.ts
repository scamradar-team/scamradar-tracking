import { randomUUID } from 'node:crypto';
import type { AnalysisCompletedPayload, EventEnvelope, ReportValidatedPayload } from '../messaging/messages';
import type { StoredNotification, TrackingStore } from './tracking.store';

/**
 * Convierte eventos de dominio en notificaciones internas.
 * - AnalysisCompleted: notifica solo al dueño (`subjectId`), que no se proyecta a nadie más.
 * - ReportValidated: notifica a quienes siguen el dominio; no expone quién reportó.
 * El evento y sus notificaciones se registran juntos: un eventId repetido no duplica avisos.
 */
export class TrackingEventHandler {
  constructor(private readonly store: TrackingStore) {}

  /** @returns false si el evento ya había sido procesado. */
  async handle(event: EventEnvelope): Promise<boolean> {
    const notifications = await this.buildNotifications(event);
    return this.store.applyEvent(event.eventId, notifications, event.eventType);
  }

  private async buildNotifications(event: EventEnvelope): Promise<StoredNotification[]> {
    if (event.eventType === 'AnalysisCompleted') {
      const payload = event.payload as unknown as AnalysisCompletedPayload;
      return [
        {
          id: randomUUID(),
          subjectId: payload.subjectId,
          type: 'ANALYSIS_COMPLETED',
          domain: payload.domain,
          caseId: payload.caseId,
          message: 'El análisis de tu caso está listo.',
          createdAt: event.occurredAt,
          readAt: null,
        },
      ];
    }
    const payload = event.payload as unknown as ReportValidatedPayload;
    const subscribers = await this.store.findSubscribers(payload.domain);
    return subscribers.map((subjectId) => ({
      id: randomUUID(),
      subjectId,
      type: 'DOMAIN_REPORT_VALIDATED' as const,
      domain: payload.domain,
      caseId: null,
      message: 'Hay un nuevo reporte validado para un dominio seguido.',
      createdAt: event.occurredAt,
      readAt: null,
    }));
  }
}
