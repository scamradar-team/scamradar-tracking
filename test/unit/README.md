# Pruebas unitarias

Esta carpeta verifica validación de contratos, configuración, normalización, lógica del servicio
y componentes de mensajería mediante dobles explícitos de canal y almacenamiento.
El inventario general y los comandos están en [test](../README.md).

`rpc-client.spec.ts` comprueba `RpcClient`: publicación del sobre, correlación de respuestas,
timeout, cierre, JSON inválido y rechazo de una petición simultánea con el mismo `requestId`.
Las respuestas deben coincidir con la cabecera AMQP y con la traza original y usar versión 1.
Los auxiliares `setup(timeoutMs)` y `sentBody(channel, index)` crean el cliente de prueba
y recuperan el mensaje publicado. Dependen de `FakeChannel` y de los constructores de mensajes
en `test/support`; no prueban una conexión real.

`rpc-request.processor.spec.ts` verifica validación, vencimiento, deduplicación y mapeo de errores
con dobles. Comprueba payload/operación incompatibles sin sobrescribir el resultado y repetición
con una nueva correlación, mediante `src/messaging/rpc-execution.ts`. Las pruebas unitarias no demuestran transacciones,
advisory locks ni coordinación entre procesos PostgreSQL.
Un cursor con fecha/UUID de almacenamiento inválidos debe producir `BAD_USER_INPUT`. Un ID opaco de
notificación no UUID debe devolver `NOT_FOUND` antes de consultar SQL.

`event-consumer.spec.ts` mantiene pendiente la persistencia y comprueba que no haya `ack` hasta
resolverla; también verifica rechazo, reintentos y límites de espera con un canal doble.

`tracking-rpc.handlers.spec.ts` verifica `GetNotification`: devuelve todos los campos públicos para
el propietario y `NOT_FOUND` para una notificación ajena o inexistente. No expone el `subjectId`.

`connection-supervisor.spec.ts` comprueba la reconexión con una conexión simulada y temporizadores
falsos: reactivación tras un cierre inesperado, espera creciente ante fallos, reintento si `onReady`
falla, propagación del primer fallo, cierre sin reintento tras `stop()` y cierres antiguos ignorados.
La reconexión con un RabbitMQ real se comprueba con `scamradar-bff/deploy/checks/broker-recovery.sh`.
