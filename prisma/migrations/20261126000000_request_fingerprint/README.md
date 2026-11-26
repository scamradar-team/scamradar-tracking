# Migración `20261126000000_request_fingerprint`

Esta migración añade `fingerprint VARCHAR(64) NULL` a `processed_requests`. El valor hexadecimal de
SHA-256 (64 caracteres) vincula la respuesta cacheada con la operación y los campos del payload.

La columna permite `NULL` para las filas existentes; la migración no puede reconstruir con certeza
el request original a partir de la respuesta guardada. Por compatibilidad, una fila histórica con
huella nula devuelve la respuesta previa para cualquier reenvío de ese sujeto/`requestId` mientras no
expire. No se valida retrospectivamente su contenido ni se reemplaza la fila. La limpieza normal
elimina la fila al superar la retención de 24 horas.

En filas nuevas, una repetición equivalente devuelve el mismo outcome con el `correlationId` actual.
Si el mismo sujeto/ID usa otra operación o payload, se responde `CONFLICT` y se conserva la respuesta
original. La transacción de mutación guarda efecto, respuesta, fingerprint y expiración juntas; el
advisory lock serializa procesos concurrentes. La migración cambia solo el esquema de tracking,
sin alterar el contrato AMQP.

`migration.sql` es el SQL aplicado por Prisma Migrate; [README de Prisma](../../README.md) documenta la tabla completa,
la retención y su integración con la aplicación.
