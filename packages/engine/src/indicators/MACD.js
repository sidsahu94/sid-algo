import { calculateEMA } from './EMA.js';

/**
 * Moving Average Convergence Divergence (MACD)
 * @param {Array<number>} closes
 * @param {number} [fastPeriod=12]
 * @param {number} [slowPeriod=26]
 * @param {number} [signalPeriod=9]
 * @returns {Array<{ macd: number|null, signal: number|null, histogram: number|null }>}
 */
export function calculateMACD(closes, fastPeriod = 12, slowPeriod = 26, signalPeriod = 9) {
  if (!Array.isArray(closes) || closes.length < slowPeriod) {
    return new Array(closes ? closes.length : 0).fill({
      macd: null,
      signal: null,
      histogram: null
    });
  }

  const fastEMA = calculateEMA(closes, fastPeriod);
  const slowEMA = calculateEMA(closes, slowPeriod);

  const macdLine = new Array(closes.length).fill(null);
  for (let i = 0; i < closes.length; i++) {
    if (fastEMA[i] !== null && slowEMA[i] !== null) {
      macdLine[i] = fastEMA[i] - slowEMA[i];
    }
  }

  // Calculate signal line over valid macd values
  const validMacdValues = macdLine.filter(v => v !== null);
  const signalEMA = calculateEMA(validMacdValues, signalPeriod);

  const results = new Array(closes.length);
  let validIdx = 0;

  for (let i = 0; i < closes.length; i++) {
    if (macdLine[i] === null) {
      results[i] = { macd: null, signal: null, histogram: null };
    } else {
      const sig = signalEMA[validIdx];
      const hist = sig !== null ? macdLine[i] - sig : null;
      results[i] = {
        macd: macdLine[i],
        signal: sig,
        histogram: hist
      };
      validIdx++;
    }
  }

  return results;
}

/**
 * High-level MACD indicator returning full diagnostic shape.
 * @param {Array<object>} candles
 * @returns {Array<object>}
 */
export function macdIndicator(candles, fast = 12, slow = 26, signalPeriod = 9) {
  if (!Array.isArray(candles)) return [];
  const closes = candles.map(c => c.close);
  const macdSeries = calculateMACD(closes, fast, slow, signalPeriod);

  return candles.map((c, i) => {
    const item = macdSeries[i];
    let trend = 'neutral';
    let signal = 'hold';

    if (item.histogram !== null) {
      trend = item.histogram > 0 ? 'bullish' : 'bearish';
      if (i > 0 && macdSeries[i - 1].histogram !== null) {
        const prevHist = macdSeries[i - 1].histogram;
        if (prevHist <= 0 && item.histogram > 0) signal = 'buy';
        else if (prevHist >= 0 && item.histogram < 0) signal = 'sell';
      }
    }

    return {
      value: item,
      signal,
      trend,
      timestamp: c.timestamp,
      warmupComplete: item.signal !== null
    };
  });
}
