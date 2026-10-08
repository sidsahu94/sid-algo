import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateSMA,
  calculateEMA,
  calculateRMA,
  calculateRSI,
  calculateATR,
  calculateMACD,
  calculateBollingerBands
} from '../src/index.js';

test('calculateSMA computes simple moving average correctly', () => {
  const data = [10, 20, 30, 40, 50];
  const sma = calculateSMA(data, 3);
  assert.equal(sma[0], null);
  assert.equal(sma[1], null);
  assert.equal(sma[2], 20); // (10+20+30)/3
  assert.equal(sma[3], 30); // (20+30+40)/3
  assert.equal(sma[4], 40); // (30+40+50)/3
});

test('calculateEMA seeds with first period SMA', () => {
  const data = [10, 20, 30, 40, 50];
  const ema = calculateEMA(data, 3);
  assert.equal(ema[0], null);
  assert.equal(ema[1], null);
  assert.equal(ema[2], 20); // seeded with SMA
  // k = 2 / (3 + 1) = 0.5. ema[3] = (40 - 20) * 0.5 + 20 = 30
  assert.equal(ema[3], 30);
  // ema[4] = (50 - 30) * 0.5 + 30 = 40
  assert.equal(ema[4], 40);
});

test('calculateRSI returns values bounded in [0, 100]', () => {
  const closes = [
    44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08,
    45.89, 46.03, 45.61, 46.28, 46.28, 46.00, 46.03, 46.41, 46.22, 45.64
  ];
  const rsi = calculateRSI(closes, 14);
  assert.equal(rsi[0], null);
  assert.equal(rsi[13], null);
  assert.ok(rsi[14] !== null);
  assert.ok(rsi[14] >= 0 && rsi[14] <= 100);
});

test('calculateBollingerBands returns middle, upper, and lower bands', () => {
  const closes = Array.from({ length: 30 }, (_, i) => 100 + (i % 5));
  const bb = calculateBollingerBands(closes, 20, 2);
  const last = bb[29];
  assert.ok(last.middle !== null);
  assert.ok(last.upper > last.middle);
  assert.ok(last.lower < last.middle);
  assert.ok(last.bandwidth > 0);
});
