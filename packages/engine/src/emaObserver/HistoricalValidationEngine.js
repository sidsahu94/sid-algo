/**
 * Historical Replay & Walk-Forward Validation Engine (Zero Look-Ahead Bias)
 * Compares unfiltered 10 EMA + Magnetic Line detections vs filtered alerts across
 * Sideways, Transitioning, and Directional regimes without fabricating profit/win-rate claims.
 */

import { EMAIndicatorService } from './EMAIndicatorService.js';
import { CandleBehaviourAnalyzer } from './CandleBehaviourAnalyzer.js';
import {
  EMAProximityDetector,
  EMATouchDetector,
  EMARejectionDetector,
  EMACrossoverDetector,
  MagneticLineMonitor,
  EMARelationshipAnalyzer
} from './EMADetectors.js';
import { SidewaysMarketDetector, MarketRegimeManager } from './SidewaysDetectionEngine.js';

export class HistoricalValidationEngine {
  constructor() {
    this.emaService = new EMAIndicatorService();
    this.candleAnalyzer = new CandleBehaviourAnalyzer();
    this.prox = new EMAProximityDetector();
    this.touch = new EMATouchDetector();
    this.rejection = new EMARejectionDetector();
    this.crossover = new EMACrossoverDetector();
    this.magnetic = new MagneticLineMonitor();
    this.relationship = new EMARelationshipAnalyzer();
    this.sidewaysDetector = new SidewaysMarketDetector();
  }

