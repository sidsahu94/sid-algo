/**
 * Extended Institutional Technical Indicators & Multi-Session Reference Levels
 * Supertrend, OBV, MFI, CCI, Williams %R, Keltner Channels, Donchian Channels, and PDH/PDL/PWH/PWL.
 */

import { calculateATR } from './ATR.js';
import { calculateEMA } from './EMA.js';

export function calculateOBV(candles) {
  if (!candles || candles.length === 0) return [];
  const res = [0];
  for (let i = 1; i < candles.length; i++) {
    const vol = Number(candles[i].volume || 0);
    if (candles[i].close > candles[i - 1].close) res.push(res[i - 1] + vol);
    else if (candles[i].close < candles[i - 1].close) res.push(res[i - 1] - vol);
    else res.push(res[i - 1]);
  }
  return res;
}

export function calculateMFI(candles, period = 14) {
  const n = candles.length;
  const res = new Array(n).fill(null);
  if (n <= period) return res;

  const tp = candles.map(c => (c.high + c.low + c.close) / 3);
  const mf = tp.map((t, i) => t * Math.max(0, Number(candles[i].volume || 0)));

  for (let i = period; i < n; i++) {
    let posFlow = 0;
    let negFlow = 0;
    for (let j = i - period + 1; j <= i; j++) {
      if (tp[j] > tp[j - 1]) posFlow += mf[j];
      else if (tp[j] < tp[j - 1]) negFlow += mf[j];
    }
    if (posFlow === 0 && negFlow === 0) {
      // Perfectly flat money flow carries no directional information.
      res[i] = 50;
    } else if (negFlow === 0) {
      res[i] = 100;
    } else {
      const ratio = posFlow / negFlow;
      res[i] = Number((100 - 100 / (1 + ratio)).toFixed(2));
    }
  }
  return res;
}

export function calculateCCI(candles, period = 20) {
  const n = candles.length;
  const res = new Array(n).fill(null);
  if (n < period) return res;
  const tp = candles.map(c => (c.high + c.low + c.close) / 3);

  for (let i = period - 1; i < n; i++) {
    const slice = tp.slice(i - period + 1, i + 1);
    const mean = slice.reduce((a, b) => a + b, 0) / period;
    const meanDev = slice.reduce((a, b) => a + Math.abs(b - mean), 0) / period;
    res[i] = meanDev === 0 ? 0 : Number(((tp[i] - mean) / (0.015 * meanDev)).toFixed(2));
  }
  return res;
}

export function calculateWilliamsR(candles, period = 14) {
  const n = candles.length;
  const res = new Array(n).fill(null);
  if (n < period) return res;
  for (let i = period - 1; i < n; i++) {
    const slice = candles.slice(i - period + 1, i + 1);
    const hi = Math.max(...slice.map(c => c.high));
    const lo = Math.min(...slice.map(c => c.low));
    res[i] = hi === lo ? -50 : Number((((hi - candles[i].close) / (hi - lo)) * -100).toFixed(2));
  }
  return res;
}

export function calculateDonchianChannels(candles, period = 20) {
  const n = candles.length;
  const res = new Array(n).fill(null);
  if (n < period) return res;
  for (let i = period - 1; i < n; i++) {
    const slice = candles.slice(i - period + 1, i + 1);
    const upper = Math.max(...slice.map(c => c.high));
    const lower = Math.min(...slice.map(c => c.low));
    res[i] = { upper, lower, middle: (upper + lower) / 2 };
  }
  return res;
}

export function calculateKeltnerChannels(candles, period = 20, multiplier = 2.0) {
  const ema = calculateEMA(candles.map(c => c.close), period);
  const atr = calculateATR(candles, period);
  return candles.map((_, i) => {
    if (ema[i] == null || atr[i] == null) return null;
    return {
      middle: ema[i],
      upper: ema[i] + multiplier * atr[i],
      lower: ema[i] - multiplier * atr[i]
    };
  });
}

export function calculateSupertrend(candles, period = 10, multiplier = 3.0) {
  const n = candles.length;
  const res = new Array(n).fill(null);
  if (n < period + 2) return res;
  const atr = calculateATR(candles, period);

  let finalUpper = 0;
  let finalLower = 0;
  let direction = 'bull';

  for (let i = 0; i < n; i++) {
    if (atr[i] == null) continue;
    const hl2 = (candles[i].high + candles[i].low) / 2;
    const basicUpper = hl2 + multiplier * atr[i];
    const basicLower = hl2 - multiplier * atr[i];

    if (res[i - 1] == null) {
      finalUpper = basicUpper;
      finalLower = basicLower;
      direction = candles[i].close >= hl2 ? 'bull' : 'bear';
    } else {
      const prevClose = candles[i - 1].close;
      finalUpper = (basicUpper < finalUpper || prevClose > finalUpper) ? basicUpper : finalUpper;
      finalLower = (basicLower > finalLower || prevClose < finalLower) ? basicLower : finalLower;

      if (direction === 'bull' && candles[i].close < finalLower) direction = 'bear';
      else if (direction === 'bear' && candles[i].close > finalUpper) direction = 'bull';
    }

    res[i] = {
      direction,
      value: direction === 'bull' ? finalLower : finalUpper,
      upper: finalUpper,
      lower: finalLower
    };
  }
  return res;
}

