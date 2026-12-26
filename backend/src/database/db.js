/**
 * Database Adapter & Persistence Layer
 * Supports optional PostgreSQL connectivity when DATABASE_URL + pg are present,
 * plus clean disk state-snapshot persistence on server boot/writes with bounded memory rings.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

function utcDateKey(ts = Date.now()) {
  return new Date(ts).toISOString().slice(0, 10);
}

class MemoryStore {
  constructor() {
    this.candles = new Map();
    this.ticks = new Map();
    this.quarantine = [];
    this.signalEvents = [];
    this.signalCheckpoints = {};
    this.trades = [];
    this.tradesById = new Map();
    this.watchlists = [
      'BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT',
      'XAUUSD', 'XAGUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD',
      'TSLA', 'NVDA', 'AAPL', 'MSFT', 'SPY', 'QQQ', 'AMD'
    ];
    this.auditLog = [];
    this.analyses = new Map();
    this.users = [];
    this.usersById = new Map();
    this.usersByEmail = new Map();
    this.strategies = [];
    this.alertRules = [];
    this.alertNotifications = [];
    this.emaObserverConfig = null;
    this.emaObserverEvents = [];
    this.emaObserverNotifications = [];
    this.autoTraderConfig = null;
    this.autoTraderDecisions = [];
    this.autoTraderStats = null;
    this.shadowTrades = [];
    this.executionConfig = null;
    this.paperAccount = {
      startingBalance: 25000,
      cash: 25000,
      intradayHighEquity: 25000,
      positions: [],
      orders: [],
      pendingOrders: [],
      idempotencyCache: [],
      dailyRealizedPnl: 0,
      tradesToday: 0,
      ordersToday: 0,
      tradingDay: utcDateKey()
    };
    this.riskConfig = {
      budget: 25000,
      cash_buffer_pct: 10,
      max_position_pct: 75,
      max_order_usd: 15000,
      min_order_usd: 5,
      max_loss_per_trade_usd: 250,
      max_daily_loss_usd: 750,
      trailing_daily_drawdown_usd: 0,
      max_trades_per_day: 6,
      max_orders_per_day: 20,
      max_open_positions: 8,
      max_tick_age_ms: 30000,
      min_reward_risk: 1.5,
      require_stop: true,
      no_entries_before: '09:45',
      no_entries_after: '15:30',
      flat_by: '15:55',
      paper: true,
      allow_short: true,
      enforce_equity_window: false,
      pdt_guard: false,
      kill_switch_active: false,
      blocked: []
    };

    this._snapshotPath = null;
    this._localSavedAt = 0;
    this._saveTimer = null;
    this._localWriteQueue = Promise.resolve();
    this._lastPgError = null;
    this._nextTradeId = 1;
    this.pgPool = null;
    this.pgReady = false;
  }

  _applySnapshotPayload(raw) {
    if (!raw || typeof raw !== 'object') return;
    if (Array.isArray(raw.watchlists) && raw.watchlists.length > 0) this.watchlists = raw.watchlists.slice(0, 200);
    if (Array.isArray(raw.trades)) {
      this.trades = raw.trades.slice(-5000);
      this.tradesById = new Map(this.trades.map(t => [Number(t.id), t]));
      this._nextTradeId = this.trades.reduce((m, t) => Math.max(m, Number(t.id) || 0), 0) + 1;
    }
    if (raw.paperAccount && typeof raw.paperAccount === 'object') {
      this.paperAccount = { ...this.paperAccount, ...raw.paperAccount };
      if (!Array.isArray(this.paperAccount.idempotencyCache)) this.paperAccount.idempotencyCache = [];
      if (Array.isArray(this.paperAccount.orders)) this.paperAccount.orders = this.paperAccount.orders.slice(-1000);
      if (Array.isArray(this.paperAccount.pendingOrders)) this.paperAccount.pendingOrders = this.paperAccount.pendingOrders.slice(-200);
      this.rolloverPaperDayIfNeeded();
    }
    if (raw.riskConfig && typeof raw.riskConfig === 'object') this.riskConfig = { ...this.riskConfig, ...raw.riskConfig };
    if (raw.signalCheckpoints && typeof raw.signalCheckpoints === 'object') {
      this.signalCheckpoints = { ...this.signalCheckpoints, ...raw.signalCheckpoints };
    }
    if (Array.isArray(raw.signalEvents)) this.signalEvents = raw.signalEvents.slice(-5000);
    if (Array.isArray(raw.auditLog)) this.auditLog = raw.auditLog.slice(0, 1000);
    if (Array.isArray(raw.strategies)) this.strategies = raw.strategies.slice(0, 200);
    if (Array.isArray(raw.alertRules)) this.alertRules = raw.alertRules.slice(0, 200);
    if (Array.isArray(raw.alertNotifications)) this.alertNotifications = raw.alertNotifications.slice(0, 200);
    if (raw.emaObserverConfig && typeof raw.emaObserverConfig === 'object') this.emaObserverConfig = raw.emaObserverConfig;
    if (Array.isArray(raw.emaObserverEvents)) this.emaObserverEvents = raw.emaObserverEvents.slice(0, 1000);
    if (Array.isArray(raw.emaObserverNotifications)) this.emaObserverNotifications = raw.emaObserverNotifications.slice(0, 400);
    if (raw.autoTraderConfig && typeof raw.autoTraderConfig === 'object') this.autoTraderConfig = raw.autoTraderConfig;
    if (Array.isArray(raw.autoTraderDecisions)) this.autoTraderDecisions = raw.autoTraderDecisions.slice(0, 100);
    if (raw.autoTraderStats && typeof raw.autoTraderStats === 'object') this.autoTraderStats = raw.autoTraderStats;
    if (Array.isArray(raw.shadowTrades)) this.shadowTrades = raw.shadowTrades.slice(0, 500);
    if (raw.executionConfig && typeof raw.executionConfig === 'object') this.executionConfig = raw.executionConfig;
    if (Array.isArray(raw.encryptedVault)) this.encryptedVault = raw.encryptedVault.slice(0, 50);
    if (Array.isArray(raw.users)) {
      this.users = raw.users.slice(0, 500);
      this.usersById = new Map(this.users.map(u => [u.id, u]));
      this.usersByEmail = new Map(this.users.filter(u => u.email).map(u => [u.email.toLowerCase(), u]));
    }
  }

  _buildSnapshotPayload() {
    const savedSignals = this.signalEvents.slice(-2000);
    // Preserve pruned stream checkpoints so verifySignalChain never false-alarms across restarts
    const trimCount = Math.max(0, this.signalEvents.length - 2000);
    const checkpoints = { ...this.signalCheckpoints };
    for (let i = 0; i < trimCount; i++) {
      const ev = this.signalEvents[i];
      if (ev?.symbol && ev?.timeframe && ev?.eventHash) {
        checkpoints[`${ev.symbol}:${ev.timeframe}`] = ev.eventHash;
      }
    }
    return {
      savedAt: Date.now(),
      watchlists: this.watchlists,
      trades: this.trades,
      paperAccount: this.paperAccount,
      riskConfig: this.riskConfig,
      signalCheckpoints: checkpoints,
      signalEvents: savedSignals,
      auditLog: this.auditLog.slice(0, 500),
      strategies: this.strategies,
      alertRules: this.alertRules,
      alertNotifications: this.alertNotifications.slice(0, 200),
      emaObserverConfig: this.emaObserverConfig,
      emaObserverEvents: Array.isArray(this.emaObserverEvents) ? this.emaObserverEvents.slice(0, 1000) : [],
      emaObserverNotifications: Array.isArray(this.emaObserverNotifications) ? this.emaObserverNotifications.slice(0, 400) : [],
      autoTraderConfig: this.autoTraderConfig,
      autoTraderDecisions: (this.autoTraderDecisions || []).slice(0, 100),
      autoTraderStats: this.autoTraderStats,
      shadowTrades: (this.shadowTrades || []).slice(0, 500),
      executionConfig: this.executionConfig,
      encryptedVault: Array.isArray(this.encryptedVault) ? this.encryptedVault : [],
      users: Array.isArray(this.users) ? this.users.slice(0, 500) : []
    };
  }

  /**
   * Enables local JSON disk snapshot persistence and quarantines corrupt JSON files rather than overwriting them silently.
   */
  enablePersistence(snapshotPath) {
    this._snapshotPath = snapshotPath;
    try {
      const tmp = `${snapshotPath}.tmp`;
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {}
    try {
      if (fs.existsSync(snapshotPath)) {
        const raw = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
        this._localSavedAt = Number(raw.savedAt) || 0;
        this._applySnapshotPayload(raw);
        console.log(`[DB] Restored persisted state (${this.trades.length} trades, $${this.paperAccount.cash} cash)`);
      }
    } catch (err) {
      try {
        const backupPath = `${snapshotPath}.corrupt.${Date.now()}`;
        fs.copyFileSync(snapshotPath, backupPath);
        console.warn(`[DB] Corrupt snapshot preserved at ${backupPath}:`, err.message);
      } catch {}
    }
  }

  /**
   * Initializes PostgreSQL with error handler, table bootstrap, savedAt timestamp check & advisory lock protection.
   */
  async initPostgres(connectionString = process.env.DATABASE_URL) {
    if (!connectionString) return false;
    try {
      const pg = await import('pg');
      const Pool = pg.default?.Pool || pg.Pool;
      const sslConfig = process.env.PG_SSL === 'false'
        ? false
        : { rejectUnauthorized: process.env.PG_SSL_REJECT_UNAUTHORIZED === 'true' };

      const pool = new Pool({ connectionString, ssl: sslConfig });
      pool.on('error', (err) => {
        console.warn('[DB] PostgreSQL background pool error (non-fatal):', err.message);
      });

      await pool.query(`
        CREATE TABLE IF NOT EXISTS app_snapshots (
          id TEXT PRIMARY KEY,
          payload JSONB NOT NULL,
          updated_at TIMESTAMPTZ DEFAULT NOW()
        )
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS indexed_users (
          id TEXT PRIMARY KEY,
          email TEXT UNIQUE NOT NULL,
          role TEXT NOT NULL DEFAULT 'TRADER',
          created_at BIGINT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS indexed_trades (
          id BIGINT PRIMARY KEY,
          owner_user_id TEXT,
          symbol TEXT NOT NULL,
          side TEXT NOT NULL,
          pnl NUMERIC,
          closed_at BIGINT,
          created_at BIGINT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_indexed_trades_owner ON indexed_trades(owner_user_id);
        CREATE INDEX IF NOT EXISTS idx_indexed_trades_symbol ON indexed_trades(symbol);
      `);
      const res = await pool.query("SELECT payload FROM app_snapshots WHERE id = 'primary' LIMIT 1");
      const cloudPayload = res.rows[0]?.payload;
      if (cloudPayload) {
        const cloudSavedAt = Number(cloudPayload.savedAt) || 0;
        const localHasActivity = this.trades.length > 0 || (this.paperAccount.orders?.length || 0) > 0;
        const cloudHasActivity = (cloudPayload.trades?.length || 0) > 0 || (cloudPayload.paperAccount?.orders?.length || 0) > 0;
        if (cloudSavedAt >= this._localSavedAt || (!localHasActivity && cloudHasActivity)) {
          this._applySnapshotPayload(cloudPayload);
          this._localSavedAt = cloudSavedAt;
          console.log(`[DB] PostgreSQL snapshot restored (${this.trades.length} trades, $${this.paperAccount.cash} cash).`);
        } else {
          console.log('[DB] Local snapshot newer with active history; preserving local state.');
        }
      } else {
        console.log('[DB] PostgreSQL pool connected (app_snapshots initialized).');
      }
      this.pgPool = pool;
      this.pgReady = true;
      return true;
    } catch (err) {
      console.warn('[DB] PostgreSQL unavailable (using MemoryStore + atomic JSON snapshot):', err.message);
      this.pgPool = null;
      this.pgReady = false;
      return false;
    }
  }

  _scheduleSnapshotSave() {
    if (!this._snapshotPath && !this.pgReady) return;
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      this.flushSnapshotAsync().catch((err) => {
        console.warn('[DB] Background snapshot save error:', err?.message || err);
      });
    }, 500);
    this._saveTimer.unref?.();
  }

  _writeSnapshotSync(payload) {
    if (!this._snapshotPath) return;
    fs.mkdirSync(path.dirname(this._snapshotPath), { recursive: true });
    const tmp = `${this._snapshotPath}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(payload));
    try {
      fs.renameSync(tmp, this._snapshotPath);
    } catch (renErr) {
      if (renErr?.code === 'EXDEV') {
        fs.copyFileSync(tmp, this._snapshotPath);
        fs.unlinkSync(tmp);
      } else {
        throw renErr;
      }
    }
  }

  flushSnapshot() {
    if (this._snapshotPath && (process.env.NODE_ENV === 'test' || !this._snapshotPath.endsWith('runtime-snapshot.json'))) {
      try {
        const payload = this._buildSnapshotPayload();
        this._localSavedAt = payload.savedAt;
        this._writeSnapshotSync(payload);
      } catch (err) {
        if (err?.code !== 'ENOENT') console.warn('[DB] Snapshot sync save failed:', err.message);
      }
      if (this.pgReady && this.pgPool) {
        this._enqueuePgUpsert(this._buildSnapshotPayload()).catch(() => {});
      }
      return;
    }
    this.flushSnapshotAsync().catch((err) => {
      if (err?.code !== 'ENOENT') console.warn('[DB] Snapshot save failed:', err?.message || err);
    });
  }

  _enqueuePgUpsert(payload) {
    if (!this._pgWriteQueue) this._pgWriteQueue = Promise.resolve();
    if (!this.pgReady || !this.pgPool) return this._pgWriteQueue;
    const serialized = JSON.stringify(payload);
    this._pgWriteQueue = this._pgWriteQueue.then(async () => {
      if (!this.pgReady || !this.pgPool) return;
      const client = await this.pgPool.connect();
      try {
        await client.query('SELECT pg_advisory_lock(940221)');
        await client.query(
          `INSERT INTO app_snapshots (id, payload, updated_at)
           VALUES ('primary', $1::jsonb, NOW())
           ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
          [serialized]
        );
        this._lastPgError = null;
      } finally {
        await client.query('SELECT pg_advisory_unlock(940221)').catch(() => {});
        client.release();
      }
    }).catch((err) => {
      this._lastPgError = err?.message || 'PostgreSQL snapshot upsert failed';
      console.warn('[DB] PostgreSQL snapshot upsert error:', this._lastPgError);
    });
    return this._pgWriteQueue;
  }

  async flushSnapshotAsync() {
    const payload = this._buildSnapshotPayload();
    this._localSavedAt = payload.savedAt;

    if (this._snapshotPath) {
      const targetPath = this._snapshotPath;
      const serialized = JSON.stringify(payload);
      this._localWriteQueue = (this._localWriteQueue || Promise.resolve()).then(async () => {
        try {
          await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
          const tmp = `${targetPath}.${crypto.randomUUID()}.tmp`;
          await fs.promises.writeFile(tmp, serialized);
          try {
            await fs.promises.rename(tmp, targetPath);
          } catch (renErr) {
            if (renErr?.code === 'EXDEV') {
              await fs.promises.copyFile(tmp, targetPath);
              await fs.promises.unlink(tmp).catch(() => {});
            } else {
              await fs.promises.unlink(tmp).catch(() => {});
              throw renErr;
            }
          }
        } catch (err) {
          if (err?.code !== 'ENOENT') {
            console.warn('[DB] Snapshot async save failed:', err.message);
          }
        }
      });
      await this._localWriteQueue;
    }

    if (this.pgReady && this.pgPool) {
      await this._enqueuePgUpsert(payload);
    }
  }

  async closePostgres() {
    if (this._pgWriteQueue) {
      await this._pgWriteQueue.catch(() => {});
    }
    this.pgReady = false;
    if (this.pgPool) {
      try {
        await this.pgPool.end();
      } catch {}
      this.pgPool = null;
    }
  }

  /**
   * Automatically resets daily paper counters when UTC date rolls over.
   */
  rolloverPaperDayIfNeeded(now = Date.now()) {
    const today = utcDateKey(now);
    if (this.paperAccount.tradingDay !== today) {
      this.paperAccount.tradingDay = today;
      this.paperAccount.dailyRealizedPnl = 0;
      this.paperAccount.tradesToday = 0;
      this.paperAccount.ordersToday = 0;
      const usedMargin = (this.paperAccount.positions || []).reduce((s, p) => s + (p.marginUsed || 0), 0);
      this.paperAccount.intradayHighEquity = Number(((this.paperAccount.cash || 0) + usedMargin).toFixed(2));
      if (Array.isArray(this.paperAccount.pendingOrders)) {
        const dayExpired = this.paperAccount.pendingOrders.filter(o => (o.timeInForce || 'GTC') === 'DAY');
        if (dayExpired.length > 0) {
          this.paperAccount.pendingOrders = this.paperAccount.pendingOrders.filter(o => (o.timeInForce || 'GTC') !== 'DAY');
          for (const exp of dayExpired) {
            const hist = this.paperAccount.orders?.find(o => o.id === exp.id);
            if (hist) {
              hist.status = 'EXPIRED_DAY';
              hist.expiredAt = now;
            }
          }
        }
      }
      this._scheduleSnapshotSave();
      return true;
    }
    return false;
  }

  recordAudit(actor, action, details = {}) {
    this.auditLog.unshift({
      id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      actor,
      action,
      details
    });
    if (this.auditLog.length > 2000) this.auditLog.length = 2000;
    this._scheduleSnapshotSave();
  }

  saveAnalysis(symbol, timeframe, analysis) {
    this.analyses.set(`${symbol}:${timeframe}`, analysis);
    if (this.analyses.size > 300) {
      const oldest = this.analyses.keys().next().value;
      this.analyses.delete(oldest);
    }
    return analysis;
  }

  getAnalysis(symbol, timeframe = '1m') {
    const key = `${symbol}:${timeframe}`;
    const item = this.analyses.get(key) || null;
    if (item) {
      this.analyses.delete(key);
      this.analyses.set(key, item);
    }
    return item;
  }

  getAllAnalyses() {
    return Array.from(this.analyses.values());
  }

  /**
   * Fast-path O(1) append when in chronological order + binary search replacement/insert when out-of-order.
   */
  saveCandle(candle) {
    const key = `${candle.symbol}:${candle.timeframe}`;
    if (!this.candles.has(key)) {
      if (this.candles.size > 300) {
        const oldest = this.candles.keys().next().value;
        this.candles.delete(oldest);
      }
      this.candles.set(key, []);
    }
    const series = this.candles.get(key);
    const n = series.length;

    if (n === 0 || candle.timestamp > series[n - 1].timestamp) {
      series.push(candle);
      if (series.length > 2000) series.shift();
      return candle;
    }

    if (candle.timestamp === series[n - 1].timestamp) {
      if (series[n - 1].feed === 'bybit-spot' && candle.feed === 'yahoo-finance') return series[n - 1];
      series[n - 1] = candle;
      return candle;
    }

    // Binary search for matching or insertion position
    let lo = 0;
    let hi = n - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const midTs = series[mid].timestamp;
      if (midTs === candle.timestamp) {
        if (series[mid].feed === 'bybit-spot' && candle.feed === 'yahoo-finance') return series[mid];
        series[mid] = candle;
        return candle;
      }
      if (midTs < candle.timestamp) lo = mid + 1;
      else hi = mid - 1;
    }

    series.splice(lo, 0, candle);
    if (series.length > 2000) series.shift();
    return candle;
  }

  getCandles(symbol, timeframe, limit = 500) {
    const key = `${symbol}:${timeframe}`;
    const series = this.candles.get(key);
    if (!series) return [];
    this.candles.delete(key);
    this.candles.set(key, series);
    return series.slice(-limit).map(b => ({ ...b }));
  }

  replaceCandles(symbol, timeframe, bars = []) {
    const key = `${symbol}:${timeframe}`;
    const sorted = [...bars].sort((a, b) => a.timestamp - b.timestamp).slice(-2000);
    if (!this.candles.has(key) && this.candles.size >= 300) {
      const oldest = this.candles.keys().next().value;
      this.candles.delete(oldest);
    } else {
      this.candles.delete(key);
    }
    this.candles.set(key, sorted);
    return sorted;
  }

  saveTick(tick) {
    const prevTick = this.ticks.get(tick.symbol) || null;
    this.ticks.delete(tick.symbol);
    if (this.ticks.size >= 500) {
      const oldest = this.ticks.keys().next().value;
      this.ticks.delete(oldest);
    }
    const enriched = { ...tick };
    if (enriched.prevClose == null && prevTick?.prevClose != null) {
      enriched.prevClose = prevTick.prevClose;
    }
    if (enriched.changePct == null && Number.isFinite(enriched.prevClose) && enriched.prevClose > 0 && Number.isFinite(enriched.price)) {
      enriched.changePct = Number((((enriched.price - enriched.prevClose) / enriched.prevClose) * 100).toFixed(4));
    }
    this.ticks.set(tick.symbol, enriched);
  }

  getLatestTick(symbol) {
    const tick = this.ticks.get(symbol) || null;
    if (tick) {
      this.ticks.delete(symbol);
      this.ticks.set(symbol, tick);
    }
    return tick;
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
    if (this.signalEvents.length > 5000) {
      const dropped = this.signalEvents.shift();
      if (dropped?.symbol && dropped?.timeframe && dropped?.eventHash) {
        this.signalCheckpoints[`${dropped.symbol}:${dropped.timeframe}`] = dropped.eventHash;
      }
    }
    this._scheduleSnapshotSave();
    return event;
  }

  getSignalEvents() {
    return this.signalEvents;
  }

  saveTrade(trade) {
    const id = this._nextTradeId++;
    const record = { id, ...trade, createdAt: trade.createdAt || Date.now() };
    this.trades.push(record);
    this.tradesById.set(id, record);
    if (this.trades.length > 5000) {
      const dropped = this.trades.shift();
      if (dropped) this.tradesById.delete(Number(dropped.id));
    }
    this.flushSnapshot();
    return record;
  }

  deleteTrade(id) {
    const numId = Number(id);
    const trade = this.tradesById.get(numId);
    if (!trade || trade.deletedAt) return false;
    trade.deletedAt = Date.now();
    this.flushSnapshot();
    return true;
  }

  getTrades() {
    return this.trades.filter(t => !t.deletedAt);
  }

  getTrade(id) {
    const numId = Number(id);
    const trade = this.tradesById.get(numId) || this.trades.find(t => t.id === numId) || null;
    return trade && !trade.deletedAt ? trade : null;
  }

  updateTrade(id, updates) {
    const numId = Number(id);
    const index = this.trades.findIndex(t => t.id === numId && !t.deletedAt);
    if (index === -1) return null;
    this.trades[index] = {
      ...this.trades[index],
      ...updates,
      id: numId,
      createdAt: this.trades[index].createdAt,
      updatedAt: Date.now()
    };
    this.tradesById.set(numId, this.trades[index]);
    this._scheduleSnapshotSave();
    return this.trades[index];
  }

  getWatchlist() {
    return [...this.watchlists];
  }

  setWatchlist(list) {
    this.watchlists = [...list];
    this._scheduleSnapshotSave();
    return this.watchlists;
  }

  findUserByEmail(email) {
    if (typeof email !== 'string') return null;
    const norm = email.trim().toLowerCase();
    return this.usersByEmail.get(norm) || this.users.find(u => u.email === norm) || null;
  }

  countUsers() {
    return Array.isArray(this.users) ? this.users.length : 0;
  }

  findUserById(id) {
    if (!id) return null;
    return this.usersById.get(id) || this.users.find(u => u.id === id) || null;
  }

  createUser(user) {
    if (this.users.length >= 500) {
      // Never evict an ADMIN account; reclaim oldest unverified or oldest TRADER account instead
      let evictIdx = this.users.findIndex(u => u.role !== 'ADMIN' && !u.emailVerified);
      if (evictIdx === -1) evictIdx = this.users.findIndex(u => u.role !== 'ADMIN');
      if (evictIdx === -1) {
        const err = new Error('User registry capacity limit reached.');
        err.statusCode = 409;
        err.code = 'USER_CAPACITY_REACHED';
        throw err;
      }
      const [evicted] = this.users.splice(evictIdx, 1);
      if (evicted) {
        this.usersById.delete(evicted.id);
        if (evicted.email) this.usersByEmail.delete(evicted.email.toLowerCase());
      }
    }
    this.users.push(user);
    this.usersById.set(user.id, user);
    if (user.email) this.usersByEmail.set(user.email.toLowerCase(), user);
    this.flushSnapshot();
    return user;
  }

  updateUser(id, patch) {
    const idx = this.users.findIndex(u => u.id === id);
    if (idx === -1) return null;
    this.users[idx] = {
      ...this.users[idx],
      ...patch,
      id,
      updatedAt: Date.now()
    };
    this.usersById.set(id, this.users[idx]);
    if (this.users[idx].email) this.usersByEmail.set(this.users[idx].email.toLowerCase(), this.users[idx]);
    this.flushSnapshot();
    return this.users[idx];
  }
}

export const db = new MemoryStore();
