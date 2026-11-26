# test

[Verificación reproducible en Docker](docker.md): instalación, compilación, cobertura y servicios aislados.

| Carpeta | Contenido | Comando |
| --- | --- | --- |
| `unit/` | Pruebas sin broker: contratos, vectores de normalización, configuración, correlación, timeout, vencimiento, idempotencia, cursores, servidor RPC, consumidor y lógica de negocio. | `npm test` / `npm run test:cov` |
| `integration/` (requiere `DATABASE_URL` y migraciones aplicadas) | Pruebas contra un **RabbitMQ real** (`RABBITMQ_URL`): petición/respuesta, concurrencia, idempotencia por `requestId`, peticiones vencidas, timeout, eventos con confirmación y sin duplicados, cola de errores y límite de reintentos. | `npm run test:integration` |
| `support/` | `FakeChannel` y `MemoryLogger` (dobles), `builders.ts` (mensajes válidos) y `store-contract.ts` (`describeTrackingStore`: mismas pruebas para el store en memoria y el de PostgreSQL). | — |

Las pruebas unitarias usan un canal simulado y **no** demuestran integración; esa evidencia la dan
las pruebas de `integration/`, que fallan con un mensaje claro si no hay broker disponible.

`integration/database.ts`: `openTestDatabase()` conecta a `DATABASE_URL` y vacía las tablas.
`integration/prisma-store.int-spec.ts`: contrato del store más concurrencia (suscripción y evento
duplicados) y vencimiento de respuestas en PostgreSQL real.

Las pruebas de integración leen `.env` automáticamente (`integration/load-env.ts`); las variables
ya definidas en el entorno tienen prioridad.

`npm run test:cov:all` mide la cobertura de unitarias e integración juntas.

`integration/broker.ts`: `startBroker(timeoutMs)` conecta, declara y purga la topología e inicia
servidor, consumidor, cliente y un canal con confirmación; `stopBroker(env)` lo cierra todo;
`waitFor(check, timeoutMs)` espera una condición.
