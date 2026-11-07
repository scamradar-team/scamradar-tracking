import type { ContractValidator } from './contract-validator';
import { RpcFailure, SCHEMA_VERSION, type RpcErrorCode, type RpcRequest, type RpcResponse } from './messages';

/** Ejecuta la lógica de negocio de una petición ya validada y devuelve `data`. */
export type RpcHandler = (request: RpcRequest) => Promise<object>;

/** Registro mínimo usado para no filtrar detalles internos en la respuesta. */
export interface ProcessorLogger {
  warn(message: string): void;
  error(message: string): void;
}

interface RequestIds {
  requestId: string;
  correlationId: string;
}

function readIdentifiers(raw: unknown, fallbackRequestId: string): RequestIds {
  const obj = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const asText = (value: unknown, fallback: string) =>
    typeof value === 'string' && value.length > 0 && value.length <= 128 ? value : fallback;
  return {
    requestId: asText(obj.requestId, fallbackRequestId),
    correlationId: asText(obj.correlationId, fallbackRequestId),
  };
}

function failure(ids: RequestIds, code: RpcErrorCode, message: string): RpcResponse {
  return { ...ids, schemaVersion: SCHEMA_VERSION, status: 'error', error: { code, message } };
}

/**
 * Convierte el cuerpo de una petición AMQP en la respuesta a enviar.
 * Nunca lanza excepciones: todo error termina en una respuesta con status "error".
 * @param body contenido crudo del mensaje.
 * @param amqpCorrelationId propiedad correlation_id del mensaje (debe igualar requestId).
 */
export async function processRpcRequest(
  body: Buffer,
  amqpCorrelationId: string,
  validator: ContractValidator,
  handler: RpcHandler,
  logger: ProcessorLogger,
): Promise<RpcResponse> {
  let raw: unknown;
  try {
    raw = JSON.parse(body.toString('utf8'));
  } catch {
    return failure(readIdentifiers(null, amqpCorrelationId), 'VALIDATION_ERROR', 'El mensaje no es JSON válido.');
  }
  const ids = readIdentifiers(raw, amqpCorrelationId);

  const envelope = validator.validateRpcRequest(raw);
  if (!envelope.valid) {
    logger.warn(`Petición rechazada (${ids.requestId}): ${envelope.errors.join('; ')}`);
    return failure(ids, 'VALIDATION_ERROR', 'La petición no cumple el contrato.');
  }
  const request = raw as RpcRequest;
  if (request.requestId !== amqpCorrelationId) {
    return failure(ids, 'VALIDATION_ERROR', 'requestId no coincide con correlation_id.');
  }
  if (request.schemaVersion !== SCHEMA_VERSION) {
    return failure(ids, 'UNSUPPORTED_VERSION', `Versión de esquema no soportada: ${request.schemaVersion}.`);
  }
  const payload = validator.validateOperationPayload(request.operation, 'request', request.payload);
  if (!payload.valid) {
    logger.warn(`Payload rechazado (${ids.requestId}): ${payload.errors.join('; ')}`);
    return failure(ids, 'VALIDATION_ERROR', 'Los datos de la operación no son válidos.');
  }

  try {
    const data = await handler(request);
    return { ...ids, schemaVersion: SCHEMA_VERSION, status: 'ok', data: data as Record<string, unknown> };
  } catch (err) {
    if (err instanceof RpcFailure) return failure(ids, err.code, err.message);
    logger.error(`Error inesperado en ${request.operation} (${ids.requestId}): ${(err as Error).message}`);
    return failure(ids, 'INTERNAL_ERROR', 'No se pudo completar la operación.');
  }
}
