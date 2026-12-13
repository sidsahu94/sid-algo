/**
 * Independent Observation Detectors for Shubham Gadekar's Strategy:
 * "10 EMA REJECTION + 200 EMA MAGNETIC LINE"
 *
 * Strictly market observation & structural classification ONLY.
 * Zero BUY/SELL signals, zero entry/SL/TP generation, zero trade execution.
 */

import { getSymbolSpec } from '@trading-platform/shared';
import { classifyCandleBehaviour } from './CandleBehaviourAnalyzer.js';

function pctDiff(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return null;
  return ((a - b) / b) * 100;
}

export class EMAProximityDetector {
  evaluate({ candle, prevCandle, price, emaValue, emaPrevValue, label = '10 EMA', config = {} }) {
    if (!candle || !Number.isFinite(emaValue) || emaValue <= 0) return null;
    const refPrice = Number.isFinite(price) ? price : candle.close;
    const proximityPct = Number(config.proximityPct) || 0.20;
    const touchTolerancePct = Number(config.touchTolerancePct) || 0.03;

    const absDist = Math.abs(refPrice - emaValue);
    const distPct = Math.abs(pctDiff(refPrice, emaValue));

    if (distPct <= touchTolerancePct || distPct > proximityPct) return null;

    // Confirm moving towards or lingering inside proximity zone
    const prevRef = prevCandle?.close;
    const prevDistPct = Number.isFinite(prevRef) && Number.isFinite(emaPrevValue) && emaPrevValue > 0
      ? Math.abs(pctDiff(prevRef, emaPrevValue))
      : null;

    const movingTowards = prevDistPct === null || distPct <= prevDistPct + touchTolerancePct;
    if (!movingTowards) return null;

    return {
      category: label === 'MAGNETIC LINE' ? 'MAGNETIC_LINE' : '10EMA',
      eventType: label === 'MAGNETIC LINE' ? 'MAGNETIC_LINE_APPROACH' : 'APPROACHING_10_EMA',
      state: 'DETECTED',
      sideBias: refPrice > emaValue ? 'FROM_ABOVE' : 'FROM_BELOW',
      absDistance: Number(absDist.toFixed(6)),
      pctDistance: Number(distPct.toFixed(4)),
      details: `Price (${refPrice}) entered ${proximityPct}% proximity zone of ${label} (${emaValue.toFixed(4)}).`
    };
  }
}

export class EMATouchDetector {
  evaluate({ candle, price, emaValue, label = '10 EMA', config = {}, eligibleForFreshRetest = false }) {
    if (!candle || !Number.isFinite(emaValue) || emaValue <= 0) return null;
    const refPrice = Number.isFinite(price) ? price : candle.close;
    const touchTolerancePct = Number(config.touchTolerancePct) || 0.03;
    const tolAbs = emaValue * (touchTolerancePct / 100);

    const rangeIntersects = candle.low <= emaValue + tolAbs && candle.high >= emaValue - tolAbs;
    const tickTouches = Math.abs(refPrice - emaValue) <= tolAbs;

    if (!rangeIntersects && !tickTouches) return null;

    const isForming = candle.state === 'FORMING';
    const isFreshRetest = label === '10 EMA' && Boolean(eligibleForFreshRetest);
    return {
      category: label === 'MAGNETIC LINE' ? 'MAGNETIC_LINE' : '10EMA',
      eventType: label === 'MAGNETIC LINE'
        ? 'MAGNETIC_LINE_TOUCH'
        : (isFreshRetest ? 'FRESH_RETEST_10_EMA' : 'TOUCHING_10_EMA'),
      state: isForming ? 'FORMING' : 'CONFIRMED',
      sideBias: candle.close >= emaValue ? 'ABOVE_CLOSE' : 'BELOW_CLOSE',
      details: `${isForming ? 'Intrabar' : 'Closed candle'} ${isFreshRetest ? 'fresh retest following prior zone exit' : 'high/low'} [${candle.low} - ${candle.high}] intersected ${label} (${emaValue.toFixed(4)}).`
    };
  }
}

