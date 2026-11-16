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
- `Subscription`, `StoredNotification`; token `TRACKING_STORE` (en `AppModule` apunta a `PrismaTrackingStore`).

### prisma-tracking.store.ts
- `PrismaTrackingStore(db, now?)`: implementación con PostgreSQL usada por el servicio.
  - Pagina en la base (`take: first + 1`, filtro por cursor) con orden por fecha e id descendentes.
  - `followDomain` resuelve carreras con la restricción única (sujeto, dominio).
  - `markNotificationRead` actualiza solo si `read_at` es nulo: conserva el primer valor.
  - `applyEvent` inserta el evento y sus notificaciones en una transacción; un `eventId` repetido devuelve `false`.
  - `findProcessedResponse` / `saveProcessedResponse`: idempotencia de mutaciones por 24 h (`PROCESSED_TTL_MS`).
  - `purgeExpiredResponses()`: elimina respuestas vencidas.

### prisma.service.ts
- `createPrismaClient(databaseUrl)`: cliente Prisma con el adaptador `@prisma/adapter-pg`.
- `PrismaLifecycle`: desconecta el cliente al apagar la aplicación.

### maintenance.service.ts
- `MaintenanceService`: cada hora (`PURGE_INTERVAL_MS`) ejecuta `purge()`, que limpia respuestas
  vencidas; registra errores sin detener el servicio.

### in-memory-tracking.store.ts
- `InMemoryTrackingStore(now?)`: implementación en memoria usada **solo en pruebas unitarias**.
  Cumple el mismo contrato que la versión PostgreSQL (`test/support/store-contract.ts`).

### tracking-rpc.handlers.ts
- `TrackingRpcHandlers(store).handle(request)`: ejecuta `FollowDomain` (idempotente),
  `UnfollowDomain` (`removed`), `ListFollowedDomains` y `ListNotifications` (paginadas con cursor) y
  `MarkNotificationRead` (conserva el primer `readAt`; `NOT_FOUND` si es ajena). Usa siempre `identity.subjectId`.

### tracking-event.handler.ts
- `TrackingEventHandler(store).handle(event)` → `false` si el evento ya se procesó:
  - `AnalysisCompleted` → notificación `ANALYSIS_COMPLETED` solo al `subjectId` (dominio puede ser nulo).
  - `ReportValidated` → notificación `DOMAIN_REPORT_VALIDATED` a cada seguidor del dominio.
