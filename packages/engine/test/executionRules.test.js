import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getNyseSessionState,
  classifyOrderIntent,
  evaluateExecutionRules,
  evaluateBatchExecutionRules,
  BacktestEngine
} from '../src/index.js';
import { getSymbolSpec } from '@trading-platform/shared';

function nyToUtcMs(year, month, day, hour, minute) {
  // Helper for tests: finds UTC ms whose America/New_York wall clock matches target
  for (const offsetHours of [4, 5]) {
    const candidate = Date.UTC(year, month - 1, day, hour + offsetHours, minute, 0);
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(new Date(candidate));
    const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
    if (
      Number(map.year) === year &&
      Number(map.month) === month &&
      Number(map.day) === day &&
      (Number(map.hour) % 24) === hour &&
      Number(map.minute) === minute
    ) {
      return candidate;
    }
  }
  throw new Error('Could not convert NY time');
}

test('getNyseSessionState handles DST, holidays, and 1:00 p.m. early-close 3h window shift', () => {
  // Normal EDT trading day: Monday 2026-10-19 10:15 ET
  const normalSession = getNyseSessionState(nyToUtcMs(2026, 10, 19, 10, 15));
  assert.equal(normalSession.nyDate, '2026-10-19');
  assert.equal(normalSession.nyHHMM, '10:15');
  assert.equal(normalSession.isHoliday, false);
  assert.equal(normalSession.isEarlyClose, false);
  assert.equal(normalSession.marketOpen, true);
  assert.equal(normalSession.inTradingWindow, true);

  // Too early: 09:40 ET (market open 09:30, but before 09:45 no_entries_before)
  const preWindow = getNyseSessionState(nyToUtcMs(2026, 10, 19, 9, 40));
  assert.equal(preWindow.marketOpen, true);
  assert.equal(preWindow.inTradingWindow, false);

  // NYSE Holiday: Christmas Day 2026-12-25 11:00 ET
  const holiday = getNyseSessionState(nyToUtcMs(2026, 12, 25, 11, 0));
  assert.equal(holiday.isHoliday, true);
  assert.equal(holiday.marketOpen, false);
  assert.equal(holiday.inTradingWindow, false);

  // Early close: Christmas Eve 2026-12-24 12:35 ET (15:30 shifts 3h -> 12:30, close -> 13:00)
  const earlyLate = getNyseSessionState(nyToUtcMs(2026, 12, 24, 12, 35));
  assert.equal(earlyLate.isEarlyClose, true);
  assert.equal(earlyLate.effectiveAfter, '12:30');
  assert.equal(earlyLate.effectiveFlatBy, '12:55');
  assert.equal(earlyLate.marketOpen, true);
  assert.equal(earlyLate.inTradingWindow, false);
});

test('classifyOrderIntent distinguishes reducing EXIT from opening or flipping ENTRY', () => {
  const positions = [{ symbol: 'TSLA', side: 'BUY', qty: 8 }];
  assert.equal(classifyOrderIntent({ symbol: 'TSLA', side: 'SELL', qty: 8 }, positions), 'EXIT');
  assert.equal(classifyOrderIntent({ symbol: 'TSLA', side: 'SELL', qty: 4 }, positions), 'EXIT');
  assert.equal(classifyOrderIntent({ symbol: 'TSLA', side: 'SELL', qty: 12 }, positions), 'ENTRY'); // net short flip
  assert.equal(classifyOrderIntent({ symbol: 'TSLA', side: 'BUY', qty: 2 }, positions), 'ENTRY');
  assert.equal(classifyOrderIntent({ symbol: 'NVDA', side: 'SELL', qty: 5 }, positions), 'ENTRY');
});

test('evaluateExecutionRules enforces fresh-quote worst-case entry risk, RRR, and exit exemption', () => {
  const spec = getSymbolSpec('TSLA');
  const config = {
    budget: 5000,
    cash_buffer_pct: 10,
    max_position_pct: 75,
    max_order_usd: 4000,
    min_order_usd: 5,
    max_loss_per_trade_usd: 50,
    max_daily_loss_usd: 150,
    max_trades_per_day: 3,
    max_orders_per_day: 10,
    min_reward_risk: 1.0,
    require_stop: true,
    allow_short: false,
    enforce_equity_window: true,
    no_entries_before: '09:45',
    no_entries_after: '15:30',
    flat_by: '15:55',
    blocked: []
  };
  const account = {
    cash: 5000,
    positions: [],
    pendingOrders: [],
    dailyRealizedPnl: 0,
    tradesToday: 0,
    ordersToday: 0
  };
  const order = {
    symbol: 'TSLA',
    side: 'BUY',
    orderType: 'MARKET',
    qty: 8,
    entryPrice: 364.18,
    stopLoss: 358.32,
    takeProfit: 370.04
  };

  // 1. At 10:15 ET with plan price 364.18 -> 8 * 5.86 = $46.88 (<= $50), R:R 1.00 -> PASS
  const passRes = evaluateExecutionRules({
    order,
    account,
    config,
    spec,
    asOf: nyToUtcMs(2026, 10, 19, 10, 15)
  });
  assert.equal(passRes.verdict, 'PASS');
  assert.equal(passRes.riskUsd, 46.88);
  assert.equal(passRes.rrr, 1.0);

  // 2. At 10:55 ET with fresh quote 366.48 (3m old) -> risk 8 * 8.16 = $65.28 (> $50), RRR 0.44 (< 1.0) -> BLOCK
  const asOf1055 = nyToUtcMs(2026, 10, 19, 10, 55);
  const movedUpRes = evaluateExecutionRules({
    order,
    account,
    config,
    spec,
    asOf: asOf1055,
    freshQuote: { price: 366.48, timestamp: asOf1055 - 3 * 60000 }
  });
  assert.equal(movedUpRes.verdict, 'BLOCK');
  assert.ok(movedUpRes.reasons.some(r => r.startsWith('loss:')));
  assert.ok(movedUpRes.reasons.some(r => r.startsWith('reward:risk:')));

  // 3. Stale quote (20m old > 15m limit) should warn and keep plan entry (364.18)
  const staleRes = evaluateExecutionRules({
    order,
    account,
    config,
    spec,
    asOf: asOf1055,
    freshQuote: { price: 380.0, timestamp: asOf1055 - 20 * 60000 }
  });
  assert.equal(staleRes.verdict, 'PASS');
  assert.ok(staleRes.warnings.some(w => w.includes('stale')));

  // 4. Exit at 15:55 ET (past 15:30 cutoff and even when daily loss reached) MUST PASS
  const exitRes = evaluateExecutionRules({
    order: { symbol: 'TSLA', side: 'SELL', orderType: 'MARKET', qty: 8, entryPrice: 365.0 },
    account: {
      ...account,
      positions: [{ symbol: 'TSLA', side: 'BUY', qty: 8, entryPrice: 364.18, stopLoss: 358.32 }],
      dailyRealizedPnl: -200,
      tradesToday: 3
    },
    config,
    spec,
    asOf: nyToUtcMs(2026, 10, 19, 15, 55)
  });
  assert.equal(exitRes.intent, 'EXIT');
  assert.equal(exitRes.verdict, 'PASS');
  assert.ok(exitRes.warnings.length > 0);
});