export function extractSessionLevels(candles) {
  if (!candles || candles.length === 0) return { pdh: null, pdl: null, pwh: null, pwl: null };
  const byDay = new Map();
  for (const c of candles) {
    const d = new Date(c.timestamp).toISOString().slice(0, 10);
    if (!byDay.has(d)) byDay.set(d, { high: c.high, low: c.low, close: c.close });
    else {
      const cur = byDay.get(d);
      cur.high = Math.max(cur.high, c.high);
      cur.low = Math.min(cur.low, c.low);
      cur.close = c.close;
    }
  }
  const days = Array.from(byDay.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  const prevDay = days.length >= 2 ? days[days.length - 2][1] : days[days.length - 1][1];
  const weekSlice = days.slice(-7, -1);
  const pwh = weekSlice.length > 0 ? Math.max(...weekSlice.map(d => d[1].high)) : prevDay.high;
  const pwl = weekSlice.length > 0 ? Math.min(...weekSlice.map(d => d[1].low)) : prevDay.low;
  return {
    pdh: prevDay.high,
    pdl: prevDay.low,
    pdc: prevDay.close,
    pwh,
    pwl
  };
}

export function calculateWMA(values, period) {
  const n = values.length;
  const res = new Array(n).fill(null);
  if (n < period || period < 1) return res;
  const denom = (period * (period + 1)) / 2;
  for (let i = period - 1; i < n; i++) {
    let sum = 0;
    for (let j = 0; j < period; j++) {
      sum += values[i - period + 1 + j] * (j + 1);
    }
    res[i] = sum / denom;
  }
  return res;
}

export function calculateHMA(closes, period = 16) {
  const half = Math.max(1, Math.floor(period / 2));
  const sqrtP = Math.max(1, Math.round(Math.sqrt(period)));
  const wHalf = calculateWMA(closes, half);
  const wFull = calculateWMA(closes, period);
  const diff = closes.map((_, i) => (wHalf[i] != null && wFull[i] != null ? 2 * wHalf[i] - wFull[i] : 0));
  const raw = calculateWMA(diff, sqrtP);
  return raw.map((v, i) => (i < period + sqrtP - 2 ? null : v));
}

export function calculateVWMA(candles, period = 20) {
  const n = candles.length;
  const res = new Array(n).fill(null);
  if (n < period) return res;
  for (let i = period - 1; i < n; i++) {
    let pv = 0;
    let v = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const vol = Math.max(1, Number(candles[j].volume || 0));
      pv += candles[j].close * vol;
      v += vol;
    }
    res[i] = v > 0 ? pv / v : candles[i].close;
  }
  return res;
}

export function calculateROC(closes, period = 12) {
  const n = closes.length;
  const res = new Array(n).fill(null);
  for (let i = period; i < n; i++) {
    const prev = closes[i - period];
    res[i] = prev > 0 ? Number((((closes[i] - prev) / prev) * 100).toFixed(2)) : 0;
  }
  return res;
}

export function calculateCMF(candles, period = 20) {
  const n = candles.length;
  const res = new Array(n).fill(null);
  if (n < period) return res;
  for (let i = period - 1; i < n; i++) {
    let mfvSum = 0;
    let volSum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const c = candles[j];
      const hl = c.high - c.low;
      const mult = hl > 0 ? ((c.close - c.low) - (c.high - c.close)) / hl : 0;
      const vol = Math.max(0, Number(c.volume || 0));
      mfvSum += mult * vol;
      volSum += vol;
    }
    res[i] = volSum > 0 ? Number((mfvSum / volSum).toFixed(3)) : 0;
  }
  return res;
}

export function calculateParabolicSAR(candles, step = 0.02, maxStep = 0.2) {
  const n = candles.length;
  const res = new Array(n).fill(null);
  if (n < 5) return res;

  let isUp = candles[1].close >= candles[0].close;
  let sar = isUp ? candles[0].low : candles[0].high;
  let ep = isUp ? candles[1].high : candles[1].low;
  let af = step;

  for (let i = 1; i < n; i++) {
    const cur = candles[i];
    sar = sar + af * (ep - sar);
    if (isUp) {
      sar = Math.min(sar, candles[i - 1].low, i > 1 ? candles[i - 2].low : candles[i - 1].low);
      if (cur.low < sar) {
        isUp = false;
        sar = ep;
        ep = cur.low;
        af = step;
      } else {
        if (cur.high > ep) {
          ep = cur.high;
          af = Math.min(maxStep, af + step);
        }
      }
    } else {
      sar = Math.max(sar, candles[i - 1].high, i > 1 ? candles[i - 2].high : candles[i - 1].high);
      if (cur.high > sar) {
        isUp = true;
        sar = ep;
        ep = cur.high;
        af = step;
      } else {
        if (cur.low < ep) {
          ep = cur.low;
          af = Math.min(maxStep, af + step);
        }
      }
    }
    res[i] = { sar, direction: isUp ? 'bull' : 'bear' };
  }
  return res;
}

