import { InMemoryTrackingStore } from '../../src/tracking/in-memory-tracking.store';
import { TrackingEventHandler } from '../../src/tracking/tracking-event.handler';
import { buildAnalysisCompleted, buildReportValidated } from '../support/builders';

describe('TrackingEventHandler', () => {
  it('AnalysisCompleted notifica solo al dueño del caso', async () => {
    const store = new InMemoryTrackingStore();
    await new TrackingEventHandler(store).handle(buildAnalysisCompleted('user_01'));
    expect((await store.listNotifications('user_01', 10, undefined, false)).items).toEqual([
      expect.objectContaining({ type: 'ANALYSIS_COMPLETED', caseId: 'case_01' }),
    ]);
    expect((await store.listNotifications('user_02', 10, undefined, false)).items).toHaveLength(0);
  });

  it('ReportValidated notifica a quienes siguen el dominio', async () => {
    const store = new InMemoryTrackingStore();
    await store.followDomain('user_01', 'ejemplo.cl');
    await store.followDomain('user_02', 'ejemplo.cl');
    await store.followDomain('user_03', 'otro.cl');
    await new TrackingEventHandler(store).handle(buildReportValidated('ejemplo.cl'));

    for (const user of ['user_01', 'user_02']) {
      const { items } = await store.listNotifications(user, 10, undefined, false);
      expect(items).toEqual([expect.objectContaining({ type: 'DOMAIN_REPORT_VALIDATED', normalizedDomain: 'ejemplo.cl' })]);
    }
    expect((await store.listNotifications('user_03', 10, undefined, false)).items).toHaveLength(0);
  });
});
