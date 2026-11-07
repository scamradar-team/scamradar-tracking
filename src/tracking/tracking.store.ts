import type { NotificationView } from '../messaging/messages';

/** Suscripción de un usuario a un dominio normalizado. */
export interface Subscription {
  subscriptionId: string;
  userId: string;
  normalizedDomain: string;
  createdAt: string;
}

/** Notificación interna guardada para un usuario. */
export interface StoredNotification extends NotificationView {
  userId: string;
}

export interface NotificationPage {
  items: StoredNotification[];
  nextCursor: string | null;
}

/**
 * Puerto de persistencia de tracking. La implementación definitiva con Prisma y PostgreSQL
 * corresponde a SR-T011; mientras tanto se usa InMemoryTrackingStore.
 */
export interface TrackingStore {
  /** Crea la suscripción o devuelve la existente; `created` indica si es nueva. */
  followDomain(userId: string, normalizedDomain: string): Promise<{ subscription: Subscription; created: boolean }>;
  /** Lista notificaciones del usuario, de la más reciente a la más antigua. */
  listNotifications(userId: string, limit: number, cursor: string | undefined, unreadOnly: boolean): Promise<NotificationPage>;
  /** Marca como leída una notificación del usuario; null si no existe o es de otro usuario. */
  markNotificationRead(userId: string, notificationId: string): Promise<StoredNotification | null>;
  /** Usuarios que siguen el dominio indicado. */
  findSubscribers(normalizedDomain: string): Promise<string[]>;
  /** Guarda una notificación nueva. */
  addNotification(notification: StoredNotification): Promise<void>;
}

export const TRACKING_STORE = Symbol('TRACKING_STORE');
