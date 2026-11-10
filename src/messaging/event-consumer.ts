import type { Channel, ConsumeMessage } from 'amqplib';
import type { ContractValidator } from './contract-validator';
import type { EventEnvelope } from './messages';
import type { ProcessorLogger } from './rpc-request.processor';
import { Queues } from './topology';

/** Procesa un evento ya validado. Debe terminar solo después de persistir su efecto. */
export type EventHandler = (event: EventEnvelope) => Promise<unknown>;

/** Decisión sobre un mensaje recibido. */
export type EventDecision = { action: 'ack' } | { action: 'reject'; reason: string } | { action: 'retry'; reason: string };

/**
 * Decide qué hacer con un evento: confirmar, rechazar (cola de errores) o reintentar.
 * Separada del canal para poder probarla sin broker.
 */
export async function decideEvent(body: Buffer, validator: ContractValidator, handler: EventHandler): Promise<EventDecision> {
  let raw: unknown;
  try {
    raw = JSON.parse(body.toString('utf8'));
  } catch {
    return { action: 'reject', reason: 'JSON inválido' };
  }
  const envelope = validator.validateEventEnvelope(raw);
  if (!envelope.valid) return { action: 'reject', reason: envelope.errors.join('; ') };

  const event = raw as EventEnvelope;
  if (event.schemaVersion !== 1) return { action: 'reject', reason: `versión ${event.schemaVersion} no soportada` };
  const payload = validator.validateEventPayload(event.eventType, event.payload);
  if (!payload.valid) return { action: 'reject', reason: payload.errors.join('; ') };

  try {
    await handler(event);
    return { action: 'ack' };
  } catch (err) {
    return { action: 'retry', reason: (err as Error).message };
  }
}

/**
 * Espera antes de reencolar un evento fallido (backoff exponencial con tope).
 * @param deliveryCount entregas previas informadas por RabbitMQ (cabecera x-delivery-count).
 */
export function retryDelayMs(deliveryCount: number): number {
  return Math.min(250 * 2 ** deliveryCount, 2000);
}

/**
 * Consumidor de `tracking.events`. Confirma tras procesar, envía mensajes inválidos a la cola de
 * errores y reencola errores transitorios con backoff; la cola quorum limita a 3 los reintentos
 * (x-delivery-limit). El manejador deduplica por eventId.
 */
export class EventConsumer {
  private consumerTag?: string;

  constructor(
    private readonly channel: Channel,
    private readonly validator: ContractValidator,
    private readonly handler: EventHandler,
    private readonly logger: ProcessorLogger,
    private readonly delay: (deliveryCount: number) => number = retryDelayMs,
  ) {}

  async start(prefetch: number): Promise<void> {
    await this.channel.prefetch(prefetch);
    const { consumerTag } = await this.channel.consume(Queues.events, (msg) => {
      if (msg) void this.onMessage(msg);
    });
    this.consumerTag = consumerTag;
  }

  async stop(): Promise<void> {
    if (this.consumerTag) await this.channel.cancel(this.consumerTag);
    this.consumerTag = undefined;
  }

  private async onMessage(msg: ConsumeMessage): Promise<void> {
    const decision = await decideEvent(msg.content, this.validator, this.handler);
    const id = msg.properties.messageId ?? '(sin message_id)';
    if (decision.action === 'ack') {
      this.channel.ack(msg);
    } else if (decision.action === 'reject') {
      this.logger.warn(`Evento ${id} rechazado: ${decision.reason}`);
      this.channel.nack(msg, false, false);
    } else {
      const deliveries = Number(msg.properties.headers?.['x-delivery-count'] ?? 0);
      this.logger.warn(`Evento ${id} se reintentará (entregas previas: ${deliveries}): ${decision.reason}`);
      await new Promise((resolve) => setTimeout(resolve, this.delay(deliveries)));
      this.channel.nack(msg, false, true);
    }
  }
}
