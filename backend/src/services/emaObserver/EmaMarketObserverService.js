/**
 * EMA Market Observer Service — SHUBHAM GADEKAR
 * Strategy: 10 EMA REJECTION + 200 EMA MAGNETIC LINE
 *
 * Orchestrates historical warmup across independent timeframes (1m..1D), live tick & closed-candle
 * observation, feed health suspension guards, candle-behaviour analysis, deduplication, lifecycle
 * state tracking, and real-time notification dispatch.
 *
 * Strictly market observation ONLY — never generates BUY/SELL recommendations or executes trades.
 */

import { TIMEFRAME_MS } from '@trading-platform/shared';
import {
  CandleBehaviourAnalyzer,
  EMAIndicatorService,
  EMAProximityDetector,
  EMATouchDetector,
  EMARejectionDetector,
  EMACrossoverDetector,
  MagneticLineMonitor,
  EMARelationshipAnalyzer,
  SidewaysMarketDetector,
  MarketRegimeManager,
  HistoricalValidationEngine
} from '@trading-platform/engine';
import { StrategyConfigurationService } from './StrategyConfigurationService.js';
import { AlertDeduplicationService, EventLifecycleManager } from './EventLifecycleManager.js';
import { EmaNotificationService } from './EmaNotificationService.js';
import { SmartAlertFilter } from './SmartAlertFilter.js';

export class EmaMarketObserverService {
  constructor({ db = null, providerRegistry = null, dataHealthTracker = null, broadcast = null } = {}) {
    this.db = db;
    this.providerRegistry = providerRegistry;
    this.dataHealthTracker = dataHealthTracker;
    this.broadcast = broadcast || (() => {});

    this.configService = new StrategyConfigurationService(db);
    this.emaService = new EMAIndicatorService();
    this.candleAnalyzer = new CandleBehaviourAnalyzer();
    this.proximityDetector = new EMAProximityDetector();
    this.touchDetector = new EMATouchDetector();
    this.rejectionDetector = new EMARejectionDetector();
    this.crossoverDetector = new EMACrossoverDetector();
    this.magneticMonitor = new MagneticLineMonitor();
    this.relationshipAnalyzer = new EMARelationshipAnalyzer();
    this.sidewaysDetector = new SidewaysMarketDetector();
    this.regimeManager = new MarketRegimeManager();
    this.smartFilter = new SmartAlertFilter();
    this.validationEngine = new HistoricalValidationEngine();
    this.lifecycle = new EventLifecycleManager(db);
    this.dedup = new AlertDeduplicationService();
    this.notifier = new EmaNotificationService({ db, broadcast: this.broadcast });

    this.snapshots = new Map(); // key: `${symbol}:${timeframe}`
    this.lastTickEvalAt = new Map();
    this.tickEvalThrottleMs = 250;
  }

  restoreFromDb() {
    this.configService = new StrategyConfigurationService(this.db);
    this.lifecycle = new EventLifecycleManager(this.db);
    this.notifier = new EmaNotificationService({ db: this.db, broadcast: this.broadcast });
  }

  getDataFeedStatus(symbol, barsCount = 0) {
    const tick = this.db?.getLatestTick?.(symbol);
    const freshness = this.dataHealthTracker?.getFeedFreshness?.(symbol);
    const diag = this.dataHealthTracker?.getSymbolDiagnostics?.(symbol);

    if (barsCount < 10) {
      return { status: 'INSUFFICIENT_DATA', canEmitAlerts: false, reason: `Only ${barsCount} bars loaded (minimum 10 required for 10 EMA).` };
    }
    if (!tick && (!diag || !diag.known)) {
      return { status: 'DISCONNECTED', canEmitAlerts: false, reason: 'No live ticks ingested for symbol.' };
    }
    const rawMode = diag?.dataMode || tick?.dataMode || 'OFFLINE';
    if (rawMode === 'SYNTHETIC' || tick?.isSynthetic) {
      return { status: 'DISCONNECTED', canEmitAlerts: false, reason: 'Live non-synthetic market feed required.' };
    }
    if (rawMode === 'CLOSED' || rawMode === 'OFFLINE') {
      return { status: 'DISCONNECTED', canEmitAlerts: false, reason: `Feed status: ${rawMode}` };
    }
    if (freshness && freshness.known !== false && freshness.fresh === false) {
      return { status: 'STALE', canEmitAlerts: false, reason: `Feed stale (${freshness.ageMs ?? '?'}ms old).` };
    }
    if (rawMode === 'DELAYED') {
      return { status: 'DELAYED', canEmitAlerts: true, reason: 'Upstream feed flagged DELAYED.' };
    }
    return { status: 'LIVE', canEmitAlerts: true, reason: 'Live market stream active.' };
  }

