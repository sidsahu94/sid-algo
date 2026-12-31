import { calculateRMA } from './RMA.js';

/**
 * Relative Strength Index (RSI) using Wilder's RMA smoothing.
 * @param {Array<number>} closes
 * @param {number} [period=14]
 * @returns {Array<number|null>}
 */
export function calculateRSI(closes, period = 14) {
  if (!Array.isArray(closes) || period <= 0 || closes.length <= period) {
    return new Array(closes ? closes.length : 0).fill(null);
  }

  const gains = new Array(closes.length).fill(0);
  const losses = new Array(closes.length).fill(0);

  for (let i = 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff > 0) {
      gains[i] = diff;
    } else {
      losses[i] = -diff;
    }
  }

  // RMA over the changes starting from index 1
  const avgGains = calculateRMA(gains.slice(1), period);
  const avgLosses = calculateRMA(losses.slice(1), period);

  const rsi = new Array(closes.length).fill(null);

  for (let i = 0; i < avgGains.length; i++) {
    const origIdx = i + 1;
    const avgGain = avgGains[i];
    const avgLoss = avgLosses[i];

    if (avgGain === null || avgLoss === null) {
      rsi[origIdx] = null;
    } else if (avgLoss === 0) {
      rsi[origIdx] = 100;
    } else if (avgGain === 0) {
      rsi[origIdx] = 0;
    } else {
      const rs = avgGain / avgLoss;
      rsi[origIdx] = 100 - (100 / (1 + rs));
    }
  }

  return rsi;
}

/**
 * High-level RSI indicator returning full diagnostic shape.
 * @param {Array<object>} candles
 * @param {number} [period=14]
 * @returns {Array<object>}
 */
export function rsiIndicator(candles, period = 14) {
  if (!Array.isArray(candles)) return [];
  const closes = candles.map(c => c.close);
  const rsiValues = calculateRSI(closes, period);

  return candles.map((c, i) => {
    const val = rsiValues[i];
    let trend = 'neutral';
    let signal = 'hold';

    if (val !== null) {
      if (val > 70) {
        trend = 'overbought';
        signal = 'bearish_warning';
      } else if (val < 30) {
        trend = 'oversold';
        signal = 'bullish_warning';
      } else if (val > 50) {
        trend = 'bullish';
      } else {
        trend = 'bearish';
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
