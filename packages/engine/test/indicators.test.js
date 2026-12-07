import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateSMA,
  calculateEMA,
  calculateRMA,
  calculateRSI,
  calculateATR,
  calculateMACD,
  calculateBollingerBands,
  calculateAroon,
  calculateTSI,
  calculateAwesomeOscillator,
  calculateVolumeProfile,
  calculateAnchoredVWAP,
  calculateCVD,
  detectBPR,
  detectSMTDivergence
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

test('Aroon, TSI, Awesome Oscillator, VolumeProfile, AnchoredVWAP, CVD, BPR & SMT Divergence', () => {
  const baseTs = Date.UTC(2026, 3, 1);
  const candles = Array.from({ length: 60 }, (_, i) => ({
    timestamp: baseTs + i * 300000,
    closeTime: baseTs + (i + 1) * 300000,
    open: 100 + i * 0.5,
    high: 102 + i * 0.5,
    low: 99 + i * 0.5,
    close: 101.5 + i * 0.5,
    volume: 1000 + i * 20
  }));

  const aroon = calculateAroon(candles, 25);
  assert.equal(aroon[24], null);
  assert.equal(aroon[59].up, 100);
  assert.ok(aroon[59].down < 50);

  const tsi = calculateTSI(candles.map(c => c.close), 25, 13, 13);
  const lastTsi = tsi[59];
  assert.ok(lastTsi && lastTsi.tsi > 50);

  const ao = calculateAwesomeOscillator(candles);
  assert.equal(ao[32], null);
  assert.ok(Number.isFinite(ao[59]) && ao[59] > 0);

  const vp = calculateVolumeProfile(candles, 20, 0.7);
  assert.ok(vp.poc > 100 && vp.vah >= vp.poc && vp.val <= vp.poc);

  const avwap = calculateAnchoredVWAP(candles, 20);
  assert.equal(avwap[19], null);
  assert.ok(Number.isFinite(avwap[59].vwap));

  const cvd = calculateCVD(candles);
  assert.ok(cvd[59].cvd > 0);

  const bprs = detectBPR([
    { id: 'b1', direction: 'bull', state: 'FRESH', eventTime: 100, knownAt: 200, zone: { low: 100, high: 106 } },
    { id: 'r1', direction: 'bear', state: 'FRESH', eventTime: 300, knownAt: 400, zone: { low: 102, high: 108 } }
  ]);
  assert.equal(bprs.length, 1);
  assert.deepEqual(bprs[0].zone, { low: 102, high: 106 });

  // SMT Divergence: primary makes Higher High while correlated pair prints Lower High
  const primary = Array.from({ length: 24 }, (_, i) => ({
    timestamp: baseTs + i * 60000,
    closeTime: baseTs + (i + 1) * 60000,
    open: 100, high: i === 5 ? 110 : (i === 18 ? 115 : 102), low: 98, close: 101
  }));
  const correlated = Array.from({ length: 24 }, (_, i) => ({
    timestamp: baseTs + i * 60000,
    closeTime: baseTs + (i + 1) * 60000,
    open: 100, high: i === 5 ? 112 : (i === 18 ? 107 : 102), low: 98, close: 101
  }));
  const smts = detectSMTDivergence(primary, correlated, { lookback: 24, inverse: false });
  assert.ok(smts.some(s => s.direction === 'bear'));
});
