import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { PrismaTrackingStore } from '../../src/tracking/prisma-tracking.store';
import { TrackingRpcHandlers } from '../../src/tracking/tracking-rpc.handlers';
import { describeTrackingStore, makeNotification } from '../support/store-contract';
import { buildRequest } from '../support/builders';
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
  it('GetNotification consulta PostgreSQL, respeta propietario y no modifica readAt', async () => {
    const store = new PrismaTrackingStore(db);
    const handlers = new TrackingRpcHandlers(store);
    const owner = `cuenta-${randomUUID()}`;
    const otherOwner = `cuenta-${randomUUID()}`;
    const own = makeNotification(owner, '2026-11-01T00:00:00.000Z', {
      type: 'ANALYSIS_COMPLETED', domain: null, caseId: 'caso-123',
      message: 'El análisis del caso terminó.', readAt: null,
    });
    const foreign = makeNotification(otherOwner, '2026-11-02T00:00:00.000Z');
    await store.applyEvent(randomUUID(), [own, foreign], 'AnalysisCompleted');

    const request = buildRequest('GetNotification', { id: own.id });
    request.identity = { ...request.identity, subjectId: owner };
    await expect(handlers.handle(request)).resolves.toEqual({
      id: own.id, type: own.type, domain: null, caseId: 'caso-123', message: own.message,
      createdAt: own.createdAt, readAt: null,
    });

    const foreignRequest = buildRequest('GetNotification', { id: foreign.id });
    foreignRequest.identity = { ...foreignRequest.identity, subjectId: owner };
    await expect(handlers.handle(foreignRequest)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const missingRequest = buildRequest('GetNotification', { id: randomUUID() });
    missingRequest.identity = { ...missingRequest.identity, subjectId: owner };
    await expect(handlers.handle(missingRequest)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const opaqueRequest = buildRequest('GetNotification', { id: 'not-a-uuid' });
    opaqueRequest.identity = { ...opaqueRequest.identity, subjectId: owner };
    await expect(handlers.handle(opaqueRequest)).rejects.toMatchObject({ code: 'NOT_FOUND' });

    const persisted = await db.notification.findUniqueOrThrow({ where: { id: own.id } });
    expect(persisted.readAt).toBeNull();
  });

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
