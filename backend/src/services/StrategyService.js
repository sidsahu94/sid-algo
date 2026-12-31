/**
 * Strategy Development & Versioning Service
 * Manages configurable algorithmic strategy templates, activation states, parameters, and risk bounds.
 */

import {
  BacktestEngine,
  HistoricalValidationEngine,
  calculateEMA,
  calculateRSI,
  calculateATR,
  calculateBollingerBands,
  calculateSupertrend
} from '@trading-platform/engine';

const SHUBHAM_STRATEGY_DEF = {
  id: 'strat-shubham-personal',
  name: 'SHUBHAM GADEKAR · 10 EMA + 200 EMA MAGNETIC LINE',
  category: 'EMA_OBSERVER',
  styleTag: 'Observation · MTF',
  pricingTier: 'FREE',
  reserved: false,
  available: true,
  observationOnly: true,
  version: '2.1.0',
  enabled: true,
  assets: ['XAUUSD', 'BTCUSDT', 'ETHUSDT', 'EURUSD'],
  timeframes: ['1m', '3m', '5m', '15m', '30m', '1H', '4H', '1D'],
  minConfluence: 65,
  minRRR: 2.0,
  stopRule: 'OBSERVATION_ONLY',
  indicators: ['10 EMA (Red)', '200 EMA Magnetic Line (White)', 'ATR(14)', 'Candle Rejection & Engulfing'],
  entryRules: [
    '10 EMA interaction detector: approach, touch, bullish/bearish rejection, cross, sustained break, and failed break',
    '200 EMA Magnetic Line monitor: independent approach, touch, rejection, cross, moving towards/away tracking',
    'Candle behaviour analyzer: wick ratio, closing position, Hammer, Shooting Star, Engulfing, and follow-through',
    'Sideways market filter suppresses repetitive 10 EMA touches while keeping 200 EMA Magnetic Line independent'
  ],
  exitRules: [
    'Observation & notification engine only: never generates forced BUY/SELL trade recommendations or places orders',
    'One alert per EMA zone interaction; re-arms only after price moves away for a fresh retest',
    'Configurable per-timeframe candle cooldown with automatic directional re-activation'
  ],
  limitations: 'Real-time market observation and alert engine. Final trading decisions always remain with the trader; requires >= 200 bars for 200 EMA Magnetic Line warmup.',
  description: 'Shubham Gadekar rule-based 10 EMA Rejection + 200 EMA Magnetic Line observation platform with modular sideways filtering, duplicate suppression, and independent 200 EMA monitoring across 1m to 1D.',
  createdAt: 1700000000000
};

const DEFAULT_STRATEGIES = [
  SHUBHAM_STRATEGY_DEF,
  {
    id: 'strat-smc-mtf',
    name: 'SMC Institutional Liquidity & MTF',
    category: 'SMC_ICT',
    styleTag: 'Intraday',
    pricingTier: 'FREE',
    reserved: false,
    available: true,
    version: '2.1.0',
    enabled: true,
    assets: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XAUUSD', 'EURUSD'],
    timeframes: ['5m', '15m', '1H'],
    minConfluence: 70,
    minRRR: 2.0,
    stopRule: 'ATR_1.5X',
    entryRules: ['Higher-timeframe trend alignment', 'Break of Structure or Liquidity Sweep', 'EMA momentum agreement'],
    exitRules: ['Structural 1.5x ATR stop', '2.0R target projection'],
    limitations: 'Reduced edge in tight sideways ranges before major news events.',
    description: 'Combines higher-timeframe trend alignment with liquidity sweeps and structure breakouts.',
    createdAt: 1700000000000
  },
  {
    id: 'strat-orb-daytrader',
    name: '5m Opening Range Breakout + VWAP',
    category: 'BREAKOUT',
    styleTag: 'Scalping',
    pricingTier: 'FREE',
    reserved: false,
    available: true,
    version: '1.4.0',
    enabled: true,
    assets: ['TSLA', 'NVDA', 'AAPL', 'SPY', 'QQQ', 'BTCUSDT'],
    timeframes: ['5m'],
    minConfluence: 68,
    minRRR: 1.5,
    stopRule: 'OR_MIDPOINT',
    entryRules: ['Breakout above/below session opening range', 'Volume confirmation (>1.3x)', 'VWAP directional agreement'],
    exitRules: ['Opening range midpoint stop', '1.5R to 2.0R measured target'],
    limitations: 'Requires liquid market open participation; false breaks occur on low volume.',
    description: 'Captures session opening breakouts aligned with Volume-Weighted Average Price.',
    createdAt: 1700000000000
  },
  {
    id: 'strat-supertrend-adx',
    name: 'Supertrend + ADX Trend Follower',
    category: 'TREND_FOLLOWING',
    styleTag: 'Swing',
    pricingTier: 'FREE',
    reserved: false,
    available: true,
    version: '1.2.0',
    enabled: true,
    assets: ['BTCUSDT', 'SOLUSDT', 'XAUUSD', 'NVDA'],
    timeframes: ['15m', '1H'],
    minConfluence: 65,
    minRRR: 2.0,
    stopRule: 'SUPERTREND_BAND',
    entryRules: ['EMA(20) > EMA(50) trend slope', 'Supertrend(10,3) alignment', 'ADX trend strength confirmation'],
    exitRules: ['Supertrend trailing stop', '2.0R risk-reward exit'],
    limitations: 'Lags fast V-reversals during sudden macro spikes.',
    description: 'Rides established multi-hour directional trends with trailing ATR volatility stops.',
    createdAt: 1700000000000
  },
  {
    id: 'strat-vwap-reversion',
    name: 'VWAP + Bollinger Extremes Mean Reversion',
    category: 'MEAN_REVERSION',
    styleTag: 'Scalping',
    pricingTier: 'FREE',
    reserved: false,
    available: true,
    version: '1.0.0',
    enabled: false,
    assets: ['EURUSD', 'GBPUSD', 'AUDUSD', 'SPY'],
    timeframes: ['5m', '15m'],
    minConfluence: 72,
    minRRR: 1.8,
    stopRule: 'ATR_1.2X',
    entryRules: ['2.0 SD Bollinger outer band tag', 'RSI exhaustion', 'Price reverts toward VWAP'],
    exitRules: ['1.2x ATR protective stop', 'Mean return target at VWAP/EMA20'],
    limitations: 'Underperforms during strong news breakouts where trends extend beyond bands.',
    description: 'Fades overstretched band excursions back toward intraday fair value.',
    createdAt: 1700000000000
  }
];

