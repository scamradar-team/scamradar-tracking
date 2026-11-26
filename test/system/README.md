# Pruebas de sistema

Esta carpeta prueba el recorrido real de ReportValidated: crea y valida un reporte por gRPC, observa el evento publicado por RabbitMQ y consulta las notificaciones mediante el RPC AMQP de tracking. helpers.py construye mensajes según contracts/v1, gestiona identidades, prepara conexiones y espera respuestas con límites de tiempo. conftest.py registra sus fixtures para pytest.

El entorno debe proporcionar REPORTS_INTERNAL_TOKEN, REPORTS_GRPC_TARGET, RABBITMQ_URL y TRACKING_DATABASE_URL. El runner necesita los stubs Python generados bajo /tmp/generated, además de grpcio, pika, psycopg y pytest. No almacene ni imprima credenciales.

Antes de validar, la prueba enlaza una cola observadora para capturar el cuerpo original del evento. Luego reenvía ese cuerpo exacto al exchange, comprueba la deduplicación y verifica en PostgreSQL los propietarios de las notificaciones y la marca de lectura. Ejecute pytest -q test/system dentro del runner preparado para esta suite.

## Reproducción con Docker

Se requiere reports con el contrato y productor de SR-T010; la revisión comprobada es
`64fe40b2d64597e68b6432b841053bd32bcd311f`. Preparar una copia vacía desde esa revisión
sin modificar su checkout, por ejemplo:

```bash
REPORTS_COPY=$(mktemp -d)
git -C ../scamradar-reports archive 64fe40b | tar -x -C "$REPORTS_COPY"
```

Crear fuera del repositorio un archivo de entorno con permisos `0600`, asignar su ruta absoluta
a `TEST_ENV_FILE` y configurar:

| Variable | Valor requerido |
| --- | --- |
| `REPORTS_BUILD_CONTEXT` | Ruta absoluta de la copia de reports. |
| `TRACKING_BUILD_CONTEXT` | Ruta absoluta del checkout de tracking que se quiere verificar. |
| `RABBITMQ_USER`, `RABBITMQ_PASSWORD` | Usuario temporal y clave aleatoria alfanumérica del broker. |
| `TRACKING_POSTGRES_PASSWORD` | Clave exclusiva de PostgreSQL tracking; usuario/base predeterminados `tracking`. |
| `TRACKING_DATABASE_URL` | URL con esas credenciales y host `postgres-tracking:5432`. |
| `REPORTS_DATABASE_PASSWORD` | Otra clave para la base de reports, independiente de tracking. |
| `REPORTS_INTERNAL_TOKEN` | Token temporal de al menos 24 caracteres para gRPC privado. |

Desde la raíz de tracking:

```bash
docker compose --project-directory "$PWD" --env-file "$TEST_ENV_FILE" -p tracking-system-verification \
  -f ../scamradar-bff/deploy/compose.broker.yaml \
  -f ../scamradar-bff/deploy/compose.tracking.yaml \
  -f compose.reports-test.yaml up --build --abort-on-container-exit --exit-code-from system-tests
docker compose --project-directory "$PWD" --env-file "$TEST_ENV_FILE" -p tracking-system-verification \
  -f ../scamradar-bff/deploy/compose.broker.yaml \
  -f ../scamradar-bff/deploy/compose.tracking.yaml \
  -f compose.reports-test.yaml down --volumes
```

El comando usa el broker y el aporte persistente de tracking compartidos en BFF/deploy.
`compose.reports-test.yaml` añade únicamente el productor y su base independiente para verificar.
Ningún servicio publica puertos. `down --volumes` retira exclusivamente el entorno de ese proyecto
y destruye sus datos de prueba. No usar estas pruebas ni sus credenciales con datos compartidos.

`Dockerfile` construye el ejecutor Python, instala `requirements.txt` y copia los protos desde el
contexto adicional `reports`. `run.sh` genera los clientes protobuf temporales y ejecuta pytest.
`helpers.py` espera a que tracking declare su cola, envía RPC con plazos y valida correlaciones;
`test_reports_to_tracking.py` ejecuta el recorrido y `verify_storage` comprueba sus efectos en SQL.

## Resultado comprobado

El 26 de noviembre de 2026 pasó el recorrido con las imágenes de producción de reports y tracking,
RabbitMQ 4.1 y dos PostgreSQL independientes. Se generó un aviso por seguidor, ninguno para el
usuario que seguía otro dominio, y el reenvío del evento real mantuvo un solo registro procesado
y un solo aviso por usuario. La lectura se mantuvo estable al repetirla y un sujeto ajeno recibió
`NOT_FOUND` al intentar marcar el aviso de otro usuario.
