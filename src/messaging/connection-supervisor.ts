import type { ChannelModel } from 'amqplib';

/** Registro mínimo que necesita el supervisor (compatible con el Logger de NestJS). */
export interface SupervisorLogger {
  log(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

/** Esperas entre intentos de reconexión, en milisegundos; el último valor se repite. */
export const RECONNECT_DELAYS_MS = [1000, 2000, 5000, 10000, 30000] as const;

/**
 * Mantiene una conexión AMQP viva. Si el broker cierra la conexión de forma inesperada
 * (reinicio, caída de red), reconecta con espera creciente y vuelve a ejecutar `onReady`,
 * que debe declarar la topología y crear canales y consumidores nuevos.
 * Los mensajes sin confirmar vuelven a la cola y se reentregan; la deduplicación por
 * `eventId`/`requestId` evita efectos duplicados.
 */
export class ConnectionSupervisor {
  private current?: ChannelModel;
  private timer?: NodeJS.Timeout;
  private attempt = 0;
  private stopped = false;

  constructor(
    private readonly connect: () => Promise<ChannelModel>,
    private readonly onReady: (connection: ChannelModel) => Promise<void>,
    private readonly logger: SupervisorLogger,
    private readonly delays: readonly number[] = RECONNECT_DELAYS_MS,
  ) {}

  /**
   * Primera conexión. Si falla, propaga el error para que el arranque termine y el orquestador
   * (Docker o Kubernetes) reinicie el proceso, igual que antes.
   */
  async start(): Promise<void> {
    await this.open();
  }

  /** Detiene la supervisión y cierra la conexión actual sin reintentar. */
  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    const connection = this.current;
    this.current = undefined;
    await connection?.close().catch(() => undefined);
  }

  /** Intentos fallidos consecutivos desde la última conexión exitosa. */
  get failedAttempts(): number {
    return this.attempt;
  }

  private async open(): Promise<void> {
    const connection = await this.connect();
    connection.on('error', (err: Error) => this.logger.error(`Conexión AMQP con error: ${err.message}`));
    connection.once('close', () => this.onClose(connection));
    this.current = connection;
    try {
      await this.onReady(connection);
    } catch (err) {
      this.current = undefined;
      await connection.close().catch(() => undefined);
      throw err;
    }
    this.attempt = 0;
  }

  private onClose(connection: ChannelModel): void {
    if (this.stopped || connection !== this.current) return;
    this.current = undefined;
    this.logger.warn('El broker cerró la conexión; se intentará reconectar.');
    this.schedule();
  }

  private schedule(): void {
    if (this.stopped) return;
    const delay = this.delays[Math.min(this.attempt, this.delays.length - 1)];
    this.attempt += 1;
    this.timer = setTimeout(() => void this.retry(), delay);
  }

  private async retry(): Promise<void> {
    if (this.stopped) return;
    try {
      await this.open();
      this.logger.log('Reconectado al broker; consumidores reactivados.');
    } catch (err) {
      this.logger.error(`Reconexión fallida (intento ${this.attempt}): ${(err as Error).message}`);
      this.schedule();
    }
  }
}
