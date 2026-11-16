import { randomUUID } from 'node:crypto';
import type { StoredNotification, TrackingStore } from '../../src/tracking/tracking.store';

/** Notificación de prueba con valores por defecto. */
export function makeNotification(subjectId: string, createdAt: string, overrides: Partial<StoredNotification> = {}): StoredNotification {
  return {
    id: randomUUID(),
    subjectId,
    type: 'DOMAIN_REPORT_VALIDATED',
    domain: 'tienda.example.test',
    caseId: null,
    message: 'Hay un nuevo reporte validado para un dominio seguido.',
    createdAt,
    readAt: null,
    ...overrides,
  };
}

/**
 * Pruebas de comportamiento comunes a toda implementación de TrackingStore.
 * Se ejecutan contra la versión en memoria (unitarias) y contra PostgreSQL real (integración).
 */
export function describeTrackingStore(name: string, create: () => Promise<TrackingStore>): void {
  describe(`TrackingStore: ${name}`, () => {
    let store: TrackingStore;
    const subject = () => `cuenta-${randomUUID()}`;

    beforeEach(async () => {
      store = await create();
    });

    it('followDomain es idempotente y unfollowDomain informa si existía', async () => {
      const s = subject();
      const first = await store.followDomain(s, 'tienda.example.test');
      const again = await store.followDomain(s, 'tienda.example.test');
      expect(first.created).toBe(true);
      expect(again).toEqual({ subscription: first.subscription, created: false });
      expect(await store.unfollowDomain(s, 'tienda.example.test')).toBe(true);
      expect(await store.unfollowDomain(s, 'tienda.example.test')).toBe(false);
    });

    it('lista suscripciones propias en orden descendente y pagina con posición', async () => {
      const s = subject();
      for (const d of ['a.cl', 'b.cl', 'c.cl']) {
        await store.followDomain(s, d);
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      await store.followDomain(subject(), 'ajeno.cl');
      const page = await store.listFollowedDomains(s, 2);
      expect(page.map((x) => x.domain)).toEqual(['c.cl', 'b.cl', 'a.cl']);
      const rest = await store.listFollowedDomains(s, 2, page[1]);
      expect(rest.map((x) => x.domain)).toEqual(['a.cl']);
    });

    it('findSubscribers devuelve los seguidores del dominio', async () => {
      const [a, b] = [subject(), subject()];
      await store.followDomain(a, 'compartido.cl');
      await store.followDomain(b, 'compartido.cl');
      expect((await store.findSubscribers('compartido.cl')).sort()).toEqual([a, b].sort());
    });

    it('applyEvent guarda notificaciones una sola vez por eventId', async () => {
      const s = subject();
      const eventId = randomUUID();
      expect(await store.applyEvent(eventId, [makeNotification(s, '2026-11-01T00:00:00.000Z')], 'ReportValidated')).toBe(true);
      expect(await store.applyEvent(eventId, [makeNotification(s, '2026-11-01T00:00:00.000Z')], 'ReportValidated')).toBe(false);
      expect(await store.listNotifications(s, 10, undefined, false)).toHaveLength(1);
    });

    it('lista notificaciones propias, pagina, filtra no leídas y conserva el primer readAt', async () => {
      const s = subject();
      const older = makeNotification(s, '2026-11-01T00:00:00.000Z', { type: 'ANALYSIS_COMPLETED', domain: null, caseId: 'case-1' });
      const newer = makeNotification(s, '2026-11-02T00:00:00.000Z');
      await store.applyEvent(randomUUID(), [older, newer]);
      await store.applyEvent(randomUUID(), [makeNotification(subject(), '2026-11-03T00:00:00.000Z')]);

      const page = await store.listNotifications(s, 1, undefined, false);
      expect(page.map((n) => n.id)).toEqual([newer.id, older.id]);
      expect(page[1]).toEqual(older);
      expect((await store.listNotifications(s, 1, page[0], false)).map((n) => n.id)).toEqual([older.id]);

      const read = await store.markNotificationRead(s, newer.id);
      const again = await store.markNotificationRead(s, newer.id);
      expect(read?.readAt).toEqual(expect.any(String));
      expect(again?.readAt).toBe(read?.readAt);
      expect((await store.listNotifications(s, 10, undefined, true)).map((n) => n.id)).toEqual([older.id]);
      expect(await store.markNotificationRead(subject(), older.id)).toBeNull();
    });

    it('guarda y recupera respuestas procesadas por sujeto y requestId', async () => {
      const s = subject();
      const requestId = randomUUID();
      const response = { schemaVersion: 1, requestId, correlationId: 'c', data: { removed: true }, error: null };
      expect(await store.findProcessedResponse(s, requestId)).toBeNull();
      await store.saveProcessedResponse(s, requestId, response);
      expect(await store.findProcessedResponse(s, requestId)).toEqual(response);
      expect(await store.findProcessedResponse(subject(), requestId)).toBeNull();
    });
  });
}
