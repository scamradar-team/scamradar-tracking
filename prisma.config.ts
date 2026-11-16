import { defineConfig } from 'prisma/config';

// Carga .env si existe (desarrollo local). En Docker las variables llegan por el entorno.
try {
  process.loadEnvFile();
} catch {
  // Sin archivo .env: se usan las variables del entorno.
}

/** Configuración de la CLI de Prisma: esquema, migraciones y conexión. */
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
