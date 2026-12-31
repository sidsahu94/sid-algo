import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTick, normalizeCandle } from '../../../backend/src/ingest/Normalizer.js';
import { GapDetector } from '../../../backend/src/ingest/GapDetector.js';
import { Sequencer } from '../../../backend/src/ingest/Sequencer.js';
import { scanForBannedWording, assertNoBannedWording } from '@trading-platform/shared';

test('Utility Functions: Normalizer handles sub-dollar crypto precision and rejects invalid objects', () => {
  assert.equal(normalizeTick(null, 'test'), null);
  assert.equal(normalizeCandle({}, 'test'), null);

  const xrpTick = normalizeTick({
    symbol: 'xrp/usdt',
    price: 0.585432,
    bid: 0.5853,
    ask: 0.5855,
    timestamp: 1768380000000
  }, 'bybit');
  assert.equal(xrpTick.symbol, 'XRPUSDT');
  assert.ok(xrpTick.price > 0.58);
  assert.equal(xrpTick.priceSide, 'bid_ask');

  const candle = normalizeCandle({
    symbol: 'btc-usdt',
    timeframe: '5m',
    timestamp: 1768380000000,
    open: 64000, high: 64100, low: 63900, close: 64050, volume: 120
  }, 'fixture');
  assert.equal(candle.symbol, 'BTCUSDT');
  assert.equal(candle.closeTime, 1768380300000);
});

test('Utility Functions: GapDetector distinguishes FX weekends from real stream dropouts', () => {
  const gd = new GapDetector();
  // Friday 2026-01-16 21:00 UTC -> Sunday 2026-01-18 22:00 UTC (49h FX close)
  const fri = Date.UTC(2026, 0, 16, 21, 0, 0);
  const sun = Date.UTC(2026, 0, 18, 22, 0, 0);

  const fxGap = gd.evaluateGap('EURUSD', '1H', fri, sun);
  assert.equal(fxGap.isGap, true);
  assert.equal(fxGap.isMarketHolidayOrWeekend, true);

  // Crypto trades 24/7 so same 49h hole is an actual stream dropout
  const cryptoGap = gd.evaluateGap('BTCUSDT', '1H', fri, sun);
  assert.equal(cryptoGap.isGap, true);
  assert.equal(cryptoGap.isMarketHolidayOrWeekend, false);
});

test('Utility Functions: Sequencer deduplicates duplicate quote frames and flags late arrivals', () => {
  const seq = new Sequencer(5000);
  const t1 = { feed: 'bybit', symbol: 'BTCUSDT', timestamp: 1768380100000, price: 64000, size: 0 };
  assert.deepEqual(seq.processTick(t1), { accepted: true, isLate: false });
  assert.deepEqual(seq.processTick(t1), { accepted: false, reason: 'DUPLICATE' });

  const lateTick = { feed: 'bybit', symbol: 'BTCUSDT', timestamp: 1768380000000, price: 63990, size: 0 };
  assert.equal(seq.processTick(lateTick).isLate, true);

  assert.equal(scanForBannedWording('Institutional point-in-time backtest analysis').length, 0);
  assert.doesNotThrow(() => assertNoBannedWording('Validated risk-checked execution'));
});
