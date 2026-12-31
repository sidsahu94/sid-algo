/**
 * Sideways Market Detection Engine — SHUBHAM GADEKAR Strategy
 * Combines ATR volatility contraction, normalized 10 EMA slope/flattening,
 * repeated 10 EMA crossings, and candle consolidation compression.
 * Never classifies a sideways regime from a single isolated indicator.
 * Implements regime hysteresis (separate enter vs exit confirmation criteria).
 */

import { calculateATR } from '../indicators/ATR.js';

export class ATRAnalysisService {
  analyze(candles = [], options = {}) {
    const period = Math.max(5, Math.round(Number(options.atrPeriod) || 14));
    const baselineLookback = Math.max(5, Math.round(Number(options.atrBaselineLookback) || 20));
    const contractionThreshold = Number(options.atrContractionThreshold) || 0.78;
    const expansionThreshold = Number(options.atrExpansionThreshold) || 1.15;

    if (!Array.isArray(candles) || candles.length < period + baselineLookback) {
      return {
        available: false,
        atr: null,
        normalizedAtrPct: null,
        atrBaseline: null,
        atrRatioToBaseline: null,
        rangeToAtr: null,
        volatilityContraction: false,
        volatilityExpansion: false
      };
    }

    const atrSeries = calculateATR(candles, period);
    const n = candles.length;
    const currAtr = atrSeries[n - 1];
    const currClose = candles[n - 1].close;
    const currRange = candles[n - 1].high - candles[n - 1].low;

    if (!Number.isFinite(currAtr) || currAtr <= 0 || !Number.isFinite(currClose) || currClose <= 0) {
      return { available: false, atr: null, normalizedAtrPct: null, volatilityContraction: false, volatilityExpansion: false };
    }

    const startBase = Math.max(0, n - 1 - baselineLookback);
    let baseSum = 0;
    let baseCount = 0;
    for (let i = startBase; i < n - 1; i++) {
      if (Number.isFinite(atrSeries[i]) && atrSeries[i] > 0) {
        baseSum += atrSeries[i];
        baseCount++;
      }
    }

    const atrBaseline = baseCount > 0 ? baseSum / baseCount : currAtr;
    const atrRatioToBaseline = atrBaseline > 0 ? currAtr / atrBaseline : 1;
    const normalizedAtrPct = (currAtr / currClose) * 100;
    const rangeToAtr = currRange / currAtr;

    return {
      available: true,
      atr: Number(currAtr.toFixed(6)),
      normalizedAtrPct: Number(normalizedAtrPct.toFixed(4)),
      atrBaseline: Number(atrBaseline.toFixed(6)),
      atrRatioToBaseline: Number(atrRatioToBaseline.toFixed(4)),
      rangeToAtr: Number(rangeToAtr.toFixed(4)),
      volatilityContraction: atrRatioToBaseline <= contractionThreshold,
      volatilityExpansion: atrRatioToBaseline >= expansionThreshold || rangeToAtr >= 1.45
    };
  }
}

