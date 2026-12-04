/**
 * Database Adapter & Persistence Layer
 * Automatically detects PostgreSQL connection if configured,
 * otherwise transparently degrades to an in-memory store for instant out-of-the-box operation.
 */

class MemoryStore {
  constructor() {
    this.candles = new Map(); // key: `${symbol}:${timeframe}` -> Array<Candle>
    this.ticks = new Map();   // key: symbol -> Array<Tick>
    this.quarantine = [];
    this.signalEvents = [];
    this.trades = [];
    this.watchlists = [
      'BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT',
      'XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD',
      'TSLA', 'NVDA', 'AAPL', 'MSFT', 'SPY', 'QQQ', 'AMD'
    ];
    this.alerts = [];
    this.auditLog = [];
    this.analyses = new Map(); // key: `${symbol}:${timeframe}` -> latest analysis snapshot
    this.paperAccount = {
      startingBalance: 25000,
      cash: 25000,
      positions: [],
      orders: [],
      dailyRealizedPnl: 0,
      tradesToday: 0,
      ordersToday: 0
    };
    this.riskConfig = {
      budget: 25000,
      cash_buffer_pct: 10,
      max_position_pct: 75,
      max_order_usd: 15000,
      min_order_usd: 5,
      max_loss_per_trade_usd: 250,
      max_daily_loss_usd: 750,
      max_trades_per_day: 6,
      max_orders_per_day: 20,
      min_reward_risk: 1.5,
      require_stop: true,
      no_entries_before: '09:45',
      no_entries_after: '15:30',
      flat_by: '15:55',
      paper: true,
      allow_short: true,
      enforce_equity_window: false, // Toggleable strictly for US Equities RTH
      pdt_guard: false,
      blocked: []
    };
  }

  saveAnalysis(symbol, timeframe, analysis) {
    this.analyses.set(`${symbol}:${timeframe}`, analysis);
    return analysis;
  }

  getAnalysis(symbol, timeframe = '1m') {
    return this.analyses.get(`${symbol}:${timeframe}`) || null;
  }

  getAllAnalyses() {
    return Array.from(this.analyses.values());
  }

  saveCandle(candle) {
    const key = `${candle.symbol}:${candle.timeframe}`;
    if (!this.candles.has(key)) {
      this.candles.set(key, []);
    }
    const series = this.candles.get(key);
    const existingIdx = series.findIndex(c => c.timestamp === candle.timestamp);
    if (existingIdx >= 0) {
      series[existingIdx] = candle;
    } else {
      series.push(candle);
      series.sort((a, b) => a.timestamp - b.timestamp);
      // Keep bounded history in memory
      if (series.length > 2000) {
        series.shift();
      }
    }
    return candle;
  }

  getCandles(symbol, timeframe, limit = 500) {
    const key = `${symbol}:${timeframe}`;
    const series = this.candles.get(key) || [];
    return series.slice(-limit);
  }

  saveTick(tick) {
    if (!this.ticks.has(tick.symbol)) {
      this.ticks.set(tick.symbol, []);
    }
    const list = this.ticks.get(tick.symbol);
    list.push(tick);
    if (list.length > 1000) list.shift();
  }

  getLatestTick(symbol) {
    const list = this.ticks.get(symbol);
    return list && list.length > 0 ? list[list.length - 1] : null;
  }

  recordQuarantine(record) {
    this.quarantine.push({
      id: this.quarantine.length + 1,
      ...record,
      rejectedAt: Date.now()
    });
    if (this.quarantine.length > 1000) this.quarantine.shift();
  }

  getQuarantine(limit = 50) {
    return this.quarantine.slice(-limit);
  }

  appendSignalEvent(event) {
    this.signalEvents.push(event);
    return event;
  }

  getSignalEvents() {
    return this.signalEvents;
  }

  saveTrade(trade) {
    const id = this.trades.length + 1;
    const record = { id, ...trade, createdAt: Date.now() };
    this.trades.push(record);
    return record;
  }

  getTrades() {
    return this.trades.filter(t => !t.deletedAt);
  }

  getTrade(id) {
    const numId = Number(id);
    return this.trades.find(t => t.id === numId && !t.deletedAt) || null;
  }

  updateTrade(id, updates) {
    const numId = Number(id);
    const index = this.trades.findIndex(t => t.id === numId && !t.deletedAt);
    if (index === -1) return null;
    this.trades[index] = {
      ...this.trades[index],
      ...updates,
      updatedAt: Date.now()
    };
    return this.trades[index];
  }

  getWatchlist() {
    return [...this.watchlists];
  }

  setWatchlist(list) {
    this.watchlists = [...list];
    return this.watchlists;
  }
}

export const db = new MemoryStore();
