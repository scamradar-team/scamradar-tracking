import { randomUUID } from 'node:crypto';
import type { Channel, ConsumeMessage } from 'amqplib';
import { SCHEMA_VERSION, type IdentityContext, type RpcOperation, type RpcRequest, type RpcResponse } from './messages';
import { Exchanges, RoutingKeys } from './topology';
import { ContractValidator } from './contract-validator';

/** La respuesta no llegó dentro del plazo configurado. */
export class RpcTimeoutError extends Error {
  constructor(readonly requestId: string, timeoutMs: number) {
    super(`Sin respuesta de tracking para ${requestId} en ${timeoutMs} ms.`);
    this.name = 'RpcTimeoutError';
  }
}

/** Sujeto autenticado que realiza la petición (el BFF lo toma del JWT verificado). */
export interface Caller {
  subjectId: string;
  role: IdentityContext['role'];
}

interface Pending {
  correlationId: string;
  resolve: (response: RpcResponse) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * Cliente de referencia del contrato petición/respuesta de tracking.
 * Lo usan las pruebas y sirve de guía para el BFF: cola de respuesta privada y exclusiva,
 * `message_id = correlation_id = requestId`, `deadlineAt` igual al timeout y sin reintentos automáticos.
 * Las respuestas con un correlation_id desconocido o tardías se descartan.
 */
export class RpcClient {
  private readonly pending = new Map<string, Pending>();
  private replyQueue = '';
  private readonly validator = new ContractValidator();

  constructor(
    private readonly channel: Channel,
    private readonly timeoutMs: number,
  ) {}

  /** Crea la cola privada de respuestas. Debe llamarse una vez antes de enviar. */
  async start(): Promise<void> {
    const { queue } = await this.channel.assertQueue('', { exclusive: true, autoDelete: true, durable: false });
    this.replyQueue = queue;
    await this.channel.consume(queue, (msg) => msg && this.onReply(msg), { noAck: true });
  }

  /** Construye y envía una petición; espera su respuesta. @throws RpcTimeoutError */
  request(operation: RpcOperation, caller: Caller, payload: object, correlationId: string = randomUUID()): Promise<RpcResponse> {
    return this.send({
      schemaVersion: SCHEMA_VERSION,
      requestId: randomUUID(),
      operation,
      correlationId,
      deadlineAt: new Date(Date.now() + this.timeoutMs).toISOString(),
      identity: { ...caller, correlationId, authVersion: 1 },
      payload: payload as Record<string, unknown>,
    });
  }

  /** Envía un sobre ya construido. Útil para reintentar el mismo requestId o probar mensajes inválidos. */
  send(message: RpcRequest): Promise<RpcResponse> {
    if (!this.replyQueue) return Promise.reject(new Error('Llama a start() antes de enviar peticiones.'));
    if (this.pending.has(message.requestId)) return Promise.reject(new Error('Ya hay una petición en curso con ese requestId.'));
    return new Promise<RpcResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(message.requestId);
        reject(new RpcTimeoutError(message.requestId, this.timeoutMs));
      }, this.timeoutMs);
      this.pending.set(message.requestId, { resolve, reject, timer, correlationId: message.correlationId });
      this.channel.publish(Exchanges.rpc, RoutingKeys.trackingRequest, Buffer.from(JSON.stringify(message)), {
        messageId: message.requestId,
        correlationId: message.requestId,
        replyTo: this.replyQueue,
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
      const response = JSON.parse(msg.content.toString('utf8')) as RpcResponse;
      if (!this.validator.validateRpcResponse(response).valid || response.schemaVersion !== SCHEMA_VERSION ||
        response.requestId !== id || response.correlationId !== entry.correlationId) {
        throw new Error('Sobre o correlación incompatible.');
      }
      entry.resolve(response);
    } catch {
      entry.reject(new Error(`Respuesta no válida para ${id}.`));
    }
  }
}
