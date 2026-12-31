import { calculateSMA } from './SMA.js';

/**
 * Bollinger Bands
 * @param {Array<number>} values
 * @param {number} [period=20]
 * @param {number} [multiplier=2]
 * @returns {Array<{ middle: number|null, upper: number|null, lower: number|null, bandwidth: number|null, percentB: number|null }>}
 */
export function calculateBollingerBands(values, period = 20, multiplier = 2) {
  if (!Array.isArray(values) || period <= 1 || values.length < period) {
    return new Array(values ? values.length : 0).fill({
      middle: null, upper: null, lower: null, bandwidth: null, percentB: null
    });
  }

  const sma = calculateSMA(values, period);
  const results = new Array(values.length);

  for (let i = 0; i < values.length; i++) {
    if (i < period - 1 || sma[i] === null) {
      results[i] = { middle: null, upper: null, lower: null, bandwidth: null, percentB: null };
      continue;
    }

    const mean = sma[i];
    let sumSqDiff = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = values[j] - mean;
      sumSqDiff += diff * diff;
    }

    // Sample standard deviation (N-1 degrees of freedom)
    const stdDev = Math.sqrt(sumSqDiff / (period - 1));
    const upper = mean + multiplier * stdDev;
    const lower = mean - multiplier * stdDev;
    const bandwidth = mean !== 0 ? (upper - lower) / mean : null;
    const range = upper - lower;
    const percentB = range !== 0 ? (values[i] - lower) / range : 0.5;

    results[i] = {
      middle: mean,
      upper,
      lower,
      bandwidth,
      percentB
    };
  }

  return results;
}

/**
 * High-level Bollinger indicator with diagnostics.
 * @param {Array<object>} candles
 * @returns {Array<object>}
 */
export function bollingerIndicator(candles, period = 20, multiplier = 2) {
  if (!Array.isArray(candles)) return [];
  const closes = candles.map(c => c.close);
  const bb = calculateBollingerBands(closes, period, multiplier);

  return candles.map((c, i) => {
    const item = bb[i];
    let trend = 'neutral';
    let signal = 'hold';

    if (item.upper !== null && item.lower !== null) {
      if (c.close > item.upper) {
        trend = 'stretched_upper';
        signal = 'bearish_reversal_watch';
      } else if (c.close < item.lower) {
        trend = 'stretched_lower';
        signal = 'bullish_reversal_watch';
      } else if (c.close > item.middle) {
        trend = 'bullish';
      } else {
        trend = 'bearish';
      }
    }

    return {
      value: item,
      signal,
      trend,
      timestamp: c.timestamp,
      warmupComplete: item.middle !== null
    };
  });
}