export class EMARejectionDetector {
  evaluate({ candles, index = -1, emaValue, emaName = '10 EMA', config = {} }) {
    if (!Array.isArray(candles) || candles.length === 0 || !Number.isFinite(emaValue) || emaValue <= 0) return null;
    const idx = index < 0 ? candles.length + index : index;
    const candle = candles[idx];
    if (!candle) return null;

    const behaviour = classifyCandleBehaviour(candles, idx, config);
    if (!behaviour || behaviour.totalRange <= 0) return null;

    const touchTolerancePct = Number(config.touchTolerancePct) || 0.03;
    const proxBuffer = emaValue * ((Number(config.proximityPct) || 0.20) / 100);
    const tolAbs = Math.max(emaValue * (touchTolerancePct / 100), proxBuffer * 0.5);
    const wickRatioMin = Number(config.rejectionWickRatio) || 1.5;
    const requireFollowThrough = Boolean(config.requireFollowThrough);
    const isForming = candle.state === 'FORMING';
    const category = emaName === 'MAGNETIC LINE' ? 'MAGNETIC_LINE' : '10EMA';

    const { lowerWick, upperWick, bodySize, totalRange, closingPosition, direction } = behaviour;
    const refBody = Math.max(bodySize, totalRange * 0.05);

    // Bullish rejection: wick dipped to/through EMA and closed back at/above EMA
    const testedBullSide = candle.low <= emaValue + tolAbs && candle.close >= emaValue - tolAbs * 0.25;
    if (testedBullSide && lowerWick >= totalRange * 0.25) {
      const strongWick = lowerWick >= wickRatioMin * refBody && closingPosition >= 0.60;
      const strongClose = direction === 'BULLISH' && closingPosition >= 0.68 && lowerWick > upperWick;

      if (strongWick || strongClose) {
        const classification = isForming
          ? 'POTENTIAL_BULLISH_REJECTION'
          : (requireFollowThrough ? 'POTENTIAL_BULLISH_REJECTION' : 'CONFIRMED_BULLISH_REJECTION');
        return {
          category,
          eventType: emaName === 'MAGNETIC LINE' ? 'MAGNETIC_LINE_BULLISH_REJECTION' : 'BULLISH_REJECTION_10_EMA',
          classification,
          state: isForming ? 'FORMING' : (requireFollowThrough ? 'DETECTED' : 'CONFIRMED'),
          rejectionDirection: 'BULLISH',
          invalidationLevel: candle.low,
          continuationLevel: candle.high,
          emaReference: emaValue,
          behaviour,
          details: `${classification.replaceAll('_', ' ')} at ${emaName} (${emaValue.toFixed(4)}): lower wick ${((lowerWick / totalRange) * 100).toFixed(0)}% of range, close pos ${(closingPosition * 100).toFixed(0)}%.`
        };
      }
      if (!isForming && lowerWick > upperWick && lowerWick >= totalRange * 0.25 && closingPosition >= 0.45 && closingPosition < 0.60) {
        return {
          category,
          eventType: emaName === 'MAGNETIC LINE' ? 'MAGNETIC_LINE_BULLISH_REJECTION' : 'BULLISH_REJECTION_10_EMA',
          classification: 'WEAK_REJECTION',
          state: 'DETECTED',
          rejectionDirection: 'BULLISH',
          invalidationLevel: candle.low,
          continuationLevel: candle.high,
          emaReference: emaValue,
          behaviour,
          details: `WEAK BULLISH REJECTION at ${emaName} (${emaValue.toFixed(4)}): modest lower wick (${((lowerWick / totalRange) * 100).toFixed(0)}%) without upper-third close.`
        };
      }
    }

    // Bearish rejection: upper wick probed to/above EMA and closed back at/below EMA
    const testedBearSide = candle.high >= emaValue - tolAbs && candle.close <= emaValue + tolAbs * 0.25;
    if (testedBearSide && upperWick >= totalRange * 0.25) {
      const strongWick = upperWick >= wickRatioMin * refBody && closingPosition <= 0.40;
      const strongClose = direction === 'BEARISH' && closingPosition <= 0.32 && upperWick > lowerWick;

      if (strongWick || strongClose) {
        const classification = isForming
          ? 'POTENTIAL_BEARISH_REJECTION'
          : (requireFollowThrough ? 'POTENTIAL_BEARISH_REJECTION' : 'CONFIRMED_BEARISH_REJECTION');
        return {
          category,
          eventType: emaName === 'MAGNETIC LINE' ? 'MAGNETIC_LINE_BEARISH_REJECTION' : 'BEARISH_REJECTION_10_EMA',
          classification,
          state: isForming ? 'FORMING' : (requireFollowThrough ? 'DETECTED' : 'CONFIRMED'),
          rejectionDirection: 'BEARISH',
          invalidationLevel: candle.high,
          continuationLevel: candle.low,
          emaReference: emaValue,
          behaviour,
          details: `${classification.replaceAll('_', ' ')} at ${emaName} (${emaValue.toFixed(4)}): upper wick ${((upperWick / totalRange) * 100).toFixed(0)}% of range, close pos ${(closingPosition * 100).toFixed(0)}%.`
        };
      }
      if (!isForming && upperWick > lowerWick && upperWick >= totalRange * 0.25 && closingPosition <= 0.55 && closingPosition > 0.40) {
        return {
          category,
          eventType: emaName === 'MAGNETIC LINE' ? 'MAGNETIC_LINE_BEARISH_REJECTION' : 'BEARISH_REJECTION_10_EMA',
          classification: 'WEAK_REJECTION',
          state: 'DETECTED',
          rejectionDirection: 'BEARISH',
          invalidationLevel: candle.high,
          continuationLevel: candle.low,
          emaReference: emaValue,
          behaviour,
          details: `WEAK BEARISH REJECTION at ${emaName} (${emaValue.toFixed(4)}): modest upper wick (${((upperWick / totalRange) * 100).toFixed(0)}%) without lower-third close.`
        };
      }
    }

    return null;
  }
}

