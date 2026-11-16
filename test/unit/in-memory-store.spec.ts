import { InMemoryTrackingStore } from '../../src/tracking/in-memory-tracking.store';
import { describeTrackingStore } from '../support/store-contract';

describeTrackingStore('memoria', async () => new InMemoryTrackingStore());

describe('InMemoryTrackingStore', () => {
  it('olvida respuestas procesadas tras 24 horas', async () => {
    let now = 0;
    const store = new InMemoryTrackingStore(() => now);
    const response = { schemaVersion: 1, requestId: 'r', correlationId: 'c', data: {}, error: null };
    await store.saveProcessedResponse('s', 'r', response);
    now = 24 * 60 * 60 * 1000;
    expect(await store.findProcessedResponse('s', 'r')).toBeNull();
  });
});
