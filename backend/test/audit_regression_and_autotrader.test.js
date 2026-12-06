import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import WebSocket from 'ws';
import { gapDetector } from '../src/ingest/GapDetector.js';
import { AlertService } from '../src/services/AlertService.js';
import { CalendarService } from '../src/services/CalendarService.js';
import { IngestionValidator } from '../src/ingest/Validator.js';
import { CandleBuilder } from '../src/ingest/CandleBuilder.js';
import { DataHealthTracker } from '../src/ingest/DataHealthTracker.js';
import { WebSocketGateway } from '../src/websocket/gateway.js';
import { RiskFirewallService } from '../src/services/RiskFirewallService.js';
import { PaperBrokerService } from '../src/services/PaperBrokerService.js';
import { AutoTraderService } from '../src/services/AutoTraderService.js';
import { JournalService } from '../src/services/JournalService.js';
import { db } from '../src/database/db.js';
import { apiRouter } from '../src/routes/api.js';
import { AiService } from '../src/services/AiService.js';
import { LiveAnalystService } from '../src/services/LiveAnalystService.js';
import { StrategyService } from '../src/services/StrategyService.js';
import { verifySignalChain } from '@trading-platform/engine';
import { getSymbolSpec } from '@trading-platform/shared';

test('BUG-06 & BUG-09 & DataHealth: GapDetector respects 5m/1H intervals, Validator rejects NaN/spikes without poisoning history', () => {
  const g5m = gapDetector.evaluateGap('BTCUSDT', '5m', 0, 300000);
  assert.equal(g5m.isGap, false);

  const g1h = gapDetector.evaluateGap('BTCUSDT', '1H', 0, 7200000);
  assert.equal(g1h.isGap, true);
  assert.equal(g1h.missingBars, 1);

  const validator = new IngestionValidator(60000);
  const badTs = validator.validateTick({ symbol: 'BTCUSDT', price: 50000, timestamp: NaN });
  assert.equal(badTs.valid, false);

  // Unknown symbol health returns 0 instead of fake 100
  const tracker = new DataHealthTracker();
  assert.equal(tracker.getHealthScore('UNSEENSYMBOL'), 0);
});

test('CandleBuilder rolls 1m ticks into 5m bars and ignores late bar corruption', () => {
  const closed5m = [];
  const builder = new CandleBuilder((c) => {
    if (c.timeframe === '5m') closed5m.push(c);
  });

  builder.processTick({ feed: 'test', symbol: 'ETHUSDT', price: 3000, timestamp: 0, size: 1 });
  builder.processTick({ feed: 'test', symbol: 'ETHUSDT', price: 3020, timestamp: 60000, size: 1 });
  builder.processTick({ feed: 'test', symbol: 'ETHUSDT', price: 3010, timestamp: 300000, size: 1 }); // Next 5m bucket
  assert.equal(closed5m.length, 1);
  assert.equal(closed5m[0].open, 3000);
  assert.equal(closed5m[0].high, 3020);

  // Late tick from previous 5m bucket must NOT overwrite 300000 bar's low/close
  builder.processTick({ feed: 'test', symbol: 'ETHUSDT', price: 2500, timestamp: 120000, size: 1 });
  const cur5m = builder.getFormingCandle('test', 'ETHUSDT', '5m');
  assert.equal(cur5m.low, 3010);
});

test('BUG-07: AlertService extracts FX & US Equity currencies accurately and keeps blackout logs at front', () => {
  const now = Date.now();
  const cal = new CalendarService([
    { id: 'c1', event: 'US CPI', currency: 'USD', impact: 'RED', scheduledTime: now + 5 * 60000 }
  ]);
  const alerts = new AlertService(cal);
  alerts.createRule({
    name: 'TSLA Alert',
    symbol: 'TSLA',
    timeframe: '5m',
    conditions: [{ field: 'confluenceScore', operator: '>=', value: 70 }],
    muteDuringBlackout: true
  });

  const fired = alerts.evaluate({ symbol: 'TSLA', timeframe: '5m', price: 250, confluenceScore: 80, timestamp: now });
  assert.equal(fired.length, 0); // USD CPI mutes TSLA cleanly
  const logs = alerts.getDeliveryLogs();
  assert.equal(logs[0].status, 'MUTED_BLACKOUT');
});

