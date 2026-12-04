/**
 * Live Algorithmic Analyst Service
 * Executes pure @trading-platform/engine AlgoAnalyzer & TimeMachine on live and historical data,
 * maintains hash-chained SignalEngine state per symbol, and broadcasts real-time signals.
 */

import { AlgoAnalyzer, SignalEngine, TimeMachine } from '@trading-platform/engine';
import { getSymbolSpec } from '@trading-platform/shared';
import { providerRegistry } from '../providers/ProviderRegistry.js';
import { dataHealthTracker } from '../ingest/DataHealthTracker.js';

export class LiveAnalystService {
  constructor({ db, calendarService, alertService, broadcast }) {
    this.db = db;
    this.calendarService = calendarService;
    this.alertService = alertService;
    this.broadcast = broadcast || (() => {});
    this.engines = new Map(); // key: `${symbol}:${timeframe}` -> SignalEngine
    this.lastRunAt = new Map();
  }

  _getSignalEngine(symbol, timeframe) {
    const key = `${symbol}:${timeframe}`;
    if (!this.engines.has(key)) {
      this.engines.set(key, new SignalEngine());
    }
    return this.engines.get(key);
  }

  /**
   * Computes hard vetoes from Economic Calendar & Spread/Health rules.
   */
  _collectVetoes(symbol, healthScore) {
    const vetoes = [];
    if (healthScore < 60) {
      vetoes.push(`DATA_QUALITY: Health score ${healthScore}/100 below threshold 60`);
    }
    if (this.calendarService) {
      const clean = symbol.toUpperCase().replace(/[^A-Z]/g, '');
      const cur1 = clean.length >= 6 ? clean.slice(0, 3) : 'USD';
      const cur2 = clean.length >= 6 ? clean.slice(3, 6) : 'USD';
      const embargo = this.calendarService.checkEmbargo(Date.now(), cur1);
      const embargo2 = embargo.active ? embargo : this.calendarService.checkEmbargo(Date.now(), cur2);
      if (embargo2.active) {
        vetoes.push(`NEWS_WINDOW: ${embargo2.banner}`);
      }
    }
    return vetoes;
  }

  /**
   * Analyzes a symbol on a given timeframe using stored + fetched live bars.
   */
  async analyzeSymbol(symbol, timeframe = '1m', opts = {}) {
    const sym = symbol.toUpperCase();
    let bars = this.db.getCandles(sym, timeframe, 250);

    if (bars.length < 60 || opts.refresh) {
      const fetched = await providerRegistry.fetchHistoricalWithFailover({
        symbol: sym,
        timeframe,
        limit: 200
      });
      for (const b of fetched) {
        this.db.saveCandle(b);
      }
      bars = this.db.getCandles(sym, timeframe, 250);
    }

    const latestTick = this.db.getLatestTick(sym);
    const lastBar = bars[bars.length - 1];
    const healthScore = dataHealthTracker.getHealthScore(sym);
    const isSynthetic = Boolean(latestTick?.isSynthetic ?? lastBar?.isSynthetic ?? false);
    const dataMode = isSynthetic
      ? 'SYNTHETIC'
      : (lastBar?.exchangeDelayMinutes > 0 ? 'DELAYED' : 'LIVE');

    const vetoes = this._collectVetoes(sym, healthScore);
    const signalEngine = this._getSignalEngine(sym, timeframe);
    const paperCash = this.db.paperAccount?.cash || 25000;

    const analysis = AlgoAnalyzer.analyze({
      symbol: sym,
      timeframe,
      bars,
      accountBalance: paperCash,
      riskPct: 1.0,
      dataHealth: healthScore,
      dataMode,
      vetoes,
      signalEngine
    });

    analysis.feed = latestTick?.feed || lastBar?.feed || 'unknown';
    analysis.changePct = latestTick?.changePct ?? null;

    this.db.saveAnalysis(sym, timeframe, analysis);

    // Record hash-chained transition event into append-only ledger if actionable state changed
    const sig = analysis.signal;
    if (sig && sig.eventHash && (sig.state !== sig.fromState || opts.recordAll)) {
      this.db.appendSignalEvent(sig);
      this.broadcast({
        type: 'signal.event',
        channel: 'signals',
        data: sig
      });
    }

    // Evaluate Alert Rules DSL against live features
    if (this.alertService && sig) {
      this.alertService.evaluate({
        symbol: sym,
        timeframe,
        price: analysis.currentPrice,
        confluenceScore: sig.score,
        rsi: analysis.indicators?.rsi14,
        timestamp: Date.now()
      });
    }

    this.broadcast({
      type: 'analysis.update',
      channel: 'signals',
      data: analysis
    });

    return analysis;
  }

  /**
   * Throttled handler invoked by IngestionPipeline on tick / candle events.
   */
  async onMarketEvent(event) {
    const sym = event?.symbol;
    if (!sym) return;

    const tf = event.timeframe || '1m';
    const key = `${sym}:${tf}`;
    const now = Date.now();
    const isClosedCandle = event.type === 'candle' && event.state === 'CLOSED';
    const lastRun = this.lastRunAt.get(key) || 0;

    // Run immediately on closed candle or at most once every 6 seconds per symbol on live ticks
    if (!isClosedCandle && (now - lastRun) < 6000) {
      return;
    }

    this.lastRunAt.set(key, now);
    try {
      await this.analyzeSymbol(sym, tf);
    } catch (err) {
      console.warn(`[LiveAnalyst] Analysis failed for ${key}:`, err.message);
    }
  }

  /**
   * Executes TimeMachine 10,000-path intraday bootstrap simulation on real historical 5m bars.
   */
  async runTimeMachine({ symbol, entry, stop, target, side = 'buy', replays = 10000, seed = 19, barsRemaining = 36 }) {
    const sym = symbol.toUpperCase();
    const spec = getSymbolSpec(sym);

    // Try 60d of 5m bars (up to 1000+ bars) for realistic intraday pool
    let bars5m = await providerRegistry.fetchHistoricalWithFailover({
      symbol: sym,
      timeframe: '5m',
      limit: 1000,
      customRange: '60d'
    });

    if (!bars5m || bars5m.length < 40) {
      bars5m = this.db.getCandles(sym, '5m', 500);
    }
    if (!bars5m || bars5m.length < 40) {
      bars5m = await providerRegistry.fetchHistoricalWithFailover({
        symbol: sym,
        timeframe: '5m',
        limit: 200
      });
    }

    return TimeMachine.run({
      bars: bars5m,
      entry: Number(entry),
      stop: Number(stop),
      target: Number(target),
      side,
      replays: Math.min(20000, Math.max(500, Number(replays) || 10000)),
      barsRemaining: Number(barsRemaining) || 36,
      seed: Number(seed) || 19,
      precision: spec.pricePrecision || 2
    });
  }
}
