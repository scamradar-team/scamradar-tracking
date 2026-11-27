# Contratos AMQP de scamradar-tracking

Esta carpeta es la **fuente de verdad** de los mensajes que tracking intercambia por RabbitMQ.
Los esquemas están en JSON Schema (draft 2020-12) para que cada servicio los valide en su propio
lenguaje sin depender del formato interno de `@nestjs/microservices`.

> **Versión 1, alineada con la propuesta de `scamradar-bff/docs/integration.md`** (identidad
> `IdentityContextV1`, sobre de petición/respuesta, operaciones de seguimiento y eventos).
> Pendiente de confirmación final por los responsables de bff, analysis y reports.

## Estructura

| Ruta | Contenido |
| --- | --- |
| `v1/common/` | Identidad, sobres de petición/respuesta y de eventos, error, dominio y paginación. |
| `v1/events/` | Payloads de `AnalysisCompleted` y `ReportValidated`. |
| `v1/rpc/` | Petición (`$defs/request`) y respuesta (`$defs/response`) de cada operación. |
| `v1/examples/` | Mensajes válidos y `domain-normalization.vectors.json`; las pruebas los validan. |

## Topología

| Recurso | Tipo | Propiedades | Uso |
| --- | --- | --- | --- |
| `scamradar.events` | exchange `topic` | durable | analysis y reports publican eventos. |
| `scamradar.rpc` | exchange `direct` | durable | El BFF envía peticiones a tracking. |
| `scamradar.dlx` | exchange `direct` | durable | Recibe mensajes descartados. |
| `tracking.events` | cola quorum | durable, `x-delivery-limit=3`, DLX `scamradar.dlx` | Eventos consumidos por tracking. |
| `tracking.events.dlq` | cola quorum | durable | Eventos inválidos o que agotaron reintentos. |
| `tracking.rpc` | cola clásica | durable, DLX `scamradar.dlx` | Peticiones del BFF. |
| `tracking.rpc.dlq` | cola clásica | durable | Peticiones sin `reply_to`. |

| Routing key | Exchange | Destino |
| --- | --- | --- |
| `analysis.completed.v1` | `scamradar.events` | `tracking.events` |
| `report.validated.v1` | `scamradar.events` | `tracking.events` |
| `tracking.request.v1` | `scamradar.rpc` | `tracking.rpc` |

La versión mayor va en la routing key; un cambio incompatible crea `*.v2` y ambas conviven
durante la migración. Credenciales separadas por servicio: solo el BFF escribe en `scamradar.rpc`;
solo analysis y reports publican en `scamradar.events`.

## Petición/respuesta (BFF → tracking)

Sobre de petición (`common/rpc-request.schema.json`):

```json
{ "schemaVersion": 1, "requestId": "<uuid>", "operation": "FollowDomain", "correlationId": "<uuid>",
  "deadlineAt": "<RFC 3339>", "identity": { "subjectId": "...", "role": "USER", "correlationId": "<uuid>", "authVersion": 1 },
  "payload": { } }
```

| Propiedad AMQP | Valor |
| --- | --- |
| `message_id` y `correlation_id` | `requestId` |
| `reply_to` | cola privada y exclusiva del BFF |
| `expiration` | timeout en ms (opcional; coincide con `deadlineAt`) |
| `content_type` | `application/json` |

Respuesta: `{ schemaVersion, requestId, correlationId, data, error }`; exactamente uno de `data`/`error`
es no nulo. `error` = `{ code, retryable }`, sin trazas ni texto interno.

Reglas:
- `identity` la arma el BFF desde el JWT verificado; `identity.correlationId` debe igualar `correlationId`.
- Tracking rechaza versiones u operaciones desconocidas y campos no definidos.
- **Vencimiento:** si `deadlineAt` ya pasó, tracking no ejecuta ni responde (el BFF ya terminó por timeout).
- **Idempotencia:** las mutaciones (`FollowDomain`, `UnfollowDomain`, `MarkNotificationRead`) se
  deduplican por `subjectId` + `requestId` durante 24 h. Para filas nuevas, Tracking calcula
  SHA-256 sobre la operación y los campos del payload ordenados por nombre. Mismo sujeto, ID,
  operación y contenido: devuelve el resultado guardado con el `correlationId` de la solicitud actual.
  Si una mutación reutiliza el ID vigente con otra operación o contenido, devuelve `CONFLICT` sin reemplazar
  la respuesta. Las filas históricas con huella `NULL` se mantienen compatibles: hasta su expiración
  devuelven el resultado previo sin poder verificar el contenido original. No se inventa una huella ni
  se acepta/reemplaza un resultado arbitrario para completar esos registros.
