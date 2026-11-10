import { InMemoryTrackingStore } from '../../src/tracking/in-memory-tracking.store';

describe('InMemoryTrackingStore', () => {
  it('olvida respuestas procesadas tras 24 horas', async () => {
    let now = 0;
    const store = new InMemoryTrackingStore(() => now);
    const response = { schemaVersion: 1, requestId: 'r', correlationId: 'c', data: {}, error: null };
    await store.saveProcessedResponse('s', 'r', response);
    expect(await store.findProcessedResponse('s', 'r')).toEqual(response);
    expect(await store.findProcessedResponse('otro', 'r')).toBeNull();
    now = 24 * 60 * 60 * 1000;
    expect(await store.findProcessedResponse('s', 'r')).toBeNull();
  });

  it('marcar leída una notificación inexistente devuelve null', async () => {
    expect(await new InMemoryTrackingStore().markNotificationRead('s', 'nada')).toBeNull();
  });
});