  async warmupSubscribed({ force = false } = {}) {
    if (!this.providerRegistry || !this.db) return { warmed: 0 };
    const cfg = this.configService.getConfig();
    let warmed = 0;

    for (const sym of cfg.instruments) {
      for (const tf of cfg.timeframes) {
        const existing = this.db.getCandles(sym, tf, 300);
        if (force || existing.length < 220) {
          try {
            const bars = await this.providerRegistry.fetchHistoricalWithFailover({
              symbol: sym,
              timeframe: tf,
              limit: 300
            });
            for (const b of bars) this.db.saveCandle(b);
            warmed++;
          } catch (err) {
            console.warn(`[EmaObserver] Warmup failed for ${sym}:${tf}:`, err.message);
          }
        }
        this.evaluateSymbolTimeframe(sym, tf, { triggerMode: 'WARMUP', suppressAlerts: true });
      }
    }
    return { warmed };
  }

  onTick(tick) {
    if (!tick || !tick.symbol || !Number.isFinite(tick.price)) return;
    const cfg = this.configService.getConfig();
    if (!cfg.active || !cfg.instruments.includes(tick.symbol)) return;

    const now = Date.now();
    for (const tf of cfg.timeframes) {
      const key = `${tick.symbol}:${tf}`;
      const lastEval = this.lastTickEvalAt.get(key) || 0;
      if (now - lastEval < this.tickEvalThrottleMs) continue;
      this.lastTickEvalAt.set(key, now);
      if (this.lastTickEvalAt.size > 500) {
        const oldestKey = this.lastTickEvalAt.keys().next().value;
        this.lastTickEvalAt.delete(oldestKey);
      }
      this.evaluateSymbolTimeframe(tick.symbol, tf, {
        triggerMode: 'LIVE_TICK',
        livePrice: tick.price,
        suppressAlerts: false
      });
    }
  }

  onCandleEvent(candle) {
    if (!candle || !candle.symbol || !candle.timeframe) return;
    const cfg = this.configService.getConfig();
    if (!cfg.active || !cfg.instruments.includes(candle.symbol) || !cfg.timeframes.includes(candle.timeframe)) {
      return;
    }
    const isClosed = candle.state === 'CLOSED';
    this.evaluateSymbolTimeframe(candle.symbol, candle.timeframe, {
      triggerMode: isClosed ? 'CANDLE_CLOSE' : 'CANDLE_FORMING',
      livePrice: candle.close,
      suppressAlerts: false
    });
  }