export class EMASlopeAnalyzer {
  analyze(candles = [], emaSeries = [], atr = null, options = {}) {
    const flattenWindow = Math.max(3, Math.round(Number(options.emaFlattenWindow) || 6));
    const slopeThresholdAtr = Number(options.emaSlopeAtrThreshold) || 0.12;
    const slopeThresholdPct = Number(options.emaSlopePctThreshold) || 0.035;

    const n = candles.length;
    if (!Array.isArray(emaSeries) || n < flattenWindow + 1 || !Number.isFinite(emaSeries[n - 1]) || !Number.isFinite(emaSeries[n - 1 - flattenWindow])) {
      return {
        available: false,
        currentEma: null,
        prevEma: null,
        rawSlope: null,
        atrNormalizedSlope: null,
        pctSlopePerBar: null,
        slopeChange: null,
        isFlat: false
      };
    }

    const curr = emaSeries[n - 1];
    const prev = emaSeries[n - 2];
    const past = emaSeries[n - 1 - flattenWindow];
    const rawSlope = (curr - past) / flattenWindow;
    const oneBarSlopeCurr = Number.isFinite(prev) ? curr - prev : rawSlope;
    const pastPrev = emaSeries[n - 2 - flattenWindow];
    const oneBarSlopePast = Number.isFinite(pastPrev) ? past - pastPrev : rawSlope;
    const slopeChange = oneBarSlopeCurr - oneBarSlopePast;

    const pctSlopePerBar = curr > 0 ? (Math.abs(rawSlope) / curr) * 100 : 0;
    const atrNormalizedSlope = Number.isFinite(atr) && atr > 0 ? Math.abs(rawSlope) / atr : null;

    const isFlat = atrNormalizedSlope !== null
      ? atrNormalizedSlope <= slopeThresholdAtr
      : pctSlopePerBar <= slopeThresholdPct;

    return {
      available: true,
      currentEma: Number(curr.toFixed(6)),
      prevEma: Number.isFinite(prev) ? Number(prev.toFixed(6)) : null,
      rawSlope: Number(rawSlope.toFixed(6)),
      atrNormalizedSlope: atrNormalizedSlope !== null ? Number(atrNormalizedSlope.toFixed(4)) : null,
      pctSlopePerBar: Number(pctSlopePerBar.toFixed(5)),
      slopeChange: Number(slopeChange.toFixed(6)),
      isFlat
    };
  }
}

export class RepeatedCrossingDetector {
  analyze(candles = [], emaSeries = [], options = {}) {
    const lookback = Math.max(6, Math.round(Number(options.crossingLookbackBars) || 14));
    const minCrossings = Math.max(2, Math.round(Number(options.repeatedCrossingThreshold) || 3));
    const n = candles.length;
    const start = Math.max(1, n - lookback);

    let validPairs = 0;
    let totalCrossings = 0;
    let alternatingCrossings = 0;
    let lastCrossDir = null;
    let barsAbove = 0;
    let barsBelow = 0;
    let distPctSum = 0;
    let touchCount = 0;

    for (let i = start; i < n; i++) {
      const c = candles[i];
      const p = candles[i - 1];
      const eCurr = emaSeries[i];
      const ePrev = emaSeries[i - 1];
      if (!Number.isFinite(eCurr) || !Number.isFinite(ePrev) || eCurr <= 0) continue;

      validPairs++;
      if (c.close >= eCurr) barsAbove++;
      else barsBelow++;

      distPctSum += Math.abs((c.close - eCurr) / eCurr) * 100;
      if (c.low <= eCurr && c.high >= eCurr) touchCount++;

      const crossedUp = p.close <= ePrev && c.close > eCurr;
      const crossedDown = p.close >= ePrev && c.close < eCurr;
      if (crossedUp || crossedDown) {
        totalCrossings++;
        const dir = crossedUp ? 'UP' : 'DOWN';
        if (lastCrossDir && lastCrossDir !== dir) {
          alternatingCrossings++;
        }
        lastCrossDir = dir;
      }
    }

    if (validPairs < 5) {
      return { available: false, totalCrossings: 0, alternatingCrossings: 0, frequentCrossings: false };
    }

    const avgDistancePct = distPctSum / validPairs;
    const frequentCrossings = totalCrossings >= minCrossings && touchCount >= 2;

    return {
      available: true,
      lookbackBars: validPairs,
      totalCrossings,
      alternatingCrossings,
      barsAbove,
      barsBelow,
      touchCount,
      avgDistancePct: Number(avgDistancePct.toFixed(4)),
      frequentCrossings
    };
  }
}

