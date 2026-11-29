import { connect, type ChannelModel } from 'amqplib';

/**
 * Abre una conexión AMQP. La URL incluye credenciales, por lo que nunca se registra.
 * La reconexión automática la gestiona `ConnectionSupervisor` (connection-supervisor.ts).
 * @param url URL amqp:// o amqps:// del broker.
 * @param connectionName nombre visible en la consola de RabbitMQ.
 */
export async function openConnection(url: string, connectionName: string): Promise<ChannelModel> {
  return connect(url, { clientProperties: { connection_name: connectionName } });
}

/** Oculta usuario y contraseña de una URL AMQP para mostrarla en registros. */
export function redactUrl(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.username = parsed.username ? '***' : '';
    parsed.password = parsed.password ? '***' : '';
    return parsed.toString();
  } catch {
    return 'amqp://(url inválida)';
  }
}
