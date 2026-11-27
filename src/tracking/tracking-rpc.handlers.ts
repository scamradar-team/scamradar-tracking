import type {
  Connection,
  FollowedDomainView,
  NotificationView,
  PageInput,
  RpcOperation,
  RpcRequest,
} from '../messaging/messages';
import { RpcFailure } from '../messaging/messages';
import { decodeCursor, encodeCursor, type CursorPosition, type CursorScope } from './cursor';
import { normalizeDomain } from './domain-normalizer';
import type { StoredNotification, Subscription, TrackingStore } from './tracking.store';

const DEFAULT_PAGE_SIZE = 20;

const toFollowed = (s: Subscription): FollowedDomainView => ({ id: s.id, domain: s.domain, createdAt: s.createdAt });

function toNotification({ subjectId: _owner, ...view }: StoredNotification): NotificationView {
  return view;
}

function requireDomain(raw: string): string {
  const domain = normalizeDomain(raw);
  if (!domain) throw new RpcFailure('BAD_USER_INPUT', 'El dominio no es válido.');
  return domain;
}

/** Arma una conexión paginada a partir de `first + 1` elementos ya ordenados. */
function toConnection<T extends CursorPosition, V>(rows: T[], first: number, scope: CursorScope, map: (row: T) => V): Connection<V> {
  const page = rows.slice(0, first);
  const last = page[page.length - 1];
  return {
    nodes: page.map(map),
    pageInfo: { endCursor: last ? encodeCursor(last, scope) : null, hasNextPage: rows.length > first },
  };
}

/**
 * Lógica de las operaciones petición/respuesta de tracking.
 * Recibe peticiones ya validadas y usa siempre `identity.subjectId` (verificado por el BFF).
 */
export class TrackingRpcHandlers {
  constructor(private readonly store: TrackingStore) {}

  /** Ejecuta la operación y devuelve `data`. @throws RpcFailure ante errores de negocio. */
  async handle(request: RpcRequest): Promise<object> {
    const subjectId = request.identity.subjectId;
    const payload = request.payload as Record<string, unknown>;
    switch (request.operation as RpcOperation) {
      case 'FollowDomain': {
        const { subscription } = await this.store.followDomain(subjectId, requireDomain(String(payload.domain)));
        return toFollowed(subscription);
      }
      case 'UnfollowDomain': {
        const domain = requireDomain(String(payload.domain));
        return { domain, removed: await this.store.unfollowDomain(subjectId, domain) };
      }
      case 'ListFollowedDomains':
        return this.listFollowed(subjectId, (payload.page ?? {}) as PageInput);
      case 'ListNotifications':
        return this.listNotifications(subjectId, (payload.page ?? {}) as PageInput, payload.unreadOnly === true);
      case 'GetNotification': {
        const notification = await this.store.getNotification(subjectId, String(payload.id));
        if (!notification) throw new RpcFailure('NOT_FOUND', 'La notificación no existe.');
        return toNotification(notification);
      }
      case 'MarkNotificationRead': {
        const notification = await this.store.markNotificationRead(subjectId, String(payload.id));
        if (!notification?.readAt) throw new RpcFailure('NOT_FOUND', 'La notificación no existe.');
        return { id: notification.id, readAt: notification.readAt };
      }
      default:
        throw new RpcFailure('UNSUPPORTED_OPERATION', 'Operación no soportada.');
    }
  }

  private async listFollowed(subjectId: string, page: PageInput): Promise<Connection<FollowedDomainView>> {
    const scope: CursorScope = { subjectId, operation: 'ListFollowedDomains' };
    const first = page.first ?? DEFAULT_PAGE_SIZE;
    const after = page.after ? decodeCursor(page.after, scope) : undefined;
    return toConnection(await this.store.listFollowedDomains(subjectId, first, after), first, scope, toFollowed);
  }

  private async listNotifications(subjectId: string, page: PageInput, unreadOnly: boolean): Promise<Connection<NotificationView>> {
    const scope: CursorScope = { subjectId, operation: 'ListNotifications', filter: unreadOnly ? 'unread' : 'all' };
    const first = page.first ?? DEFAULT_PAGE_SIZE;
    const after = page.after ? decodeCursor(page.after, scope) : undefined;
    const rows = await this.store.listNotifications(subjectId, first, after, unreadOnly);
    return toConnection(rows, first, scope, toNotification);
  }
}
