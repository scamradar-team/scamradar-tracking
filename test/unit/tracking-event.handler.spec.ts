import { InMemoryTrackingStore } from '../../src/tracking/in-memory-tracking.store';
import { TrackingEventHandler } from '../../src/tracking/tracking-event.handler';
import { buildAnalysisCompleted, buildReportValidated } from '../support/builders';

const list = (store: InMemoryTrackingStore, subject: string) => store.listNotifications(subject, 10, undefined, false);

describe('TrackingEventHandler', () => {
  it('AnalysisCompleted notifica solo al dueño, con dominio nulo permitido', async () => {
    const store = new InMemoryTrackingStore();
    await new TrackingEventHandler(store).handle(buildAnalysisCompleted('cuenta-1', null));
    expect(await list(store, 'cuenta-1')).toEqual([expect.objectContaining({ type: 'ANALYSIS_COMPLETED', caseId: 'case-demo-1', domain: null })]);
    expect(await list(store, 'cuenta-2')).toHaveLength(0);
  });

  it('ReportValidated notifica a quienes siguen el dominio', async () => {
    const store = new InMemoryTrackingStore();
    await store.followDomain('cuenta-1', 'tienda.example.test');
    await store.followDomain('cuenta-2', 'tienda.example.test');
    await store.followDomain('cuenta-3', 'otro.cl');
    await new TrackingEventHandler(store).handle(buildReportValidated('tienda.example.test'));
    for (const subject of ['cuenta-1', 'cuenta-2']) {
      expect(await list(store, subject)).toEqual([expect.objectContaining({ type: 'DOMAIN_REPORT_VALIDATED', caseId: null })]);
    }
    expect(await list(store, 'cuenta-3')).toHaveLength(0);
  });

  it('un eventId repetido no duplica notificaciones', async () => {
    const store = new InMemoryTrackingStore();
    const handler = new TrackingEventHandler(store);
    const event = buildAnalysisCompleted('cuenta-1');
    expect(await handler.handle(event)).toBe(true);
    expect(await handler.handle(event)).toBe(false);
    expect(await list(store, 'cuenta-1')).toHaveLength(1);
  });
});
