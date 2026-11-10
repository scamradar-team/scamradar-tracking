import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTRACTS_DIR, ContractValidator } from '../../src/messaging/contract-validator';
import type { RpcOperation } from '../../src/messaging/messages';

const validator = new ContractValidator();
const examplesDir = join(CONTRACTS_DIR, 'examples');
const load = (file: string) => JSON.parse(readFileSync(join(examplesDir, file), 'utf8'));
const files = (suffix: string) => readdirSync(examplesDir).filter((f) => f.endsWith(suffix));

describe('Contratos v1 (alineados con scamradar-bff/docs/integration.md)', () => {
  it.each(files('.event.json'))('el ejemplo %s es un evento válido', (file) => {
    const event = load(file);
    expect(validator.validateEventEnvelope(event)).toEqual({ valid: true });
    expect(validator.validateEventPayload(event.eventType, event.payload)).toEqual({ valid: true });
  });

  it.each(files('.request.json'))('el ejemplo %s es una petición válida', (file) => {
    const request = load(file);
    expect(validator.validateRpcRequest(request)).toEqual({ valid: true });
    expect(validator.validateOperationPayload(request.operation as RpcOperation, 'request', request.payload)).toEqual({ valid: true });
  });

  it.each(files('.response.json').filter((f) => f !== 'error.response.json'))('el ejemplo %s es una respuesta válida', (file) => {
    const response = load(file);
    const request = load(file.replace('.response.json', '.request.json'));
    expect(validator.validateRpcResponse(response)).toEqual({ valid: true });
    expect(validator.validateOperationPayload(request.operation, 'response', response.data)).toEqual({ valid: true });
  });

  it('acepta la respuesta de error de ejemplo', () => {
    expect(validator.validateRpcResponse(load('error.response.json'))).toEqual({ valid: true });
  });

  it('exige que solo uno de data/error sea no nulo', () => {
    const both = { ...load('follow-domain.response.json'), error: { code: 'NOT_FOUND', retryable: false } };
    const none = { ...load('follow-domain.response.json'), data: null };
    expect(validator.validateRpcResponse(both).valid).toBe(false);
    expect(validator.validateRpcResponse(none).valid).toBe(false);
  });

  it('rechaza identidades incompletas, con rol o versión desconocidos', () => {
    const request = load('follow-domain.request.json');
    expect(validator.validateRpcRequest({ ...request, identity: { ...request.identity, role: 'user' } }).valid).toBe(false);
    expect(validator.validateRpcRequest({ ...request, identity: { ...request.identity, authVersion: 2 } }).valid).toBe(false);
    const { subjectId: _omit, ...withoutSubject } = request.identity;
    expect(validator.validateRpcRequest({ ...request, identity: withoutSubject }).valid).toBe(false);
  });

  it('rechaza un evento sin eventId y un dominio con URL', () => {
    const { eventId: _omit, ...event } = load('report-validated.event.json');
    expect(validator.validateEventEnvelope(event).valid).toBe(false);
    expect(validator.validateEventPayload('ReportValidated', { reportId: 'r', domain: 'https://tienda.cl' }).valid).toBe(false);
  });

  it('aplica valores por defecto y límites de paginación', () => {
    const payload: Record<string, unknown> = { page: {} };
    expect(validator.validateOperationPayload('ListNotifications', 'request', payload)).toEqual({ valid: true });
    expect(payload).toEqual({ page: { first: 20 }, unreadOnly: false });
    expect(validator.validateOperationPayload('ListFollowedDomains', 'request', { page: { first: 101 } }).valid).toBe(false);
  });

  it('falla si se pide un esquema inexistente', () => {
    expect(() => validator.validateEventPayload('Unknown' as never, {})).toThrow('Esquema no registrado');
  });
});