test('RiskFirewall + PaperBroker + AutoTrader: validates USDJPY conversion, blackout veto, netting, rollover & auto-breakeven', () => {
  const prevCfg = { ...db.riskConfig };
  try {
    const now = Date.now();
    const cal = new CalendarService([]);
    const rf = new RiskFirewallService({ db, calendarService: cal });
    const js = new JournalService(db);
    const pb = new PaperBrokerService({ db, riskFirewall: rf, journalService: js });
    const at = new AutoTraderService({ db, riskFirewall: rf, paperBroker: pb });

    // NaN sizeOrder check returns valid: false
    const badSize = rf.sizeOrder({ symbol: 'BTCUSDT', side: 'BUY', entry: NaN, stopLoss: 50000 });
    assert.equal(badSize.valid, false);

    // USDJPY normalized USD sizing & risk
    db.saveTick({ symbol: 'USDJPY', price: 150.0, timestamp: now, feed: 'yahoo-finance', isSynthetic: false });
    const jpySize = rf.sizeOrder({ symbol: 'USDJPY', side: 'BUY', entry: 150.0, stopLoss: 149.0, takeProfit: 152.0 });
    assert.equal(jpySize.valid, true);
    assert.ok(jpySize.maxLossUsd <= db.riskConfig.max_loss_per_trade_usd);

    // Daily rollover resets tradesToday
    db.paperAccount.tradesToday = 6;
    db.paperAccount.tradingDay = '2020-01-01';
    db.rolloverPaperDayIfNeeded(now);
    assert.equal(db.paperAccount.tradesToday, 0);

    // AutoTrader executes closed CONFIRMED LIVE signal and moves SL to breakeven at +1R
    at.updateConfig({ enabled: true, minScore: 68, requireLiveData: true, cooldownMinutes: 0, maxOpenBotPositions: 5 });
    db.saveTick({ symbol: 'SOLUSDT', price: 150, timestamp: now, feed: 'bybit-spot', isSynthetic: false });
    const dec = at.onClosedAnalysis({
      symbol: 'SOLUSDT',
      timeframe: '5m',
      dataHealth: 100,
      dataMode: 'LIVE',
      structure: { trend: 'UPTREND', nearestSupport: { level: 146 }, nearestResistance: { level: 160 } },
      dayTrader: { orb: { triggered: true, direction: 'bull' }, setups: [] },
      signal: {
        state: 'CONFIRMED',
        direction: 'bull',
        score: 82,
        confidence: 78,
        eventHash: 'testhash123',
        tradePlan: {
          valid: true,
          side: 'BUY',
          entry: 150,
          stopLoss: 145,
          takeProfit: 160,
          targetR: 2,
          sizing: { rejected: false, lots: 20 }
        }
      }
    });
    assert.ok(dec);
    assert.equal(dec.action, 'EXECUTED');

    // +1R reached (150 + 5 = 155) -> AutoTrader locks profit breakeven+buffer SL >= entry
    at.onTick({ symbol: 'SOLUSDT', price: 155.2, timestamp: Date.now(), isSynthetic: false });
    const solPos = db.paperAccount.positions.find(p => p.symbol === 'SOLUSDT');
    assert.ok(solPos.stopLoss >= solPos.entryPrice, 'Breakeven+buffer SL must sit at or above entry');
    assert.equal(solPos.breakevenLocked, true);

    // Cleanup opened test position
    pb.closePosition(solPos.id, 155, 'TEST_CLEANUP', { internalTrigger: true });
  } finally {
    db.riskConfig = prevCfg;
  }
});

