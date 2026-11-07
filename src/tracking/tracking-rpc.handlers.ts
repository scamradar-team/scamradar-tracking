import type {
  FollowDomainRequest,
  FollowDomainResponse,
  ListNotificationsRequest,
  ListNotificationsResponse,
  MarkNotificationReadRequest,
  MarkNotificationReadResponse,
  NotificationView,
  RpcRequest,
} from '../messaging/messages';
import { RpcFailure } from '../messaging/messages';
import { normalizeDomain } from './domain-normalizer';
import type { StoredNotification, TrackingStore } from './tracking.store';

const DEFAULT_LIMIT = 20;

function toView({ userId: _owner, ...view }: StoredNotification): NotificationView {
  return view;
}

/**
 * Lógica de las operaciones petición/respuesta de tracking.
 * Recibe peticiones ya validadas contra el contrato y usa siempre `actor.userId`
 * (verificado por el BFF), nunca un identificador de usuario enviado en el payload.
 */
export class TrackingRpcHandlers {
  constructor(private readonly store: TrackingStore) {}

  /**
   * Ejecuta la operación indicada en la petición.
   * @returns el objeto `data` de la respuesta.
   * @throws RpcFailure ante errores de negocio controlados.
   */
  async handle(request: RpcRequest): Promise<object> {
    switch (request.operation) {
      case 'FollowDomain':
        return this.followDomain(request.actor.userId, request.payload as unknown as FollowDomainRequest);
      case 'ListNotifications':
        return this.listNotifications(request.actor.userId, request.payload as ListNotificationsRequest);
      case 'MarkNotificationRead':
        return this.markRead(request.actor.userId, request.payload as unknown as MarkNotificationReadRequest);
      default:
        throw new RpcFailure('UNSUPPORTED_OPERATION', 'Operación no soportada.');
    }
  }

  private async followDomain(userId: string, payload: FollowDomainRequest): Promise<FollowDomainResponse> {
    const normalizedDomain = normalizeDomain(payload.domain);
    if (!normalizedDomain) throw new RpcFailure('VALIDATION_ERROR', 'El dominio ingresado no es válido.');
    const { subscription, created } = await this.store.followDomain(userId, normalizedDomain);
    return {
      subscriptionId: subscription.subscriptionId,
      normalizedDomain: subscription.normalizedDomain,
      createdAt: subscription.createdAt,
      alreadyFollowing: !created,
    };
  }

  private async listNotifications(userId: string, payload: ListNotificationsRequest): Promise<ListNotificationsResponse> {
    const page = await this.store.listNotifications(
      userId,
      payload.limit ?? DEFAULT_LIMIT,
      payload.cursor,
      payload.unreadOnly ?? false,
    );
    return { items: page.items.map(toView), nextCursor: page.nextCursor };
  }

  private async markRead(userId: string, payload: MarkNotificationReadRequest): Promise<MarkNotificationReadResponse> {
    const notification = await this.store.markNotificationRead(userId, payload.notificationId);
    if (!notification || notification.readAt === null) {
      throw new RpcFailure('NOT_FOUND', 'La notificación no existe.');
    }
    return { notificationId: notification.notificationId, readAt: notification.readAt };
  }
}