  _isEventTypeEnabled(eventType, cfg, state, behaviour) {
    if (state === 'FORMING' && !cfg.enableFormingAlerts) return false;
    if (state === 'CONFIRMED' && !cfg.enableClosedAlerts) return false;

    const isBullObs = eventType.includes('BULLISH') || eventType.includes('ABOVE');
    const isBearObs = eventType.includes('BEARISH') || eventType.includes('BELOW');
    const isMagnetic = eventType.startsWith('MAGNETIC_LINE');

    if (isBullObs && !cfg.showBullishObservations) return false;
    if (isBearObs && !cfg.showBearishObservations) return false;
    if (isMagnetic && !cfg.showMagneticLineObservations) return false;

    switch (eventType) {
      case 'APPROACHING_10_EMA': return cfg.enable10EmaProximity;
      case 'TOUCHING_10_EMA': return cfg.enable10EmaTouch;
      case 'FRESH_RETEST_10_EMA': return cfg.enable10EmaTouch && cfg.enableFreshRetest !== false;
      case 'BULLISH_REJECTION_10_EMA': return cfg.enable10EmaBullishRejection;
      case 'BEARISH_REJECTION_10_EMA': return cfg.enable10EmaBearishRejection;
      case 'CROSS_ABOVE_10_EMA':
      case 'CROSS_BELOW_10_EMA': return cfg.enable10EmaCrossover;
      case 'SUSTAINED_ABOVE_10_EMA':
      case 'SUSTAINED_BELOW_10_EMA': return cfg.enable10EmaSustainedBreakout;
      case 'FAILED_TO_SUSTAIN_ABOVE_10_EMA':
      case 'FAILED_TO_SUSTAIN_BELOW_10_EMA': return cfg.enable10EmaFailedBreakout;
      case 'MAGNETIC_LINE_APPROACH': return cfg.enableMagneticProximity;
      case 'MAGNETIC_LINE_TOUCH': return cfg.enableMagneticTouch;
      case 'MAGNETIC_LINE_BULLISH_REJECTION': return cfg.enableMagneticBullishRejection;
      case 'MAGNETIC_LINE_BEARISH_REJECTION': return cfg.enableMagneticBearishRejection;
      case 'MAGNETIC_LINE_CROSS_ABOVE':
      case 'MAGNETIC_LINE_CROSS_BELOW':
      case 'EMA10_CROSSED_ABOVE_MAGNETIC_LINE':
      case 'EMA10_CROSSED_BELOW_MAGNETIC_LINE': return cfg.enableMagneticCrossover;
      case 'MAGNETIC_LINE_MOVING_TOWARDS': return cfg.enableMagneticMovingTowards;
      case 'MAGNETIC_LINE_MOVING_AWAY': return cfg.enableMagneticMovingAway;
      case 'REGIME_CHANGED': return cfg.enableRegimeChangeAlerts !== false;
      case 'CANDLE_PATTERN_DETECTED': return cfg.enableCandlePatterns;
      case 'FOLLOW_THROUGH_CONFIRMED': return cfg.enableFollowThrough;
      case 'FAILED_REJECTION':
      case 'FOLLOW_THROUGH_FAILED': return cfg.enableFailedRejection;
      default: return Boolean(behaviour || true);
    }
  }