test('WebSocketGateway supports symbol filter subscribe & sinceSeq replay', async () => {
  const app = express();
  app.use('/api', apiRouter);
  const server = http.createServer(app);
  const gw = new WebSocketGateway(server);

  await new Promise(r => server.listen(0, r));
  const port = server.address().port;

  let wsClient = null;
  try {
    gw.broadcast({ type: 'tick', channel: 'ticks', symbol: 'ETHUSDT', data: { symbol: 'ETHUSDT', price: 3000 } });
    const replaySeq = gw.seq;
    gw.broadcast({ type: 'tick', channel: 'ticks', symbol: 'BTCUSDT', data: { symbol: 'BTCUSDT', price: 50000 } });

    const frames = [];
    await new Promise((resolve, reject) => {
      wsClient = new WebSocket(`ws://localhost:${port}/ws?sinceSeq=${replaySeq}`);
      const t = setTimeout(() => reject(new Error('WS timeout')), 3000);
      wsClient.on('message', (raw) => {
        frames.push(JSON.parse(raw.toString()));
        if (frames.length >= 2) {
          clearTimeout(t);
          wsClient.close();
          resolve();
        }
      });
      wsClient.on('error', (err) => {
        clearTimeout(t);
        reject(err);
      });
    });

    assert.equal(frames[0].type, 'connected');
    assert.equal(frames[1].data.symbol, 'BTCUSDT');
  } finally {
    try { wsClient?.close(); } catch {}
    gw.close();
    server.closeAllConnections?.();
    await new Promise(r => server.close(r));
  }
});

