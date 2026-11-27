import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import Ajv2020, { type ValidateFunction } from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import type { EventType, RpcOperation } from './messages';

/** Carpeta de esquemas v1. Funciona tanto desde src/ como desde dist/. */
export const CONTRACTS_DIR = resolve(__dirname, '..', '..', 'contracts', 'v1');

const URN = 'urn:scamradar:contracts:v1';

const EVENT_PAYLOADS: Record<EventType, string> = {
  AnalysisCompleted: `${URN}:events:analysis-completed`,
  ReportValidated: `${URN}:events:report-validated`,
};

const RPC_SCHEMAS: Record<RpcOperation, string> = {
  FollowDomain: `${URN}:rpc:follow-domain`,
  UnfollowDomain: `${URN}:rpc:unfollow-domain`,
  ListFollowedDomains: `${URN}:rpc:list-followed-domains`,
  ListNotifications: `${URN}:rpc:list-notifications`,
  GetNotification: `${URN}:rpc:get-notification`,
  MarkNotificationRead: `${URN}:rpc:mark-notification-read`,
};

/** Resultado de validar un mensaje contra su esquema. */
export type ValidationResult = { valid: true } | { valid: false; errors: string[] };

/**
 * Valida mensajes AMQP contra los esquemas JSON de contracts/v1.
 * Compila los esquemas una vez al crearse; es seguro reutilizar la instancia.
 */
export class ContractValidator {
  private readonly ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false, useDefaults: true });

  constructor(contractsDir: string = CONTRACTS_DIR) {
    addFormats(this.ajv);
    for (const folder of ['common', 'events', 'rpc']) {
      const dir = join(contractsDir, folder);
      for (const file of readdirSync(dir).filter((name) => name.endsWith('.schema.json'))) {
        this.ajv.addSchema(JSON.parse(readFileSync(join(dir, file), 'utf8')));
      }
    }
  }

  validateEventEnvelope(message: unknown): ValidationResult {
    return this.run(`${URN}:common:event-envelope`, message);
  }

  validateEventPayload(eventType: EventType, payload: unknown): ValidationResult {
    return this.run(EVENT_PAYLOADS[eventType] ?? `${URN}:events:${String(eventType)}`, payload);
  }

  validateRpcRequest(message: unknown): ValidationResult {
    return this.run(`${URN}:common:rpc-request`, message);
  }

  validateRpcResponse(message: unknown): ValidationResult {
    return this.run(`${URN}:common:rpc-response`, message);
  }

  /** Valida y completa valores por defecto del payload de una operación. */
  validateOperationPayload(operation: RpcOperation, kind: 'request' | 'response', payload: unknown): ValidationResult {
    const schema = RPC_SCHEMAS[operation] ?? `${URN}:rpc:${String(operation)}`;
    return this.run(`${schema}#/$defs/${kind}`, payload);
  }

  private run(schemaRef: string, data: unknown): ValidationResult {
    let validate: ValidateFunction | undefined;
    try {
      validate = this.ajv.getSchema(schemaRef);
    } catch {
      validate = undefined;
    }
    if (!validate) throw new Error(`Esquema no registrado: ${schemaRef}`);
    if (validate(data)) return { valid: true };
    const errors = (validate.errors ?? []).map((err) => `${err.instancePath || '/'} ${err.message ?? 'inválido'}`);
    return { valid: false, errors };
  }
}
