import test from 'node:test';
import assert from 'node:assert/strict';
import { StrategyService } from '../src/services/StrategyService.js';
import { AutoTraderService } from '../src/services/AutoTraderService.js';
import { KronosService } from '../src/services/KronosService.js';

function makeWarmCandles(count = 240, base = 2650) {
  const now = Date.now() - count * 300000;
  const bars = [];
  let px = base;
  for (let i = 0; i < count; i++) {
    const delta = Math.sin(i / 6) * 4 + (i % 7 === 0 ? 6 : -1.2);
    const open = Number(px.toFixed(2));
    const close = Number((px + delta).toFixed(2));
    const high = Number((Math.max(open, close) + 3.2).toFixed(2));
    const low = Number((Math.min(open, close) - 3.0).toFixed(2));
    bars.push({
      symbol: 'XAUUSD',
      timeframe: '5m',
      timestamp: now + i * 300000,
      open,
      high,
      low,
      close,
      volume: 150 + i,
      state: 'CLOSED'
    });
    px = close;
  }
  return bars;
}

test('StrategyService activates SHUBHAM GADEKAR 10/200 EMA observation engine and upgrades legacy reserved snapshots', () => {
  const bars = makeWarmCandles(240);
  const mockDb = {
    strategies: [
      {
        id: 'strat-shubham-personal',
        name: "SHUBHAM'S STRATEGY",
        reserved: true,
        available: false,
        version: 'RESERVED',
        enabled: false
      }
    ],
    getCandles: (sym, tf) => (sym === 'XAUUSD' && tf === '5m' ? bars : [])
  };

  const svc = new StrategyService(mockDb);
  const catalog = svc.getMarketplaceCatalog();
  const shubham = catalog.find(s => s.id === 'strat-shubham-personal');
  assert.ok(shubham);
  assert.equal(shubham.reserved, false);
  assert.equal(shubham.available, true);
  assert.equal(shubham.observationOnly, true);
  assert.equal(shubham.enabled, true);
  assert.equal(shubham.performance.observationMode, true);
  assert.equal(shubham.performance.barsEvaluated, 240);
  assert.equal(shubham.performance.winRate, null);
  assert.ok(shubham.performance.alertsBeforeFiltering > 0, 'Expected real unfiltered EMA interactions on 240 bars');
  assert.ok(shubham.performance.totalTrades > 0, 'Expected real filtered EMA alerts retained');
  assert.ok(typeof shubham.performance.noiseReductionPct === 'number');
});

test('AutoTraderService ignores observationOnly strategies so Shubham 10/200 EMA never blocks or triggers execution', () => {
  const mockDb = {
    strategies: [
      {
        id: 'strat-shubham-personal',
        name: 'SHUBHAM GADEKAR · 10 EMA + 200 EMA MAGNETIC LINE',
        observationOnly: true,
        enabled: false,
        assets: ['XAUUSD'],
        timeframes: ['5m']
      }
    ]
  };
  const strategyService = { getStrategies: () => mockDb.strategies };
  const bot = new AutoTraderService({
    db: mockDb,
    riskFirewall: { getConfig: () => ({ kill_switch_active: false }) },
    paperBroker: { getAccountSnapshot: () => ({ positions: [] }) },
    strategyService
  });
  bot.config.enabled = true;
  bot.config.requireLiveData = false;
  bot.config.minHealthScore = 0;

  // Should not emit SKIPPED_STRATEGY_DISABLED for observationOnly strategy
  const res = bot.onClosedAnalysis({
    symbol: 'XAUUSD',
    timeframe: '5m',
    dataHealth: 95,
    dataMode: 'LIVE',
    signal: { state: 'NO_TRADE', direction: 'neutral', score: 0 }
  });
  assert.equal(res, null);
});

test('KronosService normalizes host:port KRONOS_SERVICE_URL and enables autoStart in production when venv exists', () => {
  const prevUrl = process.env.KRONOS_SERVICE_URL;
  const prevEnv = process.env.NODE_ENV;
  const prevAuto = process.env.KRONOS_AUTO_START;
  try {
    process.env.KRONOS_SERVICE_URL = 'sid-algo-kronos:8787';
    process.env.NODE_ENV = 'production';
    delete process.env.KRONOS_AUTO_START;
    const svc = new KronosService({ db: { getCandles: () => [] } });
    assert.equal(svc.externalUrl, 'http://sid-algo-kronos:8787');
    assert.equal(svc.autoStart, true);
  } finally {
    if (prevUrl === undefined) delete process.env.KRONOS_SERVICE_URL;
    else process.env.KRONOS_SERVICE_URL = prevUrl;
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
    if (prevAuto === undefined) delete process.env.KRONOS_AUTO_START;
    else process.env.KRONOS_AUTO_START = prevAuto;
  }
});