test('evaluateBatchExecutionRules catches cumulative daily loss & duplicate entries across one batch', () => {
  const tslaSpec = getSymbolSpec('TSLA');
  const aaplSpec = getSymbolSpec('AAPL');
  const config = {
    budget: 10000,
    cash_buffer_pct: 10,
    max_position_pct: 75,
    max_order_usd: 8000,
    min_order_usd: 5,
    max_loss_per_trade_usd: 60,
    max_daily_loss_usd: 90,
    max_trades_per_day: 5,
    max_orders_per_day: 10,
    min_reward_risk: 1.0,
    require_stop: true,
    allow_short: false,
    enforce_equity_window: true,
    no_entries_before: '09:45',
    no_entries_after: '15:30',
    flat_by: '15:55',
    blocked: []
  };
  const account = {
    cash: 10000,
    positions: [],
    pendingOrders: [],
    dailyRealizedPnl: 0,
    tradesToday: 0,
    ordersToday: 0
  };
  const orders = [
    { symbol: 'TSLA', side: 'BUY', orderType: 'MARKET', qty: 10, entryPrice: 200, stopLoss: 195, takeProfit: 210, spec: tslaSpec }, // $50 risk -> PASS
    { symbol: 'TSLA', side: 'BUY', orderType: 'MARKET', qty: 5, entryPrice: 200, stopLoss: 195, takeProfit: 210, spec: tslaSpec },  // duplicate TSLA BUY -> BLOCK
    { symbol: 'AAPL', side: 'BUY', orderType: 'MARKET', qty: 10, entryPrice: 150, stopLoss: 145, takeProfit: 160, spec: aaplSpec }  // $50 + $50 = $100 > $90 daily loss -> BLOCK
  ];

  const batch = evaluateBatchExecutionRules(orders, {
    account,
    config,
    asOf: nyToUtcMs(2026, 10, 19, 10, 30)
  });

  assert.equal(batch.allPassed, false);
  assert.equal(batch.results[0].verdict, 'PASS');
  assert.equal(batch.results[1].verdict, 'BLOCK');
  assert.ok(batch.results[1].reasons.some(r => r.startsWith('duplicate:')));
  assert.equal(batch.results[2].verdict, 'BLOCK');
  assert.ok(batch.results[2].reasons.some(r => r.startsWith('daily loss:')));
});

test('BacktestEngine enforces optional executionRules (daily trade limit and equity window)', () => {
  const dayStart = nyToUtcMs(2026, 10, 19, 9, 0);
  // Build 40 x 5m bars from 09:00 ET to 12:20 ET
  const bars = Array.from({ length: 40 }, (_, i) => {
    const ts = dayStart + i * 300000;
    return {
      timestamp: ts,
      closeTime: ts + 300000,
      open: 100,
      high: 102,
      low: 95, // hits SL if in trade
      close: 100,
      volume: 1000,
      state: 'CLOSED'
    };
  });

  const bt = new BacktestEngine({
    symbol: 'AAPL',
    timeframe: '5m',
    candles: bars,
    initialCapital: 10000,
    executionRules: {
      enforce_equity_window: true,
      no_entries_before: '11:00',
      no_entries_after: '15:30',
      flat_by: '15:55',
      max_trades_per_day: 1,
      min_reward_risk: 1.5,
      max_loss_per_trade_usd: 500,
      max_daily_loss_usd: 1000
    }
  });

  const res = bt.run(() => ({
    signal: 'BUY',
    stopLoss: 98,
    takeProfit: 104,
    lots: 10
  }));

  // Should execute at most 1 trade due to max_trades_per_day: 1, and only after 11:00 ET
  assert.equal(res.trades.length, 1);
  assert.ok(res.blockedEntriesCount > 0);
  assert.ok(res.trades[0].entryTime >= nyToUtcMs(2026, 10, 19, 11, 0));
});
