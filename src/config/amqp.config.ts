/** Configuración de la conexión AMQP, leída desde variables de entorno. */
export interface AmqpConfig {
  /** URL completa del broker, incluidas credenciales. Nunca se registra en logs. */
  url: string;
  /** Plazo máximo de una petición/respuesta, en milisegundos. */
  rpcTimeoutMs: number;
  /** Cantidad de mensajes sin confirmar que se procesan a la vez por cola. */
  prefetch: number;
}

export const AMQP_CONFIG = Symbol('AMQP_CONFIG');

const DEFAULT_RPC_TIMEOUT_MS = 5000;
const DEFAULT_PREFETCH = 10;

function readPositiveInt(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`La variable ${name} debe ser un entero positivo.`);
  }
  return value;
}

/**
 * Construye la configuración AMQP.
 * @param env variables de entorno (por defecto process.env).
 * @throws Error si falta RABBITMQ_URL o algún valor numérico es inválido.
 */
export function loadAmqpConfig(env: NodeJS.ProcessEnv = process.env): AmqpConfig {
  const url = env.RABBITMQ_URL;
  if (!url) throw new Error('Falta la variable RABBITMQ_URL.');
  if (!/^amqps?:\/\//.test(url)) throw new Error('RABBITMQ_URL debe usar amqp:// o amqps://.');
  return {
    url,
    rpcTimeoutMs: readPositiveInt(env, 'RPC_TIMEOUT_MS', DEFAULT_RPC_TIMEOUT_MS),
    prefetch: readPositiveInt(env, 'AMQP_PREFETCH', DEFAULT_PREFETCH),
  };
}
