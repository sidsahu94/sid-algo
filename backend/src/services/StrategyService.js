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
    if (typeof updates.enabled === 'boolean') target.enabled = updates.enabled;
    if (updates.minConfluence !== undefined) target.minConfluence = Math.min(100, Math.max(40, Number(updates.minConfluence) || target.minConfluence));
    if (updates.minRRR !== undefined) target.minRRR = Math.min(10, Math.max(1.0, Number(updates.minRRR) || target.minRRR));
    if (typeof updates.version === 'string' && updates.version.trim()) target.version = updates.version.trim();
    if (typeof updates.description === 'string') target.description = updates.description.slice(0, 300);
    target.updatedAt = Date.now();
    this.db._scheduleSnapshotSave?.();
    return target;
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
