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
No apuntes estas pruebas a datos compartidos. La migración `20261126000000_request_fingerprint`
agrega una huella nullable a `processed_requests`; las garantías de concurrencia e idempotencia
de SR-T011 deben verificarse con PostgreSQL, no inferirse del store en memoria.

El intercambio RPC incluye envío de JSON directo con `amqplib`, comprobación de las dos
correlaciones, concurrencia y timeout. Las pruebas de eventos verifican confirmación,
deduplicación, mensajes inválidos y reintentos limitados con cola de errores.
Esto comprueba tracking y el broker; no demuestra que otros productores o consumidores
implementen el contrato ni que exista un despliegue integrado.

## Alcance de la verificación

El 26 de noviembre de 2026, tipos y compilación pasaron junto con 100 pruebas unitarias
y 26 pruebas de integración con PostgreSQL y RabbitMQ reales. La cobertura de líneas fue 74,95 %;
incluye el arranque propio y solo excluye el cliente Prisma generado. La prueba
de sistema Reports → RabbitMQ → Tracking requiere servicios adicionales y está descrita en
`test/system/README.md`; no queda cubierta por la ejecución aislada de `compose.test.yaml`. Tampoco
se valida aquí el adaptador AMQP del BFF ni un despliegue externo.

La integración comprueba reenvíos concurrentes, conflicto de contenido sin sobrescribir la
respuesta original, compatibilidad del caché histórico sin huella y rollback de la suscripción
si falla el guardado de la respuesta. También verifica que una colisión de identificador de aviso
no registre un evento sin sus efectos, y permite reintentarlo después de resolver el fallo.


## Revisión de calidad del 30/11/2026

Se repitió `compose.test.yaml` en un proyecto Docker descartable con credenciales
aleatorias externas y bases vacías. Tipos y compilación aprobaron; pasaron **107
pruebas unitarias** y **27 de integración** con RabbitMQ y PostgreSQL reales.
Se ejecutó además `npm run test:cov` de nuevo en un contenedor para medir el árbol
actual: líneas **76,10 %**, sentencias **74,58 %**, ramas **76,14 %** y funciones
**68,21 %**, todas sobre el umbral del 60 %. La imagen de producción se construyó.

Los casos cubren eventos repetidos y concurrentes, respuesta RPC correlacionada,
permisos sobre avisos, marca de lectura idempotente, rollback de transacciones,
reintentos limitados y cola de errores. Los conflictos SQL intencionados pertenecen
a las pruebas de concurrencia y no se contaron como fallos del servicio.
Las dos migraciones Prisma se aplicaron desde la imagen de pruebas. No se modificó
la lógica de negocio ni se sustituyeron PostgreSQL/RabbitMQ por dobles.

La revisión base fue `0f2226a43c0d4435c13542e6a09bf8ec34b019a2`, cuyo pipeline
independiente estaba aprobado. Estas mediciones corresponden a la ejecución local
del mismo código; las pruebas del proveedor de modelo pertenecen a investigator.
