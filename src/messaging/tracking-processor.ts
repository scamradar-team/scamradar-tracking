import { TrackingRpcHandlers } from '../tracking/tracking-rpc.handlers';
import type { TrackingStore } from '../tracking/tracking.store';
import type { ContractValidator } from './contract-validator';
import type { ProcessorDeps, ProcessorLogger } from './rpc-request.processor';

/** Compone handlers y almacén transaccionales sin modificar el contrato AMQP. */
export function createTrackingProcessor(store: TrackingStore, validator: ContractValidator, logger: ProcessorLogger,
  transactional = true): ProcessorDeps {
  const handlers = new TrackingRpcHandlers(store);
  const dependencies: ProcessorDeps = { validator, logger, handler: (request) => handlers.handle(request), dedup: store };
  if (transactional && store.inTransaction)
    dependencies.transact = (request, run) => store.inTransaction!(request.identity.subjectId, request.requestId,
      (scoped) => run(createTrackingProcessor(scoped, validator, logger, false)));
  return dependencies;
}
