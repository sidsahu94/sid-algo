/**
 * Volume & Volume Spread Analysis (VSA) Engine
 * Section 6.7 Specification
 * Calculates RVOL, Volume Spikes, and VSA anomaly signals (No Demand, No Supply, Stopping Volume).
 */

export function analyzeVolume(candles, lookback = 20, volumeType = 'TICK') {
  if (!Array.isArray(candles) || candles.length < lookback) return [];

  const results = new Array(candles.length);

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];

    if (i < lookback - 1) {
      results[i] = {
        rvol: 1.0,
        classification: 'NORMAL',
        vsaSignal: null,
        volumeType,
        timestamp: c.timestamp
      };
      continue;
    }

    // Rolling volume average
    let sumVol = 0;
    for (let j = i - lookback + 1; j <= i; j++) {
      sumVol += candles[j].volume;
    }
    const avgVol = sumVol / lookback || 1;
    const rvol = Number((c.volume / avgVol).toFixed(2));

    let classification = 'NORMAL';
    if (rvol >= 2.0) classification = 'SPIKE';
    else if (rvol >= 1.3) classification = 'EXPANSION';
    else if (rvol <= 0.7) classification = 'CONTRACTION';

    // VSA Analysis
    let vsaSignal = null;
    const isBull = c.close >= c.open;
    const range = c.high - c.low;
    const lowerWick = Math.min(c.open, c.close) - c.low;

    if (isBull && rvol < 0.75) {
      vsaSignal = 'NO_DEMAND'; // Up-bar lacking buyer volume
    } else if (!isBull && rvol < 0.75) {
      vsaSignal = 'NO_SUPPLY'; // Down-bar lacking seller pressure
    } else if (!isBull && rvol >= 2.0 && lowerWick >= 0.4 * range) {
      vsaSignal = 'STOPPING_VOLUME'; // Heavy volume absorbing sell pressure
    } else if (rvol >= 2.5) {
      vsaSignal = 'CLIMAX_VOLUME'; // Exhaustion or institutional transfer
    }

    results[i] = {
      rvol,
      classification,
      vsaSignal,
      volumeType,
      timestamp: c.timestamp
    };
  }

  return results;
}
