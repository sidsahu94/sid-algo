import { calculateSMA } from './SMA.js';

/**
 * Exponential Moving Average (EMA)
 * Seeded with SMA of the first period.
 * @param {Array<number>} values
 * @param {number} period
 * @returns {Array<number|null>}
 */
export function calculateEMA(values, period) {
  if (!Array.isArray(values) || period <= 0 || values.length < period) {
    return new Array(values ? values.length : 0).fill(null);
  }

  const result = new Array(values.length).fill(null);
  const smaValues = calculateSMA(values.slice(0, period), period);
  const seedSMA = smaValues[period - 1];

  if (seedSMA === null || seedSMA === undefined) return result;

  result[period - 1] = seedSMA;
  const multiplier = 2 / (period + 1);

  for (let i = period; i < values.length; i++) {
    result[i] = (values[i] - result[i - 1]) * multiplier + result[i - 1];
  }

  return result;
}

/**
 * High-level EMA indicator returning full diagnostic shape.
 * @param {Array<object>} candles
 * @param {number} [period=20]
 * @returns {Array<object>}
 */
export function emaIndicator(candles, period = 20) {
  if (!Array.isArray(candles)) return [];
  const closes = candles.map(c => c.close);
  const emaValues = calculateEMA(closes, period);

  return candles.map((c, i) => {
    const val = emaValues[i];
    const prevVal = i > 0 ? emaValues[i - 1] : null;
    let trend = 'neutral';
    let signal = 'hold';

    if (val !== null) {
      if (c.close > val) trend = 'bullish';
      else if (c.close < val) trend = 'bearish';

      if (prevVal !== null) {
        const prevClose = candles[i - 1].close;
        if (prevClose <= prevVal && c.close > val) signal = 'buy';
        else if (prevClose >= prevVal && c.close < val) signal = 'sell';
      }
    }

    return {
      value: val,
      signal,
      trend,
      timestamp: c.timestamp,
      warmupComplete: val !== null
    };
  });
}
