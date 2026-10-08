import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectLiquidityPools,
  detectLiquiditySweeps,
  detectOrderBlocks,
  detectFVG,
  calculateDealingRange,
  getActiveKillzone
} from '../src/index.js';

test('detectLiquidityPools clusters Equal Highs (EQH) and Equal Lows (EQL)', () => {
  const candles = [
    { timestamp: 1000, high: 100, low: 90, open: 92, close: 98 },
    { timestamp: 2000, high: 100, low: 90, open: 95, close: 96 }
  ];

  const swings = [
    { id: 'sh1', kind: 'SWING_HIGH', price: 100.0, eventTime: 1000, knownAt: 1200 },
    { id: 'sh2', kind: 'SWING_HIGH', price: 100.05, eventTime: 2000, knownAt: 2200 }
  ];

  const pools = detectLiquidityPools(candles, swings, 0.5);
  assert.equal(pools.length, 1);
  assert.equal(pools[0].type, 'EQUAL_HIGHS');
  assert.equal(pools[0].kind, 'BUY_SIDE_LIQUIDITY');
});

test('detectLiquiditySweeps identifies wick rejection and scores setup', () => {
  const swings = [
    { id: 'sh1', kind: 'SWING_HIGH', price: 100.0, eventTime: 1000, knownAt: 1200 }
  ];

  // Candle wicks up to 102 (> 100), but rejects and closes at 99 (< 100)
  const candles = [
    { timestamp: 1300, closeTime: 1360, open: 98, high: 102, low: 97, close: 99 }
  ];

  const sweeps = detectLiquiditySweeps(candles, swings);
  assert.equal(sweeps.length, 1);
  const sw = sweeps[0];
  assert.equal(sw.kind, 'LIQUIDITY_SWEEP');
  assert.equal(sw.direction, 'bear');
  assert.ok(sw.score >= 50 && sw.score <= 95);
  assert.equal(sw.sweptLevel, 100.0);
});

test('detectOrderBlocks identifies origin candle before BOS and tracks mitigation', () => {
  const candles = [
    { timestamp: 1000, closeTime: 1060, open: 100, high: 101, low: 95, close: 96 }, // Red origin candle
    { timestamp: 1060, closeTime: 1120, open: 96, high: 110, low: 96, close: 109 },  // Big green displacement
    { timestamp: 1120, closeTime: 1180, open: 109, high: 115, low: 108, close: 114 }, // Breaks structure (BOS)
    { timestamp: 1180, closeTime: 1240, open: 114, high: 114, low: 97, close: 105 }   // Retests into OB zone [95, 101]
  ];

  const bosEvents = [
    { id: 'bos1', direction: 'bull', eventTime: 1120, knownAt: 1180 }
  ];

  const obs = detectOrderBlocks(candles, bosEvents);
  assert.equal(obs.length, 1);
  const ob = obs[0];
  assert.equal(ob.direction, 'bull');
  assert.equal(ob.meanThreshold, 98); // (101 + 95) / 2
  assert.ok(ob.state === 'MITIGATED' || ob.state === 'TESTED');
});

test('detectFVG calculates imbalance, consequent encroachment, and fill state', () => {
  const candles = [
    { timestamp: 1000, high: 100, low: 90, open: 92, close: 98 },  // Bar 1 high = 100
    { timestamp: 1060, high: 120, low: 99, open: 100, close: 119 }, // Bar 2
    { timestamp: 1120, high: 130, low: 105, open: 120, close: 128 }, // Bar 3 low = 105 (> 100) -> Gap [100, 105]
    { timestamp: 1180, high: 125, low: 102, open: 128, close: 110 }  // Price dips to 102 -> partial fill through CE (102.5)
  ];

  const fvgs = detectFVG(candles, 0.1);
  assert.equal(fvgs.length, 1);
  const fvg = fvgs[0];
  assert.equal(fvg.direction, 'bull');
  assert.equal(fvg.zone.low, 100);
  assert.equal(fvg.zone.high, 105);
  assert.equal(fvg.consequentEncroachment, 102.5);
  assert.equal(fvg.state, 'PARTIALLY_FILLED');
});

test('calculateDealingRange computes Equilibrium and OTE zone (0.62 - 0.79)', () => {
  const low = { price: 100 };
  const high = { price: 200 };

  const range = calculateDealingRange(low, high);
  assert.equal(range.equilibrium, 150);
  assert.equal(range.range, 100);
  assert.equal(range.oteZone.sweetSpot, 129.5); // 200 - 100 * 0.705
  assert.equal(range.fibs['0.5'], 150);
});

test('getActiveKillzone maps UTC timestamps to institutional sessions', () => {
  const dateLondon = new Date(Date.UTC(2026, 9, 8, 8, 30, 0)); // 08:30 UTC
  const kz = getActiveKillzone(dateLondon.getTime());
  assert.ok(kz !== null);
  assert.equal(kz.id, 'LONDON_OPEN');
});
