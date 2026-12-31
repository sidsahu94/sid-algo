/**
 * Market Structure Engine
 * Labels HH, HL, LH, LL from confirmed swings only.
 * Implements Trend State Machine (UPTREND, DOWNTREND, RANGE, TRANSITION).
 * Section 6.2 Specification
 */

import { detectFractalSwings } from './Swings.js';

export function analyzeStructure(candles, leftBars = 2, rightBars = 2) {
  if (!Array.isArray(candles) || candles.length < leftBars + rightBars + 3) {
    return {
      trend: 'RANGE',
      swings: [],
      labeledPoints: []
    };
  }

  const swings = detectFractalSwings(candles, leftBars, rightBars);
  const highs = swings.filter(s => s.kind === 'SWING_HIGH').sort((a, b) => a.eventTime - b.eventTime);
  const lows = swings.filter(s => s.kind === 'SWING_LOW').sort((a, b) => a.eventTime - b.eventTime);

  const labeled = [];

  // Label Highs (HH / LH)
  for (let i = 0; i < highs.length; i++) {
    const curr = highs[i];
    let label = 'HIGH';
    if (i > 0) {
      const prev = highs[i - 1];
      label = curr.price > prev.price ? 'HH' : 'LH';
    }
    labeled.push({ ...curr, structureLabel: label });
  }

  // Label Lows (HL / LL)
  for (let i = 0; i < lows.length; i++) {
    const curr = lows[i];
    let label = 'LOW';
    if (i > 0) {
      const prev = lows[i - 1];
      label = curr.price > prev.price ? 'HL' : 'LL';
    }
    labeled.push({ ...curr, structureLabel: label });
  }

  // Determine trend with hysteresis
  const lastHighs = labeled.filter(p => p.kind === 'SWING_HIGH').slice(-2);
  const lastLows = labeled.filter(p => p.kind === 'SWING_LOW').slice(-2);

  let trend = 'RANGE';

  if (lastHighs.length >= 2 && lastLows.length >= 2) {
    const isHigherHigh = lastHighs[1].structureLabel === 'HH';
    const isHigherLow = lastLows[1].structureLabel === 'HL';
    const isLowerHigh = lastHighs[1].structureLabel === 'LH';
    const isLowerLow = lastLows[1].structureLabel === 'LL';

    if (isHigherHigh && isHigherLow) {
      trend = 'UPTREND';
    } else if (isLowerHigh && isLowerLow) {
      trend = 'DOWNTREND';
    } else if (isHigherHigh && isLowerLow) {
      trend = 'TRANSITION';
    } else {
      trend = 'RANGE';
    }
  }

  return {
    trend,
    swings,
    labeledPoints: labeled.sort((a, b) => a.eventTime - b.eventTime)
  };
}
