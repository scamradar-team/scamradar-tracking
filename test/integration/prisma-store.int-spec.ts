import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { PrismaTrackingStore } from '../../src/tracking/prisma-tracking.store';
import { describeTrackingStore, makeNotification } from '../support/store-contract';
import { openTestDatabase } from './database';

let db: PrismaClient;

beforeAll(async () => {
  db = await openTestDatabase();
});

afterAll(async () => {
  await db?.$disconnect();
});

describeTrackingStore('PostgreSQL (Prisma)', async () => new PrismaTrackingStore(db));

describe('PrismaTrackingStore (específico de PostgreSQL)', () => {
  it('revierte un evento si falla la inserción de sus avisos y permite volver a procesarlo', async () => {
    const store = new PrismaTrackingStore(db);
    const original = makeNotification(`cuenta-${randomUUID()}`, new Date().toISOString());
    await store.applyEvent(randomUUID(), [original], 'ReportValidated');
    const newEvent = randomUUID();
    await expect(store.applyEvent(newEvent, [original], 'ReportValidated')).rejects.toMatchObject({ code: 'P2002' });
    expect(await db.processedEvent.findUnique({ where: { eventId: newEvent } })).toBeNull();
    expect(await store.applyEvent(newEvent, [{ ...original, id: randomUUID() }], 'ReportValidated')).toBe(true);
  });

  it('rechaza cursores con identificador inválido y trata un aviso opaco desconocido como inexistente', async () => {
    const store = new PrismaTrackingStore(db);
    await expect(store.markNotificationRead('cuenta', 'no-es-un-uuid')).resolves.toBeNull();
    await expect(store.listFollowedDomains('cuenta', 10, { id: 'inválido', createdAt: new Date().toISOString() }))
      .rejects.toMatchObject({ code: 'BAD_USER_INPUT' });
  });

  it('followDomain concurrente crea una sola suscripción', async () => {
    const store = new PrismaTrackingStore(db);
    const subject = `cuenta-${randomUUID()}`;
    const results = await Promise.all(Array.from({ length: 5 }, () => store.followDomain(subject, 'carrera.cl')));
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(new Set(results.map((r) => r.subscription.id)).size).toBe(1);
  });

  it('applyEvent concurrente con el mismo eventId no duplica notificaciones', async () => {
    const store = new PrismaTrackingStore(db);
    const subject = `cuenta-${randomUUID()}`;
    const eventId = randomUUID();
    const outcomes = await Promise.all(
      Array.from({ length: 4 }, () => store.applyEvent(eventId, [makeNotification(subject, new Date().toISOString())], 'ReportValidated')),
    );
    expect(outcomes.filter(Boolean)).toHaveLength(1);
    expect(await store.listNotifications(subject, 10, undefined, false)).toHaveLength(1);
  });

  it('las respuestas procesadas vencen y purgeExpiredResponses las elimina', async () => {
    let now = new Date('2026-11-15T00:00:00Z');
    const store = new PrismaTrackingStore(db, () => now);
    const requestId = randomUUID();
    await store.saveProcessedResponse('cuenta-x', requestId, { schemaVersion: 1, requestId, correlationId: 'c', data: {}, error: null });
    now = new Date('2026-11-16T00:00:01Z');
    expect(await store.findProcessedResponse('cuenta-x', requestId)).toBeNull();
    expect(await store.purgeExpiredResponses()).toBeGreaterThanOrEqual(1);
  });
});
