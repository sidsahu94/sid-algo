import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  calculateSMA,
  calculateEMA,
  calculateRMA,
  calculateRSI,
  calculateATR,
  calculateADX,
  calculateMACD,
  calculateBollingerBands,
  calculateVWAP,
  calculateSupertrend,
  calculateOBV,
  calculateMFI,
  calculateCCI,
  calculateWilliamsR,
  calculateKeltnerChannels,
  calculateDonchianChannels
} from '@trading-platform/engine';
import { FIXTURES_DIR } from '../../test-config/test-constants.js';

const btcCandles = JSON.parse(
  fs.readFileSync(path.join(FIXTURES_DIR, 'historical-candles', 'BTCUSDT_5m.json'), 'utf8')
);
const closes = btcCandles.map(c => c.close);

test('Indicators: SMA, EMA, RMA, MACD match exact mathematical definitions on fixture bars', () => {
  const sma20 = calculateSMA(closes, 20);
  assert.equal(sma20[18], null);
  const expectedSma19 = closes.slice(0, 20).reduce((s, v) => s + v, 0) / 20;
  assert.ok(Math.abs(sma20[19] - expectedSma19) < 1e-8);

  const ema20 = calculateEMA(closes, 20);
  assert.ok(Math.abs(ema20[19] - expectedSma19) < 1e-8);
  const k = 2 / 21;
  assert.ok(Math.abs(ema20[20] - (closes[20] * k + ema20[19] * (1 - k))) < 1e-8);

  const rma14 = calculateRMA(closes, 14);
  const seedRma = closes.slice(0, 14).reduce((s, v) => s + v, 0) / 14;
  assert.ok(Math.abs(rma14[13] - seedRma) < 1e-8);
  assert.ok(Math.abs(rma14[14] - (seedRma * 13 + closes[14]) / 14) < 1e-8);

  const macd = calculateMACD(closes, 12, 26, 9);
  const last = macd[macd.length - 1];
  assert.ok(last && Number.isFinite(last.macd) && Number.isFinite(last.signal) && Number.isFinite(last.histogram));
});

test('Indicators: RSI, ATR, ADX, Bollinger, VWAP, Supertrend, Extended oscillators stay well-behaved', () => {
  const rsi = calculateRSI(closes, 14);
  const atr = calculateATR(btcCandles, 14);
  const adx = calculateADX(btcCandles, 14);
  const bb = calculateBollingerBands(closes, 20, 2);
  const vwap = calculateVWAP(btcCandles, true);
  const st = calculateSupertrend(btcCandles, 10, 3);
  const obv = calculateOBV(btcCandles);
  const mfi = calculateMFI(btcCandles, 14);
  const cci = calculateCCI(btcCandles, 20);
  const wr = calculateWilliamsR(btcCandles, 14);
  const kc = calculateKeltnerChannels(btcCandles, 20, 2);
  const dc = calculateDonchianChannels(btcCandles, 20);

  const idx = btcCandles.length - 1;
  assert.ok(rsi[idx] >= 0 && rsi[idx] <= 100);
  assert.ok(atr[idx] > 0);
  assert.ok(adx[idx]?.adx >= 0 && adx[idx]?.adx <= 100);
  assert.ok(bb[idx].upper > bb[idx].middle && bb[idx].lower < bb[idx].middle);
  assert.ok(vwap[idx].upper2 >= vwap[idx].vwap && vwap[idx].lower2 <= vwap[idx].vwap);
  assert.ok(['bull', 'bear'].includes(st[idx].direction));
  assert.equal(obv.length, btcCandles.length);
  assert.ok(mfi[idx] >= 0 && mfi[idx] <= 100);
  assert.ok(Number.isFinite(cci[idx]));
  assert.ok(wr[idx] >= -100 && wr[idx] <= 0);
  assert.ok(kc[idx].upper > kc[idx].lower && dc[idx].upper >= dc[idx].lower);
});

test('Indicators: Handle edge inputs safely (empty arrays, flat prices, zero volume)', () => {
  assert.deepEqual(calculateSMA([], 14), []);
  assert.deepEqual(calculateVWAP([]), []);
  assert.deepEqual(calculateOBV([]), []);

  const flatCandles = Array.from({ length: 20 }, (_, i) => ({
    timestamp: Date.UTC(2026, 0, 14, 9, 0) + i * 60000,
    open: 100, high: 100, low: 100, close: 100, volume: 0
  }));
  const flatRsi = calculateRSI(flatCandles.map(c => c.close), 14);
  assert.equal(flatRsi[19], 100);
  const flatWr = calculateWilliamsR(flatCandles, 14);
  assert.equal(flatWr[19], -50);
});
