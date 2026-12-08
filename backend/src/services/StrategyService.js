/**
 * Strategy Development & Versioning Service
 * Manages configurable algorithmic strategy templates, activation states, parameters, and risk bounds.
 */

const DEFAULT_STRATEGIES = [
  {
    id: 'strat-smc-mtf',
    name: 'SMC Institutional Liquidity & MTF',
    category: 'SMC_ICT',
    version: '2.1.0',
    enabled: true,
    assets: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XAUUSD', 'EURUSD'],
    timeframes: ['5m', '15m', '1H'],
    minConfluence: 70,
    minRRR: 2.0,
    stopRule: 'ATR_1.5X',
    description: 'Requires HTF directional alignment, fresh Order Block or FVG CE, and BOS/Liquidity Sweep confirmation.',
    createdAt: 1700000000000
  },
  {
    id: 'strat-orb-daytrader',
    name: '5m Opening Range Breakout + VWAP',
    category: 'BREAKOUT',
    version: '1.4.0',
    enabled: true,
    assets: ['TSLA', 'NVDA', 'AAPL', 'SPY', 'QQQ', 'BTCUSDT'],
    timeframes: ['5m'],
    minConfluence: 68,
    minRRR: 1.5,
    stopRule: 'OR_MIDPOINT',
    description: 'Tracks 09:30–09:35 NY / 00:00–00:15 UTC Opening Range breakout on >1.5x RVOL with VWAP alignment.',
    createdAt: 1700000000000
  },
  {
    id: 'strat-supertrend-adx',
    name: 'Supertrend + ADX Trend Follower',
    category: 'TREND_FOLLOWING',
    version: '1.2.0',
    enabled: true,
    assets: ['BTCUSDT', 'SOLUSDT', 'XAUUSD', 'NVDA'],
    timeframes: ['15m', '1H'],
    minConfluence: 65,
    minRRR: 2.0,
    stopRule: 'SUPERTREND_BAND',
    description: 'Follows EMA(20)/EMA(50) + Supertrend(10,3) slope when ADX(14) > 22 indicates directional expansion.',
    createdAt: 1700000000000
  },
  {
    id: 'strat-vwap-reversion',
    name: 'VWAP + Bollinger Extremes Mean Reversion',
    category: 'MEAN_REVERSION',
    version: '1.0.0',
    enabled: false,
    assets: ['EURUSD', 'GBPUSD', 'AUDUSD', 'SPY'],
    timeframes: ['5m', '15m'],
    minConfluence: 72,
    minRRR: 1.8,
    stopRule: 'ATR_1.2X',
    description: 'Fades 2.0 SD Bollinger stretch back to Session VWAP when RSI/MFI show exhaustion without breaking HTF structure.',
    createdAt: 1700000000000
  }
];

export class StrategyService {
  constructor(db) {
    this.db = db;
    if (!Array.isArray(this.db.strategies) || this.db.strategies.length === 0) {
      this.db.strategies = DEFAULT_STRATEGIES.map(s => ({ ...s }));
    }
  }

  getStrategies() {
    if (!Array.isArray(this.db.strategies) || this.db.strategies.length === 0) {
      this.db.strategies = DEFAULT_STRATEGIES.map(s => ({ ...s }));
    }
    return this.db.strategies;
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
    if (typeof updates.name === 'string' && updates.name.trim()) target.name = updates.name.trim();
    if (typeof updates.category === 'string' && updates.category.trim()) target.category = updates.category.trim().toUpperCase();
    if (typeof updates.enabled === 'boolean') target.enabled = updates.enabled;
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
