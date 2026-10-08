import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectFractalSwings,
  analyzeStructure,
  detectBOS,
  detectCHoCH,
  detectSupportResistance,
  analyzeBreakouts
} from '../src/index.js';

test('detectFractalSwings detects swing high and swing low with correct dual timestamps', () => {
  const candles = [
    { timestamp: 1000, closeTime: 1060, high: 10, low: 5, open: 6, close: 9 },
    { timestamp: 1060, closeTime: 1120, high: 12, low: 7, open: 9, close: 11 },
    { timestamp: 1120, closeTime: 1180, high: 20, low: 10, open: 11, close: 18 }, // Fractal High at 1120
    { timestamp: 1180, closeTime: 1240, high: 14, low: 8, open: 18, close: 12 },
    { timestamp: 1240, closeTime: 1300, high: 11, low: 6, open: 12, close: 7 }   // Right confirmation at 1300
  ];

  const swings = detectFractalSwings(candles, 2, 2);
  assert.equal(swings.length, 1);
  const sh = swings[0];
  assert.equal(sh.kind, 'SWING_HIGH');
  assert.equal(sh.price, 20);
  assert.equal(sh.eventTime, 1120);
  assert.equal(sh.knownAt, 1300); // 1120 + 2 bars
  assert.equal(sh.confirmedLater, true);
});

test('analyzeStructure identifies HH and HL in an uptrend', () => {
  // Sequence of 2 highs and 2 lows forming higher highs and higher lows
  const candles = [
    { timestamp: 100, closeTime: 160, high: 10, low: 5, open: 6, close: 8 },
    { timestamp: 160, closeTime: 220, high: 12, low: 6, open: 8, close: 10 },
    { timestamp: 220, closeTime: 280, high: 25, low: 8, open: 10, close: 22 }, // High 1 = 25
    { timestamp: 280, closeTime: 340, high: 18, low: 7, open: 22, close: 12 },
    { timestamp: 340, closeTime: 400, high: 14, low: 2, open: 12, close: 4 },  // Low 1 = 2
    { timestamp: 400, closeTime: 460, high: 18, low: 3, open: 4, close: 15 },
    { timestamp: 460, closeTime: 520, high: 35, low: 10, open: 15, close: 32 }, // High 2 = 35 (HH)
    { timestamp: 520, closeTime: 580, high: 26, low: 12, open: 32, close: 18 },
    { timestamp: 580, closeTime: 640, high: 20, low: 8, open: 18, close: 10 },  // Low 2 = 8 (HL)
    { timestamp: 640, closeTime: 700, high: 22, low: 9, open: 10, close: 20 },
    { timestamp: 700, closeTime: 760, high: 24, low: 10, open: 20, close: 22 }
  ];

  const result = analyzeStructure(candles, 2, 2);
  assert.ok(result.swings.length >= 2);
  assert.ok(result.labeledPoints.some(p => p.structureLabel === 'HH'));
});

test('detectBOS triggers when candle body closes beyond swing high in uptrend', () => {
  const swings = [
    { id: 'sh1', kind: 'SWING_HIGH', price: 100, knownAt: 500, eventTime: 400 }
  ];

  const candles = [
    { timestamp: 600, closeTime: 660, open: 98, high: 105, low: 97, close: 104 } // Body closes at 104 > 100
  ];

  const bos = detectBOS(candles, swings, 'UPTREND');
  assert.equal(bos.length, 1);
  assert.equal(bos[0].kind, 'BOS');
  assert.equal(bos[0].direction, 'bull');
  assert.equal(bos[0].brokenLevel, 100);
});

test('detectCHoCH triggers when candle closes through protected low in uptrend', () => {
  const swings = [
    { id: 'sl1', kind: 'SWING_LOW', price: 90, knownAt: 500, eventTime: 400 }
  ];

  const candles = [
    { timestamp: 600, closeTime: 660, open: 95, high: 96, low: 82, close: 84 } // Closes at 84 < 90
  ];

  const choch = detectCHoCH(candles, swings, 'UPTREND');
  assert.equal(choch.length, 1);
  assert.equal(choch[0].kind, 'CHOCH');
  assert.equal(choch[0].direction, 'bear');
  assert.equal(choch[0].brokenLevel, 90);
});

test('detectSupportResistance clusters swing prices into levels', () => {
  const swings = [
    { id: 's1', kind: 'SWING_HIGH', price: 100.0, eventTime: 1000 },
    { id: 's2', kind: 'SWING_HIGH', price: 100.2, eventTime: 2000 },
    { id: 's3', kind: 'SWING_HIGH', price: 99.9, eventTime: 3000 }
  ];

  const sr = detectSupportResistance(swings, 0.005);
  assert.equal(sr.length, 1);
  assert.equal(sr[0].touches, 3);
  assert.equal(sr[0].strength, 'Strong');
});
