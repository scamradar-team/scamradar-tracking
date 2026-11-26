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
