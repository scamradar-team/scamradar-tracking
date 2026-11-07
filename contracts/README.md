# Contratos AMQP de scamradar-tracking

Esta carpeta es la **fuente de verdad** de los mensajes que tracking intercambia por RabbitMQ.
Los esquemas están en JSON Schema (draft 2020-12) para que cada servicio los valide en su propio
lenguaje (TypeScript, Python, C#) sin depender del formato interno de `@nestjs/microservices`.

> Estado: **propuesta v1** (tarea SR-T005). Debe acordarse con los responsables de
> scamradar-analysis, scamradar-reports y scamradar-bff antes de considerarse cerrada.

## Estructura

| Ruta | Contenido |
| --- | --- |
| `v1/common/` | Sobres de evento y de RPC, error y dominio normalizado. |
| `v1/events/` | Payloads de `AnalysisCompleted` y `ReportValidated`. |
| `v1/rpc/` | Petición (`$defs/request`) y respuesta (`$defs/response`) de cada operación. |
| `v1/examples/` | Mensajes de ejemplo válidos; las pruebas los validan contra los esquemas. |

## Topología

| Recurso | Tipo | Propiedades | Uso |
| --- | --- | --- | --- |
| `scamradar.events` | exchange `topic` | durable | analysis y reports publican eventos. |
| `scamradar.rpc` | exchange `direct` | durable | El BFF envía peticiones a tracking. |
| `scamradar.dlx` | exchange `direct` | durable | Recibe mensajes descartados. |
| `tracking.events` | cola quorum | durable, `x-delivery-limit=3`, DLX `scamradar.dlx` | Eventos consumidos por tracking. |
| `tracking.events.dlq` | cola quorum | durable | Eventos inválidos o que agotaron reintentos. |
| `tracking.rpc` | cola clásica | durable, DLX `scamradar.dlx` | Peticiones del BFF. |
| `tracking.rpc.dlq` | cola clásica | durable | Peticiones inválidas sin `reply_to`. |

| Routing key | Exchange | Destino |
| --- | --- | --- |
| `analysis.completed.v1` | `scamradar.events` | `tracking.events` |
| `report.validated.v1` | `scamradar.events` | `tracking.events` |
| `tracking.request.v1` | `scamradar.rpc` | `tracking.rpc` |
| `tracking.events` / `tracking.rpc` | `scamradar.dlx` | colas `.dlq` respectivas |

La versión mayor va en la routing key: un cambio incompatible crea `*.v2` y conviven ambas
durante la migración. Los cambios compatibles (campos opcionales nuevos) no cambian la versión.

## Eventos

Propiedades AMQP obligatorias al publicar:

| Propiedad | Valor |
| --- | --- |
| `content_type` | `application/json` |
| `delivery_mode` | `2` (persistente) |
| `message_id` | igual a `eventId` |
| `type` | igual a `eventType` |
| `correlation_id` | igual a `correlationId` del sobre |

Reglas:
- El productor publica con **confirmación de publicación** (publisher confirms).
- El consumidor hace `ack` **después de persistir** el efecto. La deduplicación usa `eventId`
  (persistencia en SR-T011).
- Mensaje inválido (JSON o esquema): `nack` sin reencolar → `tracking.events.dlq`.
- Error transitorio: `nack` con reencolado. Con `x-delivery-limit=3` RabbitMQ permite la entrega
  inicial más 3 reintentos y luego envía el mensaje a `tracking.events.dlq`.

## Petición/respuesta (BFF → tracking)

El BFF publica en `scamradar.rpc` con routing key `tracking.request.v1` y estas propiedades:

| Propiedad | Valor |
| --- | --- |
| `correlation_id` | igual a `requestId`; sirve para emparejar la respuesta. |
| `reply_to` | `amq.rabbitmq.reply-to` (direct reply-to) u otra cola exclusiva del BFF. |
| `expiration` | timeout de la petición en ms (por defecto `5000`). |
| `content_type` | `application/json` |

- `requestId` empareja petición y respuesta; `correlationId` del sobre es la traza extremo a
  extremo y se devuelve sin cambios.
- `actor` lo completa el BFF tras verificar el JWT. Tracking confía en él porque solo el usuario
  de RabbitMQ del BFF tiene permiso de escritura en `scamradar.rpc`.
- El cliente descarta respuestas cuyo `correlation_id` no espera y falla con timeout si no llega
  respuesta dentro del plazo. Como `expiration` coincide con el timeout, una petición vencida no
  se procesa tarde.
- Tracking siempre responde con el sobre `RpcResponse`, incluso ante errores de validación,
  siempre que exista `reply_to`.

| Operación | Payload | Respuesta (`data`) |
| --- | --- | --- |
| `FollowDomain` | `{ domain }` | `{ subscriptionId, normalizedDomain, createdAt, alreadyFollowing }` |
| `ListNotifications` | `{ limit?, cursor?, unreadOnly? }` | `{ items[], nextCursor }` |
| `MarkNotificationRead` | `{ notificationId }` | `{ notificationId, readAt }` |

### Códigos de error

| Código | Cuándo |
| --- | --- |
| `VALIDATION_ERROR` | Sobre o payload no cumplen el esquema, o el dominio no es válido. |
| `UNSUPPORTED_OPERATION` | `operation` desconocida. |
| `UNSUPPORTED_VERSION` | `schemaVersion` distinta de la soportada. |
| `NOT_FOUND` | El recurso no existe o pertenece a otro usuario (no se distingue). |
| `FORBIDDEN` | El actor no tiene permiso para la operación. |
| `INTERNAL_ERROR` | Error inesperado; el detalle queda solo en los registros de tracking. |

## Normalización de dominios

Minúsculas, sin esquema, credenciales, puerto, ruta ni consulta; sin `www.` inicial ni punto
final; dominios internacionales en punycode. Ejemplo: `https://www.Ofertas-Ejemplo.cl/promo`
→ `ofertas-ejemplo.cl`. **Pendiente de acordar con scamradar-reports**, que también consulta
por dominio normalizado: ambos servicios deben producir el mismo resultado.

## Ejemplos

Ver `v1/examples/`. Todos se validan en `test/unit/contracts.spec.ts`.
