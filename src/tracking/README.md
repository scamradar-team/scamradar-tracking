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
- `decodeCursor` comprueba formato y fecha; `PrismaTrackingStore.afterCursor` valida además UUID de
  fila y fecha antes de consultar. Posiciones no válidas devuelven `BAD_USER_INPUT` en lugar de un
  error de PostgreSQL.
- `compareDesc` (orden por fecha e id descendentes) y `sliceAfter(sorted, first, after)`.

### tracking.store.ts
- `TrackingStore`: puerto de persistencia. Suscripciones (`followDomain`, `unfollowDomain`,
  `listFollowedDomains`), notificaciones (`listNotifications`, `markNotificationRead`),
  `findSubscribers`, `applyEvent(eventId, notifications)` (atómico, deduplica por `eventId`) y
  `findProcessedResponse`/`saveProcessedResponse` (idempotencia de mutaciones). Las listas se paginan en origen.
  `inTransaction(subjectId, requestId, run)` opcional ejecuta una mutación usando el store transaccional y devuelve el resultado de `run`.
  `getNotification(subjectId, id)` devuelve la fila completa propia o `null` cuando no existe o pertenece a otro sujeto.
- `Subscription`, `StoredNotification`; token `TRACKING_STORE` (en `AppModule` apunta a `PrismaTrackingStore`).

### prisma-tracking.store.ts
- `PrismaTrackingStore(db, now?)`: implementación con PostgreSQL usada por el servicio.
  - `inTransaction(subjectId, requestId, run)`: ejecuta `run` en transacción Prisma y serializa solicitudes del mismo sujeto e ID mediante advisory lock.
  - Pagina en la base (`take: first + 1`, filtro por cursor) con orden por fecha e id descendentes.
  - `followDomain` resuelve carreras con la restricción única (sujeto, dominio).
  - `markNotificationRead` actualiza solo si `read_at` es nulo: conserva el primer valor.
  - `getNotification(subjectId, id)`: valida UUID antes de SQL y busca por ambos campos `id` y `subjectId`; retorna modelo interno completo o `null`.
  - `applyEvent` inserta el evento y sus notificaciones en una transacción; un `eventId` repetido devuelve `false`.
  - `findProcessedResponse(subjectId, requestId, fingerprint?)`: recupera respuesta vigente o `null`; una huella distinta para una fila con huella lanza `RpcFailure(CONFLICT)`. Una fila histórica `NULL` devuelve el resultado anterior hasta expirar, sin comparar contenido.
  - `saveProcessedResponse(subjectId, requestId, response, fingerprint?)`: persiste respuesta, huella y expiración; se invoca dentro de la transacción PostgreSQL de la mutación.
  - `purgeExpiredResponses()`: elimina respuestas vencidas.

### prisma-request-transaction.ts
- `runStoreTransaction(db, subjectId, requestId, run)`: con `PrismaClient` abre transacción,
  toma `pg_advisory_xact_lock` sobre la clave serializada sujeto/ID y ejecuta `run(transaction)`;
  devuelve el resultado de `run`. Con `TransactionClient` reutiliza la transacción actual. Configura
  `maxWait=5000` y `timeout=10000` ms.

### prisma.service.ts
- `createPrismaClient(databaseUrl)`: cliente Prisma con el adaptador `@prisma/adapter-pg`.
- `PrismaLifecycle`: desconecta el cliente al apagar la aplicación.

### maintenance.service.ts
- `MaintenanceService`: cada hora (`PURGE_INTERVAL_MS`) ejecuta `purge()`, que limpia respuestas
  vencidas; registra errores sin detener el servicio.

### in-memory-tracking.store.ts
- `InMemoryTrackingStore(now?)`: doble en memoria que conserva respuestas, expiración y huella y
  devuelve `CONFLICT` ante reuso incompatible de filas con huella. No ofrece transacciones PostgreSQL,
  advisory locks ni serialización entre procesos; no demuestra las garantías persistentes de SR-T011.
  `getNotification(subjectId, id)` aplica el mismo filtro de pertenencia y devuelve una copia para evitar mutaciones externas.

### tracking-rpc.handlers.ts
- `TrackingRpcHandlers(store).handle(request)`: ejecuta `FollowDomain` (idempotente),
  `UnfollowDomain` (`removed`), `ListFollowedDomains` y `ListNotifications` (paginadas con cursor) y
  `GetNotification` (notificación completa propia o `NOT_FOUND`) y `MarkNotificationRead` (conserva
  el primer `readAt`; `NOT_FOUND` si es ajena). Usa siempre `identity.subjectId`; la lectura nueva no
  expone el campo interno `subjectId`.
  El ID de notificación es opaco: un valor no UUID devuelve `NOT_FOUND` antes de consultar SQL.

### notification-mapping.ts
- `isUuid(value)`: comprueba formato UUID antes de usar IDs en filtros PostgreSQL uuid.
- `toStoredNotification(row)`: convierte una fila Prisma a la representación interna completa con
  fechas ISO; la usan las consultas paginadas, `GetNotification` y `MarkNotificationRead`.

### tracking-event.handler.ts
- `TrackingEventHandler(store).handle(event)` → `false` si el evento ya se procesó:
  - `AnalysisCompleted` → notificación `ANALYSIS_COMPLETED` solo al `subjectId` (dominio puede ser nulo).
  - `ReportValidated` → notificación `DOMAIN_REPORT_VALIDATED` a cada seguidor del dominio.