export class EMACrossoverDetector {
  evaluate({ candles, emaSeries, emaName = '10 EMA', config = {} }) {
    if (!Array.isArray(candles) || candles.length < 2 || !Array.isArray(emaSeries)) return [];
    const n = candles.length;
    const curr = candles[n - 1];
    const prev = candles[n - 2];
    const currEma = emaSeries[n - 1];
    const prevEma = emaSeries[n - 2];
    if (!Number.isFinite(currEma) || !Number.isFinite(prevEma)) return [];

    const events = [];
    const isForming = curr.state === 'FORMING';
    const category = emaName === 'MAGNETIC LINE' ? 'MAGNETIC_LINE' : '10EMA';
    const sustainedBars = Math.max(2, Math.round(Number(config.sustainedConfirmBars) || 2));

    // 1. Crossover events (close vs EMA reference; intrabar FORMING vs closed CONFIRMED)
    if (prev.close <= prevEma && curr.close > currEma) {
      events.push({
        category,
        eventType: emaName === 'MAGNETIC LINE' ? 'MAGNETIC_LINE_CROSS_ABOVE' : 'CROSS_ABOVE_10_EMA',
        state: isForming ? 'FORMING' : 'CONFIRMED',
        sideBias: 'ABOVE',
        details: `${isForming ? 'Provisional intrabar' : 'Close-confirmed'} cross above ${emaName} (${currEma.toFixed(4)}).`
      });
    } else if (prev.close >= prevEma && curr.close < currEma) {
      events.push({
        category,
        eventType: emaName === 'MAGNETIC LINE' ? 'MAGNETIC_LINE_CROSS_BELOW' : 'CROSS_BELOW_10_EMA',
        state: isForming ? 'FORMING' : 'CONFIRMED',
        sideBias: 'BELOW',
        details: `${isForming ? 'Provisional intrabar' : 'Close-confirmed'} cross below ${emaName} (${currEma.toFixed(4)}).`
      });
    }

    // Only check multi-bar sustained breakouts & failures on closed bars (never assume 1 bar = sustained)
    if (emaName === '10 EMA' && !isForming && n >= sustainedBars + 1) {
      // Sustained above N closed bars (prev N-1..curr closed strictly > EMA, bar before that <= EMA)
      let allAbove = true;
      for (let k = n - sustainedBars; k < n; k++) {
        if (!Number.isFinite(emaSeries[k]) || candles[k].close <= emaSeries[k]) {
          allAbove = false;
          break;
        }
      }
      const priorBelow = Number.isFinite(emaSeries[n - sustainedBars - 1])
        && candles[n - sustainedBars - 1].close <= emaSeries[n - sustainedBars - 1];
      if (allAbove && priorBelow) {
        events.push({
          category: '10EMA',
          eventType: 'SUSTAINED_ABOVE_10_EMA',
          state: 'CONFIRMED',
          sideBias: 'ABOVE',
          details: `Price sustained above 10 EMA for ${sustainedBars} consecutive closed candles.`
        });
      }

      // Sustained below N closed bars
      let allBelow = true;
      for (let k = n - sustainedBars; k < n; k++) {
        if (!Number.isFinite(emaSeries[k]) || candles[k].close >= emaSeries[k]) {
          allBelow = false;
          break;
        }
      }
      const priorAbove = Number.isFinite(emaSeries[n - sustainedBars - 1])
        && candles[n - sustainedBars - 1].close >= emaSeries[n - sustainedBars - 1];
      if (allBelow && priorAbove) {
        events.push({
          category: '10EMA',
          eventType: 'SUSTAINED_BELOW_10_EMA',
          state: 'CONFIRMED',
          sideBias: 'BELOW',
          details: `Price sustained below 10 EMA for ${sustainedBars} consecutive closed candles.`
        });
      }

      // Failure to sustain: bar-2 <= EMA, bar-1 > EMA (breakout), curr <= EMA (immediate failure)
      const b2 = candles[n - 3];
      const e2 = emaSeries[n - 3];
      if (Number.isFinite(e2)) {
        if (b2.close <= e2 && prev.close > prevEma && curr.close <= currEma) {
          events.push({
            category: '10EMA',
            eventType: 'FAILED_TO_SUSTAIN_ABOVE_10_EMA',
            state: 'FAILED',
            sideBias: 'BELOW',
            details: `Price crossed above 10 EMA on prior candle but failed to sustain (${curr.close} <= ${currEma.toFixed(4)}).`
          });
        } else if (b2.close >= e2 && prev.close < prevEma && curr.close >= currEma) {
          events.push({
            category: '10EMA',
            eventType: 'FAILED_TO_SUSTAIN_BELOW_10_EMA',
            state: 'FAILED',
            sideBias: 'ABOVE',
            details: `Price crossed below 10 EMA on prior candle but failed to sustain (${curr.close} >= ${currEma.toFixed(4)}).`
          });
        }
      }
    }

    return events;
  }
}

