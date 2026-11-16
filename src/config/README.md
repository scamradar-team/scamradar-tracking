# src/config

Configuración leída desde variables de entorno (ver `.env.example`).

## amqp.config.ts

- `AmqpConfig`: `{ url, rpcTimeoutMs, prefetch }`.
- `loadAmqpConfig(env = process.env)`: construye la configuración.
  - `RABBITMQ_URL` (obligatoria, `amqp://` o `amqps://`). Contiene credenciales: nunca se registra.
  - `RPC_TIMEOUT_MS` (por defecto 5000) y `AMQP_PREFETCH` (por defecto 10): enteros positivos.
  - Lanza `Error` con un mensaje en español si falta o es inválida alguna variable.
- `AMQP_CONFIG`: token de inyección usado en `AppModule`.

## database.config.ts

- `DatabaseConfig`: `{ url }`.
- `loadDatabaseConfig(env = process.env)`: exige `DATABASE_URL` con esquema `postgresql://` o
  `postgres://`. Contiene credenciales exclusivas de tracking: nunca se registra.
