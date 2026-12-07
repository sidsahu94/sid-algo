/**
 * Fair Value Gap (FVG) Engine
 * 3-candle imbalance detection with Consequent Encroachment and monotonic fill lifecycle.
 */

import { calculateATR } from '../indicators/ATR.js';

export function detectFVG(candles, minSizeATR = 0.2, atrPeriod = 14) {
  if (!Array.isArray(candles) || candles.length < 3) return [];

  const atrSeries = calculateATR(candles, atrPeriod);
  const fvgs = [];

  for (let i = 2; i < candles.length; i++) {
    const bar1 = candles[i - 2];
    const bar2 = candles[i - 1];
    const bar3 = candles[i];
    const atr = atrSeries[i] || (bar2.high - bar2.low) || 1.0;
    const minThreshold = atr * minSizeATR;
    const knownAt = bar3.closeTime !== undefined ? bar3.closeTime : bar3.timestamp;

    if (bar3.low > bar1.high) {
      const gapSize = bar3.low - bar1.high;
      if (gapSize >= minThreshold) {
        const ce = (bar3.low + bar1.high) / 2;
        fvgs.push({
          id: `fvg_bull_${bar2.timestamp}`,
          kind: 'FAIR_VALUE_GAP',
          direction: 'bull',
          timeframe: bar2.timeframe || '1m',
          eventTime: bar2.timestamp,
          knownAt,
          confirmedLater: false,
          zone: { high: bar3.low, low: bar1.high },
          size: Number(gapSize.toFixed(4)),
          consequentEncroachment: Number(ce.toFixed(4)),
          state: 'FRESH',
          barIndex: i
        });
      }
    }

    if (bar1.low > bar3.high) {
      const gapSize = bar1.low - bar3.high;
      if (gapSize >= minThreshold) {
        const ce = (bar1.low + bar3.high) / 2;
        fvgs.push({
          id: `fvg_bear_${bar2.timestamp}`,
          kind: 'FAIR_VALUE_GAP',
          direction: 'bear',
          timeframe: bar2.timeframe || '1m',
          eventTime: bar2.timestamp,
          knownAt,
          confirmedLater: false,
          zone: { high: bar1.low, low: bar3.high },
          size: Number(gapSize.toFixed(4)),
          consequentEncroachment: Number(ce.toFixed(4)),
          state: 'FRESH',
          barIndex: i
        });
      }
    }
  }

  for (const fvg of fvgs) {
    for (let i = fvg.barIndex + 1; i < candles.length; i++) {
      const c = candles[i];

      if (fvg.direction === 'bull') {
        if (c.close < fvg.zone.low) {
          fvg.state = 'INVALIDATED';
          fvg.isInversion = true;
          break;
        } else if (c.low <= fvg.zone.low) {
          fvg.state = 'FILLED';
          break;
        } else if (fvg.state === 'FRESH' && c.low <= fvg.consequentEncroachment) {
          fvg.state = 'PARTIALLY_FILLED';
        }
        } else if (fvg.direction === 'bear') {
        if (c.close > fvg.zone.high) {
          fvg.state = 'INVALIDATED';
          fvg.isInversion = true;
          break;
        } else if (c.high >= fvg.zone.high) {
          fvg.state = 'FILLED';
          break;
        } else if (fvg.state === 'FRESH' && c.high >= fvg.consequentEncroachment) {
          fvg.state = 'PARTIALLY_FILLED';
        }
      }
    }
  }

  return fvgs;
}

/**
 * Balanced Price Range (BPR): overlap between opposite-direction Fair Value Gaps.
 */
export function detectBPR(fvgs = []) {
  if (!Array.isArray(fvgs) || fvgs.length < 2) return [];
  const bulls = fvgs.filter(f => f.direction === 'bull' && f.state !== 'FILLED');
  const bears = fvgs.filter(f => f.direction === 'bear' && f.state !== 'FILLED');
  const bprs = [];
  const seen = new Set();

  for (const bull of bulls) {
    for (const bear of bears) {
      const low = Math.max(bull.zone.low, bear.zone.low);
      const high = Math.min(bull.zone.high, bear.zone.high);
      if (low < high) {
        const key = `${bull.id}:${bear.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        bprs.push({
          id: `bpr_${bull.eventTime}_${bear.eventTime}`,
          kind: 'BALANCED_PRICE_RANGE',
          zone: { high, low },
          ce: Number(((high + low) / 2).toFixed(4)),
          knownAt: Math.max(bull.knownAt, bear.knownAt),
          bullFvgId: bull.id,
          bearFvgId: bear.id
        });
      }
    }
  }
  return bprs;
}
