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

export function calculateVolumeProfile(candles, buckets = 24, valueAreaPct = 0.70) {
  if (!Array.isArray(candles) || candles.length === 0) {
    return { poc: null, vah: null, val: null, totalVolume: 0, bins: [] };
  }
  let minLow = Infinity;
  let maxHigh = -Infinity;
  for (const c of candles) {
    if (c.low < minLow) minLow = c.low;
    if (c.high > maxHigh) maxHigh = c.high;
  }
  if (!Number.isFinite(minLow) || !Number.isFinite(maxHigh) || maxHigh <= minLow) {
    const mid = Number.isFinite(minLow) ? minLow : null;
    return { poc: mid, vah: mid, val: mid, totalVolume: 0, bins: [] };
  }

  const count = Math.max(4, buckets);
  const step = (maxHigh - minLow) / count;
  const bins = Array.from({ length: count }, (_, idx) => ({
    index: idx,
    low: minLow + idx * step,
    high: minLow + (idx + 1) * step,
    mid: minLow + (idx + 0.5) * step,
    volume: 0
  }));

  let totalVolume = 0;
  for (const c of candles) {
    const vol = Math.max(0, Number(c.volume || 0));
    totalVolume += vol;
    if (vol <= 0) continue;
    const lowIdx = Math.max(0, Math.min(count - 1, Math.floor((c.low - minLow) / step)));
    const highIdx = Math.max(lowIdx, Math.min(count - 1, Math.floor((c.high - minLow) / step)));
    const span = highIdx - lowIdx + 1;
    const share = vol / span;
    for (let b = lowIdx; b <= highIdx; b++) {
      bins[b].volume += share;
    }
  }

  let pocIdx = 0;
  for (let i = 1; i < count; i++) {
    if (bins[i].volume > bins[pocIdx].volume) pocIdx = i;
  }

  let accVol = bins[pocIdx].volume;
  let lowPtr = pocIdx;
  let highPtr = pocIdx;
  const targetVol = totalVolume * valueAreaPct;
  while (accVol < targetVol && (lowPtr > 0 || highPtr < count - 1)) {
    const nextLowVol = lowPtr > 0 ? bins[lowPtr - 1].volume : -1;
    const nextHighVol = highPtr < count - 1 ? bins[highPtr + 1].volume : -1;
    if (nextHighVol >= nextLowVol && highPtr < count - 1) {
      highPtr++;
      accVol += bins[highPtr].volume;
    } else if (lowPtr > 0) {
      lowPtr--;
      accVol += bins[lowPtr].volume;
    } else {
      break;
    }
  }

  return {
    poc: bins[pocIdx].mid,
    vah: bins[highPtr].high,
    val: bins[lowPtr].low,
    totalVolume,
    bins: bins.map(b => ({ low: b.low, high: b.high, mid: b.mid, volume: Number(b.volume.toFixed(2)) }))
  };
}

export function calculateAnchoredVWAP(candles, anchorIdx = 0) {
  if (!Array.isArray(candles) || candles.length === 0) return [];
  const start = Math.max(0, anchorIdx);
  const res = new Array(candles.length).fill(null);
  let cumPV = 0;
  let cumVol = 0;

  for (let i = start; i < candles.length; i++) {
    const c = candles[i];
    const tp = (c.high + c.low + c.close) / 3;
    const vol = Math.max(0, Number(c.volume || 0));
    cumPV += tp * vol;
    cumVol += vol;
    res[i] = {
      vwap: cumVol > 0 ? cumPV / cumVol : tp,
      timestamp: c.timestamp
    };
  }
  return res;
}

export function calculateCVD(candles) {
  if (!Array.isArray(candles) || candles.length === 0) return [];
  const res = new Array(candles.length);
  let cvd = 0;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const vol = Math.max(0, Number(c.volume || 0));
    const range = c.high - c.low;
    const clv = range > 0 ? ((2 * c.close - c.high - c.low) / range) : (c.close >= c.open ? 1 : -1);
    const delta = vol * clv;
    cvd += delta;
    res[i] = {
      delta: Number(delta.toFixed(2)),
      cvd: Number(cvd.toFixed(2)),
      timestamp: c.timestamp
    };
  }
  return res;
}
