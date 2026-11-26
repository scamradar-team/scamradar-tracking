# prisma

Esquema y migraciones de la base PostgreSQL **propia** de tracking. Ningún otro servicio accede a
estas tablas: la información entra por eventos y peticiones AMQP.

| Archivo | Contenido |
| --- | --- |
| `schema.prisma` | Modelos y generador del cliente (salida en `src/generated/prisma`, ignorada por git). |
| `migrations/20261115000000_init/` | Migración inicial (SQL). |
| `migrations/20261126000000_request_fingerprint/` | Añade huella nullable a `processed_requests`; ver [README de migración](migrations/20261126000000_request_fingerprint/README.md). |
| `migrations/migration_lock.toml` | Proveedor de las migraciones (PostgreSQL). |

La configuración de la CLI está en `prisma.config.ts` (raíz): lee `DATABASE_URL` del entorno o de `.env`.

## Tablas

| Tabla | Propósito | Claves e índices |
| --- | --- | --- |
| `subscriptions` | Dominios que sigue cada sujeto. | PK `id`; único (`subject_id`, `domain`); índice (`subject_id`, `created_at` desc, `id` desc) para paginar; índice `domain` para buscar seguidores. |
| `notifications` | Avisos internos. `domain` y `case_id` opcionales según el tipo. | PK `id`; índice de paginación por sujeto; FK `event_id` → `processed_events`. |
| `processed_events` | Eventos ya consumidos. | PK `event_id`: impide procesar dos veces el mismo evento. |
| `processed_requests` | Respuestas de mutaciones con expiración e huella opcional. | PK (`subject_id`, `request_id`); índice `expires_at`; `fingerprint` SHA-256 nullable para conservar filas previas. |

Para filas nuevas, la huella liga la respuesta con operación y payload ordenado. Reutilizar el mismo
ID vigente con otra operación o payload devuelve `CONFLICT` y no reemplaza la respuesta. Las filas
anteriores a la migración tienen huella `NULL`; mientras estén vigentes, devuelven el resultado previo
sin poder verificar el contenido original. Se mantienen hasta su expiración; no se rellenan ni se
acepta un resultado arbitrario.

`PrismaTrackingStore.inTransaction` serializa la clave sujeto/ID con advisory lock de PostgreSQL y
guarda efecto, resultado, huella y expiración en una transacción. El store en memoria no ofrece esa
garantía. Ver [src/tracking](../src/tracking/README.md) para detalles de métodos.

`processed_events` y sus `notifications` se insertan en **una misma transacción**: solo se interpreta
`P2002` como repetición si existe el `eventId` en `processed_events`; otras colisiones se propagan
para permitir el reintento del consumidor. Todas las fechas usan `timestamptz(3)`
(milisegundos) para que los cursores de paginación sean exactos.

## Comandos

```bash
npm run prisma:generate   # genera el cliente (también lo hacen npm install y npm run build)
npm run migrate:deploy    # aplica migraciones pendientes (lo hace el contenedor al arrancar)
npm run migrate:dev       # crea una migración nueva tras cambiar schema.prisma (desarrollo)
```

La primera ejecución de la CLI descarga los motores de Prisma, por lo que requiere internet.
