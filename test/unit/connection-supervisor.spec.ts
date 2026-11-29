import { EventEmitter } from 'node:events';
import type { ChannelModel } from 'amqplib';
import { ConnectionSupervisor } from '../../src/messaging/connection-supervisor';

/** Conexión simulada: emite 'close' a pedido y cuenta cierres explícitos. */
class FakeConnection extends EventEmitter {
  closed = 0;
  async close(): Promise<void> { this.closed += 1; }
}

function setup(failures: number[] = []) {
  const connections: FakeConnection[] = [];
  let calls = 0;
  const connect = jest.fn(async () => {
    calls += 1;
    if (failures.includes(calls)) throw new Error(`broker caído ${calls}`);
    const connection = new FakeConnection();
    connections.push(connection);
    return connection as unknown as ChannelModel;
  });
  const onReady = jest.fn(async () => undefined);
  const logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
  const supervisor = new ConnectionSupervisor(connect, onReady, logger, [100, 200]);
  return { supervisor, connect, onReady, logger, connections };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('reconecta tras un cierre inesperado y reactiva los consumidores', async () => {
  const { supervisor, connect, onReady, logger, connections } = setup();
  await supervisor.start();
  expect(onReady).toHaveBeenCalledTimes(1);

  connections[0].emit('close');
  expect(logger.warn).toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(100);

  expect(connect).toHaveBeenCalledTimes(2);
  expect(onReady).toHaveBeenLastCalledWith(connections[1]);
  expect(logger.log).toHaveBeenCalledWith(expect.stringContaining('Reconectado'));
  expect(supervisor.failedAttempts).toBe(0);
});

it('reintenta con espera creciente mientras el broker no responde', async () => {
  const { supervisor, connect, logger, connections } = setup([2, 3]);
  await supervisor.start();
  connections[0].emit('close');

  await jest.advanceTimersByTimeAsync(100); // intento 2: falla
  expect(supervisor.failedAttempts).toBe(2);
  await jest.advanceTimersByTimeAsync(199); // la espera siguiente es de 200 ms
  expect(connect).toHaveBeenCalledTimes(2);
  await jest.advanceTimersByTimeAsync(1); // intento 3: falla
  await jest.advanceTimersByTimeAsync(200); // el último valor se repite; intento 4: conecta
  expect(connect).toHaveBeenCalledTimes(4);
  expect(logger.error).toHaveBeenCalledTimes(2);
  expect(supervisor.failedAttempts).toBe(0);
});

it('si onReady falla cierra la conexión y lo vuelve a intentar', async () => {
  const { supervisor, onReady, connections } = setup();
  await supervisor.start();
  onReady.mockRejectedValueOnce(new Error('canal'));
  connections[0].emit('close');
  await jest.advanceTimersByTimeAsync(100);
  expect(connections[1].closed).toBe(1);
  await jest.advanceTimersByTimeAsync(200);
  expect(onReady).toHaveBeenCalledTimes(3);
  expect(onReady).toHaveBeenLastCalledWith(connections[2]);
});

it('el primer fallo se propaga y un cierre tras stop no reconecta', async () => {
  const failing = setup([1]);
  await expect(failing.supervisor.start()).rejects.toThrow('broker caído 1');

  const { supervisor, connect, connections } = setup();
  await supervisor.start();
  connections[0].emit('error', new Error('ruido'));
  await supervisor.stop();
  connections[0].emit('close');
  await jest.advanceTimersByTimeAsync(1000);
  expect(connect).toHaveBeenCalledTimes(1);
  expect(connections[0].closed).toBe(1);
});

it('ignora cierres de conexiones antiguas', async () => {
  const { supervisor, connect, connections } = setup();
  await supervisor.start();
  connections[0].emit('close');
  await jest.advanceTimersByTimeAsync(100);
  connections[0].emit('close');
  await jest.advanceTimersByTimeAsync(1000);
  expect(connect).toHaveBeenCalledTimes(2);
});