  /**
   * Evaluates one (symbol, timeframe) against genuine bars (or passed test bars in deterministic tests).
   */
  evaluateSymbolTimeframe(symbol, timeframe, opts = {}) {
    const cfg = this.configService.getConfig();
    const rawBars = Array.isArray(opts.bars)
      ? opts.bars
      : (this.db ? this.db.getCandles(symbol, timeframe, 300) : []);

    const emaRes = this.emaService.calculate(rawBars, {
      timeframe,
      allowPeriodCustomization: cfg.allowPeriodCustomization,
      ema10Period: cfg.ema10Period,
      ema200Period: cfg.ema200Period
    });

    const candles = emaRes.candles;
    const n = candles.length;
    const latestCandle = n > 0 ? candles[n - 1] : null;
    const prevCandle = n > 1 ? candles[n - 2] : null;
    const livePrice = Number.isFinite(opts.livePrice)
      ? Number(opts.livePrice)
      : (this.db?.getLatestTick?.(symbol)?.price ?? latestCandle?.close ?? null);

    const feedHealth = opts.feedStatusOverride
      ? { status: opts.feedStatusOverride, canEmitAlerts: opts.feedStatusOverride === 'LIVE' || opts.feedStatusOverride === 'DELAYED', reason: opts.feedStatusOverride }
      : this.getDataFeedStatus(symbol, n);

    const candleBehaviour = n > 0 ? this.candleAnalyzer.analyze(candles, n - 1, cfg) : null;
    const rawRegimeClass = this.sidewaysDetector.classify(candles, emaRes.ema10.series, cfg);
    const marketRegime = this.regimeManager.update({
      symbol,
      timeframe,
      classification: rawRegimeClass,
      candleTimestamp: latestCandle?.timestamp || 0,
      isClosedCandle: latestCandle ? latestCandle.state !== 'FORMING' : true,
      config: cfg
    });
    const magnetic = this.magneticMonitor.evaluate({
      symbol,
      candles,
      ema200Series: emaRes.ema200.series,
      price: livePrice,
      config: cfg
    });

    const ema10Val = emaRes.ema10.value;
    const ema200Val = emaRes.ema200.value;
    const dist10Abs = Number.isFinite(livePrice) && Number.isFinite(ema10Val) ? Number(Math.abs(livePrice - ema10Val).toFixed(6)) : null;
    const dist10Pct = Number.isFinite(livePrice) && Number.isFinite(ema10Val) && ema10Val > 0 ? Number((((livePrice - ema10Val) / ema10Val) * 100).toFixed(4)) : null;

    // Track separation before evaluating touch/retest eligibility
    if (n > 0 && emaRes.ema10.available) {
      this.smartFilter.interactionManager.updateZoneSeparation({
        symbol,
        timeframe,
        emaType: '10_EMA',
        price: livePrice,
        emaValue: ema10Val,
        atr: marketRegime.atrMetrics?.atr,
        candleTimestamp: latestCandle.timestamp,
        isClosedCandle: latestCandle.state !== 'FORMING',
        config: cfg
      });
    }
    const interState10 = this.smartFilter.interactionManager.getState(symbol, timeframe, '10_EMA');

    const detectedRaw = [];
    if (marketRegime.regimeChanged && cfg.enableRegimeChangeAlerts !== false) {
      detectedRaw.push({
        category: 'REGIME',
        eventType: 'REGIME_CHANGED',
        state: 'CONFIRMED',
        details: `Market regime shifted from ${marketRegime.previousRegime || 'UNKNOWN'} to ${marketRegime.currentRegime} (rule evidence ${marketRegime.evidenceScore}/100): ${(marketRegime.contributingConditions || []).join('; ')}.`
      });
    }

    if (n > 0 && emaRes.ema10.available) {
      const prox10 = this.proximityDetector.evaluate({
        candle: latestCandle,
        prevCandle,
        price: livePrice,
        emaValue: ema10Val,
        emaPrevValue: emaRes.ema10.prevValue,
        label: '10 EMA',
        config: cfg
      });
      if (prox10) detectedRaw.push(prox10);

      const touch10 = this.touchDetector.evaluate({
        candle: latestCandle,
        price: livePrice,
        emaValue: ema10Val,
        label: '10 EMA',
        config: cfg,
        eligibleForFreshRetest: interState10.eligibleForFreshRetest
      });
      if (touch10) detectedRaw.push(touch10);

      const rej10 = this.rejectionDetector.evaluate({
        candles,
        index: n - 1,
        emaValue: ema10Val,
        emaName: '10 EMA',
        config: cfg
      });
      if (rej10) detectedRaw.push(rej10);

      const cross10 = this.crossoverDetector.evaluate({
        candles,
        emaSeries: emaRes.ema10.series,
        emaName: '10 EMA',
        config: cfg
      });
      detectedRaw.push(...cross10);
    }

    if (magnetic.available) {
      detectedRaw.push(...magnetic.events);
    }
    const emaRelationship = this.relationshipAnalyzer.evaluate({
      ema10Series: emaRes.ema10.series,
      ema200Series: emaRes.ema200.series,
      candles,
      atrSeries: marketRegime?.atrMetrics?.atrSeries || null,
      config: cfg
    });
    if (emaRelationship.available && emaRelationship.events?.length > 0) {
      detectedRaw.push(...emaRelationship.events);
    }

    // Also inspect significant standalone candle pattern around EMAs when near either EMA
    const nearAnyEma = (dist10Pct !== null && Math.abs(dist10Pct) <= cfg.proximityPct * 2)
      || (magnetic.distance?.absPctDistance !== undefined && magnetic.distance.absPctDistance <= cfg.proximityPct * 2);
    if (nearAnyEma && candleBehaviour && ['BULLISH_ENGULFING', 'BEARISH_ENGULFING', 'HAMMER', 'SHOOTING_STAR'].includes(candleBehaviour.primaryPattern)) {
      detectedRaw.push({
        category: 'CANDLE',
        eventType: 'CANDLE_PATTERN_DETECTED',
        classification: candleBehaviour.primaryPattern,
        state: latestCandle.state === 'FORMING' ? 'FORMING' : 'CONFIRMED',
        details: `${candleBehaviour.primaryPattern.replaceAll('_', ' ')} detected near EMA zone (rejection strength ${candleBehaviour.rejectionStrength}/100).`
      });
    }

    const emittedEvents = [];
    const notifications = [];
    const stepMs = TIMEFRAME_MS[timeframe] || 300000;

    if (!opts.suppressAlerts && feedHealth.canEmitAlerts && latestCandle) {
      // Check follow-through / failed rejection updates cleanly on closed candles
      if (latestCandle.state === 'CLOSED') {
        const ftEvents = this.lifecycle.processClosedCandleUpdates({
          symbol,
          timeframe,
          closedCandle: latestCandle,
          ema10: ema10Val,
          ema200: ema200Val,
          config: cfg
        });
        for (const ft of ftEvents) {
          emittedEvents.push(ft);
          const nRec = this.notifier.dispatch(ft, cfg);
          if (nRec) notifications.push(nRec);
        }
      }

      for (const rawEvt of detectedRaw) {
        if (!this._isEventTypeEnabled(rawEvt.eventType, cfg, rawEvt.state, candleBehaviour)) continue;
        const dedupCheck = this.dedup.shouldEmit({
          symbol,
          timeframe,
          eventType: rawEvt.eventType,
          candleOpenTimestamp: latestCandle.timestamp,
          state: rawEvt.state,
          cooldownMs: cfg.cooldownSeconds * 1000
        });
        if (!dedupCheck.allowed) continue;

        const filterDecision = this.smartFilter.evaluate({
          symbol,
          timeframe,
          rawEvent: rawEvt,
          regime: marketRegime.currentRegime,
          candleBehaviour,
          price: livePrice,
          ema10: ema10Val,
          ema200: ema200Val,
          atr: marketRegime.atrMetrics?.atr,
          candleTimestamp: latestCandle.timestamp,
          barIndex: n - 1,
          isClosedCandle: latestCandle.state !== 'FORMING',
          config: cfg
        });

        const saved = this.lifecycle.recordEvent({
          symbol,
          timeframe,
          currentPrice: livePrice,
          ema10: ema10Val,
          ema200: ema200Val,
          dist10Abs,
          dist10Pct,
          dist200Abs: magnetic.distance?.absDistance ?? null,
          dist200Pct: magnetic.distance?.pctDistance ?? null,
          dist200Ticks: magnetic.distance?.tickDistance ?? null,
          eventType: rawEvt.eventType,
          category: rawEvt.category,
          classification: rawEvt.classification || rawEvt.eventType,
          candleBehaviour,
          state: rawEvt.state,
          candleOpenTimestamp: latestCandle.timestamp,
          candleCloseTimestamp: latestCandle.closeTime || (latestCandle.timestamp + stepMs),
          candleStatus: latestCandle.state,
          confirmationDetails: filterDecision.suppressionReason
            ? `${rawEvt.details} [Filtered: ${filterDecision.suppressionReason}]`
            : rawEvt.details,
          dataFeedStatus: feedHealth.status,
          marketRegime: marketRegime.currentRegime,
          sidewaysFilterStatus: filterDecision.sidewaysFilterStatus,
          interactionState: filterDecision.interactionState,
          deliveryState: filterDecision.deliveryState,
          suppressionReason: filterDecision.suppressionReason,
          rejectionDirection: rawEvt.rejectionDirection || null,
          invalidationLevel: rawEvt.invalidationLevel ?? null,
          continuationLevel: rawEvt.continuationLevel ?? null,
          emaReference: rawEvt.emaReference ?? null
        });

        if (filterDecision.action === 'DELIVER') {
          emittedEvents.push(saved);
          const notif = this.notifier.dispatch(saved, cfg);
          if (notif) notifications.push(notif);
        }
      }
    }

    const latestStored = this.lifecycle.queryEvents({ symbol, timeframe, deliveryState: 'DELIVERED', limit: 1 })[0] || null;
    const proximityStatus = !emaRes.ema10.available
      ? 'WARMING_UP'
      : (detectedRaw.some((e) => e.eventType.includes('REJECTION'))
          ? 'REJECTION_ACTIVE'
          : (detectedRaw.some((e) => e.eventType.includes('TOUCH'))
              ? 'TOUCHING_EMA'
              : (detectedRaw.some((e) => e.eventType.includes('APPROACH'))
                  ? 'APPROACHING_EMA'
                  : (dist10Pct >= 0 ? 'ABOVE_10_EMA' : 'BELOW_10_EMA'))));

    const snapshot = {
      symbol,
      timeframe,
      strategyOwner: cfg.strategyOwner,
      strategyName: cfg.strategyName,
      livePrice,
      ema10: {
        name: '10 EMA',
        color: cfg.ema10Color,
        period: cfg.ema10Period,
        value: ema10Val,
        available: emaRes.ema10.available,
        warmingUp: emaRes.ema10.warmingUp,
        barsCount: emaRes.barsCount,
        requiredBars: cfg.ema10Period,
        distAbs: dist10Abs,
        distPct: dist10Pct
      },
      ema200: {
        name: 'MAGNETIC LINE',
        color: cfg.ema200Color,
        period: cfg.ema200Period,
        value: ema200Val,
        available: emaRes.ema200.available,
        warmingUp: emaRes.ema200.warmingUp,
        barsCount: emaRes.barsCount,
        requiredBars: cfg.ema200Period,
        distance: magnetic.distance
      },
      candleBehaviour,
      emaRelationship,
      marketRegime,
      interactionState: {
        ema10: this.smartFilter.interactionManager.getState(symbol, timeframe, '10_EMA'),
        magneticLine: this.smartFilter.interactionManager.getState(symbol, timeframe, 'MAGNETIC_LINE')
      },
      proximityStatus,
      feedHealth,
      modifiedConfig: emaRes.modifiedConfig,
      diagnostics: emaRes.diagnostics,
      latestEvent: latestStored,
      activeDetections: detectedRaw.map((e) => ({ eventType: e.eventType, state: e.state, details: e.details })),
      updatedAt: Date.now()
    };

    const snapKey = `${symbol}:${timeframe}`;
    this.snapshots.delete(snapKey);
    if (this.snapshots.size >= 250) {
      this.snapshots.delete(this.snapshots.keys().next().value);
    }
    this.snapshots.set(snapKey, snapshot);
    if (opts.triggerMode !== 'WARMUP') {
      try {
        this.broadcast({
          type: 'ema_observer.snapshot',
          channel: 'analysis',
          symbol,
          timeframe,
          data: snapshot
        });
      } catch {}
    }

    return { snapshot, emittedEvents, notifications, emaSeries: { ema10: emaRes.ema10.series, ema200: emaRes.ema200.series, candles } };
  }

