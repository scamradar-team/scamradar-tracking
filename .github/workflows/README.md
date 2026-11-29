# Automatización de tracking

`ci.yml` se ejecuta en cada push y pull request hacia `main`. El job tiene permisos
solo de lectura y un plazo de veinte minutos. No usa secretos del repositorio.

Pasos:

1. **Credenciales temporales**: genera usuario/clave de RabbitMQ y clave de PostgreSQL
   en un archivo fuera del checkout, con permisos 0600 y sin imprimirlas.
2. **Pruebas**: levanta `compose.test.yaml` (RabbitMQ, PostgreSQL y el contenedor `tests`).
   `Dockerfile.test` ejecuta `typecheck`, `build` y `test:cov` (pruebas unitarias con
   umbral global del 60 % definido en `jest.config.js`); luego el contenedor aplica las
   migraciones de Prisma y corre `test:integration` contra los servicios reales.
   El código de salida de `tests` se propaga al job: un fallo detiene el pipeline.
3. **Imagen de producción**: construye `Dockerfile` para comprobar que la imagen final compila.
4. **Limpieza**: retira contenedores, volúmenes y el archivo de credenciales aunque haya errores.

El pipeline no publica imágenes ni despliega; el despliegue integrado se coordina en
`scamradar-bff/deploy`.

Ejecución local equivalente:

```bash
RABBITMQ_USER=verification RABBITMQ_PASSWORD=<clave> TEST_DATABASE_PASSWORD=<clave> \
  docker compose -f compose.test.yaml up --build --abort-on-container-exit --exit-code-from tests
docker compose -f compose.test.yaml down --volumes
```