export class StrategyService {
  constructor(db, { emaObserver = null } = {}) {
    this.db = db;
    this.emaObserver = emaObserver;
    this.validationEngine = new HistoricalValidationEngine();
    if (!Array.isArray(this.db.strategies) || this.db.strategies.length === 0) {
      this.db.strategies = DEFAULT_STRATEGIES.map(s => ({ ...s }));
    }
  }

  setEmaObserver(emaObserver) {
    this.emaObserver = emaObserver;
  }

  getStrategies() {
    if (!Array.isArray(this.db.strategies) || this.db.strategies.length === 0) {
      this.db.strategies = DEFAULT_STRATEGIES.map(s => ({ ...s }));
    } else {
      const idx = this.db.strategies.findIndex(s => s.id === 'strat-shubham-personal');
      if (idx === -1) {
        this.db.strategies.unshift({ ...SHUBHAM_STRATEGY_DEF });
      } else if (this.db.strategies[idx].reserved || this.db.strategies[idx].version === 'RESERVED') {
        this.db.strategies[idx] = {
          ...SHUBHAM_STRATEGY_DEF,
          updatedAt: Date.now()
        };
      }
    }
    return this.db.strategies;
  }

  getMarketplaceCatalog() {
    const list = this.getStrategies();
    return list.map((strat) => {
      const primarySym = Array.isArray(strat.assets) && strat.assets[0] ? strat.assets[0] : 'BTCUSDT';
      const primaryTf = Array.isArray(strat.timeframes) && strat.timeframes.includes('5m')
        ? '5m'
        : (Array.isArray(strat.timeframes) && strat.timeframes[0] ? strat.timeframes[0] : '5m');
      const candles = this.db?.getCandles?.(primarySym, primaryTf, 500) || [];

      if (strat.observationOnly || strat.category === 'EMA_OBSERVER') {
        const obsCfg = this.emaObserver?.configService?.getConfig?.() || null;
        const obsSnap = this.emaObserver?.snapshots?.get?.(`${primarySym}:${primaryTf}`) || null;
        if (candles.length < 40) {
          return {
            ...strat,
            enabled: obsCfg ? Boolean(obsCfg.active) : strat.enabled,
            pricingTier: 'FREE',
            liveObserver: obsSnap ? {
              regime: obsSnap?.marketRegime?.currentRegime || obsSnap?.regime?.currentRegime || obsSnap?.regime || null,
              ema10: obsSnap.ema10,
              ema200: obsSnap.ema200,
              ema200WarmingUp: obsSnap.ema200WarmingUp,
              feedStatus: obsSnap.feedStatus
            } : null,
            performance: {
              sampleStatus: 'INSUFFICIENT_HISTORY',
              observationMode: true,
              symbolTested: primarySym,
              timeframeTested: primaryTf,
              winRate: null,
              profitFactor: null,
              maxDrawdownPct: null,
              totalTrades: 0,
              noiseReductionPct: null,
              magneticEventsRetained: 0,
              sidewaysPct: null,
              testingPeriod: `${candles.length} bars (<40 needed)`,
              expectancy: null
            }
          };
        }

        const val = this.validationEngine.run({
          symbol: primarySym,
          timeframe: primaryTf,
          bars: candles,
          config: obsCfg || {}
        });
        const firstDate = new Date(candles[0].timestamp).toISOString().slice(0, 10);
        const lastDate = new Date(candles[candles.length - 1].timestamp).toISOString().slice(0, 10);
        const filtering = val?.filtering || {};
        const afterCount = filtering.alertsAfterFiltering ?? 0;
        const liveRegime = obsSnap?.marketRegime?.currentRegime || obsSnap?.regime?.currentRegime || obsSnap?.regime || null;

        return {
          ...strat,
          enabled: obsCfg ? Boolean(obsCfg.active) : strat.enabled,
          pricingTier: 'FREE',
          liveObserver: obsSnap ? {
            regime: liveRegime,
            ema10: obsSnap.ema10,
            ema200: obsSnap.ema200,
            ema200WarmingUp: obsSnap.ema200WarmingUp,
            feedStatus: obsSnap.feedStatus
          } : null,
          performance: {
            sampleStatus: afterCount > 0 ? 'VERIFIED' : 'NO_TRIGGERS_IN_WINDOW',
            observationMode: true,
            symbolTested: primarySym,
            timeframeTested: primaryTf,
            barsEvaluated: candles.length,
            winRate: null,
            profitFactor: null,
            maxDrawdownPct: null,
            totalTrades: afterCount,
            alertsBeforeFiltering: filtering.alertsBeforeFiltering ?? 0,
            noiseReductionPct: filtering.noiseReductionPct ?? 0,
            importantEventsRetained: filtering.importantEventsRetained ?? 0,
            magneticEventsRetained: filtering.magneticEventsRetained ?? 0,
            sidewaysPct: val?.regimes?.sidewaysPct ?? 0,
            testingPeriod: `${firstDate} to ${lastDate} (${candles.length} bars)`,
            expectancy: null
          }
        };
      }

      if (strat.reserved) {
        return {
          ...strat,
          pricingTier: 'FREE',
          performance: {
            sampleStatus: 'RESERVED_AWAITING_RULES',
            winRate: null,
            profitFactor: null,
            maxDrawdownPct: null,
            totalTrades: 0,
            testingPeriod: 'Not configured',
            expectancy: null
          }
        };
      }

      if (candles.length < 40) {
        return {
          ...strat,
          pricingTier: strat.pricingTier || 'FREE',
          performance: {
            sampleStatus: 'INSUFFICIENT_HISTORY',
            symbolTested: primarySym,
            timeframeTested: primaryTf,
            winRate: null,
            profitFactor: null,
            maxDrawdownPct: null,
            totalTrades: 0,
            testingPeriod: `${candles.length} bars (<40 needed)`,
            expectancy: null
          }
        };
      }

      const quoteRate = primarySym.endsWith('JPY') ? (1 / Math.max(1, candles[candles.length - 1].close || 150)) : 1.0;
      const bt = new BacktestEngine({ symbol: primarySym, timeframe: primaryTf, candles, initialCapital: 25000, quoteToUsdRate: quoteRate });
      const res = bt.run((view) => {
        const bars = view.getBars();
        if (bars.length < 28) return null;
        const closes = bars.map(b => b.close);
        const idx = closes.length - 1;
        const prev = idx - 1;
        const atr = calculateATR(bars, 14)[idx];
        if (!atr) return null;

        if (strat.category === 'MEAN_REVERSION') {
          const bb = calculateBollingerBands(closes, 20, 2)[idx];
          const rsi = calculateRSI(closes, 14)[idx];
          if (!bb || !rsi) return null;
          if (closes[idx] <= bb.lower && rsi < 42) {
            return { signal: 'BUY', stopLoss: closes[idx] - 1.2 * atr, takeProfit: closes[idx] + 2.2 * atr, lots: 0.1 };
          }
          if (closes[idx] >= bb.upper && rsi > 58) {
            return { signal: 'SELL', stopLoss: closes[idx] + 1.2 * atr, takeProfit: closes[idx] - 2.2 * atr, lots: 0.1 };
          }
          return null;
        }

        if (strat.category === 'TREND_FOLLOWING') {
          const st = calculateSupertrend(bars, 10, 3.0);
          const cur = st[idx];
          const prv = st[prev];
          if (!cur || !prv) return null;
          if (prv.direction !== 'bull' && cur.direction === 'bull') {
            return { signal: 'BUY', stopLoss: closes[idx] - 1.5 * atr, takeProfit: closes[idx] + 3.0 * atr, lots: 0.1 };
          }
          if (prv.direction !== 'bear' && cur.direction === 'bear') {
            return { signal: 'SELL', stopLoss: closes[idx] + 1.5 * atr, takeProfit: closes[idx] - 3.0 * atr, lots: 0.1 };
          }
          return null;
        }

        const fast = calculateEMA(closes, 12);
        const slow = calculateEMA(closes, 26);
        if (!fast[idx] || !slow[idx] || !fast[prev] || !slow[prev]) return null;
        if (fast[prev] <= slow[prev] && fast[idx] > slow[idx]) {
          return { signal: 'BUY', stopLoss: closes[idx] - 1.5 * atr, takeProfit: closes[idx] + (1.5 * (strat.minRRR || 2.0)) * atr, lots: 0.1 };
        }
        if (fast[prev] >= slow[prev] && fast[idx] < slow[idx]) {
          return { signal: 'SELL', stopLoss: closes[idx] + 1.5 * atr, takeProfit: closes[idx] - (1.5 * (strat.minRRR || 2.0)) * atr, lots: 0.1 };
        }
        return null;
      });

      const firstDate = new Date(candles[0].timestamp).toISOString().slice(0, 10);
      const lastDate = new Date(candles[candles.length - 1].timestamp).toISOString().slice(0, 10);
      const tradesCount = res.trades.length;
      const smallSampleNote = tradesCount < 5 ? 'Low sample size' : null;
      return {
        ...strat,
        pricingTier: strat.pricingTier || 'FREE',
        performance: {
          sampleStatus: tradesCount > 0 ? 'VERIFIED' : 'NO_TRIGGERS_IN_WINDOW',
          symbolTested: primarySym,
          timeframeTested: primaryTf,
          barsEvaluated: candles.length,
          winRate: tradesCount > 0 ? res.metrics.winRate : null,
          profitFactor: tradesCount > 0 ? res.metrics.profitFactor : null,
          maxDrawdownPct: res.metrics.maxDrawdownPct,
          expectancy: res.metrics.expectancy,
          totalTrades: tradesCount,
          testingPeriod: `${firstDate} to ${lastDate} (${candles.length} bars)`,
          sampleWarning: smallSampleNote
        }
      };
    });
  }