export class ConsolidationDetector {
  analyze(candles = [], atr = null, options = {}) {
    const lookback = Math.max(6, Math.round(Number(options.consolidationLookback) || 12));
    const rangeCompressionMaxAtr = Number(options.rangeCompressionThreshold) || 2.8;
    const overlapMinRatio = Number(options.minOverlapRatio) || 0.50;

    const n = candles.length;
    if (n < lookback) {
      return { available: false, isConsolidating: false };
    }

    const window = candles.slice(n - lookback);
    let winHigh = -Infinity;
    let winLow = Infinity;
    let smallBodyCount = 0;
    let overlapCount = 0;
    let dirFlips = 0;
    let prevDir = null;

    for (let i = 0; i < window.length; i++) {
      const c = window[i];
      if (c.high > winHigh) winHigh = c.high;
      if (c.low < winLow) winLow = c.low;

      const range = c.high - c.low;
      const body = Math.abs(c.close - c.open);
      if (range === 0 || body / range <= 0.48) smallBodyCount++;

      const dir = c.close >= c.open ? 'BULL' : 'BEAR';
      if (prevDir && prevDir !== dir) dirFlips++;
      prevDir = dir;

      if (i > 0) {
        const p = window[i - 1];
        const overlapSpan = Math.min(c.high, p.high) - Math.max(c.low, p.low);
        const minBarRange = Math.max(Math.min(c.high - c.low, p.high - p.low), 1e-9);
        if (overlapSpan > 0 && overlapSpan / minBarRange >= 0.35) {
          overlapCount++;
        }
      }
    }

    const totalBoxRange = Math.max(0, winHigh - winLow);
    const firstClose = window[0].close;
    const lastClose = window[window.length - 1].close;
    const netDirectionalMove = Math.abs(lastClose - firstClose);
    const directionalEfficiency = totalBoxRange > 0 ? netDirectionalMove / totalBoxRange : 0;
    const rangeInAtr = Number.isFinite(atr) && atr > 0 ? totalBoxRange / atr : null;
    const overlapRatio = overlapCount / Math.max(1, window.length - 1);
    const smallBodyRatio = smallBodyCount / window.length;

    const rangeCompressed = rangeInAtr !== null
      ? rangeInAtr <= rangeCompressionMaxAtr
      : (lastClose > 0 && (totalBoxRange / lastClose) * 100 <= 0.85);

    const isConsolidating = rangeCompressed
      && (overlapRatio >= overlapMinRatio || directionalEfficiency <= 0.32)
      && (dirFlips >= Math.floor(lookback * 0.25) || smallBodyRatio >= 0.45);

    return {
      available: true,
      lookbackBars: lookback,
      boxHigh: Number(winHigh.toFixed(6)),
      boxLow: Number(winLow.toFixed(6)),
      boxRange: Number(totalBoxRange.toFixed(6)),
      rangeInAtr: rangeInAtr !== null ? Number(rangeInAtr.toFixed(3)) : null,
      overlapRatio: Number(overlapRatio.toFixed(3)),
      smallBodyRatio: Number(smallBodyRatio.toFixed(3)),
      directionalEfficiency: Number(directionalEfficiency.toFixed(3)),
      dirFlips,
      rangeCompressed,
      isConsolidating
    };
  }
}

export class SidewaysMarketDetector {
  constructor() {
    this.atrService = new ATRAnalysisService();
    this.slopeAnalyzer = new EMASlopeAnalyzer();
    this.crossingDetector = new RepeatedCrossingDetector();
    this.consolidationDetector = new ConsolidationDetector();
  }

