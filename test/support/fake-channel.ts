import type { Channel, ConsumeMessage } from 'amqplib';

/** Mensaje publicado en el canal simulado. */
export interface Published {
  exchange: string;
  routingKey: string;
  content: Buffer;
  options: Record<string, unknown>;
}

/**
 * Canal AMQP simulado para pruebas unitarias. Registra publicaciones, ack y nack,
 * y permite entregar mensajes al consumidor registrado. No reemplaza las pruebas con broker real.
 */
export class FakeChannel {
  published: Published[] = [];
  acked: ConsumeMessage[] = [];
  nacked: { msg: ConsumeMessage; requeue: boolean }[] = [];
  cancelled: string[] = [];
  private onMessage?: (msg: ConsumeMessage | null) => void;

  async prefetch(): Promise<void> {}

  async assertQueue(queue: string) {
    return { queue: queue || 'amq.gen-respuestas', messageCount: 0, consumerCount: 0 };
  }

  async consume(_queue: string, onMessage: (msg: ConsumeMessage | null) => void) {
    this.onMessage = onMessage;
    return { consumerTag: 'tag-1' };
  }

  async cancel(tag: string) {
    this.cancelled.push(tag);
    return { consumerTag: tag };
  }

  publish(exchange: string, routingKey: string, content: Buffer, options: Record<string, unknown> = {}): boolean {
    this.published.push({ exchange, routingKey, content, options });
    return true;
  }

  sendToQueue(queue: string, content: Buffer, options: Record<string, unknown> = {}): boolean {
    return this.publish('', queue, content, options);
  }

  ack(msg: ConsumeMessage): void {
    this.acked.push(msg);
  }

  nack(msg: ConsumeMessage, _allUpTo?: boolean, requeue = true): void {
    this.nacked.push({ msg, requeue });
  }

  /** Entrega un mensaje al consumidor y espera a que termine de procesarse. */
  async deliver(content: Buffer | object, properties: Record<string, unknown> = {}): Promise<void> {
    const body = Buffer.isBuffer(content) ? content : Buffer.from(JSON.stringify(content));
    this.onMessage?.({ content: body, properties, fields: {} } as unknown as ConsumeMessage);
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setTimeout(resolve, 5));
  }

  asChannel(): Channel {
    return this as unknown as Channel;
  }
}

/** Registro silencioso que guarda los mensajes para inspeccionarlos. */
export class MemoryLogger {
  warnings: string[] = [];
  errors: string[] = [];
  warn(message: string): void {
    this.warnings.push(message);
  }
  error(message: string): void {
    this.errors.push(message);
  }
}
