# Verificación aislada en Docker

Desde la raíz de tracking, crea un archivo privado fuera del repositorio con estas variables:
`RABBITMQ_USER`, `RABBITMQ_PASSWORD` y `TEST_DATABASE_PASSWORD`. Usa claves distintas,
aleatorias y alfanuméricas para que puedan formar parte de las URL de conexión.
Restringe sus permisos y asigna su ruta absoluta a `TEST_ENV_FILE`.

```bash
docker compose --env-file "$TEST_ENV_FILE" -p tracking-verification \
  -f compose.test.yaml up --build --abort-on-container-exit --exit-code-from tests
docker compose --env-file "$TEST_ENV_FILE" -p tracking-verification \
  -f compose.test.yaml down --volumes
```

Para comprobar también la configuración compartida del broker, sustituye en ambos comandos
`-f compose.test.yaml` por:

```bash
--project-directory "$PWD" -f ../scamradar-bff/deploy/compose.broker.yaml -f compose.test.yaml
```

`Dockerfile.test` instala desde el lockfile, genera Prisma, comprueba los tipos, compila y
ejecuta las pruebas unitarias con cobertura. Al iniciar el contenedor aplica las migraciones
y ejecuta las pruebas de integración contra RabbitMQ y PostgreSQL reales.
`Dockerfile.test.dockerignore` excluye credenciales y artefactos locales del contexto de construcción.
`compose.test.yaml` espera los servicios saludables y proporciona una red interna sin puertos
publicados. PostgreSQL es efímero; el volumen de RabbitMQ se elimina con `down --volumes`.

Las pruebas vacían tablas y colas: utiliza exclusivamente este entorno aislado.
No apuntes estas pruebas a datos compartidos. Las pruebas actuales de persistencia se ejecutan
como regresión del servicio existente; el contrato AMQP no requiere cambios de esquema de datos.

El intercambio RPC incluye envío de JSON directo con `amqplib`, comprobación de las dos
correlaciones, concurrencia y timeout. Las pruebas de eventos verifican confirmación,
deduplicación, mensajes inválidos y reintentos limitados con cola de errores.
Esto comprueba tracking y el broker; no demuestra que otros productores o consumidores
implementen el contrato ni que exista un despliegue integrado.

## Resultado verificado

El 25 de noviembre de 2026 se ejecutó la variante con el broker compartido:
tipos y compilación correctos, 97 pruebas unitarias y 19 de integración aprobadas.
La cobertura unitaria de líneas fue 78,11 %, superior al mínimo del 60 %.
La integración incluye siete pruebas RPC, tres de eventos y nueve de almacenamiento.
