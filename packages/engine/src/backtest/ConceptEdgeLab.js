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

  // Average 5-bar return
  const fwd5 = forwardReturns[5] || [];
  const meanFwd5ATR = fwd5.length > 0 ? fwd5.reduce((a, b) => a + b, 0) / fwd5.length : 0;

  // Simple t-statistic & p-value approximation against null hypothesis of 0 return
  let pValue = 0.5;
  if (fwd5.length > 1) {
    const variance = fwd5.reduce((acc, v) => acc + Math.pow(v - meanFwd5ATR, 2), 0) / (fwd5.length - 1);
    const standardError = Math.sqrt(variance) / Math.sqrt(fwd5.length);
    if (standardError > 0) {
      const tStat = Math.abs(meanFwd5ATR / standardError);
      // Rough two-tailed p-value estimate
      pValue = Number((2 * (1 - normalCDF(tStat))).toFixed(4));
    }
  }

  const isEdgeSignificant = validEventsCount >= 30 && pValue < 0.05 && meanFwd5ATR > 0;

  return {
    n: validEventsCount,
    successRateOneR: Number(successRate.toFixed(2)),
    meanForward5BarATR: Number(meanFwd5ATR.toFixed(3)),
    pValue,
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

