import { loadAmqpConfig } from '../../src/config/amqp.config';
import { redactUrl } from '../../src/messaging/amqp-connection';

describe('loadAmqpConfig', () => {
  it('usa valores por defecto', () => {
    expect(loadAmqpConfig({ RABBITMQ_URL: 'amqp://localhost' })).toEqual({ url: 'amqp://localhost', rpcTimeoutMs: 5000, prefetch: 10 });
  });

  it('lee valores personalizados', () => {
    const config = loadAmqpConfig({ RABBITMQ_URL: 'amqps://h', RPC_TIMEOUT_MS: '1500', AMQP_PREFETCH: '3' });
    expect(config).toMatchObject({ rpcTimeoutMs: 1500, prefetch: 3 });
  });

  it('exige RABBITMQ_URL con esquema amqp', () => {
    expect(() => loadAmqpConfig({})).toThrow('RABBITMQ_URL');
    expect(() => loadAmqpConfig({ RABBITMQ_URL: 'http://x' })).toThrow('amqp://');
  });

  it('rechaza números inválidos', () => {
    expect(() => loadAmqpConfig({ RABBITMQ_URL: 'amqp://h', RPC_TIMEOUT_MS: '-1' })).toThrow('RPC_TIMEOUT_MS');
    expect(() => loadAmqpConfig({ RABBITMQ_URL: 'amqp://h', AMQP_PREFETCH: 'abc' })).toThrow('AMQP_PREFETCH');
  });
});

describe('redactUrl', () => {
  it('oculta usuario y contraseña', () => {
    expect(redactUrl('amqp://scamradar:secreto@rabbitmq:5672')).toBe('amqp://***:***@rabbitmq:5672');
    expect(redactUrl('no-url')).toBe('amqp://(url inválida)');
  });
});
