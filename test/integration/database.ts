import { loadDatabaseConfig } from '../../src/config/database.config';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { createPrismaClient } from '../../src/tracking/prisma.service';

/**
 * Conecta a la base PostgreSQL de pruebas (DATABASE_URL) y vacía las tablas de tracking.
 * Requiere haber aplicado las migraciones antes: `npm run migrate:deploy`.
 */
export async function openTestDatabase(): Promise<PrismaClient> {
  if (!process.env.DATABASE_URL) {
    throw new Error('Las pruebas de integración requieren DATABASE_URL (docker compose up -d postgres y npm run migrate:deploy).');
  }
  const db = createPrismaClient(loadDatabaseConfig().url);
  try {
    await db.$executeRawUnsafe('TRUNCATE notifications, processed_events, subscriptions, processed_requests');
  } catch (err) {
    await db.$disconnect();
    throw new Error(`No se pudo preparar la base de pruebas; ¿aplicaste las migraciones? ${(err as Error).message}`);
  }
  return db;
}
