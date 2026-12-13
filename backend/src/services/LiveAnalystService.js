/**
 * Live Algorithmic Analyst Service
 * Executes pure @trading-platform/engine AlgoAnalyzer & TimeMachine with MTF context,
 * keeps GET endpoints cleanly read-only (C2 fix), commits ledger transitions strictly on closed bars,
 * feeds AlertService / WebSocket / AutoTraderService, and enforces real symbol currency blackouts.
 */

import { AlgoAnalyzer, SignalEngine, TimeMachine } from '@trading-platform/engine';
import { getSymbolSpec } from '@trading-platform/shared';
import { providerRegistry } from '../providers/ProviderRegistry.js';
import { dataHealthTracker } from '../ingest/DataHealthTracker.js';
import { getQuoteToUsdRate } from './RiskFirewallService.js';

const HTF_MAP = {
  '1m': '15m',
  '5m': '1H',
  '15m': '4H',
  '30m': '4H',
  '1H': '1D',
  '4H': '1W',
  '1D': '1W',
  '1W': '1W'
};

export class LiveAnalystService {
  constructor({ db, calendarService, alertService, broadcast }) {
    this.db = db;
    this.calendarService = calendarService;
    this.alertService = alertService;
    this.broadcast = broadcast || (() => {});
    this.onClosedAnalysisHook = null;
    this.engines = new Map();
    this.lastRunAt = new Map();
    this.inflightAnalyses = new Map();
  }

