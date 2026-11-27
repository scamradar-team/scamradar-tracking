/**
 * Tipos TypeScript equivalentes a los esquemas de contracts/v1.
 * Los esquemas JSON son la fuente de verdad; estos tipos solo dan seguridad en compilación.
 * Alineados con la propuesta de scamradar-bff/docs/integration.md.
 */

export const SCHEMA_VERSION = 1;

export type EventType = 'AnalysisCompleted' | 'ReportValidated';

export const RPC_OPERATIONS = [
  'FollowDomain',
  'UnfollowDomain',
  'ListFollowedDomains',
  'ListNotifications',
  'GetNotification',
  'MarkNotificationRead',
] as const;
export type RpcOperation = (typeof RPC_OPERATIONS)[number];

/** Operaciones que modifican datos: se deduplican por requestId y sujeto. */
export const MUTATING_OPERATIONS: ReadonlySet<RpcOperation> = new Set(['FollowDomain', 'UnfollowDomain', 'MarkNotificationRead']);

export interface EventEnvelope<TPayload = Record<string, unknown>> {
  eventId: string;
  eventType: EventType;
  schemaVersion: number;
  occurredAt: string;
  correlationId: string;
  payload: TPayload;
}

export interface AnalysisCompletedPayload {
  analysisId: string;
  caseId: string;
  subjectId: string;
  domain: string | null;
}

export interface ReportValidatedPayload {
  reportId: string;
  domain: string;
}

/** IdentityContextV1 definido en scamradar-bff/docs/authorization.md. */
export interface IdentityContext {
  subjectId: string;
  role: 'USER' | 'ADMIN';
  correlationId: string;
  authVersion: 1;
}

export interface RpcRequest<TPayload = Record<string, unknown>> {
  schemaVersion: number;
  requestId: string;
  operation: RpcOperation;
  correlationId: string;
  deadlineAt: string;
  identity: IdentityContext;
  payload: TPayload;
}

export type RpcErrorCode =
  | 'BAD_USER_INPUT'
  | 'NOT_FOUND'
  | 'FORBIDDEN'
  | 'CONFLICT'
  | 'UNSUPPORTED_OPERATION'
  | 'UNSUPPORTED_VERSION'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export interface RpcErrorBody {
  code: RpcErrorCode;
  retryable: boolean;
}

export interface RpcResponse<TData = Record<string, unknown>> {
  schemaVersion: number;
  requestId: string;
  correlationId: string;
  data: TData | null;
  error: RpcErrorBody | null;
}

export interface PageInput {
  first?: number;
  after?: string;
}

export interface PageInfo {
  endCursor: string | null;
  hasNextPage: boolean;
}

export interface Connection<T> {
  nodes: T[];
  pageInfo: PageInfo;
}

export interface FollowedDomainView {
  id: string;
  domain: string;
  createdAt: string;
}

export interface NotificationView {
  id: string;
  type: 'ANALYSIS_COMPLETED' | 'DOMAIN_REPORT_VALIDATED';
  domain: string | null;
  caseId: string | null;
  message: string;
  createdAt: string;
  readAt: string | null;
}

/** Error de negocio que el servidor RPC traduce a `error: { code, retryable }`. */
export class RpcFailure extends Error {
  constructor(
    readonly code: RpcErrorCode,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
    this.name = 'RpcFailure';
  }
}
