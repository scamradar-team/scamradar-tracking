# Integración de tracking

Pruebas contra RabbitMQ y PostgreSQL reales. Preparación y comandos:
[Docker](../docker.md) e [inventario general](../README.md).

- `rpc.int-spec.ts`: petición/respuesta, concurrencia, idempotencia, errores de entrada,
  vencimiento y timeout sin consumidor. Incluye publicación JSON directa mediante `amqplib`
  a una cola de respuesta exclusiva; comprueba `requestId`, `correlationId`, versión y dominio.
  No utiliza transporte privado de NestJS.
- `events.int-spec.ts`: eventos confirmados, duplicados, notificaciones y cola de errores.
- `prisma-store.int-spec.ts`: contrato de almacenamiento y concurrencia en PostgreSQL.
- `broker.ts`: `startBroker(timeoutMs)` prepara la topología y los componentes; `stopBroker(env)`
  cierra recursos; `waitFor(check, timeoutMs)` espera una condición con límite.
- `database.ts`: `openTestDatabase()` abre Prisma y vacía tablas; requiere una base desechable.
- `load-env.ts`: carga variables locales sin reemplazar las ya definidas en el entorno.

Los constructores de mensajes proceden de `test/support`; no sustituyen al broker ni a la base.
