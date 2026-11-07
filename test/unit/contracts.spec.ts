import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTRACTS_DIR, ContractValidator } from '../../src/messaging/contract-validator';
import type { RpcOperation } from '../../src/messaging/messages';

const validator = new ContractValidator();
const examplesDir = join(CONTRACTS_DIR, 'examples');
const load = (file: string) => JSON.parse(readFileSync(join(examplesDir, file), 'utf8'));

describe('Contratos v1', () => {
  it.each(readdirSync(examplesDir).filter((f) => f.endsWith('.event.json')))('el ejemplo %s es un evento válido', (file) => {
    const event = load(file);
    expect(validator.validateEventEnvelope(event)).toEqual({ valid: true });
    expect(validator.validateEventPayload(event.eventType, event.payload)).toEqual({ valid: true });
  });

  it.each(readdirSync(examplesDir).filter((f) => f.endsWith('.request.json')))('el ejemplo %s es una petición válida', (file) => {
    const request = load(file);
    expect(validator.validateRpcRequest(request)).toEqual({ valid: true });
    expect(validator.validateOperationPayload(request.operation as RpcOperation, 'request', request.payload)).toEqual({ valid: true });
  });

  it.each([
    ['follow-domain.response.json', 'FollowDomain'],
    ['list-notifications.response.json', 'ListNotifications'],
  ])('el ejemplo %s es una respuesta válida', (file, operation) => {
    const response = load(file);
    expect(validator.validateRpcResponse(response)).toEqual({ valid: true });
    expect(validator.validateOperationPayload(operation as RpcOperation, 'response', response.data)).toEqual({ valid: true });
  });

  it('acepta la respuesta de error de ejemplo', () => {
    expect(validator.validateRpcResponse(load('error.response.json'))).toEqual({ valid: true });
  });

  it('rechaza un evento sin eventId', () => {
    const { eventId: _omit, ...event } = load('report-validated.event.json');
    expect(validator.validateEventEnvelope(event).valid).toBe(false);
  });

  it('rechaza un dominio no normalizado en ReportValidated', () => {
    const event = load('report-validated.event.json');
    event.payload.normalizedDomain = 'https://WWW.Ejemplo.cl/x';
    expect(validator.validateEventPayload('ReportValidated', event.payload).valid).toBe(false);
  });

  it('rechaza una respuesta "ok" que además trae error', () => {
    const response = { ...load('follow-domain.response.json'), error: { code: 'NOT_FOUND', message: 'x' } };
    expect(validator.validateRpcResponse(response).valid).toBe(false);
  });

  it('rechaza un actor con rol desconocido', () => {
    const request = load('follow-domain.request.json');
    request.actor.role = 'root';
    expect(validator.validateRpcRequest(request).valid).toBe(false);
  });

  it('aplica valores por defecto y límites en ListNotifications', () => {
    const payload: Record<string, unknown> = {};
    expect(validator.validateOperationPayload('ListNotifications', 'request', payload)).toEqual({ valid: true });
    expect(payload).toEqual({ limit: 20, unreadOnly: false });
    expect(validator.validateOperationPayload('ListNotifications', 'request', { limit: 500 }).valid).toBe(false);
  });

  it('falla si se pide un esquema inexistente', () => {
    expect(() => validator.validateEventPayload('Unknown' as never, {})).toThrow('Esquema no registrado');
  });
});
