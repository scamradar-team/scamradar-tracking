import { InMemoryTrackingStore } from '../../src/tracking/in-memory-tracking.store';
import { TrackingRpcHandlers } from '../../src/tracking/tracking-rpc.handlers';
import { ContractValidator } from '../../src/messaging/contract-validator';
import { buildRequest, SUBJECT } from '../support/builders';

type Page = { nodes: { id: string; domain: string }[]; pageInfo: { endCursor: string | null; hasNextPage: boolean } };

function setup() {
  let clock = Date.parse('2026-11-09T00:00:00Z');
  const store = new InMemoryTrackingStore(() => (clock += 1000));
  return { store, handlers: new TrackingRpcHandlers(store) };
}

const notification = (id: string, subjectId: string, createdAt: string) => ({
  id,
  subjectId,
  type: 'DOMAIN_REPORT_VALIDATED' as const,
  domain: 'tienda.example.test',
  caseId: null,
  message: 'Hay un nuevo reporte validado para un dominio seguido.',
  createdAt,
  readAt: null,
});

describe('TrackingRpcHandlers', () => {
  it('valida el contrato GetNotification y reutiliza el esquema de NotificationView', () => {
    const validator = new ContractValidator();
    expect(validator.validateOperationPayload('GetNotification', 'request', { id: 'id-opaco' }))
      .toEqual({ valid: true });
    expect(validator.validateOperationPayload('GetNotification', 'response', {
      id: 'n1', type: 'ANALYSIS_COMPLETED', domain: null, caseId: 'case-1',
      message: 'Análisis completado.', createdAt: '2026-11-01T00:00:00.000Z', readAt: null,
    })).toEqual({ valid: true });
  });

  it('FollowDomain normaliza y es idempotente; UnfollowDomain informa removed', async () => {
    const { handlers } = setup();
    const first = (await handlers.handle(buildRequest('FollowDomain', { domain: 'Tienda.Example.TEST.' }))) as { id: string };
    const again = await handlers.handle(buildRequest('FollowDomain', { domain: 'tienda.example.test' }));
    expect(first).toMatchObject({ domain: 'tienda.example.test' });
    expect(again).toEqual(first);
    expect(await handlers.handle(buildRequest('UnfollowDomain', { domain: 'tienda.example.test' }))).toEqual({ domain: 'tienda.example.test', removed: true });
    expect(await handlers.handle(buildRequest('UnfollowDomain', { domain: 'tienda.example.test' }))).toEqual({ domain: 'tienda.example.test', removed: false });
  });

  it('rechaza URLs como dominio', async () => {
    const { handlers } = setup();
    await expect(handlers.handle(buildRequest('FollowDomain', { domain: 'https://tienda.cl' }))).rejects.toMatchObject({ code: 'BAD_USER_INPUT' });
  });

  it('ListFollowedDomains pagina con cursor estable', async () => {
    const { handlers } = setup();
    for (const d of ['a.cl', 'b.cl', 'c.cl']) await handlers.handle(buildRequest('FollowDomain', { domain: d }));
    const page1 = (await handlers.handle(buildRequest('ListFollowedDomains', { page: { first: 2 } }))) as Page;
    expect(page1.nodes.map((n) => n.domain)).toEqual(['c.cl', 'b.cl']);
    expect(page1.pageInfo.hasNextPage).toBe(true);
    const page2 = (await handlers.handle(buildRequest('ListFollowedDomains', { page: { first: 2, after: page1.pageInfo.endCursor } }))) as Page;
    expect(page2).toMatchObject({ nodes: [{ domain: 'a.cl' }], pageInfo: { hasNextPage: false } });
  });

  it('rechaza cursores ajenos, de otra operación o inválidos', async () => {
    const { handlers } = setup();
    await handlers.handle(buildRequest('FollowDomain', { domain: 'a.cl' }));
    await handlers.handle(buildRequest('FollowDomain', { domain: 'b.cl' }));
    const page = (await handlers.handle(buildRequest('ListFollowedDomains', { page: { first: 1 } }))) as Page;
    const cursor = page.pageInfo.endCursor as string;
    const malformed = JSON.parse(Buffer.from(cursor, 'base64url').toString());
    malformed.t = 'fecha inválida';
    await expect(handlers.handle(buildRequest('ListFollowedDomains', { page: {
      after: Buffer.from(JSON.stringify(malformed)).toString('base64url')
    } }))).rejects.toMatchObject({ code: 'BAD_USER_INPUT' });
    const other = buildRequest('ListFollowedDomains', { page: { after: cursor } });
    other.identity = { ...other.identity, subjectId: 'otra-cuenta' };
    await expect(handlers.handle(other)).rejects.toMatchObject({ code: 'BAD_USER_INPUT' });
    await expect(handlers.handle(buildRequest('ListNotifications', { page: { after: cursor } }))).rejects.toMatchObject({ code: 'BAD_USER_INPUT' });
    await expect(handlers.handle(buildRequest('ListFollowedDomains', { page: { after: 'basura' } }))).rejects.toMatchObject({ code: 'BAD_USER_INPUT' });
  });

  it('ListNotifications devuelve solo las propias, sin subjectId, y MarkNotificationRead conserva el primer readAt', async () => {
    const { store, handlers } = setup();
    await store.applyEvent('e1', [notification('n1', SUBJECT, '2026-11-01T00:00:00Z'), notification('n2', 'otro', '2026-11-02T00:00:00Z')]);
    const page = (await handlers.handle(buildRequest('ListNotifications', {}))) as Page;
    expect(page.nodes.map((n) => n.id)).toEqual(['n1']);
    expect(page.nodes[0]).not.toHaveProperty('subjectId');

    const first = (await handlers.handle(buildRequest('MarkNotificationRead', { id: 'n1' }))) as { readAt: string };
    const second = (await handlers.handle(buildRequest('MarkNotificationRead', { id: 'n1' }))) as { readAt: string };
    expect(second.readAt).toBe(first.readAt);
    await expect(handlers.handle(buildRequest('MarkNotificationRead', { id: 'n2' }))).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(((await handlers.handle(buildRequest('ListNotifications', { unreadOnly: true }))) as Page).nodes).toHaveLength(0);
  });

  it('GetNotification devuelve la notificación propia completa y oculta las ajenas o inexistentes', async () => {
    const { store, handlers } = setup();
    const own = notification('n-own', SUBJECT, '2026-11-01T00:00:00Z');
    const other = { ...notification('n-other', 'otro', '2026-11-02T00:00:00Z'), readAt: '2026-11-03T00:00:00Z' };
    await store.applyEvent('get-notification-test', [own, other]);

    const result = await handlers.handle(buildRequest('GetNotification', { id: own.id }));
    expect(result).toEqual({
      id: own.id, type: own.type, domain: own.domain, caseId: own.caseId,
      message: own.message, createdAt: own.createdAt, readAt: own.readAt,
    });
    expect(result).not.toHaveProperty('subjectId');
    await expect(handlers.handle(buildRequest('GetNotification', { id: other.id })))
      .rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(handlers.handle(buildRequest('GetNotification', { id: 'missing' })))
      .rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('rechaza operaciones desconocidas', async () => {
    const { handlers } = setup();
    await expect(handlers.handle(buildRequest('Borrar' as never, {}))).rejects.toMatchObject({ code: 'UNSUPPORTED_OPERATION' });
  });
});
