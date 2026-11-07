import { randomUUID } from 'node:crypto';
import type { NotificationPage, StoredNotification, Subscription, TrackingStore } from './tracking.store';

/**
 * Almacenamiento en memoria, TEMPORAL hasta SR-T011 (Prisma + PostgreSQL).
 * Los datos se pierden al reiniciar. Sirve para probar el intercambio AMQP real
 * sin presentar persistencia que todavía no existe.
 */
export class InMemoryTrackingStore implements TrackingStore {
  private readonly subscriptions = new Map<string, Subscription>();
  private readonly notifications: StoredNotification[] = [];

  async followDomain(userId: string, normalizedDomain: string): Promise<{ subscription: Subscription; created: boolean }> {
    const key = `${userId}|${normalizedDomain}`;
    const existing = this.subscriptions.get(key);
    if (existing) return { subscription: existing, created: false };
    const subscription: Subscription = {
      subscriptionId: randomUUID(),
      userId,
      normalizedDomain,
      createdAt: new Date().toISOString(),
    };
    this.subscriptions.set(key, subscription);
    return { subscription, created: true };
  }

  async listNotifications(userId: string, limit: number, cursor: string | undefined, unreadOnly: boolean): Promise<NotificationPage> {
    const own = this.notifications
      .filter((n) => n.userId === userId && (!unreadOnly || n.readAt === null))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const start = cursor ? own.findIndex((n) => n.notificationId === cursor) + 1 : 0;
    const items = own.slice(start, start + limit);
    const hasMore = start + limit < own.length;
    return { items, nextCursor: hasMore ? items[items.length - 1].notificationId : null };
  }

  async markNotificationRead(userId: string, notificationId: string): Promise<StoredNotification | null> {
    const found = this.notifications.find((n) => n.notificationId === notificationId && n.userId === userId);
    if (!found) return null;
    found.readAt ??= new Date().toISOString();
    return found;
  }

  async findSubscribers(normalizedDomain: string): Promise<string[]> {
    return [...this.subscriptions.values()]
      .filter((s) => s.normalizedDomain === normalizedDomain)
      .map((s) => s.userId);
  }

  async addNotification(notification: StoredNotification): Promise<void> {
    this.notifications.push({ ...notification });
  }
}
