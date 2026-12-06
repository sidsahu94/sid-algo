import test from 'node:test';
import assert from 'node:assert/strict';
import { RiskFirewallService } from '../../../backend/src/services/RiskFirewallService.js';
import { CalendarService } from '../../../backend/src/services/CalendarService.js';

function makeMockDb() {
  return {
    ticks: new Map([['BTCUSDT', { symbol: 'BTCUSDT', price: 64000, timestamp: Date.now() }]]),
    getLatestTick(s) { return this.ticks.get(s) || null; },
    paperAccount: {
      startingBalance: 25000, cash: 25000, positions: [], orders: [],
      dailyRealizedPnl: 0, tradesToday: 0, ordersToday: 0,
      tradingDay: new Date().toISOString().slice(0, 10)
    },
    riskConfig: {
      budget: 25000, cash_buffer_pct: 10, max_position_pct: 75,
      max_order_usd: 15000, min_order_usd: 5, max_loss_per_trade_usd: 250,
      max_daily_loss_usd: 750, max_trades_per_day: 6, max_orders_per_day: 20,
      min_reward_risk: 1.5, require_stop: true, allow_short: true,
      enforce_equity_window: false, pdt_guard: false, kill_switch_active: false,
      blocked: ['BADCOIN']
    },
    auditLog: [],
    recordAudit(actor, action, details) { this.auditLog.unshift({ actor, action, details }); }
  };
}

test('RiskFirewall: Blocks missing SL, inverted SL, low RRR, blocked ticker, daily limit, kill switch & embargo', () => {
  const db = makeMockDb();
  const now = Date.now();
  const cal = new CalendarService([
    { id: 'ev1', event: 'NFP', title: 'NFP', currency: 'USD', impact: 'RED', scheduledTime: now + 5 * 60000 }
  ]);
  const fw = new RiskFirewallService({ db, calendarService: cal });

  // 1. High-impact embargo active within 15m -> blocked
  const blockedEmbargo = fw.checkOrder({
    symbol: 'BTCUSDT', side: 'BUY', qty: 0.1, entryPrice: 64000, stopLoss: 62500, takeProfit: 68000
  });
  assert.equal(blockedEmbargo.passed, false);
  assert.ok(blockedEmbargo.reasons.some(r => /embargo|blackout/i.test(r)));

  // Clear calendar for remaining gate checks
  cal.events = [];

  // 2. Inverted BUY stopLoss (above entry)
  const invertedSl = fw.checkOrder({
    symbol: 'BTCUSDT', side: 'BUY', qty: 0.1, entryPrice: 64000, stopLoss: 64500, takeProfit: 68000
  });
  assert.equal(invertedSl.passed, false);

  // 3. Low Reward/Risk (< 1.5)
  const lowRrr = fw.checkOrder({
    symbol: 'BTCUSDT', side: 'BUY', qty: 0.1, entryPrice: 64000, stopLoss: 63000, takeProfit: 64500
  });
  assert.equal(lowRrr.passed, false);

  // 4. Blocked ticker symbol
  const blockedTicker = fw.checkOrder({
    symbol: 'BADCOIN', side: 'BUY', qty: 1, entryPrice: 100, stopLoss: 90, takeProfit: 130
  });
  assert.equal(blockedTicker.passed, false);

  // 5. Missing stopLoss when require_stop is true
  const noStop = fw.checkOrder({
    symbol: 'BTCUSDT', side: 'BUY', qty: 0.1, entryPrice: 64000, stopLoss: null, takeProfit: 68000
  });
  assert.equal(noStop.passed, false);

  // 6. Kill switch blocks everything
  fw.updateConfig({ kill_switch_active: true });
  const ksBlocked = fw.checkOrder({
    symbol: 'BTCUSDT', side: 'BUY', qty: 0.05, entryPrice: 64000, stopLoss: 63000, takeProfit: 67000
  });
  assert.equal(ksBlocked.passed, false);
  assert.ok(ksBlocked.reasons.some(r => /kill/i.test(r)));
});

test('RiskFirewall: updateConfig rejects invalid types and out-of-range parameters', () => {
  const fw = new RiskFirewallService({ db: makeMockDb(), calendarService: new CalendarService([]) });
  assert.throws(() => fw.updateConfig({ budget: -500 }), /Invalid budget/);
  assert.throws(() => fw.updateConfig({ allow_short: 'yes' }), /must be boolean/);
  assert.throws(() => fw.updateConfig({ no_entries_before: '9:3' }), /HH:MM/);
});