  /**
   * Composite regime classifier combining 4 orthogonal dimensions.
   * Never marks SIDEWAYS from a single factor alone (requires >= 2 independent signals + >= 45 evidence score).
   */
  classify(candles = [], ema10Series = [], options = {}) {
    const atrMetrics = this.atrService.analyze(candles, options);
    const slopeMetrics = this.slopeAnalyzer.analyze(candles, ema10Series, atrMetrics.atr, options);
    const crossingMetrics = this.crossingDetector.analyze(candles, ema10Series, options);
    const consolidationMetrics = this.consolidationDetector.analyze(candles, atrMetrics.atr, options);

    if (!slopeMetrics.available || !crossingMetrics.available || !consolidationMetrics.available || !atrMetrics.available) {
      return {
        regime: 'INSUFFICIENT_DATA',
        evidenceScore: 0,
        evidenceNote: 'Rule-based data sufficiency check only; does not represent trade probability.',
        contributingConditions: ['Awaiting full ATR(14) baseline and 10 EMA lookback history'],
        atrMetrics,
        slopeMetrics,
        crossingMetrics,
        consolidationMetrics,
        detectedAt: Date.now()
      };
    }

    // Score each sideways component (0..25 pts each -> 0..100 total rule-based evidence)
    let evidenceScore = 0;
    const contributingConditions = [];
    let sidewaysFactors = 0;

    if (slopeMetrics.isFlat) {
      evidenceScore += 30;
      sidewaysFactors++;
      contributingConditions.push(`10 EMA slope flat (${slopeMetrics.atrNormalizedSlope ?? slopeMetrics.pctSlopePerBar} ATR-norm)`);
    }
    if (crossingMetrics.frequentCrossings) {
      evidenceScore += 25;
      sidewaysFactors++;
      contributingConditions.push(`Repeated 10 EMA crossings (${crossingMetrics.totalCrossings} crosses / ${crossingMetrics.alternatingCrossings} alternating)`);
    }
    if (consolidationMetrics.isConsolidating) {
      evidenceScore += 25;
      sidewaysFactors++;
      contributingConditions.push(`Tight range consolidation (${consolidationMetrics.rangeInAtr ?? '--'}x ATR, ${(consolidationMetrics.overlapRatio * 100).toFixed(0)}% bar overlap)`);
    }
    if (atrMetrics.volatilityContraction) {
      evidenceScore += 20;
      sidewaysFactors++;
      contributingConditions.push(`Volatility contraction (ATR ${(atrMetrics.atrRatioToBaseline * 100).toFixed(0)}% of baseline)`);
    }

    // Penalize sideways evidence strongly when expansion + directional efficiency break out cleanly
    const clearExpansion = atrMetrics.volatilityExpansion && !slopeMetrics.isFlat && consolidationMetrics.directionalEfficiency >= 0.48;
    if (clearExpansion) {
      evidenceScore = Math.max(0, evidenceScore - 35);
      contributingConditions.push(`Directional expansion detected (ATR ratio ${atrMetrics.atrRatioToBaseline}, efficiency ${consolidationMetrics.directionalEfficiency})`);
    }

    let rawRegime = 'DIRECTIONAL';
    if (sidewaysFactors >= 2 && evidenceScore >= 50) {
      rawRegime = 'SIDEWAYS';
    } else if (evidenceScore >= 25 || (sidewaysFactors === 1 && !clearExpansion)) {
      rawRegime = 'TRANSITIONING';
    }

    return {
      regime: rawRegime,
      rawRegime,
      sidewaysFactors,
      evidenceScore: Math.min(100, evidenceScore),
      evidenceNote: 'Rule-based composite market-structure evidence score (0-100); not a probability of trading profit.',
      contributingConditions,
      atrMetrics,
      slopeMetrics,
      crossingMetrics,
      consolidationMetrics,
      detectedAt: Date.now()
    };
  }
}

export class MarketRegimeManager {
  constructor() {
    this.stateByKey = new Map(); // `${symbol}:${timeframe}` -> { currentRegime, pendingRegime, pendingCount, history }
  }

