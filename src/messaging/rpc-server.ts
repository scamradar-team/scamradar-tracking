import type { Channel, ConsumeMessage } from 'amqplib';
import type { ContractValidator } from './contract-validator';
import { processRpcRequest, type ProcessorLogger, type RpcHandler } from './rpc-request.processor';
import { Queues } from './topology';

/**
 * Servidor de petición/respuesta: consume `tracking.rpc` y responde en la cola `reply_to`
 * con el mismo `correlation_id`. Usa amqplib directamente, sin el sobre de @nestjs/microservices,
 * para que cualquier cliente que respete contracts/v1 pueda usarlo.
 */
export class RpcServer {
  private consumerTag?: string;

  constructor(
    private readonly channel: Channel,
    private readonly validator: ContractValidator,
    private readonly handler: RpcHandler,
    private readonly logger: ProcessorLogger,
  ) {}

  /** Comienza a consumir peticiones. */
  async start(prefetch: number): Promise<void> {
    await this.channel.prefetch(prefetch);
    const { consumerTag } = await this.channel.consume(Queues.rpc, (msg) => {
      if (msg) void this.onMessage(msg);
    });
    this.consumerTag = consumerTag;
  }

  /** Deja de consumir; las peticiones pendientes quedan en la cola. */
  async stop(): Promise<void> {
    if (this.consumerTag) await this.channel.cancel(this.consumerTag);
    this.consumerTag = undefined;
  }

  private async onMessage(msg: ConsumeMessage): Promise<void> {
    const { replyTo, correlationId } = msg.properties;
    if (!replyTo || !correlationId) {
      this.logger.warn('Petición sin reply_to o correlation_id; enviada a la cola de errores.');
      this.channel.nack(msg, false, false);
      return;
    }
    try {
      const response = await processRpcRequest(msg.content, String(correlationId), this.validator, this.handler, this.logger);
      this.channel.sendToQueue(replyTo, Buffer.from(JSON.stringify(response)), {
        correlationId: String(correlationId),
        contentType: 'application/json',
      });
      this.channel.ack(msg);
    } catch (err) {
      this.logger.error(`No se pudo responder la petición ${String(correlationId)}: ${(err as Error).message}`);
      this.channel.nack(msg, false, false);
    }
  }
}