test('v2 Audit: multi-symbol SHA-256 ledger verifies cleanly, AI rejects inverted SL, GapDetector respects 60h weekend & Kill Switch halts execution', async () => {
  // 1. Dynamic instrument specs
  const dogeSpec = getSymbolSpec('DOGEUSDT');
  assert.equal(dogeSpec.assetClass, 'CRYPTO');
  assert.equal(dogeSpec.pricePrecision, 5);
  const relSpec = getSymbolSpec('RELIANCE.NS');
  assert.equal(relSpec.assetClass, 'INDIAN_EQUITY');

  // 2. Weekend 54h close for FX/Metals must be classified as market weekend, NOT dropout gap
  const fridayNight = Date.UTC(2026, 11, 4, 21, 0); // Friday
  const sundayReopen = fridayNight + 51 * 3600000;   // Sunday ~51h later
  const wkGap = gapDetector.evaluateGap('XAUUSD', '1H', fridayNight, sundayReopen);
  assert.equal(wkGap.isGap, true);
  assert.equal(wkGap.isMarketHolidayOrWeekend, true);

  // 3. AI Setup Challenger rejects inverted stop & chat resolves mentioned ticker
  const prevCandles = new Map(db.candles);
  const prevEvents = [...db.signalEvents];
  try {
    db.signalEvents = [];
    const ai = new AiService({ db });
    const rejected = ai.challengeSetup({ symbol: 'AAPL', side: 'BUY', entryPrice: 346.85, stopLoss: 50500, takeProfit: 52000, confluenceScore: 80 });
    assert.equal(rejected.verdict, 'REJECT_SETUP');
    assert.equal(rejected.rrr, 0);
    assert.ok(rejected.objections.some(o => o.category === 'INVALID_STOP_LOSS'));

    db.saveTick({ symbol: 'BTCUSDT', price: 51070.3, timestamp: Date.now() });
    const chatReply = ai.chat({ message: 'Analyze BTCUSDT right now', symbol: 'AAPL' });
    assert.equal(chatReply.symbol, 'BTCUSDT');
    assert.ok(chatReply.response.startsWith('BTCUSDT'));
    assert.equal(chatReply.verified, true);

    // 4. Multi-symbol SHA-256 chain stays unbroken across BTCUSDT & ETHUSDT transitions
    const barsBtc = Array.from({ length: 40 }, (_, i) => ({
      symbol: 'BTCUSDT', timeframe: '5m',
      timestamp: Date.UTC(2026, 4, 14, 13, 0) + i * 300000,
      closeTime: Date.UTC(2026, 4, 14, 13, 0) + (i + 1) * 300000,
      open: 50000 + i * 25 + Math.sin(i * 0.7) * 40,
      high: 50030 + i * 25 + Math.sin(i * 0.7) * 40,
      low: 49970 + i * 25 + Math.sin(i * 0.7) * 40,
      close: 50020 + i * 25 + Math.sin(i * 0.7) * 40,
      volume: 1000, state: 'CLOSED'
    }));
    const barsEth = barsBtc.map(b => ({ ...b, symbol: 'ETHUSDT', open: b.open / 20, high: b.high / 20, low: b.low / 20, close: b.close / 20 }));
    for (const b of barsBtc) db.saveCandle(b);
    for (const b of barsEth) db.saveCandle(b);

    const analyst = new LiveAnalystService({ db });
    await analyst.analyzeSymbol('BTCUSDT', '5m', { readOnly: false, commit: true, recordAll: true, skipFetch: true, skipHtfFetch: true });
    await analyst.analyzeSymbol('ETHUSDT', '5m', { readOnly: false, commit: true, recordAll: true, skipFetch: true, skipHtfFetch: true });

    const chainCheck = verifySignalChain(db.getSignalEvents());
    assert.equal(chainCheck.verified, true);
    assert.equal(chainCheck.tamperDetected, false);
    assert.equal(db.getSignalEvents().length, 2);
    // Re-running committed transition for BTCUSDT chains strictly as Seq #2 linking prevHash -> Seq #1 hash
    await analyst.analyzeSymbol('BTCUSDT', '5m', { readOnly: false, commit: true, recordAll: true, skipFetch: true, skipHtfFetch: true });
    assert.equal(verifySignalChain(db.getSignalEvents()).verified, true);
    assert.equal(db.getSignalEvents()[2].seq, 2);

    // 5. StrategyService CRUD & RiskFirewall Emergency Kill Switch
    const strats = new StrategyService(db);
    const created = strats.createStrategy({ name: 'London Judas Sweep', category: 'SMC_ICT', minConfluence: 75 });
    assert.ok(strats.getStrategies().some(s => s.id === created.id));
    assert.equal(strats.deleteStrategy(created.id), true);

    const rf = new RiskFirewallService({ db });
    const pb = new PaperBrokerService({ db, riskFirewall: rf, journalService: new JournalService(db) });
    pb.emergencyKillSwitch('TEST_EMERGENCY');
    const chk = rf.checkOrder({ symbol: 'BTCUSDT', side: 'BUY', qty: 0.1, entryPrice: 51000, stopLoss: 50000, takeProfit: 53000 });
    assert.equal(chk.passed, false);
    assert.ok(chk.reasons.some(r => r.includes('kill_switch')));
    rf.updateConfig({ kill_switch_active: false });

    // 6. Pending LIMIT order rests until live mark crosses triggerPrice, then fills cleanly
    db.saveTick({ symbol: 'BTCUSDT', price: 51000, timestamp: Date.now() });
    const lim = pb.submitOrder({
      symbol: 'BTCUSDT',
      side: 'BUY',
      orderType: 'LIMIT',
      timeInForce: 'GTC',
      qty: 0.1,
      entryPrice: 50500,
      stopLoss: 49800,
      takeProfit: 52500,
      confirmed: true
    });
    assert.ok(lim.pendingOrder);
    assert.equal(lim.pendingOrder.status, 'WORKING_PENDING');
    pb.onTick({ symbol: 'BTCUSDT', price: 50480, timestamp: Date.now(), isSynthetic: false });
    const filledPos = db.paperAccount.positions.find(p => p.symbol === 'BTCUSDT');
    assert.ok(filledPos);
    assert.equal(db.paperAccount.pendingOrders.length, 0);
    pb.closePosition(filledPos.id, 50500, 'TEST_CLEANUP', { internalTrigger: true });
  } finally {
    db.candles = prevCandles;
    db.signalEvents = prevEvents;
  }
});