export class MagneticLineMonitor {
  constructor() {
    this.proximityDetector = new EMAProximityDetector();
    this.touchDetector = new EMATouchDetector();
    this.rejectionDetector = new EMARejectionDetector();
    this.crossoverDetector = new EMACrossoverDetector();
  }

  evaluate({ symbol, candles, ema200Series, price, config = {} }) {
    const n = candles.length;
    if (!Array.isArray(ema200Series) || n === 0 || !Number.isFinite(ema200Series[n - 1])) {
      return {
        available: false,
        name: 'MAGNETIC LINE',
        distance: null,
        events: []
      };
    }

    const curr = candles[n - 1];
    const prev = n > 1 ? candles[n - 2] : null;
    const emaCurr = ema200Series[n - 1];
    const emaPrev = n > 1 ? ema200Series[n - 2] : null;
    const refPrice = Number.isFinite(price) ? price : curr.close;

    const spec = getSymbolSpec(symbol || '');
    const tickSize = Number(spec?.tickSize) > 0 ? Number(spec.tickSize) : null;

    const signedAbs = refPrice - emaCurr;
    const absDistance = Math.abs(signedAbs);
    const pctDistance = (signedAbs / emaCurr) * 100;
    const absPctDistance = Math.abs(pctDistance);
    const tickDistance = tickSize ? Number((absDistance / tickSize).toFixed(1)) : null;
    const touchTolPct = Number(config.touchTolerancePct) || 0.03;

    const relativeSide = absPctDistance <= touchTolPct ? 'AT_LINE' : (signedAbs > 0 ? 'ABOVE' : 'BELOW');

    const lookbackBars = Math.max(1, Math.min(n - 1, Math.round(Number(config.magneticLookbackBars) || 3)));
    const pastIdx = n - 1 - lookbackBars;
    const emaPast = ema200Series[pastIdx];
    let movementDirection = 'LATERAL';
    let deltaAbs = 0;
    let deltaPct = 0;

    if (Number.isFinite(emaPast) && emaPast > 0) {
      const pastAbs = Math.abs(candles[pastIdx].close - emaPast);
      const pastPct = (pastAbs / emaPast) * 100;
      deltaAbs = absDistance - pastAbs;
      deltaPct = absPctDistance - pastPct;
      const minMoveDeltaPct = Number(config.magneticMoveDeltaPct) || 0.08;
      if (deltaPct <= -minMoveDeltaPct) movementDirection = 'TOWARDS_MAGNETIC_LINE';
      else if (deltaPct >= minMoveDeltaPct) movementDirection = 'AWAY_FROM_MAGNETIC_LINE';
    }

    const events = [];
    const prox = this.proximityDetector.evaluate({
      candle: curr,
      prevCandle: prev,
      price: refPrice,
      emaValue: emaCurr,
      emaPrevValue: emaPrev,
      label: 'MAGNETIC LINE',
      config
    });
    if (prox) events.push(prox);

    const touch = this.touchDetector.evaluate({
      candle: curr,
      price: refPrice,
      emaValue: emaCurr,
      label: 'MAGNETIC LINE',
      config
    });
    if (touch) events.push(touch);

    const rej = this.rejectionDetector.evaluate({
      candles,
      index: n - 1,
      emaValue: emaCurr,
      emaName: 'MAGNETIC LINE',
      config
    });
    if (rej) events.push(rej);

    const crosses = this.crossoverDetector.evaluate({
      candles,
      emaSeries: ema200Series,
      emaName: 'MAGNETIC LINE',
      config
    });
    events.push(...crosses);

    if (curr.state !== 'FORMING' || absPctDistance > touchTolPct) {
      if (movementDirection === 'TOWARDS_MAGNETIC_LINE') {
        events.push({
          category: 'MAGNETIC_LINE',
          eventType: 'MAGNETIC_LINE_MOVING_TOWARDS',
          state: 'DETECTED',
          sideBias: relativeSide,
          details: `Price moved towards MAGNETIC LINE (${emaCurr.toFixed(4)}) by ${Math.abs(deltaPct).toFixed(3)}% over last ${lookbackBars} bars.`
        });
      } else if (movementDirection === 'AWAY_FROM_MAGNETIC_LINE') {
        events.push({
          category: 'MAGNETIC_LINE',
          eventType: 'MAGNETIC_LINE_MOVING_AWAY',
          state: 'DETECTED',
          sideBias: relativeSide,
          details: `Price moved away from MAGNETIC LINE (${emaCurr.toFixed(4)}) by +${deltaPct.toFixed(3)}% over last ${lookbackBars} bars.`
        });
      }
    }

    return {
      available: true,
      name: 'MAGNETIC LINE',
      ema200: Number(emaCurr.toFixed(6)),
      distance: {
        signedAbs: Number(signedAbs.toFixed(6)),
        absDistance: Number(absDistance.toFixed(6)),
        pctDistance: Number(pctDistance.toFixed(4)),
        absPctDistance: Number(absPctDistance.toFixed(4)),
        tickDistance,
        relativeSide,
        movementDirection,
        lookbackBars,
        deltaAbs: Number(deltaAbs.toFixed(6)),
        deltaPct: Number(deltaPct.toFixed(4)),
        observationNote: 'MAGNETIC LINE is a strategy observation reference only, not a prediction of reversal.'
      },
      events
    };
  }
}