  validateStrategy(input = {}) {
    const errors = [];
    const warnings = [];
    const name = String(input.name || '').trim();
    if (name.length < 3) errors.push('Strategy name must be at least 3 characters.');

    const assets = Array.isArray(input.assets) ? input.assets.filter(Boolean) : [];
    if (assets.length === 0) errors.push('At least one target symbol is required.');

    const timeframes = Array.isArray(input.timeframes) ? input.timeframes.filter(Boolean) : [];
    if (timeframes.length === 0) errors.push('At least one timeframe is required.');

    const minConfluence = Number(input.minConfluence);
    if (!Number.isFinite(minConfluence) || minConfluence < 40 || minConfluence > 100) {
      errors.push('minConfluence must be between 40 and 100.');
    }

    const minRRR = Number(input.minRRR);
    if (!Number.isFinite(minRRR) || minRRR < 1.0 || minRRR > 10) {
      errors.push('minRRR must be between 1.0 and 10.0.');
    }

    if (input.riskPerTradePct !== undefined) {
      const riskPct = Number(input.riskPerTradePct);
      if (!Number.isFinite(riskPct) || riskPct <= 0 || riskPct > 5) {
        errors.push('riskPerTradePct must be between 0.1% and 5.0%.');
      } else if (riskPct > 2) {
        warnings.push('Risk per trade exceeds 2% institutional guardrail.');
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings
    };
  }

  createStrategy(input = {}) {
    const name = String(input.name || '').trim();
    if (!name) throw new Error('Strategy name is required');
    const id = input.id || `strat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const record = {
      id,
      name,
      category: String(input.category || 'CUSTOM').toUpperCase(),
      version: String(input.version || '1.0.0'),
      enabled: input.enabled !== false,
      assets: Array.isArray(input.assets) ? input.assets.map(a => String(a).toUpperCase().trim()).filter(Boolean) : ['BTCUSDT'],
      timeframes: Array.isArray(input.timeframes) ? input.timeframes : ['5m'],
      minConfluence: Math.min(100, Math.max(40, Number(input.minConfluence) || 70)),
      minRRR: Math.min(10, Math.max(1.0, Number(input.minRRR) || 1.5)),
      stopRule: String(input.stopRule || 'ATR_1.5X'),
      entryRules: Array.isArray(input.entryRules) ? input.entryRules.map(String).slice(0, 12) : ['CONFLUENCE_THRESHOLD'],
      exitRules: Array.isArray(input.exitRules) ? input.exitRules.map(String).slice(0, 12) : ['STOP_AND_TARGET'],
      indicators: Array.isArray(input.indicators) ? input.indicators.map(String).slice(0, 12) : ['EMA_20', 'RSI_14'],
      smcRequired: Boolean(input.smcRequired),
      sessionFilter: String(input.sessionFilter || 'ALL_SESSIONS').toUpperCase(),
      riskPerTradePct: Math.min(5, Math.max(0.1, Number(input.riskPerTradePct) || 1.0)),
      description: String(input.description || 'Custom institutional ruleset').slice(0, 300),
      createdAt: Date.now()
    };
    this.getStrategies().push(record);
    this.db._scheduleSnapshotSave?.();
    return record;
  }

  updateStrategy(id, updates = {}) {
    const list = this.getStrategies();
    const target = list.find(s => s.id === id);
    if (!target) throw new Error('Strategy not found');
    if (target.reserved && updates.enabled === true) {
      throw new Error("SHUBHAM'S STRATEGY is reserved and remains unavailable until explicit rules are implemented.");
    }
    if (typeof updates.name === 'string' && updates.name.trim()) target.name = updates.name.trim();
    if (typeof updates.category === 'string' && updates.category.trim()) target.category = updates.category.trim().toUpperCase();
    if (typeof updates.enabled === 'boolean') {
      target.enabled = updates.enabled;
      if (target.observationOnly && this.emaObserver?.configService?.updateConfig) {
        this.emaObserver.configService.updateConfig({ active: updates.enabled });
      }
    }
    if (Array.isArray(updates.assets) && updates.assets.length > 0) {
      target.assets = updates.assets.map(a => String(a).toUpperCase().trim()).filter(Boolean);
    }
    if (Array.isArray(updates.timeframes) && updates.timeframes.length > 0) {
      target.timeframes = updates.timeframes.map(t => String(t).trim()).filter(Boolean);
    }
    if (updates.minConfluence !== undefined) target.minConfluence = Math.min(100, Math.max(40, Number(updates.minConfluence) || target.minConfluence));
    if (updates.minRRR !== undefined) target.minRRR = Math.min(10, Math.max(1.0, Number(updates.minRRR) || target.minRRR));
    if (typeof updates.stopRule === 'string' && updates.stopRule.trim()) target.stopRule = updates.stopRule.trim();
    if (Array.isArray(updates.entryRules)) target.entryRules = updates.entryRules.map(String).slice(0, 12);
    if (Array.isArray(updates.exitRules)) target.exitRules = updates.exitRules.map(String).slice(0, 12);
    if (Array.isArray(updates.indicators)) target.indicators = updates.indicators.map(String).slice(0, 12);
    if (typeof updates.smcRequired === 'boolean') target.smcRequired = updates.smcRequired;
    if (typeof updates.sessionFilter === 'string' && updates.sessionFilter.trim()) target.sessionFilter = updates.sessionFilter.trim().toUpperCase();
    if (updates.riskPerTradePct !== undefined) target.riskPerTradePct = Math.min(5, Math.max(0.1, Number(updates.riskPerTradePct) || 1.0));
    if (typeof updates.version === 'string' && updates.version.trim()) target.version = updates.version.trim();
    if (typeof updates.description === 'string') target.description = updates.description.slice(0, 300);
    target.updatedAt = Date.now();
    this.db._scheduleSnapshotSave?.();
    return target;
  }

  duplicateStrategy(id) {
    const source = this.getStrategies().find(s => s.id === id);
    if (!source) throw new Error('Strategy not found');
    const copy = this.createStrategy({
      ...source,
      id: undefined,
      name: `${source.name} (Copy)`,
      version: '1.0.0',
      enabled: false
    });
    return copy;
  }

  deleteStrategy(id) {
    const list = this.getStrategies();
    const idx = list.findIndex(s => s.id === id);
    if (idx === -1) return false;
    list.splice(idx, 1);
    this.db._scheduleSnapshotSave?.();
    return true;
  }
}
