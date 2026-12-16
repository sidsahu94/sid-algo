import test from 'node:test';
import assert from 'node:assert/strict';
import { KronosService } from '../src/services/KronosService.js';

function makeCandles(count = 40, base = 90000) {
  const out = [];
  const t0 = 1734000000000;
  for (let i = 0; i < count; i++) {
    out.push({
      timestamp: t0 + i * 300000,
      open: base + i * 5,
      high: base + i * 5 + 20,
      low: base + i * 5 - 15,
      close: base + i * 5 + 4,
      volume: 100 + i,
      state: 'CLOSED',
      source: 'BINANCE_WS'
    });
  }
  return out;
}

test('KronosService validates symbol, enforces minimum real bars, and avoids fabricated offline fallbacks', async () => {
  const dbStub = {
    getCandles: (sym) => (sym === 'BTCUSDT' ? makeCandles(10) : makeCandles(48))
  };
  const svc = new KronosService({
    db: dbStub,
    fetchFn: async () => {
      throw new Error('ECONNREFUSED');
    }
  });
  svc.hasLocalVenv = false;
  svc.externalUrl = null;

  await assert.rejects(
    () => svc.forecast({ symbol: 'NOT_A_REAL_ASSET', timeframe: '5m' }),
    /Unsupported instrument symbol/
  );

  await assert.rejects(
    () => svc.forecast({ symbol: 'BTCUSDT', timeframe: '5m' }),
    /Insufficient verified closed bars/
  );

  const offlineStatus = await svc.getStatus();
  assert.equal(offlineStatus.available, false);
  assert.equal(offlineStatus.state, 'WORKER_OFFLINE');

  await assert.rejects(
    () => svc.forecast({ symbol: 'ETHUSDT', timeframe: '5m' }),
    /unavailable/i
  );
});

test('KronosService forwards verified candles to external worker and serves cached identical bar forecasts', async () => {
  let postCalls = 0;
  const mockDb = {
    getCandles: () => makeCandles(48, 3700)
  };

  process.env.KRONOS_SERVICE_URL = 'http://127.0.0.1:18787';
  try {
    const svc = new KronosService({
      db: mockDb,
      dataHealthTracker: { getStatus: () => ({ fresh: true, score: 92 }) },
      fetchFn: async (url, init) => {
        if (url.endsWith('/health')) {
          return {
            ok: true,
            json: async () => ({ status: 'READY', device: 'cpu', loadedModel: 'kronos-mini', models: [] })
          };
        }
        postCalls += 1;
        const body = JSON.parse(init.body);
        assert.equal(body.symbol, 'XAUUSD');
        assert.equal(body.candles.length, 48);
        return {
          ok: true,
          json: async () => ({
            data: {
              symbol: 'XAUUSD',
              timeframe: '5m',
              modelKey: 'kronos-mini',
              modelName: 'Kronos-mini',
              device: 'cpu',
              inputBars: 48,
              predLen: 8,
              anchorClose: 3939,
              forecastCloseEnd: 3951,
              expectedReturnPct: 0.3046,
              projectedHigh: 3960,
              projectedLow: 3935,
              latencyMs: 210.5,
              forecast: [{ timestamp: 1734014400000, open: 3939, high: 3955, low: 3935, close: 3951, volume: 50 }]
            }
          })
        };
      }
    });

    const first = await svc.forecast({ symbol: 'XAUUSD', timeframe: '5m', predLen: 8 });
    assert.equal(first.cached, false);
    assert.equal(first.dataFreshness, 'FRESH');
    assert.equal(first.healthScore, 92);
    assert.equal(postCalls, 1);

    const second = await svc.forecast({ symbol: 'XAUUSD', timeframe: '5m', predLen: 8 });
    assert.equal(second.cached, true);
    assert.equal(postCalls, 1);
  } finally {
    delete process.env.KRONOS_SERVICE_URL;
  }
});
