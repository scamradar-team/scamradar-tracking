import type { ContractValidator } from './contract-validator';
import {
  MUTATING_OPERATIONS,
  RPC_OPERATIONS,
  RpcFailure,
  SCHEMA_VERSION,
  type RpcErrorCode,
  type RpcOperation,
  type RpcRequest,
  type RpcResponse,
} from './messages';

/** Ejecuta la lógica de negocio de una petición ya validada y devuelve `data`. */
export type RpcHandler = (request: RpcRequest) => Promise<object>;

/** Registro mínimo usado para no filtrar detalles internos en la respuesta. */
export interface ProcessorLogger {
  warn(message: string): void;
  error(message: string): void;
}

/** Almacén de respuestas ya entregadas, para deduplicar mutaciones por sujeto y requestId. */
export interface ResponseDeduplicator {
  findProcessedResponse(subjectId: string, requestId: string): Promise<RpcResponse | null>;
  saveProcessedResponse(subjectId: string, requestId: string, response: RpcResponse): Promise<void>;
}

export interface ProcessorDeps {
  validator: ContractValidator;
  handler: RpcHandler;
  logger: ProcessorLogger;
  dedup: ResponseDeduplicator;
  now?: () => number;
}

interface RequestIds {
  requestId: string;
  correlationId: string;
}

function readIds(raw: unknown, fallback: string): RequestIds {
  const obj = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === 'string' && value.length > 0 && value.length <= 128 ? value : fallback);
  return { requestId: text(obj.requestId), correlationId: text(obj.correlationId) };
}

function failure(ids: RequestIds, code: RpcErrorCode, retryable = false): RpcResponse {
  return { schemaVersion: SCHEMA_VERSION, ...ids, data: null, error: { code, retryable } };
}

/**
 * Convierte el cuerpo de una petición AMQP en la respuesta a enviar.
 * Nunca lanza excepciones. Devuelve null si la petición venció (`deadlineAt`): no se ejecuta
 * ni se responde, porque el BFF ya la dio por terminada.
 * @param amqpCorrelationId propiedad correlation_id del mensaje (debe igualar requestId).
 */
export async function processRpcRequest(body: Buffer, amqpCorrelationId: string, deps: ProcessorDeps): Promise<RpcResponse | null> {
  const { validator, logger } = deps;
  const now = deps.now ?? Date.now;
  let raw: unknown;
  try {
    raw = JSON.parse(body.toString('utf8'));
  } catch {
    return failure(readIds(null, amqpCorrelationId), 'BAD_USER_INPUT');
  }
  const ids = readIds(raw, amqpCorrelationId);

  const envelope = validator.validateRpcRequest(raw);
  if (!envelope.valid) {
    logger.warn(`Petición rechazada (${ids.requestId}): ${envelope.errors.join('; ')}`);
    return failure(ids, 'BAD_USER_INPUT');
  }
  const request = raw as RpcRequest;
  if (request.requestId !== amqpCorrelationId || request.identity.correlationId !== request.correlationId) {
    logger.warn(`Identificadores inconsistentes en la petición ${ids.requestId}.`);
    return failure(ids, 'BAD_USER_INPUT');
  }
  if (Date.parse(request.deadlineAt) <= now()) {
    logger.warn(`Petición ${ids.requestId} vencida; no se ejecuta.`);
    return null;
  }
  if (request.schemaVersion !== SCHEMA_VERSION) return failure(ids, 'UNSUPPORTED_VERSION');
  if (!(RPC_OPERATIONS as readonly string[]).includes(request.operation)) return failure(ids, 'UNSUPPORTED_OPERATION');

  const payload = validator.validateOperationPayload(request.operation, 'request', request.payload);
  if (!payload.valid) {
    logger.warn(`Payload rechazado (${ids.requestId}): ${payload.errors.join('; ')}`);
    return failure(ids, 'BAD_USER_INPUT');
  }
  return execute(request, ids, deps);
}

async function execute(request: RpcRequest, ids: RequestIds, deps: ProcessorDeps): Promise<RpcResponse> {
  const mutating = MUTATING_OPERATIONS.has(request.operation as RpcOperation);
  const subjectId = request.identity.subjectId;
  try {
    if (mutating) {
      const previous = await deps.dedup.findProcessedResponse(subjectId, request.requestId);
      if (previous) return previous;
    }
    const data = (await deps.handler(request)) as Record<string, unknown>;
    const response: RpcResponse = { schemaVersion: SCHEMA_VERSION, ...ids, data, error: null };
    if (mutating) await deps.dedup.saveProcessedResponse(subjectId, request.requestId, response);
    return response;
  } catch (err) {
    if (err instanceof RpcFailure) {
      const response = failure(ids, err.code, err.retryable);
      if (mutating && !err.retryable) await deps.dedup.saveProcessedResponse(subjectId, request.requestId, response).catch(() => undefined);
      return response;
    }
    deps.logger.error(`Error inesperado en ${request.operation} (${ids.requestId}): ${(err as Error).message}`);
    return failure(ids, 'INTERNAL_ERROR', true);
  }
}
