import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PaperBrokerService } from '../../backend/src/services/PaperBrokerService.js';
import { RiskFirewallService } from '../../backend/src/services/RiskFirewallService.js';
import { JournalService } from '../../backend/src/services/JournalService.js';
import { CalendarService } from '../../backend/src/services/CalendarService.js';
import { ExecutionController } from '../../backend/src/services/ExecutionController.js';
import { db } from '../../backend/src/database/db.js';
import { FIXTURES_DIR } from '../test-config/test-constants.js';

const orderCases = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, 'orders', 'order-cases.json'), 'utf8'));

function initIsolatedBroker() {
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
  db.auditLog = [];
  db.saveTick({ symbol: 'BTCUSDT', price: 64200, bid: 64199, ask: 64201, timestamp: Date.now() });
  db.saveTick({ symbol: 'ETHUSDT', price: 3180, bid: 3179.5, ask: 3180.5, timestamp: Date.now() });

  const ec = new ExecutionController({ db });
  ec.setOperatingMode('MANUAL', { actor: 'test' });
  const fw = new RiskFirewallService({ db, calendarService: new CalendarService([]) });
  const journal = new JournalService(db);
  const broker = new PaperBrokerService({ db, riskFirewall: fw, journalService: journal, executionController: ec });
  return { ec, fw, broker };
}

test('Paper Trading Lifecycle: MARKET fill, idempotency replay, SL/TP modify, 50% scale-out & full reconciliation', () => {
  const { broker } = initIsolatedBroker();

  // 1. Reject unconfirmed & non-PAPER isolation violations
  assert.throws(() => broker.submitOrder(orderCases.unconfirmedRejected), /Explicit user confirmation/);
  assert.throws(() => broker.submitOrder(orderCases.forgedLiveRejected), /ENVIRONMENT_ISOLATION_VIOLATION|only executes PAPER/);

  // 2. Submit valid BUY MARKET BTCUSDT with idempotencyKey -> fills at server ask + slippage
  const filled = broker.submitOrder(orderCases.validMarketBuyBtc);
  assert.equal(filled.order.status, 'FILLED_PAPER');
  assert.equal(filled.order.environment, 'PAPER');
  assert.equal(filled.portfolio.positions.length, 1);
  assert.ok(filled.position.entryPrice >= 64201, 'BUY MARKET must fill at server ask + slippage');
  const posId = filled.position.id;

  // Replay identical idempotencyKey -> must NOT charge margin or open 2nd position
  const replay = broker.submitOrder(orderCases.validMarketBuyBtc);
  assert.equal(replay.idempotentReplay, true);
  assert.equal(replay.portfolio.positions.length, 1);

  // 3. Modify SL & TP on open position (beyond mark rejected, protective manual + trailing accepted)
  assert.throws(() => broker.updatePositionLevels(posId, { stopLoss: 65000 }), /below current market mark/);
  const modified = broker.updatePositionLevels(posId, { stopLoss: 63500, takeProfit: 67000 });
  assert.equal(modified.position.stopLoss, 63500);
  assert.equal(modified.position.takeProfit, 67000);

  // 4. Mark price moves up to 65200 -> scale out 50% with commission accounted
  db.saveTick({ symbol: 'BTCUSDT', price: 65200, bid: 65199, ask: 65201, timestamp: Date.now() });
  const partial = broker.partialClosePosition(posId, 0.5);
  assert.equal(partial.partialQty, 0.05);
  assert.equal(partial.realizedPnl, Number((partial.grossPnl - partial.commission).toFixed(2)));
  assert.equal(partial.portfolio.positions[0].qty, 0.05);

  // 5. Controlled SL hit on remaining 0.05 BTC at 63490 (gaps below 63500 SL -> fills at 63490 bid)
  broker.onTick({ symbol: 'BTCUSDT', price: 63490, isSynthetic: false });
  const afterSl = broker.getPortfolio();
  assert.equal(afterSl.positions.length, 0);
  assert.equal(db.getTrades().length, 2);

  // 6. Position Reconciliation check: 0 open positions -> cash === startingBalance + dailyRealizedPnl
  const rec = broker.reconcilePositions();
  assert.equal(rec.status, 'RECONCILED');
  assert.equal(rec.cash, Number((25000 + afterSl.dailyRealizedPnl).toFixed(2)));
  assert.equal(rec.usedMargin, 0);
});

test('Paper Trading Lifecycle: Resting LIMIT order triggers at limit mark & cancels cleanly', () => {
  const { broker } = initIsolatedBroker();

  // ETH mark is 3180; SELL LIMIT at 3500 rests in pendingOrders until mark rises >= 3500
  const pendingRes = broker.submitOrder(orderCases.validLimitSellEth);
  assert.ok(pendingRes.pendingOrder);
  assert.equal(pendingRes.pendingOrder.status, 'WORKING_PENDING');
  assert.equal(pendingRes.portfolio.pendingOrders.length, 1);

  // Mark jumps to 3501 -> fills pending SELL LIMIT
  broker.onTick({ symbol: 'ETHUSDT', price: 3501, isSynthetic: false });
  const afterFill = broker.getPortfolio();
  assert.equal(afterFill.pendingOrders.length, 0);
  assert.equal(afterFill.positions.length, 1);
  assert.equal(afterFill.positions[0].side, 'SELL');

  // Flatten everything cleanly
  const flat = broker.flattenAll();
  assert.equal(flat.closedCount, 1);
  assert.equal(flat.portfolio.positions.length, 0);
});
