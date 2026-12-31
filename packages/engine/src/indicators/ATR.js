import { calculateRMA } from './RMA.js';

/**
 * True Range (TR) sequence for candles.
 * @param {Array<object>} candles
 * @returns {Array<number>}
 */
export function calculateTrueRange(candles) {
  if (!Array.isArray(candles) || candles.length === 0) return [];
  const tr = new Array(candles.length);
  tr[0] = candles[0].high - candles[0].low;

  for (let i = 1; i < candles.length; i++) {
    const hl = candles[i].high - candles[i].low;
    const hpc = Math.abs(candles[i].high - candles[i - 1].close);
    const lpc = Math.abs(candles[i].low - candles[i - 1].close);
    tr[i] = Math.max(hl, hpc, lpc);
  }

  return tr;
}

/**
 * Average True Range (ATR) using Wilder's RMA smoothing.
 * @param {Array<object>} candles
 * @param {number} [period=14]
 * @returns {Array<number|null>}
 */
export function calculateATR(candles, period = 14) {
  if (!Array.isArray(candles) || period <= 0 || candles.length < period) {
    return new Array(candles ? candles.length : 0).fill(null);
  }

  const tr = calculateTrueRange(candles);
  return calculateRMA(tr, period);
}

/**
 * High-level ATR indicator returning full diagnostic shape.
 * @param {Array<object>} candles
 * @param {number} [period=14]
 * @returns {Array<object>}
 */
export function atrIndicator(candles, period = 14) {
  if (!Array.isArray(candles)) return [];
  const atrValues = calculateATR(candles, period);

  return candles.map((c, i) => {
    const val = atrValues[i];
    return {
      value: val,
      signal: 'neutral',
      trend: 'neutral',
      timestamp: c.timestamp,
      warmupComplete: val !== null
    };
  });
}
