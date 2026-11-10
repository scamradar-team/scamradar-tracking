# src/tracking

Lógica de negocio de seguimiento de dominios y notificaciones. No conoce RabbitMQ: recibe
peticiones y eventos ya validados desde `src/messaging`.

## Archivos

### domain-normalizer.ts
- `normalizeDomain(input)`: aplica la regla del contrato GraphQL (minúsculas, IDNA, sin punto final).
  Retorna `null` ante URLs, rutas, puertos, credenciales, IP o hostnames inválidos. No elimina `www.`.
  Se prueba con los vectores compartidos de `contracts/v1/examples/`.

### cursor.ts
- `encodeCursor(position, scope)` / `decodeCursor(cursor, scope)`: cursor opaco ligado a sujeto,
  operación y filtros (no expone el `subjectId`); uno ajeno o inválido lanza `BAD_USER_INPUT`.
- `compareDesc` (orden por fecha e id descendentes) y `sliceAfter(sorted, first, after)`.

### tracking.store.ts
- `TrackingStore`: puerto de persistencia. Suscripciones (`followDomain`, `unfollowDomain`,
  `listFollowedDomains`), notificaciones (`listNotifications`, `markNotificationRead`),
  `findSubscribers`, `applyEvent(eventId, notifications)` (atómico, deduplica por `eventId`) y
  `findProcessedResponse`/`saveProcessedResponse` (idempotencia de mutaciones). Las listas se paginan en origen.
- `Subscription`, `StoredNotification`; token `TRACKING_STORE`.

### in-memory-tracking.store.ts
- `InMemoryTrackingStore(now?)`: implementación **temporal** en memoria. Se reemplaza por Prisma +
  PostgreSQL en SR-T011. Los datos se pierden al reiniciar. Conserva respuestas procesadas 24 h.

### tracking-rpc.handlers.ts
- `TrackingRpcHandlers(store).handle(request)`: ejecuta `FollowDomain` (idempotente),
  `UnfollowDomain` (`removed`), `ListFollowedDomains` y `ListNotifications` (paginadas con cursor) y
  `MarkNotificationRead` (conserva el primer `readAt`; `NOT_FOUND` si es ajena). Usa siempre `identity.subjectId`.

### tracking-event.handler.ts
- `TrackingEventHandler(store).handle(event)` → `false` si el evento ya se procesó:
  - `AnalysisCompleted` → notificación `ANALYSIS_COMPLETED` solo al `subjectId` (dominio puede ser nulo).
  - `ReportValidated` → notificación `DOMAIN_REPORT_VALIDATED` a cada seguidor del dominio.
