import { randomUUID } from 'node:crypto';
import type { EventEnvelope, RpcOperation, RpcRequest } from '../../src/messaging/messages';

export const SUBJECT = 'account-demo-1';

/** Construye una petición RPC válida con valores por defecto modificables. */
export function buildRequest(operation: RpcOperation, payload: object, overrides: Partial<RpcRequest> = {}): RpcRequest {
  const correlationId = randomUUID();
  return {
    schemaVersion: 1,
    requestId: randomUUID(),
    operation,
    correlationId,
    deadlineAt: new Date(Date.now() + 60_000).toISOString(),
    identity: { subjectId: SUBJECT, role: 'USER', correlationId, authVersion: 1 },
    payload: payload as Record<string, unknown>,
    ...overrides,
  };
}

/** Construye un evento ReportValidated válido para el dominio indicado. */
export function buildReportValidated(domain = 'tienda.example.test'): EventEnvelope {
  return {
    eventId: randomUUID(),
    eventType: 'ReportValidated',
    schemaVersion: 1,
    occurredAt: new Date().toISOString(),
    correlationId: randomUUID(),
    payload: { reportId: 'report-demo-1', domain },
  };
}

/** Construye un evento AnalysisCompleted válido. */
export function buildAnalysisCompleted(subjectId = SUBJECT, domain: string | null = null): EventEnvelope {
  return {
    eventId: randomUUID(),
    eventType: 'AnalysisCompleted',
    schemaVersion: 1,
    occurredAt: new Date().toISOString(),
    correlationId: randomUUID(),
    payload: { analysisId: 'analysis-demo-1', caseId: 'case-demo-1', subjectId, domain },
  };
}
