import { randomUUID } from 'node:crypto';
import type { RpcResponse } from '../messaging/messages';
import { Prisma, type PrismaClient } from '../generated/prisma/client';
import type { CursorPosition } from './cursor';
import type { StoredNotification, Subscription, TrackingStore } from './tracking.store';

/** Tiempo que se conservan respuestas de mutaciones para deduplicar reenvíos (24 h). */
export const PROCESSED_TTL_MS = 24 * 60 * 60 * 1000;

type NotificationRow = Prisma.NotificationGetPayload<object>;
type SubscriptionRow = Prisma.SubscriptionGetPayload<object>;

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

/** Filtro "posterior al cursor" para un orden por fecha e id descendentes. */
function afterCursor(after?: CursorPosition) {
  if (!after) return {};
  const createdAt = new Date(after.createdAt);
  return { OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lt: after.id } }] };
}

const ORDER = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];

const toSubscription = (row: SubscriptionRow): Subscription => ({ ...row, createdAt: row.createdAt.toISOString() });

function toNotification(row: NotificationRow): StoredNotification {
  return {
    id: row.id,
    subjectId: row.subjectId,
    type: row.type,
    domain: row.domain,
    caseId: row.caseId,
    message: row.message,
    createdAt: row.createdAt.toISOString(),
    readAt: row.readAt ? row.readAt.toISOString() : null,
  };
}

/**
 * Persistencia de tracking en su PostgreSQL propio mediante Prisma.
 * Pagina en origen y registra cada evento junto con sus notificaciones en una sola transacción.
 */
export class PrismaTrackingStore implements TrackingStore {
  constructor(
    private readonly db: PrismaClient,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async followDomain(subjectId: string, domain: string): Promise<{ subscription: Subscription; created: boolean }> {
    const existing = await this.db.subscription.findUnique({ where: { subjectId_domain: { subjectId, domain } } });
    if (existing) return { subscription: toSubscription(existing), created: false };
    try {
      const row = await this.db.subscription.create({ data: { id: randomUUID(), subjectId, domain, createdAt: this.now() } });
      return { subscription: toSubscription(row), created: true };
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      const row = await this.db.subscription.findUniqueOrThrow({ where: { subjectId_domain: { subjectId, domain } } });
      return { subscription: toSubscription(row), created: false };
    }
  }

  async unfollowDomain(subjectId: string, domain: string): Promise<boolean> {
    const { count } = await this.db.subscription.deleteMany({ where: { subjectId, domain } });
    return count > 0;
  }

  async listFollowedDomains(subjectId: string, first: number, after?: CursorPosition): Promise<Subscription[]> {
    const rows = await this.db.subscription.findMany({ where: { subjectId, ...afterCursor(after) }, orderBy: ORDER, take: first + 1 });
    return rows.map(toSubscription);
  }

  async listNotifications(subjectId: string, first: number, after: CursorPosition | undefined, unreadOnly: boolean): Promise<StoredNotification[]> {
    const rows = await this.db.notification.findMany({
      where: { subjectId, ...(unreadOnly ? { readAt: null } : {}), ...afterCursor(after) },
      orderBy: ORDER,
      take: first + 1,
    });
    return rows.map(toNotification);
  }

  async markNotificationRead(subjectId: string, id: string): Promise<StoredNotification | null> {
    // Solo actualiza si aún no estaba leída: conserva el primer readAt aunque haya llamadas concurrentes.
    await this.db.notification.updateMany({ where: { id, subjectId, readAt: null }, data: { readAt: this.now() } });
    const row = await this.db.notification.findFirst({ where: { id, subjectId } });
    return row ? toNotification(row) : null;
  }

  async findSubscribers(domain: string): Promise<string[]> {
    const rows = await this.db.subscription.findMany({ where: { domain }, select: { subjectId: true } });
    return rows.map((row) => row.subjectId);
  }

  async applyEvent(eventId: string, notifications: StoredNotification[], eventType = 'unknown'): Promise<boolean> {
    try {
      await this.db.$transaction([
        this.db.processedEvent.create({ data: { eventId, eventType, processedAt: this.now() } }),
        this.db.notification.createMany({
          data: notifications.map((n) => ({
            id: n.id,
            subjectId: n.subjectId,
            type: n.type,
            domain: n.domain,
            caseId: n.caseId,
            message: n.message,
            createdAt: new Date(n.createdAt),
            readAt: n.readAt ? new Date(n.readAt) : null,
            eventId,
          })),
        }),
      ]);
      return true;
    } catch (err) {
      if (isUniqueViolation(err)) return false;
      throw err;
    }
  }

  async findProcessedResponse(subjectId: string, requestId: string): Promise<RpcResponse | null> {
    const row = await this.db.processedRequest.findFirst({ where: { subjectId, requestId, expiresAt: { gt: this.now() } } });
    return row ? (row.response as unknown as RpcResponse) : null;
  }

  async saveProcessedResponse(subjectId: string, requestId: string, response: RpcResponse): Promise<void> {
    const expiresAt = new Date(this.now().getTime() + PROCESSED_TTL_MS);
    const json = response as unknown as Prisma.InputJsonValue;
    await this.db.processedRequest.upsert({
      where: { subjectId_requestId: { subjectId, requestId } },
      create: { subjectId, requestId, response: json, expiresAt },
      update: { response: json, expiresAt },
    });
  }

  /** Elimina respuestas vencidas. @returns cantidad eliminada. */
  async purgeExpiredResponses(): Promise<number> {
    const { count } = await this.db.processedRequest.deleteMany({ where: { expiresAt: { lte: this.now() } } });
    return count;
  }
}
