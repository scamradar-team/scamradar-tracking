import { createHash } from 'node:crypto';
import { MUTATING_OPERATIONS, RpcFailure, SCHEMA_VERSION, type RpcRequest, type RpcResponse } from './messages';
import type { ProcessorDeps } from './rpc-request.processor';

type RequestIds = Pick<RpcRequest, 'requestId' | 'correlationId'>;

function failure(ids: RequestIds, error: RpcFailure): RpcResponse {
  return { schemaVersion: SCHEMA_VERSION, ...ids, data: null, error: { code: error.code, retryable: error.retryable } };
}

/** Vincula una mutación a operación y campos ordenados; las entradas mutables v1 contienen strings. */
function fingerprint(request: RpcRequest): string {
  const fields = Object.keys(request.payload).sort().map((key) => [key, request.payload[key]]);
  return createHash('sha256').update(JSON.stringify([request.operation, fields])).digest('hex');
}

/** Ejecuta el efecto y guarda su respuesta dentro de la transacción configurada. */
export async function executeRpcRequest(request: RpcRequest, ids: RequestIds, deps: ProcessorDeps): Promise<RpcResponse | null> {
  try {
    if (MUTATING_OPERATIONS.has(request.operation) && deps.transact)
      return await deps.transact(request, (scoped) => execute(request, ids, scoped));
    return await execute(request, ids, deps);
  } catch (error) {
    if (error instanceof RpcFailure) return failure(ids, error);
    deps.logger.error(`Error inesperado en ${request.operation} (${ids.requestId}).`);
    return failure(ids, new RpcFailure('INTERNAL_ERROR', 'No se pudo completar la operación.', true));
  }
}

async function execute(request: RpcRequest, ids: RequestIds, deps: ProcessorDeps): Promise<RpcResponse | null> {
  if (Date.parse(request.deadlineAt) <= (deps.now ?? Date.now)()) return null;
  const mutating = MUTATING_OPERATIONS.has(request.operation);
  const subject = request.identity.subjectId;
  const hash = fingerprint(request);
  if (mutating) {
    const previous = await deps.dedup.findProcessedResponse(subject, request.requestId, hash);
    if (previous) return { ...previous, ...ids };
  }
  let response: RpcResponse;
  try {
    const data = await deps.handler(request) as Record<string, unknown>;
    response = { schemaVersion: SCHEMA_VERSION, ...ids, data, error: null };
  } catch (error) {
    if (!(error instanceof RpcFailure)) throw error;
    response = failure(ids, error);
    if (error.retryable) return response;
  }
  if (mutating) await deps.dedup.saveProcessedResponse(subject, request.requestId, response, hash);
  return response;
}
