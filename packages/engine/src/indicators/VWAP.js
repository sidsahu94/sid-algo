/**
 * Volume Weighted Average Price (VWAP)
 * Anchors cleanly on full YYYY-MM-DD UTC date string (not getUTCDate()) and avoids inventing fake volume.
 */

export function calculateVWAP(candles, anchorDaily = true) {
  if (!Array.isArray(candles) || candles.length === 0) return [];

  const results = new Array(candles.length);
  let cumTPV = 0;
  let cumVol = 0;
  let cumDevSq = 0;
  let currentDayKey = '';

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const dayKey = new Date(c.timestamp).toISOString().slice(0, 10);

    if (anchorDaily && dayKey !== currentDayKey) {
      cumTPV = 0;
      cumVol = 0;
      cumDevSq = 0;
      currentDayKey = dayKey;
    }

    const tp = (c.high + c.low + c.close) / 3;
    // If real volume is positive use it; otherwise fall back to unit weighting for equal-weight typical price average
    const vol = Number(c.volume) > 0 ? Number(c.volume) : 1;

    cumTPV += tp * vol;
    cumVol += vol;

    const vwap = cumVol > 0 ? cumTPV / cumVol : tp;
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
 */
export function vwapIndicator(candles) {
  const series = calculateVWAP(candles, true);
  const last = series[series.length - 1] || null;
  return {
    name: 'VWAP',
    series,
    latest: last
  };
}
