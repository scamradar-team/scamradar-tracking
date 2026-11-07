import { randomUUID } from 'node:crypto';
import type { Channel, ConsumeMessage } from 'amqplib';
import { SCHEMA_VERSION, type Actor, type RpcOperation, type RpcRequest, type RpcResponse } from './messages';
import { Exchanges, RoutingKeys } from './topology';

const DIRECT_REPLY_TO = 'amq.rabbitmq.reply-to';

/** La respuesta no llegó dentro del plazo configurado. */
export class RpcTimeoutError extends Error {
  constructor(readonly requestId: string, timeoutMs: number) {
    super(`Sin respuesta de tracking para ${requestId} en ${timeoutMs} ms.`);
    this.name = 'RpcTimeoutError';
  }
}

interface Pending {
  resolve: (response: RpcResponse) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * Cliente de referencia para el contrato petición/respuesta de tracking.
 * Lo usan las pruebas y sirve de guía para el BFF. Empareja respuestas por correlation_id
 * mediante direct reply-to y descarta respuestas que no espera.
 */
export class RpcClient {
  private readonly pending = new Map<string, Pending>();

  constructor(
    private readonly channel: Channel,
    private readonly timeoutMs: number,
  ) {}

  /** Debe llamarse una vez antes de enviar peticiones. */
  async start(): Promise<void> {
    await this.channel.consume(DIRECT_REPLY_TO, (msg) => msg && this.onReply(msg), { noAck: true });
  }

  /**
   * Envía una petición y espera su respuesta.
   * @throws RpcTimeoutError si no hay respuesta dentro de `timeoutMs`.
   */
  request(operation: RpcOperation, actor: Actor, payload: object, correlationId: string = randomUUID()): Promise<RpcResponse> {
    const message: RpcRequest = {
      requestId: randomUUID(),
      operation,
      schemaVersion: SCHEMA_VERSION,
      sentAt: new Date().toISOString(),
      correlationId,
      actor,
      payload: payload as Record<string, unknown>,
    };
    return this.send(message);
  }

  /** Envía un sobre ya construido. Útil para probar mensajes inválidos. */
  send(message: RpcRequest): Promise<RpcResponse> {
    return new Promise<RpcResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(message.requestId);
        reject(new RpcTimeoutError(message.requestId, this.timeoutMs));
      }, this.timeoutMs);
      this.pending.set(message.requestId, { resolve, reject, timer });
      this.channel.publish(Exchanges.rpc, RoutingKeys.trackingRequest, Buffer.from(JSON.stringify(message)), {
        correlationId: message.requestId,
        replyTo: DIRECT_REPLY_TO,
        expiration: String(this.timeoutMs),
        contentType: 'application/json',
      });
    });
  }

  /** Rechaza las peticiones pendientes y limpia sus temporizadores. */
  close(): void {
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error(`Cliente cerrado antes de recibir la respuesta de ${id}.`));
    }
    this.pending.clear();
  }

  /** Cantidad de peticiones a la espera de respuesta. */
  get pendingCount(): number {
    return this.pending.size;
  }

  private onReply(msg: ConsumeMessage): void {
    const id = msg.properties.correlationId ? String(msg.properties.correlationId) : '';
    const entry = this.pending.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.pending.delete(id);
    try {
      entry.resolve(JSON.parse(msg.content.toString('utf8')) as RpcResponse);
    } catch {
      entry.reject(new Error(`Respuesta no válida para ${id}.`));
    }
  }
}
