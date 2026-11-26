import type { Prisma, PrismaClient } from '../generated/prisma/client';

/** Serializa por sujeto/requestId y confirma efecto y respuesta juntos, incluso entre procesos. */
export async function runStoreTransaction<T>(db: PrismaClient | Prisma.TransactionClient, subjectId: string,
  requestId: string, run: (client: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  if (!('$transaction' in db)) return run(db);
  return db.$transaction(async (transaction) => {
    const key = JSON.stringify([subjectId, requestId]);
    await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
    return run(transaction);
  }, { maxWait: 5000, timeout: 10000 });
}