export function calculateClassicPivots(sessionLevels) {
  if (!sessionLevels?.pdh || !sessionLevels?.pdl || !sessionLevels?.pdc) return null;
  const pp = (sessionLevels.pdh + sessionLevels.pdl + sessionLevels.pdc) / 3;
  const r1 = 2 * pp - sessionLevels.pdl;
  const s1 = 2 * pp - sessionLevels.pdh;
  const r2 = pp + (sessionLevels.pdh - sessionLevels.pdl);
  const s2 = pp - (sessionLevels.pdh - sessionLevels.pdl);
  return { pp, r1, r2, s1, s2 };
}

export function detectOpeningGaps(candles) {
  if (!candles || candles.length < 2) return { ndog: null, nwog: null };
  let ndog = null;
  let nwog = null;
  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1];
    const cur = candles[i];
    const prevDay = new Date(prev.timestamp).toISOString().slice(0, 10);
    const curDay = new Date(cur.timestamp).toISOString().slice(0, 10);
    if (prevDay !== curDay && Math.abs(cur.open - prev.close) > 0) {
      const gap = {
        high: Math.max(prev.close, cur.open),
        low: Math.min(prev.close, cur.open),
        ce: (prev.close + cur.open) / 2,
        timestamp: cur.timestamp
      };
      ndog = gap;
      const prevDow = new Date(prev.timestamp).getUTCDay();
      const curDow = new Date(cur.timestamp).getUTCDay();
      if (curDow < prevDow || (cur.timestamp - prev.timestamp) > 40 * 3600000) {
        nwog = gap;
      }
    }
  }
  return { ndog, nwog };
}

function emaNullable(values, period) {
  const out = new Array(values.length).fill(null);
  const k = 2 / (period + 1);
  let seedSum = 0;
  let validCount = 0;
  let ema = null;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) continue;
    if (ema === null) {
      seedSum += v;
      validCount++;
      if (validCount === period) {
        ema = seedSum / period;
        out[i] = ema;
      }
    } else {
      ema = v * k + ema * (1 - k);
      out[i] = ema;
    }
  }
  return out;
}

export function calculateAroon(candles, period = 25) {
  const n = candles?.length || 0;
  const res = new Array(n).fill(null);
  if (n <= period) return res;

  for (let i = period; i < n; i++) {
    let highIdx = i - period;
    let lowIdx = i - period;
    for (let j = i - period + 1; j <= i; j++) {
      if (candles[j].high >= candles[highIdx].high) highIdx = j;
      if (candles[j].low <= candles[lowIdx].low) lowIdx = j;
    }
    const aroonUp = Number((((period - (i - highIdx)) / period) * 100).toFixed(2));
    const aroonDown = Number((((period - (i - lowIdx)) / period) * 100).toFixed(2));
    res[i] = {
      up: aroonUp,
      down: aroonDown,
      oscillator: Number((aroonUp - aroonDown).toFixed(2))
    };
  }
  return res;
}

export function calculateTSI(closes, longPeriod = 25, shortPeriod = 13, signalPeriod = 13) {
  const n = closes?.length || 0;
  const res = new Array(n).fill(null);
  if (n < longPeriod + shortPeriod + 2) return res;

  const mom = new Array(n).fill(null);
  const absMom = new Array(n).fill(null);
  for (let i = 1; i < n; i++) {
    const d = closes[i] - closes[i - 1];
    mom[i] = d;
    absMom[i] = Math.abs(d);
  }

  const ema1Mom = emaNullable(mom, longPeriod);
  const ema2Mom = emaNullable(ema1Mom, shortPeriod);
  const ema1Abs = emaNullable(absMom, longPeriod);
  const ema2Abs = emaNullable(ema1Abs, shortPeriod);

  const rawTsi = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    if (ema2Mom[i] != null && ema2Abs[i] != null) {
      rawTsi[i] = ema2Abs[i] > 0 ? (100 * ema2Mom[i]) / ema2Abs[i] : 0;
    }
  }
  const signal = emaNullable(rawTsi, signalPeriod);

  for (let i = 0; i < n; i++) {
    if (rawTsi[i] != null) {
      res[i] = {
        tsi: Number(rawTsi[i].toFixed(2)),
        signal: signal[i] != null ? Number(signal[i].toFixed(2)) : null
      };
    }
  }
  return res;
}

export function calculateAwesomeOscillator(candles) {
  const n = candles?.length || 0;
  const res = new Array(n).fill(null);
  if (n < 34) return res;

  const med = candles.map(c => (c.high + c.low) / 2);
  let sum5 = 0;
  let sum34 = 0;
  for (let i = 0; i < n; i++) {
    sum5 += med[i];
    sum34 += med[i];
    if (i >= 5) sum5 -= med[i - 5];
    if (i >= 34) sum34 -= med[i - 34];
    if (i >= 33) {
      res[i] = Number(((sum5 / 5) - (sum34 / 34)).toFixed(6));
    }
  }
  return res;
}

