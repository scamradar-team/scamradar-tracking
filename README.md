# ScamRadar Tracking

Microservicio desarrollado con NestJS y TypeScript, con PostgreSQL independiente (Prisma).

Gestiona suscripciones a dominios y notificaciones internas. Se comunica mediante RabbitMQ y evita generar avisos duplicados al procesar eventos repetidos.

Estado: desarrollo; la verificación SR-T011 está en curso.

## Qué incluye hoy

- Contratos AMQP versionados (v1) en [`contracts/`](contracts/README.md), alineados con
  `scamradar-bff/docs/integration.md`: eventos `AnalysisCompleted` y `ReportValidated`, y
  petición/respuesta `FollowDomain`, `UnfollowDomain`, `ListFollowedDomains`, `ListNotifications`
  y `MarkNotificationRead`, con identidad `IdentityContextV1`, vencimiento e idempotencia.
- Servidor de petición/respuesta y consumidor de eventos sobre RabbitMQ, sin depender del formato
  interno de `@nestjs/microservices`.
- Entorno local con Docker Compose (RabbitMQ + tracking).

- Persistencia en PostgreSQL propio con Prisma ([`prisma/`](prisma/README.md)): suscripciones,
  notificaciones, eventos procesados e idempotencia de mutaciones por 24 h. Para filas nuevas, una
  huella SHA-256 detecta reutilización del `requestId` con operación/payload distintos y responde
  `CONFLICT`; la mutación y respuesta se guardan en transacción PostgreSQL serializada por sujeto/ID.

Verificación de SR-T011: 100 pruebas unitarias, 26 de integración y el recorrido con reports real
aprobados en Docker. Cobertura de líneas: 74,95 %. Resultados y reproducción en [test/docker.md](test/docker.md).
Si RabbitMQ se reinicia, tracking reconecta solo (espera creciente de 1 a 30 s) y reactiva sus
consumidores; los eventos confirmados se reentregan sin duplicar avisos (SR-T024).

## Estructura

| Carpeta | Contenido |
| --- | --- |
| `contracts/` | Esquemas JSON, topología y ejemplos de mensajes. |
| `prisma/` | Esquema y migraciones de PostgreSQL. |
| `src/` | Código del servicio (ver `src/README.md`). |
| `test/` | Pruebas unitarias, integración con RabbitMQ/PostgreSQL y flujo de sistema (ver `test/README.md`). |

## Requisitos

- Node.js 22 o superior.
- Docker y Docker Compose.

## Uso local

```bash
cp .env.example .env                    # cambiar las contraseñas antes de usarlo
npm install
docker compose up -d rabbitmq postgres  # broker en 127.0.0.1:5672 (consola :15672), base en 127.0.0.1:5433
npm run migrate:deploy                  # crea las tablas
npm run start:dev                       # o todo en contenedores: docker compose up --build
```

## Pruebas

Para ejecutar compilación, cobertura e integración sin instalar Node.js localmente, consulta
[la verificación aislada en Docker](test/docker.md).

```bash
npm test                  # unitarias
npm run test:cov          # unitarias con cobertura (mínimo 60 %)
npm run test:integration  # contra RabbitMQ y PostgreSQL reales; requiere RABBITMQ_URL y DATABASE_URL
npm run test:cov:all      # cobertura de unitarias + integración
```

En PowerShell, para las pruebas de integración:

```powershell
$env:RABBITMQ_URL = "amqp://scamradar:<clave>@localhost:5672"
$env:DATABASE_URL = "postgresql://tracking:<clave-db>@localhost:5433/tracking"
npm run test:integration
```

## Variables de entorno

| Variable | Descripción | Por defecto |
| --- | --- | --- |
| `RABBITMQ_URL` | URL del broker con credenciales. | (obligatoria) |
| `RABBITMQ_USER` / `RABBITMQ_PASSWORD` | Credenciales del broker local de Compose. | (obligatorias en Compose) |
| `DATABASE_URL` | URL de la base PostgreSQL propia. | (obligatoria) |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | Credenciales de la base local de Compose. | `POSTGRES_DB=tracking` |
| `RPC_TIMEOUT_MS` | Timeout de petición/respuesta. | `5000` |
| `AMQP_PREFETCH` | Mensajes procesados a la vez por cola. | `10` |

## Licencia

MIT. Ver `LICENSE`.
