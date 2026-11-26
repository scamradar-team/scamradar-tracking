# test

[Verificación reproducible en Docker](docker.md): instalación, compilación, cobertura y servicios aislados.

| Carpeta | Contenido | Comando |
| --- | --- | --- |
| `unit/` | Pruebas sin broker: contratos, normalización, configuración, correlación, timeout, vencimiento, idempotencia, cursores, servidor RPC, consumidor y lógica de negocio. | `npm test` / `npm run test:cov` |
| `integration/` (requiere `DATABASE_URL` y migraciones aplicadas) | Pruebas contra RabbitMQ y PostgreSQL: petición/respuesta, concurrencia, reenvíos, persistencia y eventos. Los casos de huella conflictiva/advisory lock siguen en desarrollo. | `npm run test:integration` |
| `support/` | `FakeChannel` y `MemoryLogger` (dobles), `builders.ts` (mensajes válidos) y `store-contract.ts` (`describeTrackingStore`: mismas pruebas para el store en memoria y el de PostgreSQL). | — |

Las pruebas unitarias usan un canal simulado y **no** demuestran integración; esa evidencia la dan
las pruebas de `integration/`, que fallan con un mensaje claro si no hay broker disponible.

`integration/database.ts`: `openTestDatabase()` conecta a `DATABASE_URL` y vacía las tablas.
`integration/prisma-store.int-spec.ts`: contrato del store más concurrencia (suscripción y evento
duplicados) y vencimiento de respuestas en PostgreSQL real.

Las pruebas de integración leen `.env` automáticamente (`integration/load-env.ts`); las variables
ya definidas en el entorno tienen prioridad.

`npm run test:cov:all` mide la cobertura de unitarias e integración juntas.

En la implementación, el reuso conflictivo de una clave idempotente responde `CONFLICT` sin
reemplazar la respuesta guardada. `integration/idempotency.int-spec.ts` comprueba carreras, rollback
y compatibilidad histórica. `system/` cruza reports, RabbitMQ y tracking con imágenes reales.
El 26 de noviembre de 2026 pasaron 100 pruebas unitarias, 26 de integración y el recorrido de sistema;
la cobertura de líneas fue 74,95 %. Reproducción en [docker.md](docker.md) y [system](system/README.md).

`integration/broker.ts`: `startBroker(timeoutMs)` conecta, declara y purga la topología e inicia
servidor, consumidor, cliente y un canal con confirmación; `stopBroker(env)` lo cierra todo;
`waitFor(check, timeoutMs)` espera una condición.
