# ScamRadar Tracking

Microservicio desarrollado con NestJS y TypeScript, con PostgreSQL independiente.

Gestiona suscripciones a dominios y notificaciones internas. Se comunica mediante RabbitMQ y evita generar avisos duplicados al procesar eventos repetidos.

Estado: desarrollo inicial.

## Qué incluye hoy

- Contratos AMQP versionados (v1) en [`contracts/`](contracts/README.md), alineados con
  `scamradar-bff/docs/integration.md`: eventos `AnalysisCompleted` y `ReportValidated`, y
  petición/respuesta `FollowDomain`, `UnfollowDomain`, `ListFollowedDomains`, `ListNotifications`
  y `MarkNotificationRead`, con identidad `IdentityContextV1`, vencimiento e idempotencia.
- Servidor de petición/respuesta y consumidor de eventos sobre RabbitMQ, sin depender del formato
  interno de `@nestjs/microservices`.
- Entorno local con Docker Compose (RabbitMQ + tracking).

Pendiente (tareas siguientes): persistencia con Prisma y PostgreSQL (SR-T011) y reconexión
automática al broker (SR-T024). Mientras tanto los datos, la deduplicación de eventos y la
idempotencia de peticiones se guardan en memoria.

## Estructura

| Carpeta | Contenido |
| --- | --- |
| `contracts/` | Esquemas JSON, topología y ejemplos de mensajes. |
| `src/` | Código del servicio (ver `src/README.md`). |
| `test/` | Pruebas unitarias e integración con RabbitMQ real (ver `test/README.md`). |

## Requisitos

- Node.js 22 o superior.
- Docker y Docker Compose.

## Uso local

```bash
cp .env.example .env          # cambiar la contraseña antes de usarlo
npm install
docker compose up -d rabbitmq # broker local en 127.0.0.1:5672, consola en http://localhost:15672
npm run start:dev             # o: docker compose up --build
```

## Pruebas

```bash
npm test                  # unitarias
npm run test:cov          # unitarias con cobertura (mínimo 60 %)
npm run test:integration  # contra RabbitMQ real; requiere RABBITMQ_URL (se lee del entorno)
```

En PowerShell, para las pruebas de integración:

```powershell
$env:RABBITMQ_URL = "amqp://scamradar:<clave>@localhost:5672"; npm run test:integration
```

## Variables de entorno

| Variable | Descripción | Por defecto |
| --- | --- | --- |
| `RABBITMQ_URL` | URL del broker con credenciales. | (obligatoria) |
| `RABBITMQ_USER` / `RABBITMQ_PASSWORD` | Credenciales del broker local de Compose. | (obligatorias en Compose) |
| `RPC_TIMEOUT_MS` | Timeout de petición/respuesta. | `5000` |
| `AMQP_PREFETCH` | Mensajes procesados a la vez por cola. | `10` |

## Licencia

MIT. Ver `LICENSE`.
