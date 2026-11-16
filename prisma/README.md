# prisma

Esquema y migraciones de la base PostgreSQL **propia** de tracking. Ningún otro servicio accede a
estas tablas: la información entra por eventos y peticiones AMQP.

| Archivo | Contenido |
| --- | --- |
| `schema.prisma` | Modelos y generador del cliente (salida en `src/generated/prisma`, ignorada por git). |
| `migrations/20261115000000_init/` | Migración inicial (SQL). |
| `migrations/migration_lock.toml` | Proveedor de las migraciones (PostgreSQL). |

La configuración de la CLI está en `prisma.config.ts` (raíz): lee `DATABASE_URL` del entorno o de `.env`.

## Tablas

| Tabla | Propósito | Claves e índices |
| --- | --- | --- |
| `subscriptions` | Dominios que sigue cada sujeto. | PK `id`; único (`subject_id`, `domain`); índice (`subject_id`, `created_at` desc, `id` desc) para paginar; índice `domain` para buscar seguidores. |
| `notifications` | Avisos internos. `domain` y `case_id` opcionales según el tipo. | PK `id`; índice de paginación por sujeto; FK `event_id` → `processed_events`. |
| `processed_events` | Eventos ya consumidos. | PK `event_id`: impide procesar dos veces el mismo evento. |
| `processed_requests` | Respuestas de mutaciones ya entregadas (idempotencia por 24 h). | PK (`subject_id`, `request_id`); índice `expires_at` para la limpieza. |

`processed_events` y sus `notifications` se insertan en **una misma transacción**: si el `eventId` ya
existe, la transacción se revierte y no se duplican avisos. Todas las fechas usan `timestamptz(3)`
(milisegundos) para que los cursores de paginación sean exactos.

## Comandos

```bash
npm run prisma:generate   # genera el cliente (también lo hacen npm install y npm run build)
npm run migrate:deploy    # aplica migraciones pendientes (lo hace el contenedor al arrancar)
npm run migrate:dev       # crea una migración nueva tras cambiar schema.prisma (desarrollo)
```

La primera ejecución de la CLI descarga los motores de Prisma, por lo que requiere internet.
