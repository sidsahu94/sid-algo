import { calculateRSI } from './RSI.js';
import { calculateSMA } from './SMA.js';

/**
 * Stochastic RSI (StochRSI)
 * @param {Array<number>} closes
 * @param {number} [rsiPeriod=14]
 * @param {number} [stochPeriod=14]
 * @param {number} [smoothK=3]
 * @param {number} [smoothD=3]
 * @returns {Array<{ k: number|null, d: number|null, rawStoch: number|null }>}
 */
export function calculateStochRSI(closes, rsiPeriod = 14, stochPeriod = 14, smoothK = 3, smoothD = 3) {
  if (!Array.isArray(closes) || closes.length < rsiPeriod + stochPeriod) {
    return new Array(closes ? closes.length : 0).fill({ k: null, d: null, rawStoch: null });
  }

  const rsi = calculateRSI(closes, rsiPeriod);
  const rawStoch = new Array(closes.length).fill(null);

  for (let i = 0; i < closes.length; i++) {
    if (i < rsiPeriod + stochPeriod - 1) continue;

    const window = [];
    for (let j = i - stochPeriod + 1; j <= i; j++) {
      if (rsi[j] !== null) window.push(rsi[j]);
    }

    if (window.length === stochPeriod) {
      const minRSI = Math.min(...window);
      const maxRSI = Math.max(...window);
      const diff = maxRSI - minRSI;
      const currentRSI = rsi[i];

      rawStoch[i] = diff > 0 ? ((currentRSI - minRSI) / diff) * 100 : 50;
    }
  }

  // Smooth K
  const validStoch = rawStoch.map(v => v === null ? 0 : v);
  const kSMA = calculateSMA(validStoch, smoothK);
  const kLine = new Array(closes.length).fill(null);

  for (let i = 0; i < closes.length; i++) {
    if (rawStoch[i] !== null && kSMA[i] !== null) {
      kLine[i] = kSMA[i];
    }
  }

  // Smooth D
  const validK = kLine.map(v => v === null ? 0 : v);
  const dSMA = calculateSMA(validK, smoothD);
  const dLine = new Array(closes.length).fill(null);

  for (let i = 0; i < closes.length; i++) {
    if (kLine[i] !== null && dSMA[i] !== null) {
      dLine[i] = dSMA[i];
    }
  }

  const results = new Array(closes.length);
  for (let i = 0; i < closes.length; i++) {
    results[i] = {
      rawStoch: rawStoch[i],
      k: kLine[i],
      d: dLine[i]
    };
  }

  return results;
}

/**
 * High-level StochRSI indicator with signals.
 * @param {Array<object>} candles
 * @returns {Array<object>}
 */
export function stochRsiIndicator(candles, rsiPeriod = 14, stochPeriod = 14, smoothK = 3, smoothD = 3) {
  if (!Array.isArray(candles)) return [];
  const closes = candles.map(c => c.close);
  const series = calculateStochRSI(closes, rsiPeriod, stochPeriod, smoothK, smoothD);

  return candles.map((c, i) => {
    const item = series[i];
    let trend = 'neutral';
    let signal = 'hold';

    if (item.k !== null && item.d !== null) {
      if (item.k > 80 && item.d > 80) trend = 'overbought';
      else if (item.k < 20 && item.d < 20) trend = 'oversold';
      else if (item.k > item.d) trend = 'bullish';
      else trend = 'bearish';

      if (i > 0 && series[i - 1].k !== null && series[i - 1].d !== null) {
        const prev = series[i - 1];
        if (prev.k <= prev.d && item.k > item.d && item.k < 30) signal = 'bullish_crossover';
        else if (prev.k >= prev.d && item.k < item.d && item.k > 70) signal = 'bearish_crossover';
      }
    }

    return {
      value: item,
      signal,
      trend,
      timestamp: c.timestamp,
      warmupComplete: item.d !== null
    };
  });
}
