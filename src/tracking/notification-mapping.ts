import { Prisma } from '../generated/prisma/client';
import type { StoredNotification } from './tracking.store';

type NotificationRow = Prisma.NotificationGetPayload<object>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Comprueba formato UUID antes de pasar un ID a consultas sobre columnas PostgreSQL uuid. */
export function isUuid(value: string): boolean {
  return UUID.test(value);
}

/** Proyecta una fila de Prisma al modelo interno compartido por los handlers. */
export function toStoredNotification(row: NotificationRow): StoredNotification {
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