- El BFF no reintenta automáticamente ante timeout; las respuestas tardías se descartan.

| Operación | Payload | `data` | GraphQL |
| --- | --- | --- | --- |
| `FollowDomain` | `{ domain }` | `{ id, domain, createdAt }` (idempotente) | `followDomain` |
| `UnfollowDomain` | `{ domain }` | `{ domain, removed }` | `unfollowDomain` |
| `ListFollowedDomains` | `{ page? }` | `{ nodes[], pageInfo }` | `followedDomains` |
| `ListNotifications` | `{ page?, unreadOnly? }` | `{ nodes[], pageInfo }` | `notifications` |
| `GetNotification` | `{ id }` (cadena opaca, 1–128 caracteres) | Una `NotificationView` completa (`id`, `type`, `domain`, `caseId`, `message`, `createdAt`, `readAt`) | Consulta por ID |
| `MarkNotificationRead` | `{ id }` | `{ id, readAt }` (conserva el primer `readAt`) | `markNotificationRead` |

`GetNotification` busca únicamente una notificación cuyo `subjectId` coincide con la identidad
validada del RPC. Un ID inexistente o ajeno devuelve `NOT_FOUND` indistinguiblemente. Esta lectura
privada evita recorrer conexiones paginadas para recuperar un elemento; no altera la forma de la
respuesta de `MarkNotificationRead` ni añade `subjectId` a la respuesta.

Paginación: `page.first` 1–100 (por defecto 20), `page.after` cursor opaco (≤ 512). Orden descendente
por fecha e id. El cursor queda ligado a sujeto, operación y filtros; uno ajeno o inválido → `BAD_USER_INPUT`.

| Código | Cuándo | `retryable` |
| --- | --- | --- |
| `BAD_USER_INPUT` | Sobre, payload, dominio o cursor inválidos. | no |
| `NOT_FOUND` | Recurso inexistente o de otro sujeto (no se distingue). | no |
| `FORBIDDEN` | Rol sin permiso (reservado). | no |
| `CONFLICT` | Reutilización de un `requestId` vigente con operación o payload distinto para una fila con huella. | no |
| `UNSUPPORTED_OPERATION` / `UNSUPPORTED_VERSION` | Operación o versión desconocida. | no |
| `SERVICE_UNAVAILABLE` | Dependencia caída (reservado). | sí |
| `INTERNAL_ERROR` | Error inesperado; detalle solo en los registros de tracking. | sí |

## Eventos

Sobre: `{ eventId, eventType, schemaVersion: 1, occurredAt, correlationId, payload }`. Sin texto de
oferta, credenciales ni identidad del denunciante.

| Evento | Productor | Payload |
| --- | --- | --- |
| `AnalysisCompleted` | analysis | `{ analysisId, caseId, subjectId, domain \| null }` — `subjectId` solo sirve para notificar al dueño. |
| `ReportValidated` | reports (solo tras validar) | `{ reportId, domain }` |

Propiedades AMQP al publicar: `delivery_mode=2`, `message_id=eventId`, `type=eventType`,
`correlation_id`, `content_type=application/json`, con confirmación de publicación.

Consumo: tracking deduplica por `eventId` y registra el evento junto con sus notificaciones en una
sola operación; luego hace `ack`. Inválido → cola de errores sin reintentos. Error transitorio →
reencola con backoff (250 ms, 500 ms, 1 s…; tope 2 s), máximo 3 reintentos, luego cola de errores.

## Dominio normalizado

Igual que el contrato GraphQL: hostname ASCII en minúsculas, IDNA (punycode) y sin punto final.
No admite esquema, puerto, ruta, credenciales ni IP, y **no elimina `www.`**. Los vectores de
`v1/examples/domain-normalization.vectors.json` deben dar el mismo resultado en tracking,
reports y BFF.

## Pendiente de acordar

- `Notification.domain` es `String!` en GraphQL, pero las notificaciones de `AnalysisCompleted`
  pueden no tener dominio. Propuesta: hacerlo nullable en GraphQL o exponer `type` y `caseId`.
- Retención de deduplicación (24 h) y autenticación de servicios en el broker.
