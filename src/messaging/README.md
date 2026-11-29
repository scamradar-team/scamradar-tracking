# src/messaging

Infraestructura AMQP de tracking. Usa `amqplib` directamente (sin `@nestjs/microservices`)
para que los mensajes sigan exactamente `contracts/v1` y otros lenguajes puedan interoperar.

## Archivos

### topology.ts
- `Exchanges`, `Queues`, `RoutingKeys`: nombres acordados en `contracts/README.md`.
- `EVENT_DELIVERY_LIMIT` (3): reintentos de un evento antes de la cola de errores.
- `assertTopology(channel)`: declara exchanges, colas (quorum para eventos), bindings y DLX. Idempotente.

### messages.ts
Tipos TypeScript equivalentes a los esquemas (`IdentityContext`, `EventEnvelope`, `RpcRequest`,
`RpcResponse`, `Connection`, vistas de cada operación), `RPC_OPERATIONS`, `MUTATING_OPERATIONS` y
`RpcFailure(code, message, retryable)`, error de negocio que se traduce a `error: { code, retryable }`.

### contract-validator.ts
- `ContractValidator`: carga y compila con Ajv (draft 2020-12) todos los esquemas de `contracts/v1`.
  - `validateEventEnvelope`, `validateEventPayload(eventType, payload)`.
  - `validateRpcRequest`, `validateRpcResponse`.
  - `validateOperationPayload(operation, 'request' | 'response', payload)`: además aplica valores por defecto.
  - `GetNotification` usa `get-notification.schema.json`; su respuesta comparte por referencia la definición completa `NotificationView` de `list-notifications.schema.json`.
  - Retorna `{ valid: true }` o `{ valid: false, errors }`.
- `CONTRACTS_DIR`: ruta a `contracts/v1`, válida desde `src/` y `dist/`.

### amqp-connection.ts
- `openConnection(url, connectionName)`: abre la conexión AMQP.
- `redactUrl(url)`: oculta credenciales para registrar la URL.

### rpc-request.processor.ts
- `processRpcRequest(body, amqpCorrelationId, deps)`: valida JSON, sobre, identidad, coincidencia
  `requestId` = `correlation_id`, versión, operación y payload; delega la ejecución validada y devuelve
  un `RpcResponse` (`data` o `error`). Nunca lanza. Devuelve `null` si la petición venció (`deadlineAt`).
  - `deps`: `{ validator, handler, logger, dedup, now? }`.
  - Mutaciones: delega huella, deduplicación y guardado transaccional en `rpc-execution.ts`.
  - Errores inesperados → `INTERNAL_ERROR` (`retryable: true`) sin detalles internos.
- `ResponseDeduplicator`: interfaz que implementa el almacenamiento de tracking.

### rpc-execution.ts
- `executeRpcRequest(request, ids, deps)`: ejecuta mutaciones con `deps.transact` cuando existe;
  retorna la respuesta o `null` si vence el plazo antes del efecto. Errores de negocio se convierten
  en respuesta; excepciones inesperadas se ocultan como `INTERNAL_ERROR` reintentable.
- Calcula SHA-256 de la operación y campos del payload ordenados por nombre. Un cache hit devuelve el
  resultado guardado con el `correlationId` de la solicitud actual. Una huella distinta para una fila
  nueva devuelve `CONFLICT` sin reemplazarla. Una fila histórica con huella `NULL` conserva el resultado
  previo hasta expirar, sin verificación de contenido. Guarda errores de negocio no reintentables;
  deja sin cachear los reintentables. La comprobación inicial del plazo ocurre antes de abrir la
  transacción y vuelve a ocurrir después del bloqueo, justo antes de consultar cache o ejecutar efecto.
- Depende de `node:crypto`, tipos de `messages.ts`, `ResponseDeduplicator` y `ProcessorDeps`.

### tracking-processor.ts
- `createTrackingProcessor(store, validator, logger, transactional=true)`: compone handler de negocio,
  validador, logger y deduplicador y retorna `ProcessorDeps`. Si el store ofrece `inTransaction`, instala
  un wrapper para ejecutar mutaciones en ese alcance; el flag evita anidamiento.

### rpc-server.ts
- `RpcServer(channel, deps)`: consume `tracking.rpc`, responde en `reply_to` con el mismo
  `correlation_id` y luego hace `ack`. Peticiones vencidas: `ack` sin respuesta. Sin `reply_to` → cola de errores.
  - `start(prefetch)` / `stop()`.

### rpc-client.ts
- `RpcClient(channel, timeoutMs)`: cliente de referencia (pruebas y guía para el BFF).
  - `start()`: crea una cola de respuestas privada y exclusiva.
  - `request(operation, caller, payload, correlationId?)`: arma el sobre (identidad, `deadlineAt`),
    publica con `message_id = correlation_id = requestId` y espera la respuesta.
  - `send(request)`: envía un sobre ya armado (mismo `requestId` para probar idempotencia).
  - `close()`: rechaza pendientes. `pendingCount`: peticiones en espera.
  - Ignora respuestas con `correlation_id` desconocido; lanza `RpcTimeoutError` al vencer el plazo.
  - Valida el sobre de respuesta v1 y exige que `requestId` coincida con la cabecera AMQP
    y `correlationId` con la traza original. Rechaza respuestas incompatibles sin filtrar su contenido.
  - Rechaza un segundo `send` simultáneo con el mismo `requestId` sin sobrescribir la petición pendiente.

### event-consumer.ts
- `decideEvent(body, validator, handler)`: decide `ack`, `reject` (inválido → DLQ) o `retry`.
- `retryDelayMs(deliveryCount)`: backoff 250 ms × 2ⁿ con tope de 2 s.
- `EventConsumer(channel, validator, handler, logger, delay?)`: consume `tracking.events` aplicando
  esa decisión; antes de reencolar espera según la cabecera `x-delivery-count`.

### connection-supervisor.ts

- `ConnectionSupervisor(connect, onReady, logger, delays?)`: mantiene viva la conexión AMQP.
  `start()` conecta y ejecuta `onReady` (si la primera conexión falla, propaga el error para que el
  orquestador reinicie el proceso). Ante un cierre inesperado reintenta con `RECONNECT_DELAYS_MS`
  (1, 2, 5, 10 y 30 s; el último se repite) y vuelve a ejecutar `onReady`. Si `onReady` falla, cierra
  esa conexión y reintenta. Ignora cierres de conexiones antiguas. `stop()` cierra sin reintentar.
  `failedAttempts` informa los intentos fallidos consecutivos.

### messaging.service.ts
- `MessagingService` (Nest): en `onApplicationBootstrap` crea un `ConnectionSupervisor` cuyo
  `activate(connection)` declara la topología e inicia servidor RPC y consumidor en canales
  separados; se repite en cada reconexión. En `onApplicationShutdown` los detiene y cierra.