export class EMARelationshipAnalyzer {
  /**
   * Tracks 10 EMA (Red) vs 200 EMA MAGNETIC LINE (White) stack alignment,
   * spread distance, convergence/divergence slope, and crossovers.
   */
  evaluate({ ema10Series, ema200Series, candles, atrSeries = null, config = {} }) {
    const n = Array.isArray(candles) ? candles.length : 0;
    if (n === 0 || !Array.isArray(ema10Series) || !Array.isArray(ema200Series)) {
      return { available: false, alignment: 'INSUFFICIENT_DATA', events: [] };
    }
    const ema10 = ema10Series[n - 1];
    const ema200 = ema200Series[n - 1];
    if (!Number.isFinite(ema10) || !Number.isFinite(ema200) || ema200 <= 0) {
      return { available: false, alignment: 'WARMING_UP', events: [] };
    }

    const spreadAbs = ema10 - ema200;
    const absSpread = Math.abs(spreadAbs);
    const spreadPct = (spreadAbs / ema200) * 100;
    const absSpreadPct = Math.abs(spreadPct);
    const latestAtr = Array.isArray(atrSeries) && Number.isFinite(atrSeries[n - 1]) && atrSeries[n - 1] > 0
      ? atrSeries[n - 1]
      : null;
    const spreadAtrMultiple = latestAtr ? Number((absSpread / latestAtr).toFixed(2)) : null;

    const convergeThresholdPct = Number(config.emaRelationshipConvergePct) || 0.15;
    let alignment = spreadAbs >= 0 ? 'BULLISH_STACK' : 'BEARISH_STACK';
    if (absSpreadPct <= convergeThresholdPct) {
      alignment = 'CONVERGING_AT_MAGNETIC';
    }

    let trendSpreadDirection = 'STEADY';
    const lookbackIdx = Math.max(0, n - 4);
    const prev10 = ema10Series[lookbackIdx];
    const prev200 = ema200Series[lookbackIdx];
    if (Number.isFinite(prev10) && Number.isFinite(prev200) && prev200 > 0) {
      const prevAbsPct = (Math.abs(prev10 - prev200) / prev200) * 100;
      const deltaPct = absSpreadPct - prevAbsPct;
      if (deltaPct >= 0.03) trendSpreadDirection = 'DIVERGING';
      else if (deltaPct <= -0.03) trendSpreadDirection = 'CONVERGING';
    }

    const events = [];
    const currCandle = candles[n - 1];
    const ema10Prev = n >= 2 ? ema10Series[n - 2] : null;
    const ema200Prev = n >= 2 ? ema200Series[n - 2] : null;
    if (Number.isFinite(ema10Prev) && Number.isFinite(ema200Prev)) {
      const state = currCandle?.state === 'FORMING' ? 'FORMING' : 'CONFIRMED';
      if (ema10Prev <= ema200Prev && ema10 > ema200) {
        events.push({
          category: 'MAGNETIC_LINE',
          eventType: 'EMA10_CROSSED_ABOVE_MAGNETIC_LINE',
          state,
          details: `10 EMA (${ema10.toFixed(4)}) crossed above MAGNETIC LINE 200 EMA (${ema200.toFixed(4)}), spread +${absSpreadPct.toFixed(3)}%.`
        });
      } else if (ema10Prev >= ema200Prev && ema10 < ema200) {
        events.push({
          category: 'MAGNETIC_LINE',
          eventType: 'EMA10_CROSSED_BELOW_MAGNETIC_LINE',
          state,
          details: `10 EMA (${ema10.toFixed(4)}) crossed below MAGNETIC LINE 200 EMA (${ema200.toFixed(4)}), spread -${absSpreadPct.toFixed(3)}%.`
        });
      }
    }

    return {
      available: true,
      alignment,
      label: alignment === 'CONVERGING_AT_MAGNETIC'
        ? '10 EMA Converging at 200 EMA MAGNETIC LINE'
        : (alignment === 'BULLISH_STACK' ? '10 EMA Above 200 EMA MAGNETIC LINE' : '10 EMA Below 200 EMA MAGNETIC LINE'),
      ema10: Number(ema10.toFixed(6)),
      ema200: Number(ema200.toFixed(6)),
      spreadAbs: Number(spreadAbs.toFixed(6)),
      spreadPct: Number(spreadPct.toFixed(4)),
      absSpreadPct: Number(absSpreadPct.toFixed(4)),
      spreadAtrMultiple,
      trendSpreadDirection,
      events
    };
  }
}

