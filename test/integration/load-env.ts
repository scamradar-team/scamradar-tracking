import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

/**
 * Carga `.env` antes de cada archivo de pruebas de integración para usar RABBITMQ_URL y
 * DATABASE_URL locales. Las variables ya definidas en el entorno tienen prioridad.
 * Se asigna explícitamente porque Jest aísla `process.env` por archivo de pruebas.
 */
const file = join(__dirname, '..', '..', '.env');
if (existsSync(file)) {
  const values = parseEnv(readFileSync(file, 'utf8'));
  for (const [key, value] of Object.entries(values)) {
    if (process.env[key] === undefined && value !== undefined) process.env[key] = value;
  }
}