  getChartBundle(symbol, timeframe = '5m', limit = 300) {
    const res = this.evaluateSymbolTimeframe(symbol, timeframe, {
      triggerMode: 'CHART_QUERY',
      suppressAlerts: true
    });
    const sliceLen = Math.min(300, Math.max(20, Number(limit) || 300));
    const candles = res.emaSeries.candles.slice(-sliceLen);
    const offset = Math.max(0, res.emaSeries.candles.length - sliceLen);
    const ema10Series = res.emaSeries.ema10.slice(offset);
    const ema200Series = res.emaSeries.ema200.slice(offset);

    const minTs = candles.length > 0 ? candles[0].timestamp : 0;
    const events = this.lifecycle.queryEvents({ symbol, timeframe, deliveryState: 'DELIVERED', limit: 200 })
      .filter((e) => e.candleOpenTimestamp >= minTs);

    return {
      snapshot: res.snapshot,
      candles,
      ema10Series,
      ema200Series,
      markers: events
    };
  }

  runHistoricalValidation({ symbol = 'XAUUSD', timeframe = '5m', bars = null, configPatch = {}, walkForwardSplitPct = 0.7 } = {}) {
    const cfg = { ...this.configService.getConfig(), ...(configPatch || {}) };
    const sourceBars = Array.isArray(bars) ? bars : (this.db ? this.db.getCandles(symbol, timeframe, 500) : []);
    return this.validationEngine.run({
      symbol,
      timeframe,
      bars: sourceBars,
      config: cfg,
      walkForwardSplitPct
    });
  }

  getStatusSummary() {
    const cfg = this.configService.getConfig();
    const cards = [];
    for (const sym of cfg.instruments) {
      const tfSnapshots = {};
      for (const tf of cfg.timeframes) {
        const snap = this.snapshots.get(`${sym}:${tf}`)
          || this.evaluateSymbolTimeframe(sym, tf, { triggerMode: 'STATUS_SYNC', suppressAlerts: true }).snapshot;
        tfSnapshots[tf] = snap;
      }
      const primaryTf = cfg.timeframes[0] || '5m';
      cards.push({
        symbol: sym,
        primaryTimeframe: primaryTf,
        primary: tfSnapshots[primaryTf],
        byTimeframe: tfSnapshots
      });
    }

    return {
      strategyOwner: cfg.strategyOwner,
      strategyName: cfg.strategyName,
      disclaimer: 'Automated Market Observation & Notification Only · Zero BUY/SELL Calls · Zero Auto-Execution · Final Trading Decision Remains With User',
      active: cfg.active,
      config: cfg,
      cards,
      recentAlerts: this.lifecycle.queryEvents({ limit: 50 }),
      notifications: this.notifier.listNotifications(50)
    };
  }
}
