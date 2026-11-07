import { randomUUID } from 'node:crypto';
import type { EventEnvelope, RpcOperation, RpcRequest } from '../../src/messaging/messages';

/** Construye una petición RPC válida con valores por defecto modificables. */
export function buildRequest(operation: RpcOperation, payload: object, overrides: Partial<RpcRequest> = {}): RpcRequest {
  return {
    requestId: randomUUID(),
    operation,
    schemaVersion: 1,
    sentAt: new Date().toISOString(),
    correlationId: 'trace-1',
    actor: { userId: 'user_01', role: 'user' },
    payload: payload as Record<string, unknown>,
    ...overrides,
  };
}

/** Construye un evento ReportValidated válido para el dominio indicado. */
export function buildReportValidated(domain = 'ofertas-ejemplo.cl'): EventEnvelope {
  const now = new Date().toISOString();
  return {
    eventId: randomUUID(),
    eventType: 'ReportValidated',
    schemaVersion: 1,
    occurredAt: now,
    correlationId: 'trace-ev',
    payload: { reportId: 'report_01', normalizedDomain: domain, validatedAt: now },
  };
}

/** Construye un evento AnalysisCompleted válido. */
export function buildAnalysisCompleted(ownerUserId = 'user_01'): EventEnvelope {
  return {
    eventId: randomUUID(),
    eventType: 'AnalysisCompleted',
    schemaVersion: 1,
    occurredAt: new Date().toISOString(),
    correlationId: 'trace-an',
    payload: { caseId: 'case_01', analysisId: 'analysis_01', ownerUserId, normalizedDomain: null },
  };
}
