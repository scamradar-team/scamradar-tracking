import { RpcFailure } from '../../src/messaging/messages';
import { InMemoryTrackingStore } from '../../src/tracking/in-memory-tracking.store';
import { TrackingRpcHandlers } from '../../src/tracking/tracking-rpc.handlers';
import { buildRequest } from '../support/builders';

function setup() {
  const store = new InMemoryTrackingStore();
  return { store, handlers: new TrackingRpcHandlers(store) };
}

const notification = (id: string, userId: string, createdAt: string) => ({
  notificationId: id,
  userId,
  type: 'DOMAIN_REPORT_VALIDATED' as const,
  message: 'Se validó un reporte sobre un dominio que sigues.',
  normalizedDomain: 'ejemplo.cl',
  createdAt,
  readAt: null,
});

describe('TrackingRpcHandlers', () => {
  it('FollowDomain normaliza el dominio y es idempotente', async () => {
    const { handlers } = setup();
    const request = buildRequest('FollowDomain', { domain: 'https://www.Ejemplo.cl/oferta' });
    const first = await handlers.handle(request);
    const second = await handlers.handle(request);
    expect(first).toMatchObject({ normalizedDomain: 'ejemplo.cl', alreadyFollowing: false });
    expect(second).toMatchObject({ alreadyFollowing: true, subscriptionId: (first as { subscriptionId: string }).subscriptionId });
  });

  it('FollowDomain rechaza dominios inválidos', async () => {
    const { handlers } = setup();
    await expect(handlers.handle(buildRequest('FollowDomain', { domain: '10.0.0.1' }))).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('ListNotifications devuelve solo las del actor, recientes primero y paginadas', async () => {
    const { store, handlers } = setup();
    await store.addNotification(notification('n1', 'user_01', '2026-11-01T00:00:00.000Z'));
    await store.addNotification(notification('n2', 'user_01', '2026-11-02T00:00:00.000Z'));
    await store.addNotification(notification('n3', 'otro', '2026-11-03T00:00:00.000Z'));

    const page1 = (await handlers.handle(buildRequest('ListNotifications', { limit: 1 }))) as { items: { notificationId: string }[]; nextCursor: string };
    expect(page1.items.map((n) => n.notificationId)).toEqual(['n2']);
    expect(page1.items[0]).not.toHaveProperty('userId');
    const page2 = (await handlers.handle(buildRequest('ListNotifications', { limit: 1, cursor: page1.nextCursor }))) as { items: { notificationId: string }[]; nextCursor: null };
    expect(page2).toMatchObject({ items: [{ notificationId: 'n1' }], nextCursor: null });
  });

  it('MarkNotificationRead marca la propia y responde NOT_FOUND para la ajena', async () => {
    const { store, handlers } = setup();
    await store.addNotification(notification('n1', 'user_01', '2026-11-01T00:00:00.000Z'));
    await store.addNotification(notification('n2', 'otro', '2026-11-01T00:00:00.000Z'));

    const read = await handlers.handle(buildRequest('MarkNotificationRead', { notificationId: 'n1' }));
    expect(read).toMatchObject({ notificationId: 'n1', readAt: expect.any(String) });
    await expect(handlers.handle(buildRequest('MarkNotificationRead', { notificationId: 'n2' }))).rejects.toBeInstanceOf(RpcFailure);

    const unread = (await handlers.handle(buildRequest('ListNotifications', { unreadOnly: true }))) as { items: unknown[] };
    expect(unread.items).toHaveLength(0);
  });

  it('rechaza operaciones desconocidas', async () => {
    const { handlers } = setup();
    await expect(handlers.handle(buildRequest('Borrar' as never, {}))).rejects.toMatchObject({ code: 'UNSUPPORTED_OPERATION' });
  });
});
