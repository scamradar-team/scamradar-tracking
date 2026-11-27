import type { NotificationView, RpcResponse } from '../messaging/messages';
import type { CursorPosition } from './cursor';

/** Suscripción de un sujeto a un dominio normalizado. */
export interface Subscription {
  id: string;
  subjectId: string;
  domain: string;
  createdAt: string;
}

/** Notificación interna guardada para un sujeto. */
export interface StoredNotification extends NotificationView {
  subjectId: string;
}

/**
 * Puerto de persistencia de tracking. Las listas se paginan en origen: devuelven como máximo
 * `first + 1` elementos posteriores a `after`, en orden de fecha e id descendentes.
 * La implementación con Prisma y PostgreSQL corresponde a SR-T011.
 */
export interface TrackingStore {
  inTransaction?<T>(subjectId: string, requestId: string, run: (store: TrackingStore) => Promise<T>): Promise<T>;
  /** Crea la suscripción o devuelve la existente; `created` indica si es nueva. */
  followDomain(subjectId: string, domain: string): Promise<{ subscription: Subscription; created: boolean }>;
  /** Elimina la suscripción; false si no existía. */
  unfollowDomain(subjectId: string, domain: string): Promise<boolean>;
  listFollowedDomains(subjectId: string, first: number, after?: CursorPosition): Promise<Subscription[]>;
  listNotifications(subjectId: string, first: number, after: CursorPosition | undefined, unreadOnly: boolean): Promise<StoredNotification[]>;
  /** Obtiene una notificación si pertenece al sujeto; null si no existe o es ajena. */
  getNotification(subjectId: string, id: string): Promise<StoredNotification | null>;
  /** Marca como leída conservando el primer readAt; null si no existe o es de otro sujeto. */
  markNotificationRead(subjectId: string, id: string): Promise<StoredNotification | null>;
  /** Sujetos que siguen el dominio. */
  findSubscribers(domain: string): Promise<string[]>;
  /**
   * Registra el consumo de un evento junto con sus notificaciones, de forma atómica.
   * @param eventType nombre del evento, para auditoría.
   * @returns false si el evento ya se había procesado (no crea duplicados).
   */
  applyEvent(eventId: string, notifications: StoredNotification[], eventType?: string): Promise<boolean>;
  /** Respuesta ya entregada para una mutación (deduplicación por sujeto y requestId). */
  findProcessedResponse(subjectId: string, requestId: string, fingerprint?: string): Promise<RpcResponse | null>;
  saveProcessedResponse(subjectId: string, requestId: string, response: RpcResponse, fingerprint?: string): Promise<void>;
}

export const TRACKING_STORE = Symbol('TRACKING_STORE');
