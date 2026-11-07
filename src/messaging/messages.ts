/**
 * Tipos TypeScript equivalentes a los esquemas de contracts/v1.
 * Los esquemas JSON son la fuente de verdad; estos tipos solo dan seguridad en compilación.
 */

export const SCHEMA_VERSION = 1;

export type EventType = 'AnalysisCompleted' | 'ReportValidated';
export type RpcOperation = 'FollowDomain' | 'ListNotifications' | 'MarkNotificationRead';
export type ActorRole = 'user' | 'admin';

export interface EventEnvelope<TPayload = Record<string, unknown>> {
  eventId: string;
  eventType: EventType;
  schemaVersion: number;
  occurredAt: string;
  correlationId: string;
  payload: TPayload;
}

export interface AnalysisCompletedPayload {
  caseId: string;
  analysisId: string;
  ownerUserId: string;
  normalizedDomain: string | null;
}

export interface ReportValidatedPayload {
  reportId: string;
  normalizedDomain: string;
  validatedAt: string;
}

export interface Actor {
  userId: string;
  role: ActorRole;
}

export interface RpcRequest<TPayload = Record<string, unknown>> {
  requestId: string;
  operation: RpcOperation;
  schemaVersion: number;
  sentAt: string;
  correlationId: string;
  actor: Actor;
  payload: TPayload;
}

export type RpcErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNSUPPORTED_OPERATION'
  | 'UNSUPPORTED_VERSION'
  | 'NOT_FOUND'
  | 'FORBIDDEN'
  | 'INTERNAL_ERROR';

export interface RpcErrorBody {
  code: RpcErrorCode;
  message: string;
}

export type RpcResponse<TData = Record<string, unknown>> =
  | { requestId: string; correlationId: string; schemaVersion: number; status: 'ok'; data: TData }
  | { requestId: string; correlationId: string; schemaVersion: number; status: 'error'; error: RpcErrorBody };

export interface FollowDomainRequest {
  domain: string;
}

export interface FollowDomainResponse {
  subscriptionId: string;
  normalizedDomain: string;
  createdAt: string;
  alreadyFollowing: boolean;
}

export interface ListNotificationsRequest {
  limit?: number;
  cursor?: string;
  unreadOnly?: boolean;
}

export interface NotificationView {
  notificationId: string;
  type: 'ANALYSIS_COMPLETED' | 'DOMAIN_REPORT_VALIDATED';
  message: string;
  normalizedDomain?: string;
  caseId?: string;
  createdAt: string;
  readAt: string | null;
}

export interface ListNotificationsResponse {
  items: NotificationView[];
  nextCursor: string | null;
}

export interface MarkNotificationReadRequest {
  notificationId: string;
}

export interface MarkNotificationReadResponse {
  notificationId: string;
  readAt: string;
}

/** Error de negocio que el servidor RPC traduce a una respuesta con status "error". */
export class RpcFailure extends Error {
  constructor(
    readonly code: RpcErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'RpcFailure';
  }
}
