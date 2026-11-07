# src/messaging

Infraestructura AMQP de tracking. Usa `amqplib` directamente (sin `@nestjs/microservices`)
para que los mensajes sigan exactamente `contracts/v1` y otros lenguajes puedan interoperar.

## Archivos

### topology.ts
- `Exchanges`, `Queues`, `RoutingKeys`: nombres acordados en `contracts/README.md`.
- `EVENT_DELIVERY_LIMIT` (3): reintentos de un evento antes de la cola de errores.
- `assertTopology(channel)`: declara exchanges, colas (quorum para eventos), bindings y DLX. Idempotente.

### messages.ts
Tipos TypeScript equivalentes a los esquemas (`EventEnvelope`, `RpcRequest`, `RpcResponse`,
payloads de cada operación) y `RpcFailure(code, message)`, error de negocio que se traduce a
una respuesta con `status: "error"`.

### contract-validator.ts
- `ContractValidator`: carga y compila con Ajv (draft 2020-12) todos los esquemas de `contracts/v1`.
  - `validateEventEnvelope`, `validateEventPayload(eventType, payload)`.
  - `validateRpcRequest`, `validateRpcResponse`.
  - `validateOperationPayload(operation, 'request' | 'response', payload)`: además aplica valores por defecto.
  - Retorna `{ valid: true }` o `{ valid: false, errors }`.
- `CONTRACTS_DIR`: ruta a `contracts/v1`, válida desde `src/` y `dist/`.

### amqp-connection.ts
- `openConnection(url, connectionName)`: abre la conexión AMQP.
- `redactUrl(url)`: oculta credenciales para registrar la URL.

### rpc-request.processor.ts
- `processRpcRequest(body, amqpCorrelationId, validator, handler, logger)`: valida JSON, sobre,
  coincidencia `requestId` = `correlation_id`, versión y payload; ejecuta el `handler` y devuelve
  siempre un `RpcResponse` (nunca lanza). Errores inesperados → `INTERNAL_ERROR` sin detalles internos.

### rpc-server.ts
- `RpcServer(channel, validator, handler, logger)`: consume `tracking.rpc`, responde en `reply_to`
  con el mismo `correlation_id` y luego hace `ack`. Sin `reply_to` → cola de errores.
  - `start(prefetch)` / `stop()`.

### rpc-client.ts
- `RpcClient(channel, timeoutMs)`: cliente de referencia (pruebas y guía para el BFF).
  - `start()`: escucha en `amq.rabbitmq.reply-to` (direct reply-to).
  - `request(operation, actor, payload, correlationId?)`: publica y espera la respuesta.
  - `send(request)`: envía un sobre ya armado.
  - `close()`: rechaza pendientes. `pendingCount`: peticiones en espera.
  - Ignora respuestas con `correlation_id` desconocido; lanza `RpcTimeoutError` al vencer el plazo.

### event-consumer.ts
- `decideEvent(body, validator, handler)`: decide `ack`, `reject` (inválido → DLQ) o `retry`.
- `EventConsumer(channel, validator, handler, logger)`: consume `tracking.events` aplicando esa decisión.

### messaging.service.ts
- `MessagingService` (Nest): en `onApplicationBootstrap` conecta, declara la topología e inicia
  servidor RPC y consumidor en canales separados; en `onApplicationShutdown` los detiene y cierra.
