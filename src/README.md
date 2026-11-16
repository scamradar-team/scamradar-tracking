# src

Código fuente de scamradar-tracking (NestJS + TypeScript). El servicio **no expone HTTP**:
arranca como contexto de aplicación y se comunica solo por RabbitMQ según `contracts/`.

| Archivo / carpeta | Responsabilidad |
| --- | --- |
| `main.ts` | `bootstrap()`: crea el contexto Nest y activa el apagado ordenado (SIGTERM/SIGINT). |
| `app.module.ts` | `AppModule`: registra la configuración AMQP, el almacenamiento (`TRACKING_STORE`) y `MessagingService`. |
| `config/` | Lectura y validación de variables de entorno. |
| `messaging/` | Topología, validación de contratos, servidor RPC, consumidor de eventos y cliente de referencia. |
| `generated/` | Cliente Prisma generado por `npm run prisma:generate` (no se versiona ni se edita). |
| `tracking/` | Lógica de negocio: normalización de dominios, operaciones RPC, eventos → notificaciones y almacenamiento. |

`AppModule` crea el cliente Prisma desde `DATABASE_URL` y registra `PrismaTrackingStore` como
`TRACKING_STORE`, más `MaintenanceService` para limpiar datos de idempotencia vencidos.

Flujo: `MessagingService` abre la conexión → declara la topología → inicia `RpcServer`
(cola `tracking.rpc`) y `EventConsumer` (cola `tracking.events`) → ambos delegan en `tracking/`.
