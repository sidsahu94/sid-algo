import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ExecutionController } from '../src/services/ExecutionController.js';
import { PaperBrokerService } from '../src/services/PaperBrokerService.js';
import { AutoTraderService } from '../src/services/AutoTraderService.js';
import { RiskFirewallService } from '../src/services/RiskFirewallService.js';
import { JournalService } from '../src/services/JournalService.js';
import { CalendarService } from '../src/services/CalendarService.js';
import { BybitProvider } from '../src/providers/BybitProvider.js';
import { SwissquoteProvider } from '../src/providers/SwissquoteProvider.js';
import { providerRegistry } from '../src/providers/ProviderRegistry.js';
import { db } from '../src/database/db.js';

function resetPaperState() {
  db.executionConfig = null;
  db.paperAccount = {
    startingBalance: 25000,
    cash: 25000,
    positions: [],
    orders: [],
    pendingOrders: [],
    idempotencyCache: [],
    dailyRealizedPnl: 0,
    tradesToday: 0,
    ordersToday: 0,
    tradingDay: new Date().toISOString().slice(0, 10)
  };
  db.trades = [];
  db.saveTick({ symbol: 'BTCUSDT', price: 50000, bid: 49999, ask: 50001, timestamp: Date.now() });
}

test('ExecutionController: PAPER vs LIVE isolation and unconfigured LIVE block', () => {
  db.executionConfig = null;
  const ec = new ExecutionController({ db, providerRegistry });
  const initState = ec.getState();
  assert.equal(initState.environment, 'PAPER');
  assert.equal(initState.operatingMode, 'ANALYSIS_ONLY');
  assert.equal(initState.liveAuthorized, false);
  assert.equal(initState.hasVerifiedLiveBroker, false);

  // Attempting LIVE without confirmLiveAuthorization throws 403
  assert.throws(
    () => ec.switchEnvironment('LIVE', { confirmLiveAuthorization: false }),
    (err) => err.code === 'LIVE_CONFIRMATION_REQUIRED' && err.statusCode === 403
  );

  // Attempting LIVE without verified broker credentials throws 403 and stays PAPER
  const prevOanda = process.env.OANDA_API_TOKEN;
  const prevBinance = process.env.BINANCE_API_KEY;
  delete process.env.OANDA_API_TOKEN;
  delete process.env.BINANCE_API_KEY;

  assert.throws(
    () => ec.switchEnvironment('LIVE', { confirmLiveAuthorization: true }),
    (err) => err.code === 'LIVE_BROKER_UNCONFIGURED' && err.statusCode === 403
  );
  assert.equal(ec.getState().environment, 'PAPER');

  if (prevOanda !== undefined) process.env.OANDA_API_TOKEN = prevOanda;
  if (prevBinance !== undefined) process.env.BINANCE_API_KEY = prevBinance;
});

test('ExecutionController + PaperBroker + AutoTrader: ANALYSIS_ONLY / MANUAL / AUTOMATED gating & Idempotency', () => {
  resetPaperState();
  const ec = new ExecutionController({ db });
  const cal = new CalendarService([]);
  const riskFirewall = new RiskFirewallService({ db, calendarService: cal });
  const journalService = new JournalService(db);
  const paperBroker = new PaperBrokerService({ db, riskFirewall, journalService, executionController: ec });
  const autoTrader = new AutoTraderService({ db, riskFirewall, paperBroker, executionController: ec });
  assert.equal(autoTrader.getConfig().enabled, false, 'AutoTrader must default to OFF');
  autoTrader.setEnabled(true);

  // 1. ANALYSIS_ONLY blocks manual and auto orders
  ec.setOperatingMode('ANALYSIS_ONLY');
  assert.throws(
    () => paperBroker.submitOrder({
      symbol: 'BTCUSDT',
      side: 'BUY',
      qty: 0.1,
      entryPrice: 50000,
      stopLoss: 49000,
      takeProfit: 52000,
      idempotencyKey: 'test-idemp-1',
      confirmed: true
    }),
    (err) => err.code === 'MODE_ANALYSIS_ONLY' && err.statusCode === 403
  );

  const autoResAnalysis = autoTrader.onClosedAnalysis({
    symbol: 'BTCUSDT',
    timeframe: '5m',
    dataHealth: 95,
    dataMode: 'LIVE',
    signal: {
      state: 'CONFIRMED',
      direction: 'bull',
      score: 80,
      confidence: 75,
      eventHash: 'hash_1',
      tradePlan: { valid: true, side: 'BUY', entry: 50000, stopLoss: 49000, takeProfit: 52000, targetR: 2.0, sizing: { lots: 0.1, rejected: false } }
    }
  });
  assert.equal(autoResAnalysis?.action, 'SKIPPED_MODE');

  // 2. MANUAL allows manual orders + rejects non-PAPER environment + deduplicates idempotencyKey
  ec.setOperatingMode('MANUAL');
  assert.throws(
    () => paperBroker.submitOrder({
      symbol: 'BTCUSDT',
      side: 'BUY',
      qty: 0.1,
      entryPrice: 50000,
      stopLoss: 49000,
      environment: 'LIVE',
      confirmed: true
    }),
    (err) => err.code === 'ENVIRONMENT_ISOLATION_VIOLATION' && err.statusCode === 403
  );

  const firstOrder = paperBroker.submitOrder({
    symbol: 'BTCUSDT',
    side: 'BUY',
    qty: 0.1,
    entryPrice: 50000,
    stopLoss: 49000,
    takeProfit: 52000,
    idempotencyKey: 'key-unique-101',
    confirmed: true
  });
  assert.equal(firstOrder.order.environment, 'PAPER');
  assert.equal(firstOrder.portfolio.positions.length, 1);

  const duplicateReplay = paperBroker.submitOrder({
    symbol: 'BTCUSDT',
    side: 'BUY',
    qty: 0.1,
    entryPrice: 50000,
    stopLoss: 49000,
    takeProfit: 52000,
    idempotencyKey: 'key-unique-101',
    confirmed: true
  });
  assert.equal(duplicateReplay.idempotentReplay, true);
  assert.equal(duplicateReplay.portfolio.positions.length, 1, 'Duplicate idempotencyKey must NOT open second position');
  assert.equal(duplicateReplay.order.id, firstOrder.order.id);
});

