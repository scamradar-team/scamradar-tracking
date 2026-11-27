# Integración de tracking

Pruebas contra RabbitMQ y PostgreSQL reales. Preparación y comandos:
[Docker](../docker.md) e [inventario general](../README.md).

- `rpc.int-spec.ts`: petición/respuesta, concurrencia, reenvío idempotente, errores de entrada,
  vencimiento y timeout sin consumidor. Incluye publicación JSON directa mediante `amqplib`
  a una cola de respuesta exclusiva; comprueba `requestId`, `correlationId`, versión y dominio.
  No utiliza transporte privado de NestJS.
- `events.int-spec.ts`: eventos confirmados, duplicados, notificaciones y cola de errores.
- `prisma-store.int-spec.ts`: contrato de almacenamiento, persistencia y concurrencia en PostgreSQL.
  Comprueba `GetNotification` a través del handler sobre PostgreSQL: campos completos, aislamiento
  por propietario, resultados no encontrados y conservación de `readAt`; además cubre rollback ante
  colisión de ID de aviso y rechazo de cursores inválidos.
- `idempotency.int-spec.ts`: reenvío concurrente de una mutación, seguimiento simultáneo del mismo
  dominio con claves diferentes, conflicto de contenido, respuesta histórica sin huella y rollback
  del efecto si falla el guardado de la respuesta. Usa el mismo procesador transaccional del servicio.
- `broker.ts`: `startBroker(timeoutMs)` prepara la topología y los componentes; `stopBroker(env)`
  cierra recursos; `waitFor(check, timeoutMs)` espera una condición con límite.
- `database.ts`: `openTestDatabase()` abre Prisma y vacía tablas; requiere una base desechable.
- `load-env.ts`: carga variables locales sin reemplazar las ya definidas en el entorno.

Los constructores de mensajes proceden de `test/support`; no sustituyen al broker ni a la base.
