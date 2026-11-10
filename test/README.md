# test

| Carpeta | Contenido | Comando |
| --- | --- | --- |
| `unit/` | Pruebas sin broker: contratos, vectores de normalización, configuración, correlación, timeout, vencimiento, idempotencia, cursores, servidor RPC, consumidor y lógica de negocio. | `npm test` / `npm run test:cov` |
| `integration/` | Pruebas contra un **RabbitMQ real** (`RABBITMQ_URL`): petición/respuesta, concurrencia, idempotencia por `requestId`, peticiones vencidas, timeout, eventos con confirmación y sin duplicados, cola de errores y límite de reintentos. | `npm run test:integration` |
| `support/` | `FakeChannel` y `MemoryLogger` (dobles para pruebas unitarias) y `builders.ts` (mensajes válidos). | — |

Las pruebas unitarias usan un canal simulado y **no** demuestran integración; esa evidencia la dan
las pruebas de `integration/`, que fallan con un mensaje claro si no hay broker disponible.

`integration/broker.ts`: `startBroker(timeoutMs)` conecta, declara y purga la topología e inicia
servidor, consumidor, cliente y un canal con confirmación; `stopBroker(env)` lo cierra todo;
`waitFor(check, timeoutMs)` espera una condición.
