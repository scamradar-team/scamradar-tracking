import { loadDatabaseConfig } from '../../src/config/database.config';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { InMemoryTrackingStore } from '../../src/tracking/in-memory-tracking.store';
import { MaintenanceService } from '../../src/tracking/maintenance.service';
import { PrismaTrackingStore } from '../../src/tracking/prisma-tracking.store';

describe('loadDatabaseConfig', () => {
  it('exige DATABASE_URL con esquema postgresql', () => {
    expect(loadDatabaseConfig({ DATABASE_URL: 'postgresql://u:p@db:5432/tracking' }).url).toContain('db:5432');
    expect(() => loadDatabaseConfig({})).toThrow('DATABASE_URL');
    expect(() => loadDatabaseConfig({ DATABASE_URL: 'mysql://x' })).toThrow('postgresql://');
  });
});

describe('MaintenanceService', () => {
  const prismaStore = (deleteMany: jest.Mock) =>
    new PrismaTrackingStore({ processedRequest: { deleteMany } } as unknown as PrismaClient);

  it('elimina respuestas vencidas con el store de PostgreSQL', async () => {
    const deleteMany = jest.fn().mockResolvedValue({ count: 3 });
    const service = new MaintenanceService(prismaStore(deleteMany));
    expect(await service.purge()).toBe(3);
    expect(deleteMany).toHaveBeenCalledWith({ where: { expiresAt: { lte: expect.any(Date) } } });
  });

  it('registra el error y no detiene el servicio si la limpieza falla', async () => {
    const service = new MaintenanceService(prismaStore(jest.fn().mockRejectedValue(new Error('sin conexión'))));
    await expect(service.purge()).resolves.toBe(0);
  });

  it('programa y cancela la tarea solo con PostgreSQL', () => {
    const service = new MaintenanceService(prismaStore(jest.fn()));
    service.onApplicationBootstrap();
    service.onApplicationShutdown();
    const memory = new MaintenanceService(new InMemoryTrackingStore());
    memory.onApplicationBootstrap();
    return expect(memory.purge()).resolves.toBe(0);
  });
});
