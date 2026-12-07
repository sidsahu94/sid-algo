/**
 * Concept Edge Lab
 * Section 9.5 Specification
 * Event study measuring empirical forward expectancy and statistical significance (p-value, n)
 * for discretionary heuristics (Order Blocks, Sweeps, FVGs, Patterns).
 */

import { calculateATR } from '../indicators/ATR.js';

export function runEventStudy(candles, events, forwardBars = [1, 3, 5, 10], atrPeriod = 14) {
  if (!Array.isArray(candles) || !Array.isArray(events) || events.length === 0) {
    return {
      status: 'NO_EVENTS',
      n: 0,
      effectSize: 0,
      pValue: 1.0,
      conclusion: 'No measurable edge on this sample (0 occurrences)'
    };
  }

  const atrSeries = calculateATR(candles, atrPeriod);
  const forwardReturns = { 1: [], 3: [], 5: [], 10: [] };
  let reachedPlusOneBeforeMinusOne = 0;
  let validEventsCount = 0;

  for (const ev of events) {
    const idx = candles.findIndex(c => c.timestamp >= ev.knownAt);
    if (idx === -1 || idx >= candles.length - 10) continue;

    validEventsCount++;
    const entryPrice = candles[idx].close;
    const atr = atrSeries[idx] || (candles[idx].high - candles[idx].low) || 1.0;
    const isBull = ev.direction === 'bull';

    // Track forward returns in ATR units
    for (const horizon of forwardBars) {
      const exitBar = candles[idx + horizon];
      if (exitBar) {
        const delta = isBull ? (exitBar.close - entryPrice) : (entryPrice - exitBar.close);
        const atrReturn = delta / atr;
        forwardReturns[horizon].push(atrReturn);
      }
    }

    // Measure rate of +1R before -1R (1 ATR move)
    let hitPlusOne = false;
    let hitMinusOne = false;

    for (let k = idx + 1; k <= Math.min(candles.length - 1, idx + 10); k++) {
      const bar = candles[k];
      const maxFavorable = isBull ? (bar.high - entryPrice) : (entryPrice - bar.low);
      const maxAdverse = isBull ? (entryPrice - bar.low) : (bar.high - entryPrice);

      if (maxAdverse >= 1.0 * atr) {
        hitMinusOne = true;
        break;
      }
      if (maxFavorable >= 1.0 * atr) {
        hitPlusOne = true;
        break;
      }
    }

    if (hitPlusOne && !hitMinusOne) {
      reachedPlusOneBeforeMinusOne++;
    }
  }

  if (validEventsCount === 0) {
    return {
      status: 'NO_VALID_HORIZONS',
      n: 0,
      effectSize: 0,
      pValue: 1.0,
      conclusion: 'No measurable edge on this sample'
    };
  }

  const successRate = (reachedPlusOneBeforeMinusOne / validEventsCount) * 100;

  const evalSeries = (vals) => {
    const n = vals.length;
    if (n === 0) return { n: 0, meanATR: 0, winRate: 0, pValue: 1.0 };
    const mean = vals.reduce((a, b) => a + b, 0) / n;
    const wins = vals.filter(v => v > 0).length;
    let pVal = 0.5;
    if (n > 1) {
      const variance = vals.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / (n - 1);
      const se = Math.sqrt(variance) / Math.sqrt(n);
      if (se > 0) {
        const tStat = Math.abs(mean / se);
        pVal = Number((2 * (1 - normalCDF(tStat))).toFixed(4));
      }
    }
    return {
      n,
      meanATR: Number(mean.toFixed(3)),
      winRate: Number(((wins / n) * 100).toFixed(1)),
      pValue: pVal
    };
  };

  const horizons = {};
  for (const h of forwardBars) {
    horizons[h] = evalSeries(forwardReturns[h] || []);
  }

  // Average 5-bar return (or first horizon if 5 not requested)
  const primaryStats = horizons[5] || horizons[forwardBars[0]] || { meanATR: 0, pValue: 0.5 };
  const meanFwd5ATR = primaryStats.meanATR;
  const pValue = primaryStats.pValue;

  const isEdgeSignificant = validEventsCount >= 30 && pValue < 0.05 && meanFwd5ATR > 0;

  return {
    n: validEventsCount,
    successRateOneR: Number(successRate.toFixed(2)),
    meanForward5BarATR: meanFwd5ATR,
    pValue,
    horizons,
    isEdgeSignificant,
    conclusion: validEventsCount < 30
      ? `Insufficient sample (n=${validEventsCount} < 30). Inconclusive.`
      : isEdgeSignificant
      ? `Statistically measurable positive edge detected (n=${validEventsCount}, p=${pValue}).`
      : `No statistically significant edge on this sample (n=${validEventsCount}, p=${pValue}).`
  };
}

function normalCDF(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp(-x * x / 2);
  const prob = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - prob : prob;
}

export const ConceptEdgeLab = {
  runEventStudy,
  evaluateConceptEdge: runEventStudy
};

