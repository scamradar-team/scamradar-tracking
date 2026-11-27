import { randomUUID } from 'node:crypto';
import { RpcFailure, type RpcResponse } from '../messaging/messages';
import { compareDesc, sliceAfter, type CursorPosition } from './cursor';
import type { StoredNotification, Subscription, TrackingStore } from './tracking.store';

/** Tiempo que se conservan respuestas de mutaciones para deduplicar reintentos (24 h). */
const PROCESSED_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Doble de almacenamiento para pruebas unitarias.
 * No ofrece persistencia ni demuestra las garantías transaccionales de PostgreSQL.
 */
export class InMemoryTrackingStore implements TrackingStore {
  private readonly subscriptions = new Map<string, Subscription>();
  private readonly notifications: StoredNotification[] = [];
  private readonly processedEvents = new Set<string>();
  private readonly processedResponses = new Map<string, { response: RpcResponse; expiresAt: number; fingerprint?: string }>();

  constructor(private readonly now: () => number = Date.now) {}

  async followDomain(subjectId: string, domain: string): Promise<{ subscription: Subscription; created: boolean }> {
    const key = `${subjectId}|${domain}`;
    const existing = this.subscriptions.get(key);
    if (existing) return { subscription: existing, created: false };
    const subscription: Subscription = { id: randomUUID(), subjectId, domain, createdAt: new Date(this.now()).toISOString() };
    this.subscriptions.set(key, subscription);
    return { subscription, created: true };
  }

  async unfollowDomain(subjectId: string, domain: string): Promise<boolean> {
    return this.subscriptions.delete(`${subjectId}|${domain}`);
  }

  async listFollowedDomains(subjectId: string, first: number, after?: CursorPosition): Promise<Subscription[]> {
    const own = [...this.subscriptions.values()].filter((s) => s.subjectId === subjectId).sort(compareDesc);
    return sliceAfter(own, first, after);
  }

  async listNotifications(subjectId: string, first: number, after: CursorPosition | undefined, unreadOnly: boolean): Promise<StoredNotification[]> {
    const own = this.notifications
      .filter((n) => n.subjectId === subjectId && (!unreadOnly || n.readAt === null))
      .sort(compareDesc);
    return sliceAfter(own, first, after).map((n) => ({ ...n }));
  }

  async getNotification(subjectId: string, id: string): Promise<StoredNotification | null> {
    const notification = this.notifications.find((item) => item.id === id && item.subjectId === subjectId);
    return notification ? { ...notification } : null;
  }

  async markNotificationRead(subjectId: string, id: string): Promise<StoredNotification | null> {
    const found = this.notifications.find((n) => n.id === id && n.subjectId === subjectId);
    if (!found) return null;
    found.readAt ??= new Date(this.now()).toISOString();
    return { ...found };
  }

  async findSubscribers(domain: string): Promise<string[]> {
    return [...this.subscriptions.values()].filter((s) => s.domain === domain).map((s) => s.subjectId);
  }

  async applyEvent(eventId: string, notifications: StoredNotification[]): Promise<boolean> {
    if (this.processedEvents.has(eventId)) return false;
    this.processedEvents.add(eventId);
    this.notifications.push(...notifications.map((n) => ({ ...n })));
    return true;
  }

  async findProcessedResponse(subjectId: string, requestId: string, fingerprint?: string): Promise<RpcResponse | null> {
    const key = `${subjectId}|${requestId}`;
    const entry = this.processedResponses.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= this.now()) {
      this.processedResponses.delete(key);
      return null;
    }
    if (fingerprint && entry.fingerprint && entry.fingerprint !== fingerprint)
      throw new RpcFailure('CONFLICT', 'El requestId ya corresponde a otra operación o contenido.');
    return entry.response;
  }

  async saveProcessedResponse(subjectId: string, requestId: string, response: RpcResponse, fingerprint?: string): Promise<void> {
    this.processedResponses.set(`${subjectId}|${requestId}`, { response, expiresAt: this.now() + PROCESSED_TTL_MS, fingerprint });
  }
}
