import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AlgoAnalyzer,
  detectFractalSwings,
  analyzeStructure,
  detectFVG,
  calculateDealingRange,
  getActiveKillzone,
  ORBScanner
} from '@trading-platform/engine';
import { FIXTURES_DIR } from '../../test-config/test-constants.js';

const xauCandles = JSON.parse(
  fs.readFileSync(path.join(FIXTURES_DIR, 'historical-candles', 'XAUUSD_5m.json'), 'utf8')
);
const btcCandles = JSON.parse(
  fs.readFileSync(path.join(FIXTURES_DIR, 'historical-candles', 'BTCUSDT_5m.json'), 'utf8')
);

test('Strategy & SMC Logic: AlgoAnalyzer executes deterministic full-pipeline analysis on XAUUSD & BTCUSDT fixtures', () => {
  const xauResult = AlgoAnalyzer.analyze({
    symbol: 'XAUUSD',
    timeframe: '5m',
    bars: xauCandles,
    dataMode: 'HISTORICAL',
    dataHealth: 95
  });

  assert.equal(xauResult.symbol, 'XAUUSD');
  assert.equal(xauResult.dataMode, 'HISTORICAL');
  assert.ok(xauResult.structure && typeof xauResult.structure.trend === 'string');
  assert.ok(xauResult.signal && ['NO_TRADE', 'WATCH', 'POTENTIAL', 'CONFIRMED'].includes(xauResult.signal.state));

  const btcResult = AlgoAnalyzer.analyze({
    symbol: 'BTCUSDT',
    timeframe: '5m',
    bars: btcCandles,
    dataMode: 'HISTORICAL',
    dataHealth: 95
  });
  assert.equal(btcResult.symbol, 'BTCUSDT');
  assert.ok(btcResult.indicators && Number.isFinite(btcResult.indicators.rsi14));
  assert.ok(btcResult.indicators.atr14 > 0);
});

test('Strategy & SMC Logic: Swings dual-timestamp PIT, FVG, OTE DealingRange, Killzones & ORB', () => {
  const swings = detectFractalSwings(xauCandles, 2, 2);
  assert.ok(Array.isArray(swings));
  for (const s of swings) {
    assert.ok(s.knownAt >= s.eventTime, 'Swing knownAt must never precede swing bar close');
  }

  const struct = analyzeStructure(xauCandles, swings);
  assert.ok(['UPTREND', 'DOWNTREND', 'RANGE', 'TRANSITION'].includes(struct.trend));

  const fvgs = detectFVG(btcCandles, 0.1);
  assert.ok(Array.isArray(fvgs));

  const dr = calculateDealingRange({ price: 2700 }, { price: 2800 });
  assert.equal(dr.equilibrium, 2750);
  assert.ok(dr.oteZone.sweetSpot > 2700 && dr.oteZone.sweetSpot < 2750);

  const nyKillzone = getActiveKillzone(Date.UTC(2026, 0, 14, 14, 0, 0));
  assert.ok(nyKillzone !== null);

  const orb = ORBScanner.analyzeORB(xauCandles, { symbol: 'XAUUSD' });
  assert.ok(orb !== null);
});