export class FollowThroughAnalyzer {
  /**
   * Inspects pending rejection / crossover events on subsequent closed candles to emit
   * linked FOLLOW_THROUGH_CONFIRMED, FOLLOW_THROUGH_FAILED, or REJECTION_INVALIDATED updates.
   */
  evaluatePending({ parentEvent, closedCandle, emaValue, barsElapsed = 1, maxWindowBars = 3 }) {
    if (!parentEvent || !closedCandle || closedCandle.state === 'FORMING') return null;
    if (!Number.isFinite(emaValue) || emaValue <= 0) return null;

    const isBull = parentEvent.rejectionDirection === 'BULLISH' || parentEvent.eventType.includes('BULLISH') || parentEvent.eventType.includes('ABOVE');
    const isBear = parentEvent.rejectionDirection === 'BEARISH' || parentEvent.eventType.includes('BEARISH') || parentEvent.eventType.includes('BELOW');
    const invalidLevel = Number(parentEvent.invalidationLevel);
    const contLevel = Number(parentEvent.continuationLevel);

    if (isBull) {
      if ((Number.isFinite(invalidLevel) && closedCandle.close < invalidLevel) || closedCandle.close < emaValue) {
        return {
          parentEventId: parentEvent.id,
          category: parentEvent.category,
          eventType: 'FAILED_REJECTION',
          state: 'INVALIDATED',
          details: `Original ${parentEvent.eventType} invalidated after ${barsElapsed} bars: closed at ${closedCandle.close} below EMA/tail.`
        };
      }
      if (Number.isFinite(contLevel) && closedCandle.close > contLevel && closedCandle.close > emaValue) {
        return {
          parentEventId: parentEvent.id,
          category: parentEvent.category,
          eventType: 'FOLLOW_THROUGH_CONFIRMED',
          state: 'CONFIRMED',
          details: `Follow-through continuation confirmed above ${contLevel} (${closedCandle.close}) after ${barsElapsed} bars.`
        };
      }
    }

    if (isBear) {
      if ((Number.isFinite(invalidLevel) && closedCandle.close > invalidLevel) || closedCandle.close > emaValue) {
        return {
          parentEventId: parentEvent.id,
          category: parentEvent.category,
          eventType: 'FAILED_REJECTION',
          state: 'INVALIDATED',
          details: `Original ${parentEvent.eventType} invalidated after ${barsElapsed} bars: closed at ${closedCandle.close} above EMA/tail.`
        };
      }
      if (Number.isFinite(contLevel) && closedCandle.close < contLevel && closedCandle.close < emaValue) {
        return {
          parentEventId: parentEvent.id,
          category: parentEvent.category,
          eventType: 'FOLLOW_THROUGH_CONFIRMED',
          state: 'CONFIRMED',
          details: `Follow-through continuation confirmed below ${contLevel} (${closedCandle.close}) after ${barsElapsed} bars.`
        };
      }
    }

    if (barsElapsed >= maxWindowBars) {
      return {
        parentEventId: parentEvent.id,
        category: parentEvent.category,
        eventType: 'FOLLOW_THROUGH_FAILED',
        state: 'FAILED',
        details: `No follow-through continuation within ${maxWindowBars} closed bars of ${parentEvent.eventType}.`
      };
    }

    return null;
  }
}
