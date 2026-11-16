import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

/** Crea un cliente Prisma conectado a PostgreSQL mediante el adaptador oficial `pg`. */
export function createPrismaClient(databaseUrl: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
}

/** Cierra el cliente Prisma al apagar la aplicación. */
@Injectable()
export class PrismaLifecycle implements OnApplicationShutdown {
  constructor(private readonly client: PrismaClient) {}

  async onApplicationShutdown(): Promise<void> {
    await this.client.$disconnect();
  }
}