  /**
   * Applies asymmetric hysteresis: entering SIDEWAYS vs exiting SIDEWAYS use separate
   * confirmation counts and prevents whipsawing on a single large candle.
   */
  update({ symbol, timeframe, classification, candleTimestamp, isClosedCandle = true, config = {} }) {
    const key = `${symbol}:${timeframe}`;
    const enterConfirmBars = Math.max(1, Math.round(Number(config.regimeConfirmCandles) || 2));
    const exitConfirmBars = Math.max(1, Math.round(Number(config.regimeExitConfirmCandles) || 2));

    let entry = this.stateByKey.get(key);
    if (!entry) {
      entry = {
        currentRegime: classification.regime,
        previousRegime: null,
        pendingRegime: null,
        pendingCount: 0,
        lastCandleTs: candleTimestamp || 0,
        changedAt: Date.now(),
        history: [{ regime: classification.regime, timestamp: Date.now(), evidenceScore: classification.evidenceScore, conditions: classification.contributingConditions }]
      };
      this.stateByKey.set(key, entry);
      if (this.stateByKey.size > 400) {
        this.stateByKey.delete(this.stateByKey.keys().next().value);
      }
      return { ...classification, currentRegime: entry.currentRegime, previousRegime: null, regimeChanged: false, history: entry.history };
    }

    if (classification.regime === 'INSUFFICIENT_DATA') {
      return {
        ...classification,
        currentRegime: 'INSUFFICIENT_DATA',
        previousRegime: entry.currentRegime,
        regimeChanged: false,
        history: entry.history
      };
    }

    if (entry.currentRegime === 'INSUFFICIENT_DATA') {
      entry.previousRegime = 'INSUFFICIENT_DATA';
      entry.currentRegime = classification.regime;
      entry.changedAt = Date.now();
      entry.history.unshift({ regime: entry.currentRegime, from: 'INSUFFICIENT_DATA', timestamp: entry.changedAt, evidenceScore: classification.evidenceScore, conditions: classification.contributingConditions });
      if (entry.history.length > 50) entry.history.pop();
      return { ...classification, currentRegime: entry.currentRegime, previousRegime: entry.previousRegime, regimeChanged: true, history: entry.history };
    }

    let regimeChanged = false;
    const raw = classification.regime;

    // Only advance hysteresis counters on closed candle transitions (or new candle timestamps)
    const isNewBar = candleTimestamp && candleTimestamp > entry.lastCandleTs;
    if (isClosedCandle || isNewBar) {
      entry.lastCandleTs = Math.max(entry.lastCandleTs, candleTimestamp || 0);

      if (raw === entry.currentRegime) {
        entry.pendingRegime = null;
        entry.pendingCount = 0;
      } else {
        // Hysteresis path: when leaving SIDEWAYS cleanly toward DIRECTIONAL, step via TRANSITIONING first unless confirmed
        let targetCandidate = raw;
        if (entry.currentRegime === 'SIDEWAYS' && raw === 'DIRECTIONAL' && entry.pendingRegime !== 'DIRECTIONAL') {
          targetCandidate = 'TRANSITIONING';
        }

        if (entry.pendingRegime === targetCandidate || (entry.currentRegime === 'SIDEWAYS' && raw === 'DIRECTIONAL' && entry.pendingRegime === 'TRANSITIONING')) {
          entry.pendingCount++;
        } else {
          entry.pendingRegime = targetCandidate;
          entry.pendingCount = 1;
        }

        const needed = targetCandidate === 'SIDEWAYS'
          ? enterConfirmBars
          : (entry.currentRegime === 'SIDEWAYS' ? exitConfirmBars : Math.max(1, Math.min(enterConfirmBars, exitConfirmBars)));

        if (entry.pendingCount >= needed) {
          entry.previousRegime = entry.currentRegime;
          entry.currentRegime = raw === 'DIRECTIONAL' && targetCandidate === 'TRANSITIONING' && needed > 1
            ? 'TRANSITIONING'
            : targetCandidate;
          entry.pendingRegime = null;
          entry.pendingCount = 0;
          entry.changedAt = Date.now();
          regimeChanged = true;
          entry.history.unshift({
            regime: entry.currentRegime,
            from: entry.previousRegime,
            timestamp: entry.changedAt,
            evidenceScore: classification.evidenceScore,
            conditions: classification.contributingConditions
          });
          if (entry.history.length > 50) entry.history.pop();
        }
      }
    }

    return {
      ...classification,
      regime: entry.currentRegime,
      currentRegime: entry.currentRegime,
      previousRegime: entry.previousRegime,
      pendingRegime: entry.pendingRegime,
      pendingCount: entry.pendingCount,
      regimeChanged,
      history: entry.history
    };
  }

  getRegimeState(symbol, timeframe) {
    return this.stateByKey.get(`${symbol}:${timeframe}`) || null;
  }
}
