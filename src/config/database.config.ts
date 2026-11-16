/** Configuración de la base PostgreSQL propia de tracking. */
export interface DatabaseConfig {
  /** URL postgresql:// con credenciales exclusivas de tracking. Nunca se registra. */
  url: string;
}

/**
 * Lee DATABASE_URL.
 * @throws Error si falta o no usa el esquema postgresql:// / postgres://.
 */
export function loadDatabaseConfig(env: NodeJS.ProcessEnv = process.env): DatabaseConfig {
  const url = env.DATABASE_URL;
  if (!url) throw new Error('Falta la variable DATABASE_URL.');
  if (!/^postgres(ql)?:\/\//.test(url)) throw new Error('DATABASE_URL debe usar postgresql://.');
  return { url };
}