  _getStreamTailFromDb(symbol, timeframe) {
    const events = this.db?.getSignalEvents?.() || [];
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i].symbol === symbol && events[i].timeframe === timeframe) {
        return events[i];
      }
    }
    const ckHash = this.db?.signalCheckpoints?.[`${symbol}:${timeframe}`];
    if (ckHash) {
      return { symbol, timeframe, eventHash: ckHash, seq: 0, state: 'NO_TRADE', direction: 'neutral' };
    }
    return null;
  }

  setClosedAnalysisHook(fn) {
    this.onClosedAnalysisHook = fn;
  }

  _getSignalEngine(symbol, timeframe) {
    const key = `${symbol}:${timeframe}`;
    if (!this.engines.has(key)) {
      if (this.engines.size >= 250) {
        const oldestKey = this.engines.keys().next().value;
        this.engines.delete(oldestKey);
        this.lastRunAt.delete(oldestKey);
      }
      const eng = new SignalEngine();
      const tail = this._getStreamTailFromDb(symbol, timeframe);
      if (tail) {
        eng.previousLedgerHash = tail.eventHash;
        eng.seq = tail.seq || 0;
        eng.currentState = tail.state || 'NO_TRADE';
        eng.currentDirection = tail.direction || 'neutral';
      }
      this.engines.set(key, eng);
    }
    return this.engines.get(key);
  }

  _getCurrenciesForSymbol(symbol) {
    const spec = getSymbolSpec(symbol);
    if (spec.assetClass === 'FOREX' || spec.assetClass === 'COMMODITY_METALS') {
      return [spec.baseCurrency || 'USD', spec.quoteCurrency || 'USD'];
    }
    return ['USD'];
  }

  _collectVetoes(symbol, healthScore, dataMode, latestTick, hasClosedBars) {
    const vetoes = [];
    // Only fail data quality veto when neither live health nor valid cached bars are acceptable for live trading
    const diag = dataHealthTracker.getSymbolDiagnostics(symbol);
    const freshness = dataHealthTracker.getFeedFreshness(symbol);
    if (dataMode !== 'SYNTHETIC' && !hasClosedBars) {
      vetoes.push(`DATA_QUALITY: Waiting for 25 closed bars`);
    } else if (['LIVE', 'DELAYED', 'STALE', 'CLOSED'].includes(dataMode) && diag.known && healthScore < 60) {
      vetoes.push(`DATA_QUALITY: ${diag.dataMode} health ${healthScore}/100 below threshold 60`);
    } else if (diag.known && ['WS', 'STREAM', 'POLL'].includes(freshness.transport) && !freshness.fresh) {
      vetoes.push(`FEED_DISCONNECTED_OR_STALE: ${freshness.transport} feed ${freshness.status} (${freshness.ageMs}ms)`);
    }

    if (latestTick && Number.isFinite(latestTick.bid) && Number.isFinite(latestTick.ask) && latestTick.bid > 0 && latestTick.ask >= latestTick.bid) {
      const spreadPct = ((latestTick.ask - latestTick.bid) / latestTick.bid) * 100;
      if (spreadPct > 0.35) {
        vetoes.push(`EXCESSIVE_SPREAD: Live spread ${spreadPct.toFixed(2)}% > 0.35%`);
      }
    }

    if (this.calendarService) {
      const currencies = this._getCurrenciesForSymbol(symbol);
      const now = Date.now();
      for (const cur of currencies) {
        const embargo = this.calendarService.checkEmbargo(now, cur);
        if (embargo.active) {
          vetoes.push(`NEWS_WINDOW: ${embargo.banner}`);
          break;
        }
      }
    }
    return vetoes;
  }

  /**
   * Analyzes a symbol.
   * When opts.readOnly === true (GET routes / scanner), computes/reads without mutating the committed signal ledger.
   * When opts.commit === true (closed candle event), advances persistent SignalEngine, appends hash chain,
   * evaluates AlertRules, broadcasts signal/alert frames, and invokes AutoTraderService.
   */
  async analyzeSymbol(symbol, timeframe = '1m', opts = {}) {
    const sym = String(symbol || '').toUpperCase().replace(/[/_-]/g, '');
    const readOnly = Boolean(opts.readOnly);

    // Fast path: return cached analysis on pure GETs unless refresh/commit requested
    const existing = this.db.getAnalysis(sym, timeframe);
    if (readOnly && !opts.refresh && existing && existing.asOf) {
      return existing;
    }

    const inflightKey = `${sym}:${timeframe}:${readOnly ? 'ro' : 'rw'}:${opts.commit ? 'c' : 'p'}`;
    if (this.inflightAnalyses.has(inflightKey)) {
      return this.inflightAnalyses.get(inflightKey);
    }

    const promise = this._analyzeSymbolImpl(sym, timeframe, readOnly, opts).finally(() => {
      this.inflightAnalyses.delete(inflightKey);
    });
    this.inflightAnalyses.set(inflightKey, promise);
    return promise;
  }

  async _analyzeSymbolImpl(sym, timeframe, readOnly, opts) {

    let bars = this.db.getCandles(sym, timeframe, 250);
    if ((bars.length < 60 || opts.refresh) && !opts.skipFetch) {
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

    const hasSyntheticBars = bars.some(b => b.isSynthetic);
    const htfTf = HTF_MAP[timeframe] || '1H';
    let htfBars = htfTf !== timeframe ? this.db.getCandles(sym, htfTf, 100) : [];
    if (htfTf !== timeframe && htfBars.length < 25 && !opts.skipFetch && !opts.skipHtfFetch && !hasSyntheticBars) {
      const fetchedHtf = await providerRegistry.fetchHistoricalWithFailover({
        symbol: sym,
        timeframe: htfTf,
        limit: 80
      });
      for (const hb of fetchedHtf) {
        this.db.saveCandle(hb);
      }
      htfBars = this.db.getCandles(sym, htfTf, 100);
    }

    const latestTick = this.db.getLatestTick(sym);
    const lastBar = bars[bars.length - 1];
    const diag = dataHealthTracker.getSymbolDiagnostics(sym);
    const closedCount = bars.filter(b => b.state !== 'FORMING').length;
    const healthScore = diag.known ? diag.score : 0;

    const isSynthetic = Boolean(latestTick?.isSynthetic ?? lastBar?.isSynthetic ?? false);
    const dataMode = isSynthetic
      ? 'SYNTHETIC'
      : (!latestTick && bars.length === 0
          ? 'OFFLINE'
          : (diag.known && (diag.dataMode === 'CLOSED' || diag.dataMode === 'STALE' || diag.dataMode === 'CACHED')
              ? diag.dataMode
              : (latestTick?.dataMode === 'CACHED'
                  ? 'CACHED'
                  : (lastBar?.exchangeDelayMinutes > 0 || latestTick?.dataMode === 'DELAYED'
                      ? 'DELAYED'
                      : (diag.known || latestTick?.dataMode === 'LIVE' ? 'LIVE' : 'HISTORICAL')))));

    const spreadPct = (latestTick && Number.isFinite(latestTick.bid) && Number.isFinite(latestTick.ask) && latestTick.bid > 0)
      ? ((latestTick.ask - latestTick.bid) / latestTick.bid) * 100
      : null;

    const vetoes = this._collectVetoes(sym, healthScore, dataMode, latestTick, closedCount >= 25);

    // Ensure persistent per-stream engine aligns strictly with the last recorded ledger tail in DB
    const tail = this._getStreamTailFromDb(sym, timeframe);
    const persistentEngine = this._getSignalEngine(sym, timeframe);
    if (tail) {
      persistentEngine.previousLedgerHash = tail.eventHash;
      persistentEngine.seq = tail.seq || 0;
    } else {
      persistentEngine.previousLedgerHash = '0'.repeat(64);
      persistentEngine.seq = 0;
    }
    const prevHashBefore = persistentEngine.previousLedgerHash;
    const prevSeqBefore = persistentEngine.seq;

    // Clone engine state when performing read-only / intra-bar preview so GET calls stay idempotent
    let signalEngineToUse = persistentEngine;
    if (!opts.commit) {
      const preview = new SignalEngine();
      preview.currentState = persistentEngine.currentState;
      preview.currentDirection = persistentEngine.currentDirection;
      preview.previousLedgerHash = persistentEngine.previousLedgerHash;
      preview.seq = persistentEngine.seq;
      signalEngineToUse = preview;
    }

    const paperCash = this.db.paperAccount?.cash || 25000;
    const refPx = latestTick?.price || lastBar?.close || null;
    const quoteToUsdRate = refPx ? getQuoteToUsdRate(getSymbolSpec(sym), refPx, this.db) : null;
    const analysis = AlgoAnalyzer.analyze({
      symbol: sym,
      timeframe,
      bars,
      htfBars,
      htfTimeframe: htfTf,
      accountBalance: paperCash,
      riskPct: 1.0,
      dataHealth: healthScore,
      dataMode,
      vetoes,
      spreadPct,
      vetoOnHtfConflict: false,
      signalEngine: signalEngineToUse,
      quoteToUsdRate
    });

    analysis.feed = latestTick?.feed || lastBar?.feed || 'unknown';
    analysis.changePct = latestTick?.changePct ?? null;

    this.db.saveAnalysis(sym, timeframe, analysis);

    if (opts.commit) {
      const sig = analysis.signal;
      if (sig && sig.eventHash && (sig.state !== sig.fromState || opts.recordAll)) {
        this.db.appendSignalEvent(sig);
        this.broadcast({
          type: 'signal.event',
          channel: 'signals',
          symbol: sym,
          timeframe,
          data: sig
        });
      } else {
        // Revert seq/hash when same-state snapshot is not written to ledger so seq #1 -> #2 stays contiguous
        persistentEngine.previousLedgerHash = prevHashBefore;
        persistentEngine.seq = prevSeqBefore;
      }

      if (this.alertService && sig) {
        const fired = this.alertService.evaluate({
          symbol: sym,
          timeframe,
          price: analysis.currentPrice,
          confluenceScore: sig.score,
          rsi: analysis.indicators?.rsi14,
          timestamp: Date.now()
        });
        for (const notif of fired) {
          this.broadcast({
            type: 'alert.fired',
            channel: 'alerts',
            symbol: sym,
            data: notif
          });
        }
      }

      if (this.onClosedAnalysisHook) {
        try {
          this.onClosedAnalysisHook(analysis);
        } catch (err) {
          console.warn(`[LiveAnalyst] AutoTrader hook notice for ${sym}:`, err.message);
        }
      }
    }

    if (opts.commit || opts.broadcastUpdate) {
      this.broadcast({
        type: 'analysis.update',
        channel: 'signals',
        symbol: sym,
        timeframe,
        data: analysis
      });
    }

    return analysis;
  }

  async onMarketEvent(event) {
    const sym = event?.symbol;
    if (!sym) return;

    const tf = event.timeframe || '1m';
    const key = `${sym}:${tf}`;
    const now = Date.now();
    const isClosedCandle = event.type === 'candle' && event.state === 'CLOSED';
    const lastRun = this.lastRunAt.get(key) || 0;

    if (!isClosedCandle && (now - lastRun) < 6000) {
      return;
    }

    this.lastRunAt.set(key, now);
    try {
      await this.analyzeSymbol(sym, tf, {
        commit: isClosedCandle,
        broadcastUpdate: true,
        skipFetch: true,
        skipHtfFetch: true
      });
    } catch (err) {
      console.warn(`[LiveAnalyst] Analysis notice for ${key}:`, err.message);
    }
  }

  async runTimeMachine({ symbol, entry, stop, target, side = 'buy', replays = 10000, seed = 19, barsRemaining = 36 }) {
    const sym = String(symbol || '').toUpperCase().replace(/[/_-]/g, '');
    const spec = getSymbolSpec(sym);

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
      barsRemaining: Math.min(500, Math.max(4, Number(barsRemaining) || 36)),
      seed: Number(seed) || 19,
      precision: spec.pricePrecision || 2
    });
  }
}
