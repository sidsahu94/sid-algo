/**
 * Volume Weighted Average Price (VWAP)
 * Computes anchored VWAP with standard deviation variance bands.
 */

/**
 * Calculates VWAP for a series of candles.
 * @param {Array<object>} candles
 * @param {boolean} [anchorDaily=true]
 * @returns {Array<{ vwap: number|null, upper1: number|null, lower1: number|null, upper2: number|null, lower2: number|null }>}
 */
export function calculateVWAP(candles, anchorDaily = true) {
  if (!Array.isArray(candles) || candles.length === 0) return [];

  const results = new Array(candles.length);
  let cumTPV = 0;
  let cumVol = 0;
  let cumDevSq = 0;
  let currentDay = -1;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const date = new Date(c.timestamp);
    const day = date.getUTCDate();

    // Reset accumulator on daily boundary
    if (anchorDaily && day !== currentDay) {
      cumTPV = 0;
      cumVol = 0;
      cumDevSq = 0;
      currentDay = day;
    }

    const tp = (c.high + c.low + c.close) / 3;
    const vol = c.volume > 0 ? c.volume : 1;

    cumTPV += tp * vol;
    cumVol += vol;

    const vwap = cumVol > 0 ? cumTPV / cumVol : tp;

    // Variance
    const dev = tp - vwap;
    cumDevSq += dev * dev * vol;
    const stdDev = cumVol > 0 ? Math.sqrt(cumDevSq / cumVol) : 0;

    results[i] = {
      vwap,
      upper1: vwap + stdDev,
      lower1: vwap - stdDev,
      upper2: vwap + 2 * stdDev,
      lower2: vwap - 2 * stdDev
    };
  }

  return results;
}

/**
 * High-level VWAP indicator with diagnostic metadata.
 * @param {Array<object>} candles
 * @returns {Array<object>}
 */
export function vwapIndicator(candles, anchorDaily = true) {
  if (!Array.isArray(candles)) return [];
  const vwapSeries = calculateVWAP(candles, anchorDaily);

  return candles.map((c, i) => {
    const item = vwapSeries[i];
    let trend = 'neutral';
    let signal = 'hold';

    if (item && item.vwap !== null) {
      if (c.close > item.upper1) trend = 'stretched_above_vwap';
      else if (c.close < item.lower1) trend = 'stretched_below_vwap';
      else if (c.close > item.vwap) trend = 'bullish_above_vwap';
      else trend = 'bearish_below_vwap';
    }

    return {
      value: item,
      signal,
      trend,
      timestamp: c.timestamp,
      warmupComplete: item !== null
    };
  });
}