test('BybitProvider L2 Microstructure Failover & Empty Book Protection', async () => {
  const provider = new BybitProvider();
  const originalFetch = globalThis.fetch;

  try {
    // Simulate Bybit returning 403 (US region block) while Coinbase Exchange returns live L2 depth
    globalThis.fetch = async (url) => {
      const target = String(url);
      if (target.includes('api.bybit.com')) {
        return new Response('Forbidden', { status: 403 });
      }
      if (target.includes('api.exchange.coinbase.com/products/BTC-USD/book')) {
        return new Response(JSON.stringify({
          bids: [['50000.00', '1.25', 1], ['49999.00', '0.75', 1]],
          asks: [['50001.50', '0.90', 1], ['50002.00', '1.10', 1]]
        }), { status: 200 });
      }
      if (target.includes('api.exchange.coinbase.com/products/BTC-USD/stats')) {
        return new Response(JSON.stringify({ volume: '12345.67' }), { status: 200 });
      }
      return new Response('', { status: 404 });
    };

    const res = await provider.getDerivativesTelemetry('BTCUSDT');
    assert.equal(res.available, true);
    assert.equal(res.source, 'COINBASE_EXCHANGE_LIVE');
    assert.equal(res.bestBid, 50000);
    assert.equal(res.bestAsk, 50001.5);
    assert.equal(res.spread, 1.5);
    assert.equal(res.bids.length, 2);

    // If both Bybit and Coinbase fail, must honestly return available: false (never available: true with empty arrays)
    globalThis.fetch = async () => new Response('Forbidden', { status: 403 });
    const downRes = await provider.getDerivativesTelemetry('BTCUSDT');
    assert.equal(downRes.available, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('SwissquoteProvider dispatches fast symbols immediately without blocking on slower pairs', async () => {
  const sq = new SwissquoteProvider();
  const originalFetch = sq.fetchLatestQuote.bind(sq);
  const emitted = [];
  const heartbeats = [];
  const start = Date.now();
  let xauLatency = Infinity;

  try {
    sq.fetchLatestQuote = async (sym) => {
      if (sym === 'USOIL') {
        await new Promise((r) => setTimeout(r, 250));
        return {
          type: 'tick', symbol: 'USOIL', price: 70.1, bid: 70.08, ask: 70.12,
          spread: 0.04, timestamp: 1700000000100, feed: 'swissquote-bbo', dataMode: 'LIVE', isSynthetic: false
        };
      }
      await new Promise((r) => setTimeout(r, 15));
      return {
        type: 'tick', symbol: 'XAUUSD', price: 3805.2, bid: 3805.0, ask: 3805.4,
        spread: 0.4, timestamp: 1700000000100, feed: 'swissquote-bbo', dataMode: 'LIVE', isSynthetic: false
      };
    };

    const unsub = sq.subscribe({
      symbols: ['XAUUSD', 'USOIL'],
      pollIntervalMs: 1000,
      onData: (tick) => {
        emitted.push(tick);
        if (tick.symbol === 'XAUUSD') xauLatency = Date.now() - start;
      },
      onHeartbeat: (sym) => heartbeats.push(sym)
    });

    await new Promise((r) => setTimeout(r, 100));
    assert.ok(emitted.some((t) => t.symbol === 'XAUUSD'), 'Fast XAUUSD tick must emit before slow 250ms USOIL finishes');
    assert.ok(xauLatency < 180, `Expected non-blocking XAUUSD dispatch <180ms, got ${xauLatency}ms`);

    await new Promise((r) => setTimeout(r, 250));
    assert.ok(emitted.some((t) => t.symbol === 'USOIL'));

    // Subsequent poll with identical timestamp/bid/ask should trigger heartbeat instead of duplicate tick
    const beforeCount = emitted.length;
    sq._pollOnce();
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(emitted.length, beforeCount);
    assert.ok(heartbeats.includes('XAUUSD'));
    unsub();
  } finally {
    sq.fetchLatestQuote = originalFetch;
  }
});

test('CalendarService: Mirror Failover & CACHED_WEEKLY Retention', async () => {
  const cal = new CalendarService();
  const originalFetch = globalThis.fetch;
  try {
    // Primary blocked, cdn-nfs mirror succeeds
    globalThis.fetch = async (url) => {
      if (String(url).includes('cdn-nfs.faireconomy.media')) {
        return new Response(JSON.stringify([
          { title: 'US CPI m/m', country: 'USD', impact: 'High', date: '2026-12-10T13:30:00Z' }
        ]), { status: 200 });
      }
      return new Response('Rate limited', { status: 429 });
    };
    const r1 = await cal.refreshLiveEvents();
    assert.equal(r1.synced, true);
    assert.equal(r1.count, 1);
    assert.equal(cal.source, 'LIVE_CALENDAR');

    // Subsequent rate-limit retains cached weekly calendar events instead of wiping them
    globalThis.fetch = async () => new Response('Rate limited', { status: 429 });
    const r2 = await cal.refreshLiveEvents();
    assert.equal(r2.synced, false);
    assert.equal(r2.count, 1);
    assert.equal(cal.source, 'CACHED_WEEKLY');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('SwissquoteProvider dispatches fast symbols immediately without blocking on slower pairs', async () => {
  const sq = new SwissquoteProvider();
  const originalFetch = sq.fetchLatestQuote.bind(sq);
  const emitted = [];
  const heartbeats = [];
  const start = Date.now();
  let xauLatency = Infinity;

  try {
    sq.fetchLatestQuote = async (sym) => {
      if (sym === 'USOIL') {
        await new Promise((r) => setTimeout(r, 250));
        return {
          type: 'tick', symbol: 'USOIL', price: 70.1, bid: 70.08, ask: 70.12,
          spread: 0.04, timestamp: 1700000000100, feed: 'swissquote-bbo', dataMode: 'LIVE', isSynthetic: false
        };
      }
      await new Promise((r) => setTimeout(r, 15));
      return {
        type: 'tick', symbol: 'XAUUSD', price: 3805.2, bid: 3805.0, ask: 3805.4,
        spread: 0.4, timestamp: 1700000000100, feed: 'swissquote-bbo', dataMode: 'LIVE', isSynthetic: false
      };
    };

    const unsub = sq.subscribe({
      symbols: ['XAUUSD', 'USOIL'],
      pollIntervalMs: 1000,
      onData: (tick) => {
        emitted.push(tick);
        if (tick.symbol === 'XAUUSD') xauLatency = Date.now() - start;
      },
      onHeartbeat: (sym) => heartbeats.push(sym)
    });

    await new Promise((r) => setTimeout(r, 100));
    assert.ok(emitted.some((t) => t.symbol === 'XAUUSD'), 'Fast XAUUSD tick must emit before slow 250ms USOIL finishes');
    assert.ok(xauLatency < 180, `Expected non-blocking XAUUSD dispatch <180ms, got ${xauLatency}ms`);

    await new Promise((r) => setTimeout(r, 250));
    assert.ok(emitted.some((t) => t.symbol === 'USOIL'));

    // Subsequent poll with identical timestamp/bid/ask should trigger heartbeat instead of duplicate tick
    const beforeCount = emitted.length;
    sq._pollOnce();
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(emitted.length, beforeCount);
    assert.ok(heartbeats.includes('XAUUSD'));
    unsub();
  } finally {
    sq.fetchLatestQuote = originalFetch;
  }
});