  /**
   * Walks bar-by-bar strictly chronologically (`0..i`) so no future bar leaks into bar `i`.
   */
  run({ symbol = 'XAUUSD', timeframe = '5m', bars = [], config = {}, walkForwardSplitPct = 0.7 } = {}) {
    const pre = this.emaService.calculate(bars, {
      timeframe,
      allowPeriodCustomization: config.allowPeriodCustomization,
      ema10Period: config.ema10Period,
      ema200Period: config.ema200Period
    });

    const candles = pre.candles;
    if (candles.length < 35) {
      return {
        symbol,
        timeframe,
        barsEvaluated: candles.length,
        insufficientData: true,
        disclaimer: 'Deterministic rule-based alert & regime validation only. No win-rate or profit claims are generated.'
      };
    }

    const regimeMgr = new MarketRegimeManager();
    const cooldownBars10 = Math.max(1, Math.round(Number(config.cooldownCandles10Ema) || 3));
    const cooldownBars200 = Math.max(1, Math.round(Number(config.cooldownCandlesMagnetic) || 2));

    let sidewaysBars = 0;
    let transitioningBars = 0;
    let directionalBars = 0;
    let insufficientBars = 0;
    let sidewaysSpells = 0;
    let inSidewaysSpell = false;
    let sidewaysDurationTotal = 0;
    let currentSpellLen = 0;
    let transitionsCount = 0;

    let alertsBeforeFiltering = 0;
    let alertsAfterFiltering = 0;
    let duplicatesPrevented = 0;
    let suppressedSidewaysCount = 0;
    let importantEventsRetained = 0;
    let suppressedStrongEvents = 0;
    let magneticEventsRetained = 0;

    let interactionLocked10 = false;
    let rearmCleanBars10 = 0;
    let lastAlertBar10 = -999;
    const lastAlertBar200ByType = new Map();
    let lastInteractionTouch200 = -999;

    const splitIdx = Math.floor(candles.length * Math.min(0.9, Math.max(0.5, Number(walkForwardSplitPct) || 0.7)));
    const regimeTimeline = [];
    const sampleEvents = [];
    const minRejStrength = Number(config.minSidewaysRejectionStrength) || 55;
    const rearmMinCandles = Math.max(1, Number(config.rearmMinCandles) || 2);
    const rearmAtrMult = Number(config.rearmAtrMultiple) || 0.45;

    for (let i = 15; i < candles.length; i++) {
      // Strict PIT slice [0..i]: NO future bars accessible
      const sliceCandles = candles.slice(0, i + 1);
      const sliceEma10 = pre.ema10.series.slice(0, i + 1);
      const sliceEma200 = pre.ema200.series.slice(0, i + 1);
      const bar = candles[i];
      const prev = candles[i - 1];
      const ema10 = sliceEma10[i];
      const ema10Prev = sliceEma10[i - 1];

      const rawClass = this.sidewaysDetector.classify(sliceCandles, sliceEma10, config);
      const regimeState = regimeMgr.update({
        symbol,
        timeframe,
        classification: rawClass,
        candleTimestamp: bar.timestamp,
        isClosedCandle: true,
        config
      });

      const currRegime = regimeState.currentRegime;
      if (regimeState.regimeChanged) transitionsCount++;

      if (currRegime === 'SIDEWAYS') {
        sidewaysBars++;
        if (!inSidewaysSpell) {
          inSidewaysSpell = true;
          sidewaysSpells++;
          currentSpellLen = 1;
        } else {
          currentSpellLen++;
        }
      } else {
        if (inSidewaysSpell) {
          sidewaysDurationTotal += currentSpellLen;
          inSidewaysSpell = false;
          currentSpellLen = 0;
        }
        if (currRegime === 'TRANSITIONING') transitioningBars++;
        else if (currRegime === 'DIRECTIONAL') directionalBars++;
        else insufficientBars++;
      }

      if (i % 5 === 0 || regimeState.regimeChanged) {
        regimeTimeline.push({ timestamp: bar.timestamp, regime: currRegime, evidenceScore: regimeState.evidenceScore, isOutOfSample: i >= splitIdx });
      }

      // Rearm continuous 10 EMA interaction using ATR-normalized or percentage zone + consecutive bars outside
      const curAtr = regimeState.atrMetrics?.atr || 0;
      const absDist10 = Number.isFinite(ema10) ? Math.abs(bar.close - ema10) : 0;
      const distPct10 = Number.isFinite(ema10) && ema10 > 0 ? (absDist10 / ema10) * 100 : 99;
      const outsideByPct = distPct10 >= ((Number(config.proximityPct) || 0.20) * 1.6);
      const outsideByAtr = curAtr > 0 && absDist10 >= (curAtr * rearmAtrMult);
      if (interactionLocked10) {
        if (outsideByPct || outsideByAtr) {
          rearmCleanBars10 += 1;
          if (rearmCleanBars10 >= rearmMinCandles) {
            interactionLocked10 = false;
            rearmCleanBars10 = 0;
          }
        } else {
          rearmCleanBars10 = 0;
        }
      }

      const candleBeh = this.candleAnalyzer.analyze(sliceCandles, i, config);
      const rejStrength = Number(candleBeh?.rejectionStrength) || 0;

      // 1. Collect raw unfiltered detections for bar i
      const rawEvents = [];
      if (Number.isFinite(ema10)) {
        const px = this.prox.evaluate({ candle: bar, prevCandle: prev, price: bar.close, emaValue: ema10, emaPrevValue: ema10Prev, label: '10 EMA', config });
        if (px) rawEvents.push(px);
        const tc = this.touch.evaluate({ candle: bar, price: bar.close, emaValue: ema10, label: '10 EMA', config });
        if (tc) rawEvents.push(tc);
        const rj = this.rejection.evaluate({ candles: sliceCandles, emaValue: ema10, emaName: '10 EMA', config });
        if (rj) rawEvents.push(rj);
        const cr = this.crossover.evaluate({ candles: sliceCandles, emaSeries: sliceEma10, emaName: '10 EMA', config });
        rawEvents.push(...cr);
      }

      const mag = this.magnetic.evaluate({ symbol, candles: sliceCandles, ema200Series: sliceEma200, price: bar.close, config });
      if (mag.available) {
        rawEvents.push(...mag.events);
      }
      const rel = this.relationship.evaluate({ ema10Series: sliceEma10, ema200Series: sliceEma200, candles: sliceCandles, config });
      if (rel.available && rel.events.length > 0) {
        rawEvents.push(...rel.events);
      }

      for (const evt of rawEvents) {
        alertsBeforeFiltering++;
        const isMagnetic = evt.category === 'MAGNETIC_LINE';

        if (isMagnetic) {
          const prevMagBar = lastAlertBar200ByType.get(evt.eventType) ?? -999;
          const isSignificantMag = (evt.eventType.includes('REJECTION') && evt.classification !== 'WEAK_REJECTION' && rejStrength >= minRejStrength)
            || evt.eventType.includes('CROSS');
          if (!isSignificantMag && ((i - prevMagBar < cooldownBars200) || (evt.eventType === 'MAGNETIC_LINE_TOUCH' && i - lastInteractionTouch200 < 2))) {
            duplicatesPrevented++;
            continue;
          }
          lastAlertBar200ByType.set(evt.eventType, i);
          if (evt.eventType === 'MAGNETIC_LINE_TOUCH') lastInteractionTouch200 = i;
          alertsAfterFiltering++;
          magneticEventsRetained++;
          importantEventsRetained++;
          if (sampleEvents.length < 40) sampleEvents.push({ timestamp: bar.timestamp, regime: currRegime, ...evt, retained: true });
          continue;
        }

        const isStrongRej = evt.eventType.includes('REJECTION') && evt.classification !== 'WEAK_REJECTION' && rejStrength >= minRejStrength;
        const isSignificant = isStrongRej
          || evt.eventType.includes('SUSTAINED')
          || evt.eventType.includes('FAILED');

        // Precedence matches live SmartAlertFilter: check SIDEWAYS noise suppression BEFORE duplicate interaction lock
        if (currRegime === 'SIDEWAYS' && !isSignificant) {
          suppressedSidewaysCount++;
          continue;
        }

        // Duplicate continuous interaction suppression (APPROACHING stays unlocked so first TOUCH emits)
        if (!isSignificant && interactionLocked10) {
          duplicatesPrevented++;
          continue;
        }

        // Candle-based cooldown for 10 EMA events
        if (!isSignificant && (i - lastAlertBar10 < cooldownBars10)) {
          duplicatesPrevented++;
          continue;
        }
        if (isSignificant && (i - lastAlertBar10 < 1)) {
          suppressedStrongEvents++;
          continue;
        }

        alertsAfterFiltering++;
        lastAlertBar10 = i;
        if (evt.eventType === 'TOUCHING_10_EMA' || evt.eventType === 'FRESH_RETEST_10_EMA') {
          interactionLocked10 = true;
          rearmCleanBars10 = 0;
        }
        if (isSignificant) importantEventsRetained++;
        if (sampleEvents.length < 40) sampleEvents.push({ timestamp: bar.timestamp, regime: currRegime, ...evt, retained: true });
      }
    }

    if (inSidewaysSpell) sidewaysDurationTotal += currentSpellLen;

    const evaluatedBars = Math.max(1, candles.length - 15);
    const pct = (c) => Number(((c / evaluatedBars) * 100).toFixed(1));

    return {
      symbol,
      timeframe,
      barsTotal: candles.length,
      barsEvaluated: evaluatedBars,
      inSampleBars: Math.max(0, splitIdx - 15),
      outOfSampleBars: candles.length - splitIdx,
      regimes: {
        sidewaysBars,
        sidewaysPct: pct(sidewaysBars),
        transitioningBars,
        transitioningPct: pct(transitioningBars),
        directionalBars,
        directionalPct: pct(directionalBars),
        insufficientDataBars: insufficientBars,
        averageSidewaysDurationBars: sidewaysSpells > 0 ? Number((sidewaysDurationTotal / sidewaysSpells).toFixed(1)) : 0,
        transitionsCount,
        regimeStabilityPct: Number((100 - Math.min(100, (transitionsCount / evaluatedBars) * 100 * 4)).toFixed(1))
      },
      filtering: {
        alertsBeforeFiltering,
        alertsAfterFiltering,
        noiseReductionPct: alertsBeforeFiltering > 0
          ? Number((((alertsBeforeFiltering - alertsAfterFiltering) / alertsBeforeFiltering) * 100).toFixed(1))
          : 0,
        duplicatesPrevented,
        suppressedSidewaysCount,
        importantEventsRetained,
        magneticEventsRetained,
        suppressedStrongEvents,
        averageAlertDelayBars: 0
      },
      regimeTimeline: regimeTimeline.slice(-120),
      sampleEvents,
      disclaimer: 'Deterministic walk-forward regime and noise-filtering validation (zero look-ahead bias). No win-rate or profit claims are generated.'
    };
  }
}
