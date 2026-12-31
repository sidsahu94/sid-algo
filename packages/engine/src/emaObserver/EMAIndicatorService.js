/**
 * EMA Indicator Service (10 EMA & 200 EMA MAGNETIC LINE)
 * Enforces strict chronological ordering, duplicate timestamp removal, gap tracking,
 * and warmup gates so incomplete EMA series are never displayed as valid.
 */

import { calculateEMA } from '../indicators/EMA.js';
import { TIMEFRAME_MS } from '@trading-platform/shared';

export const EMA_OBSERVER_DEFAULTS = Object.freeze({
  ema10Period: 10,
  ema10Name: '10 EMA',
  ema10Color: '#ef4444',
  ema200Period: 200,
  ema200Name: 'MAGNETIC LINE',
  ema200Color: '#ffffff'
});

export function prepareChronologicalCandles(rawCandles = [], timeframe = '5m') {
  if (!Array.isArray(rawCandles) || rawCandles.length === 0) {
    return { candles: [], duplicateCount: 0, invalidCount: 0, outOfOrderCount: 0, gapCount: 0 };
  }

  const byTs = new Map();
  let duplicateCount = 0;
  let invalidCount = 0;
  let outOfOrderCount = 0;
  let prevRawTs = -Infinity;

  for (const c of rawCandles) {
    if (!c || !Number.isFinite(c.timestamp)) {
      invalidCount++;
      continue;
    }
    const open = Number(c.open);
    const high = Number(c.high);
    const low = Number(c.low);
    const close = Number(c.close);
    if (
      !Number.isFinite(open) || !Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close)
      || open <= 0 || high <= 0 || low <= 0 || close <= 0
      || high < low || open > high || open < low || close > high || close < low
    ) {
      invalidCount++;
      continue;
    }
    if (c.timestamp < prevRawTs) outOfOrderCount++;
    prevRawTs = c.timestamp;

    const normalized = {
      ...c,
      open,
      high,
      low,
      close,
      volume: Number.isFinite(Number(c.volume)) ? Number(c.volume) : 0,
      timestamp: Number(c.timestamp),
      state: c.state === 'FORMING' ? 'FORMING' : 'CLOSED'
    };

    const existingDup = byTs.get(c.timestamp);
    if (existingDup) {
      duplicateCount++;
      // Preserve an authoritative CLOSED candle over an incoming FORMING bar
      if (existingDup.state === 'CLOSED' && normalized.state === 'FORMING') {
        continue;
      }
      if (existingDup.state === normalized.state && (existingDup.tickCount || 0) > (normalized.tickCount || 0)) {
        continue;
      }
    }
    byTs.set(c.timestamp, normalized);
  }

  const candles = Array.from(byTs.values()).sort((a, b) => a.timestamp - b.timestamp);
  const stepMs = TIMEFRAME_MS[timeframe] || 300000;
  let gapCount = 0;
  for (let i = 1; i < candles.length; i++) {
    if (candles[i].timestamp - candles[i - 1].timestamp > stepMs * 1.5) {
      gapCount++;
    }
  }

  return { candles, duplicateCount, invalidCount, outOfOrderCount, gapCount };
}

export class EMAIndicatorService {
  /**
   * Computes standard SMA-seeded 10 EMA (Red) and 200 EMA MAGNETIC LINE (White).
   * Returns explicit warmup flags when historical bars are fewer than required period.
   */
  calculate(rawCandles = [], options = {}) {
    const timeframe = options.timeframe || '5m';
    const allowCustom = Boolean(options.allowPeriodCustomization);
    const period10 = allowCustom && Number(options.ema10Period) >= 2
      ? Math.round(Number(options.ema10Period))
      : EMA_OBSERVER_DEFAULTS.ema10Period;
    const period200 = allowCustom && Number(options.ema200Period) >= 10
      ? Math.round(Number(options.ema200Period))
      : EMA_OBSERVER_DEFAULTS.ema200Period;

    const modifiedConfig = period10 !== EMA_OBSERVER_DEFAULTS.ema10Period || period200 !== EMA_OBSERVER_DEFAULTS.ema200Period;

    const prepared = prepareChronologicalCandles(rawCandles, timeframe);
    const { candles } = prepared;
    const closes = candles.map((c) => c.close);

    const ema10Series = calculateEMA(closes, period10);
    const ema200Series = calculateEMA(closes, period200);

    const n = candles.length;
    const latest10 = n > 0 ? ema10Series[n - 1] : null;
    const prev10 = n > 1 ? ema10Series[n - 2] : null;
    const latest200 = n > 0 ? ema200Series[n - 1] : null;
    const prev200 = n > 1 ? ema200Series[n - 2] : null;

    return {
      timeframe,
      barsCount: n,
      candles,
      diagnostics: {
        duplicateCount: prepared.duplicateCount,
        invalidCount: prepared.invalidCount,
        outOfOrderCount: prepared.outOfOrderCount,
        gapCount: prepared.gapCount
      },
      modifiedConfig,
      ema10: {
        id: 'EMA_10',
        name: EMA_OBSERVER_DEFAULTS.ema10Name,
        period: period10,
        color: EMA_OBSERVER_DEFAULTS.ema10Color,
        available: latest10 !== null && Number.isFinite(latest10),
        warmingUp: n < period10,
        requiredBars: period10,
        value: latest10 !== null ? Number(latest10.toFixed(6)) : null,
        prevValue: prev10 !== null ? Number(prev10.toFixed(6)) : null,
        series: ema10Series
      },
      ema200: {
        id: 'EMA_200',
        name: EMA_OBSERVER_DEFAULTS.ema200Name,
        period: period200,
        color: EMA_OBSERVER_DEFAULTS.ema200Color,
        available: latest200 !== null && Number.isFinite(latest200),
        warmingUp: n < period200,
        requiredBars: period200,
        value: latest200 !== null ? Number(latest200.toFixed(6)) : null,
        prevValue: prev200 !== null ? Number(prev200.toFixed(6)) : null,
        series: ema200Series
      }
    };
  }
}
