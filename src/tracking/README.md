# src/tracking

Lógica de negocio de seguimiento de dominios y notificaciones. No conoce RabbitMQ: recibe
peticiones y eventos ya validados desde `src/messaging`.

## Archivos

### domain-normalizer.ts
- `normalizeDomain(input)`: convierte un dominio o URL al formato normalizado del contrato
  (minúsculas, sin esquema/puerto/ruta/`www.`, punycode). Retorna `null` si no es un dominio válido
  o es una IP. No resuelve DNS ni visita el sitio.

### tracking.store.ts
- `TrackingStore`: puerto de persistencia (`followDomain`, `listNotifications`,
  `markNotificationRead`, `findSubscribers`, `addNotification`).
- `Subscription`, `StoredNotification`, `NotificationPage`; token `TRACKING_STORE`.

### in-memory-tracking.store.ts
- `InMemoryTrackingStore`: implementación **temporal** en memoria. Se reemplaza por Prisma +
  PostgreSQL en SR-T011. Los datos se pierden al reiniciar.

### tracking-rpc.handlers.ts
- `TrackingRpcHandlers(store).handle(request)`: ejecuta `FollowDomain` (idempotente),
  `ListNotifications` (solo del actor, recientes primero, paginado) y `MarkNotificationRead`
  (`NOT_FOUND` si no existe o es de otro usuario). Usa siempre `actor.userId`.

### tracking-event.handler.ts
- `TrackingEventHandler(store).handle(event)`:
  - `AnalysisCompleted` → notificación `ANALYSIS_COMPLETED` al dueño del caso.
  - `ReportValidated` → notificación `DOMAIN_REPORT_VALIDATED` a cada seguidor del dominio.
  - Sin deduplicación persistente por `eventId` todavía (SR-T011).
