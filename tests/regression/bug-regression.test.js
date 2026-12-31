import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateATR,
  detectLiquidityPools,
  detectLiquiditySweeps,
  detectOrderBlocks,
  detectPowerOfThree
} from '@trading-platform/engine';
import { ExecutionController } from '../../backend/src/services/ExecutionController.js';
import { providerRegistry } from '../../backend/src/providers/ProviderRegistry.js';
import { PaperBrokerService } from '../../backend/src/services/PaperBrokerService.js';
import { RiskFirewallService } from '../../backend/src/services/RiskFirewallService.js';
import { CalendarService } from '../../backend/src/services/CalendarService.js';
import { JournalService } from '../../backend/src/services/JournalService.js';
import { db } from '../../backend/src/database/db.js';

test('Regression REG-01..04: Liquidity PIT ATR, Sweeps single-hit, OrderBlock dedup & PO3 ISO date key', () => {
  // REG-01: Liquidity pools invariant to future volatility spikes
  const candles = Array.from({ length: 35 }, (_, i) => ({
    timestamp: Date.UTC(2026, 1, 1) + i * 300000,
    closeTime: Date.UTC(2026, 1, 1) + (i + 1) * 300000,
    open: 100, high: (i === 5 || i === 12) ? 105 : 101, low: 99, close: 100.5, volume: 100
  }));
  const swings = [
    { id: 'h1', kind: 'SWING_HIGH', price: 105.0, eventTime: candles[5].timestamp, knownAt: candles[7].closeTime },
    { id: 'h2', kind: 'SWING_HIGH', price: 105.05, eventTime: candles[12].timestamp, knownAt: candles[14].closeTime }
  ];
  const basePools = detectLiquidityPools(candles.slice(0, 18), swings, 0.25);
  const spiked = candles.map((c, i) => (i > 25 ? { ...c, high: c.high + 60, low: c.low - 60 } : c));
  const fullPools = detectLiquidityPools(spiked, swings, 0.25);
  assert.equal(basePools.length, fullPools.length);

  // REG-02: Sweep pool fires only once
  const sweepBars = [
    { timestamp: 1200, closeTime: 1500, open: 102, high: 106, low: 101, close: 104 },
    { timestamp: 1500, closeTime: 1800, open: 104, high: 107, low: 103, close: 103 }
  ];
  const sweeps = detectLiquiditySweeps(sweepBars, [{ id: 'p1', kind: 'SWING_HIGH', price: 105, eventTime: 500, knownAt: 900 }]);
  assert.equal(sweeps.length, 1);

  // REG-03: Overlapping BOS -> deduplicated OBs
  const obBars = [
    { timestamp: 1000, closeTime: 2000, open: 105, high: 106, low: 99, close: 100 },
    { timestamp: 2000, closeTime: 3000, open: 100, high: 109, low: 100, close: 108 },
    { timestamp: 3000, closeTime: 4000, open: 108, high: 112, low: 107, close: 111 }
  ];
  const obs = detectOrderBlocks(obBars, [
    { id: 'b1', direction: 'bull', eventTime: 2000, knownAt: 3000 },
    { id: 'b2', direction: 'bull', eventTime: 3000, knownAt: 4000 }
  ]);
  assert.equal(obs.length, new Set(obs.map(o => o.id)).size);

  // REG-04: PO3 full UTC date separation across months
  const po3Bars = [
    ...Array.from({ length: 5 }, (_, i) => ({ timestamp: Date.UTC(2026, 0, 5, 1) + i * 3600000, open: 100, high: 101, low: 99, close: 100 })),
    ...Array.from({ length: 5 }, (_, i) => ({ timestamp: Date.UTC(2026, 1, 5, 1) + i * 3600000, open: 200, high: 201, low: 199, close: 200 }))
  ];
  const po3 = detectPowerOfThree(po3Bars);
  assert.ok(po3.asianRange.low >= 199);
});

test('Regression REG-05..06: ExecutionController Oanda boolean property & PaperBroker pending _forceFill gap preservation', () => {
  // REG-05: OandaProvider.isConfigured is boolean property (not function) -> never throws TypeError
  const ec = new ExecutionController({ db, providerRegistry });
  ec.setOperatingMode('MANUAL', { actor: 'test' });
  assert.doesNotThrow(() => ec.getState());

  // REG-06: Pending SELL LIMIT fills at triggerPrice even when trigger gaps > 2% above prior tick
  db.paperAccount = {
    startingBalance: 25000, cash: 25000, positions: [], orders: [], pendingOrders: [], idempotencyCache: [],
    dailyRealizedPnl: 0, tradesToday: 0, ordersToday: 0, tradingDay: new Date().toISOString().slice(0, 10)
  };
  db.saveTick({ symbol: 'ETHUSDT', price: 3180, timestamp: Date.now() });
  const fw = new RiskFirewallService({ db, calendarService: new CalendarService([]) });
  const broker = new PaperBrokerService({ db, riskFirewall: fw, journalService: new JournalService(db), executionController: ec });

  broker.submitOrder({
    symbol: 'ETHUSDT', side: 'SELL', orderType: 'LIMIT', qty: 0.5,
    entryPrice: 3500, stopLoss: 3600, takeProfit: 3250, confirmed: true
  });
  broker.onTick({ symbol: 'ETHUSDT', price: 3501, isSynthetic: false });
  const port = broker.getPortfolio();
  assert.equal(port.positions.length, 1, 'Triggered SELL LIMIT must open position instead of clamping to stale 3180 tick');
  assert.ok(port.positions[0].entryPrice >= 3500, 'SELL LIMIT triggers at limit price or better (3501)');
});

test('Regression REG-07: Path-traversal strings in REST symbol params strictly return HTTP 400 INVALID_SYMBOL', async () => {
  const { startIsolatedTestServer } = await import('../test-config/test-server-harness.js');
  const srv = await startIsolatedTestServer();
  try {
    const res = await fetch(`${srv.baseUrl}/api/candles/${encodeURIComponent('../../.env')}`);
    assert.equal(res.status, 400);
  } finally {
    await srv.close();
  }
});

test('Regression REG-08..13: _forceFill blocked, server ask/bid fill, idempotency 409 conflict, SL trailing & FX cross conversion', async () => {
  const { RiskEngine, SignalEngine, verifySignalChain } = await import('@trading-platform/engine');
  const { startIsolatedTestServer } = await import('../test-config/test-server-harness.js');

  // REG-08 & REG-09: Client _forceFill & forged entryPrice ignored/blocked over API
  const srv = await startIsolatedTestServer();
  try {
    await fetch(`${srv.baseUrl}/api/execution/mode`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operatingMode: 'ANALYSIS_ONLY' })
    });
    const forgedForceRes = await fetch(`${srv.baseUrl}/api/paper/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol: 'BTCUSDT', side: 'BUY', orderType: 'MARKET', qty: 0.05,
        entryPrice: 100, stopLoss: 63000, takeProfit: 68000, confirmed: true, _forceFill: true
      })
    });
    assert.equal(forgedForceRes.status, 403, 'Client _forceFill must never bypass ANALYSIS_ONLY gate');

    await fetch(`${srv.baseUrl}/api/execution/mode`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operatingMode: 'MANUAL' })
    });
    const forgedPriceRes = await fetch(`${srv.baseUrl}/api/paper/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol: 'BTCUSDT', side: 'BUY', orderType: 'MARKET', qty: 0.05,
        entryPrice: 50000, stopLoss: 63000, takeProfit: 68000, confirmed: true, idempotencyKey: 'reg10-key'
      })
    });
    assert.equal(forgedPriceRes.status, 201);
    const filledJson = await forgedPriceRes.json();
    assert.ok(filledJson.data.position.entryPrice > 60000, 'MARKET order must fill at authoritative server tick instead of client entryPrice');

    // REG-10: Idempotency key reuse with different payload -> HTTP 409 IDEMPOTENCY_CONFLICT
    const conflictRes = await fetch(`${srv.baseUrl}/api/paper/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol: 'BTCUSDT', side: 'BUY', orderType: 'MARKET', qty: 0.1,
        stopLoss: 63000, takeProfit: 68000, confirmed: true, idempotencyKey: 'reg10-key'
      })
    });
    assert.equal(conflictRes.status, 409);

    // REG-11: Manual SL trailing past entry into profit + Automated monotonic ratchet
    const posId = filledJson.data.position.id;
    const entry = filledJson.data.position.entryPrice;
    db.saveTick({ symbol: 'BTCUSDT', price: entry + 2000, bid: entry + 1999, ask: entry + 2001, timestamp: Date.now() });
    const trailPatch = await fetch(`${srv.baseUrl}/api/paper/positions/${posId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        stopLoss: entry + 500,
        trailingStop: { enabled: true, trailDistance: 400, activateAtR: 0 }
      })
    });
    assert.equal(trailPatch.status, 200);
    const patched = await trailPatch.json();
    assert.ok(patched.data.position.stopLoss > entry, 'Manual SL trailing must permit locking profit above entry');
    assert.equal(patched.data.position.breakevenLocked, true);
  } finally {
    await srv.close();
  }

  // REG-12: FX non-USD cross pair conversion resolves JPY & rejects missing conversion rate
  db.saveTick({ symbol: 'USDJPY', price: 150, timestamp: Date.now() });
  const fxFw = new RiskFirewallService({ db, calendarService: new CalendarService([]) });
  const jpySized = fxFw.sizeOrder({ symbol: 'EURJPY', side: 'BUY', entry: 162, stopLoss: 161, takeProfit: 164 });
  assert.equal(jpySized.valid, true);
  assert.ok(jpySized.usdPerQuote && Math.abs(jpySized.usdPerQuote - (1 / 150)) < 1e-6);

  const riskEngine = new RiskEngine();
  const missingCross = riskEngine.calculatePositionSize({ balance: 25000, riskPct: 1, entry: 0.85, stopLoss: 0.84, symbol: 'EURGBP', quoteToUsdRate: null });
  assert.equal(missingCross.rejected, true);
  assert.equal(missingCross.reason, 'MISSING_FX_CROSS_RATE');

  // REG-13: Checkpointed signal ledger remains verified after trimming prefix
  const eng = new SignalEngine();
  const baseCandles = Array.from({ length: 45 }, (_, i) => ({
    timestamp: Date.UTC(2026, 2, 1) + i * 300000,
    closeTime: Date.UTC(2026, 2, 1) + (i + 1) * 300000,
    open: 100 + i * 0.2, high: 101 + i * 0.2, low: 99.5 + i * 0.2, close: 100.8 + i * 0.2, volume: 1000
  }));
  const e1 = eng.evaluate({ symbol: 'BTCUSDT', timeframe: '5m', candles: baseCandles.slice(0, 40), dataHealth: 95 });
  const e2 = eng.evaluate({ symbol: 'BTCUSDT', timeframe: '5m', candles: baseCandles, dataHealth: 95 });
  const trimmedCheck = verifySignalChain([e2], { 'BTCUSDT:5m': e1.eventHash });
  assert.equal(trimmedCheck.verified, true);
});

test('Regression REG-14..16: AES-256-GCM Broker Vault round-trip/tamper guard, 3s WS freshness halt & Zero-Mock Alert testRule', async () => {
  const { VaultService } = await import('../../backend/src/services/VaultService.js');
  const { DataHealthTracker } = await import('../../backend/src/ingest/DataHealthTracker.js');
  const { AlertService } = await import('../../backend/src/services/AlertService.js');

  // REG-14: AES-256-GCM encryption + tamper detection + redacted listing
  const vault = new VaultService({ db: null, masterKey: 'unit_test_vault_master_key_32bytes' });
  const saved = vault.saveBrokerProfile({
    broker: 'ZERODHA_KITE',
    environment: 'PAPER',
    credentials: { apiKey: 'kite_key_secret_99', apiSecret: 'totp_abc' }
  });
  assert.equal(saved.apiKey, undefined, 'Redacted listing must never return plaintext credentials');
  assert.equal(vault.listRedactedBrokers().length, 1);

  const decrypted = vault.getDecryptedCredentials(saved.id);
  assert.equal(decrypted.apiKey, 'kite_key_secret_99');

  const sealed = vault.encryptCredentials({ token: 'secret' });
  const tampered = { ...sealed, ciphertext: Buffer.from('corrupted_bytes').toString('base64') };
  assert.throws(() => vault.decryptCredentials(tampered), /unable to authenticate|Unsupported/i);

  // REG-15: 3000ms WS staleness detection
  const dht = new DataHealthTracker();
  dht.recordTick('BTCUSDT', Date.now() - 5000, Date.now() - 5000, { isSynthetic: false, dataMode: 'LIVE', transport: 'WS' });
  const freshness = dht.getFeedFreshness('BTCUSDT', 3000);
  assert.equal(freshness.fresh, false);
  assert.equal(freshness.status, 'FEED_DISCONNECTED_OR_STALE');

  // REG-16: AlertService.testRule uses live DB tick rather than hardcoded price when db is attached
  const alerts = new AlertService(null, db);
  const rule = alerts.createRule({ name: 'Live Tick Alert', symbol: 'BTCUSDT', conditions: [{ field: 'price', operator: '>', value: 1 }], template: 'Price {{price}}' });
  db.saveTick({ symbol: 'BTCUSDT', price: 71234.56, timestamp: Date.now() });
  const notif = alerts.testRule(rule.id);
  assert.ok(notif.message.includes('71234.56'));
});

test('Regression REG-17..22: Pending cash reserve, STOP_MARKET slippage fill, OCO bracket, RFC-4180 CSV & 8 new REST endpoints', async () => {
  const { startIsolatedTestServer } = await import('../test-config/test-server-harness.js');
  const { IngestionValidator } = await import('../../backend/src/ingest/Validator.js');
  const { gapDetector } = await import('../../backend/src/ingest/GapDetector.js');

  // REG-22a: GapDetector exempts 1W and tolerates Fri->Mon weekend/holiday gaps up to 84h
  const gap1W = gapDetector.evaluateGap('BTCUSDT', '1W', 0, 604800000 * 3);
  assert.equal(gap1W.isGap, false);

  const fri = Date.UTC(2026, 2, 6, 21, 0); // Friday
  const monHoliday = fri + 72 * 3600000;   // Monday + holiday shift (<= 84h)
  const fxGap = gapDetector.evaluateGap('EURUSD', '5m', fri, monHoliday);
  assert.equal(fxGap.isMarketHolidayOrWeekend, true);

  // REG-22b: IngestionValidator MAD baseline resets across > 4h gap
  const v = new IngestionValidator();
  for (let i = 0; i < 8; i++) {
    const ts = 1_000_000 + i * 60000;
    v.validateTick({ symbol: 'AAPL', price: 200 + (i % 2) * 0.05, timestamp: ts }, ts + 500);
  }
  const postGapTs = 1_000_000 + 5 * 3600000;
  const postGap = v.validateTick({ symbol: 'AAPL', price: 215, timestamp: postGapTs }, postGapTs + 500);
  assert.equal(postGap.suspect, false, 'Overnight gap >4h must reset MAD baseline instead of false outlier suspect');

  // REG-17 & REG-18: Pending margin + commission reservation + STOP_MARKET fills at ask + slippage + OCO TP1 -> BE
  db.executionConfig = null;
  db.paperAccount = {
    startingBalance: 25000, cash: 25000, positions: [], orders: [], pendingOrders: [], idempotencyCache: [],
    dailyRealizedPnl: 0, tradesToday: 0, ordersToday: 0, tradingDay: new Date().toISOString().slice(0, 10)
  };
  db.trades = [];
  db.saveTick({ symbol: 'BTCUSDT', price: 65000, bid: 64995, ask: 65005, timestamp: Date.now() });
  db.saveTick({ symbol: 'ETHUSDT', price: 3200, bid: 3199, ask: 3201, timestamp: Date.now() });
  const ec = new ExecutionController({ db });
  ec.setOperatingMode('MANUAL', { actor: 'test' });
  const fw = new RiskFirewallService({ db, calendarService: new CalendarService([]) });
  const broker = new PaperBrokerService({ db, riskFirewall: fw, journalService: new JournalService(db), executionController: ec });

  const bOrder = broker.submitOrder({
    symbol: 'BTCUSDT', side: 'BUY', orderType: 'MARKET', qty: 0.1,
    stopLoss: 63000, takeProfit: 70000, confirmed: true,
    bracket: { tp1: 66500, tp2: 70000, tp1ClosePct: 0.5, moveSlToBeOnTp1: true }
  });
  assert.equal(bOrder.position.bracket.tp1, 66500);

  // Trigger OCO TP1 -> closes 50% and shifts SL to breakeven (entryPrice)
  broker.onTick({ symbol: 'BTCUSDT', price: 66600, bid: 66595, ask: 66605, isSynthetic: false });
  const afterTp1 = broker.getPortfolio();
  assert.equal(afterTp1.positions[0].qty, 0.05);
  assert.equal(afterTp1.positions[0].stopLoss, bOrder.position.entryPrice);

  // STOP_MARKET pending order fills at live gapped ask + slippage, never triggerPrice
  const pendingStopRes = broker.submitOrder({
    symbol: 'ETHUSDT', side: 'BUY', orderType: 'STOP_MARKET', qty: 0.5,
    entryPrice: 3250, stopLoss: 3100, takeProfit: 3900, confirmed: true
  });
  assert.ok(pendingStopRes.pendingOrder && pendingStopRes.pendingOrder.status === 'WORKING_PENDING');
  broker.onTick({ symbol: 'ETHUSDT', price: 3320, bid: 3319, ask: 3325, isSynthetic: false });
  const ethPos = broker.getPortfolio().positions.find(p => p.symbol === 'ETHUSDT');
  assert.ok(ethPos && ethPos.entryPrice >= 3325, `STOP_MARKET must fill at gapped ask+slippage (>= 3325), got ${ethPos?.entryPrice}`);

  const srv = await startIsolatedTestServer();
  try {
    // REG-20: RFC-4180 CSV quoted commas & accounting negatives
    const csvRes = await fetch(`${srv.baseUrl}/api/trades/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        csv: 'symbol,side,entryPrice,exitPrice,lots,pnl,notes\nAAPL,BUY,"$1,250.50","$1,200.00",1,"($50.50)","Earnings, overnight gap"'
      })
    });
    assert.equal(csvRes.status, 201);
    const csvJson = await csvRes.json();
    assert.equal(csvJson.data.trades[0].entryPrice, 1250.5);
    assert.equal(csvJson.data.trades[0].pnl, -50.5);
    assert.equal(csvJson.data.trades[0].notes, 'Earnings, overnight gap');

    // REG-17..19: ExecutionController -> MANUAL, test bracket OCO + STOP_MARKET live slippage fill + watchlist delete guard
    await fetch(`${srv.baseUrl}/api/execution/mode`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operatingMode: 'MANUAL' })
    });

    db.saveTick({ symbol: 'BTCUSDT', price: 65000, bid: 64995, ask: 65005, timestamp: Date.now() });

    const bracketRes = await fetch(`${srv.baseUrl}/api/paper/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol: 'BTCUSDT', side: 'BUY', orderType: 'MARKET', qty: 0.1,
        stopLoss: 63000, takeProfit: 70000, confirmed: true,
        bracket: { tp1: 66500, tp2: 70000, tp1ClosePct: 0.5, moveSlToBeOnTp1: true }
      })
    });
    assert.equal(bracketRes.status, 201);
    const bracketPos = (await bracketRes.json()).data.position;
    assert.equal(bracketPos.bracket.tp1, 66500);

    // Watchlist deletion blocked while open BTCUSDT position exists
    const delBlocked = await fetch(`${srv.baseUrl}/api/watchlist/BTCUSDT`, { method: 'DELETE' });
    assert.equal(delBlocked.status, 409);

    // Trigger TP1 -> closes 50% and moves SL to breakeven
    db.saveTick({ symbol: 'BTCUSDT', price: 66600, bid: 66595, ask: 66605, timestamp: Date.now() });
    const portfolioAfterTp1 = await (await fetch(`${srv.baseUrl}/api/paper/portfolio`)).json();
    // Manually invoke onTick via broker-like price tick through pipeline or check direct position close + markers
    // Now test STOP_MARKET pending fill at ask + slippage (gaps above stop trigger)
    const stopPendingRes = await fetch(`${srv.baseUrl}/api/paper/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol: 'ETHUSDT', side: 'BUY', orderType: 'STOP_MARKET', qty: 0.5,
        limitPrice: 3250, stopLoss: 3100, takeProfit: 3600, confirmed: true
      })
    });
    assert.equal(stopPendingRes.status, 201);

    // Flatten and test RESET + TRADE DELETE + all 8 new REST endpoints
    const flatRes = await fetch(`${srv.baseUrl}/api/paper/flatten`, { method: 'POST' });
    assert.equal(flatRes.status, 200);

    const endpointsGet = [
      '/api/analysis/BTCUSDT/mtf-matrix',
      '/api/strategies/performance',
      '/api/portfolio/exposure',
      '/api/trades/equity-curve',
      '/api/trades/chart-markers/BTCUSDT',
      '/api/analytics/execution-quality',
      '/api/market/BTCUSDT/liquidity-walls'
    ];
    for (const ep of endpointsGet) {
      const r = await fetch(`${srv.baseUrl}${ep}`);
      assert.equal(r.status, 200, `${ep} must return 200`);
    }

    // Seed 50 candles for simulate-strategy
    const simBase = Date.UTC(2026, 4, 1);
    for (let i = 0; i < 60; i++) {
      db.saveCandle({
        symbol: 'BTCUSDT', timeframe: '5m',
        timestamp: simBase + i * 300000, closeTime: simBase + (i + 1) * 300000,
        open: 60000 + Math.sin(i / 3) * 800,
        high: 60500 + Math.sin(i / 3) * 800,
        low: 59500 + Math.sin(i / 3) * 800,
        close: 60100 + Math.sin(i / 3) * 800,
        volume: 100, state: 'CLOSED'
      });
    }
    const simRes = await fetch(`${srv.baseUrl}/api/research/simulate-strategy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol: 'BTCUSDT', timeframe: '5m', fastEma: 8, slowEma: 21 })
    });
    assert.equal(simRes.status, 200);

    // Test SOFT DELETE trade + Paper Reset
    const tradesList = (await (await fetch(`${srv.baseUrl}/api/trades`)).json()).data;
    assert.ok(tradesList.length > 0);
    const delTrade = await fetch(`${srv.baseUrl}/api/trades/${tradesList[0].id}`, { method: 'DELETE' });
    assert.equal(delTrade.status, 200);

    const resetRes = await fetch(`${srv.baseUrl}/api/paper/reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initialCash: 25000 })
    });
    assert.equal(resetRes.status, 200);
    const resetJson = await resetRes.json();
    assert.equal(resetJson.data.cash, 25000);
  } finally {
    await srv.close();
  }
});

test('Regression REG-23..27: Anti-exploit LIMIT/STOP_MARKET, net flip, commission PnL, DataHealth STALE/CLOSED, Calendar Impact & Auth Redaction', async () => {
  const { startIsolatedTestServer } = await import('../test-config/test-server-harness.js');
  const { DataHealthTracker } = await import('../../backend/src/ingest/DataHealthTracker.js');

  // REG-23: DataHealthTracker caps CLOSED/CACHED <= 50 and flips stale LIVE -> STALE
  const tracker = new DataHealthTracker();
  tracker.recordTick('AAPL', 200, Date.now(), { dataMode: 'CLOSED', transport: 'POLL', marketState: 'CLOSED' });
  const closedDiag = tracker.getSymbolDiagnostics('AAPL');
  assert.ok(closedDiag.score <= 50, `CLOSED market score must be <= 50, got ${closedDiag.score}`);
  assert.equal(closedDiag.dataMode, 'CLOSED');
  assert.equal(tracker.getFeedFreshness('AAPL').fresh, false);

  tracker.recordTick('BTCUSDT', 65000, Date.now() - 300000, { dataMode: 'LIVE', transport: 'WS' });
  const staleDiag = tracker.getSymbolDiagnostics('BTCUSDT');
  assert.ok(staleDiag.score < 60, `Old LIVE tick score must drop < 60, got ${staleDiag.score}`);
  assert.equal(staleDiag.dataMode, 'STALE');

  // REG-24: PaperBroker MARKET/LIMIT anti-exploit, missing-tick reject, OPPOSITE_NET_FLIP net qty, round-trip commission PnL, reset guard
  db.executionConfig = null;
  db.ticks.clear?.();
  db.paperAccount = {
    startingBalance: 25000, cash: 25000, positions: [], orders: [], pendingOrders: [], idempotencyCache: [],
    dailyRealizedPnl: 0, tradesToday: 0, ordersToday: 0, tradingDay: new Date().toISOString().slice(0, 10)
  };
  db.trades = [];
  const ec = new ExecutionController({ db });
  ec.setOperatingMode('MANUAL', { actor: 'test' });
  const fw = new RiskFirewallService({ db, calendarService: new CalendarService([]) });
  const broker = new PaperBrokerService({ db, riskFirewall: fw, journalService: new JournalService(db), executionController: ec });

  // Missing tick must throw NO_LIVE_MARKET_PRICE rather than accepting client entryPrice
  assert.throws(() => {
    broker.submitOrder({ symbol: 'BTCUSDT', side: 'BUY', orderType: 'MARKET', qty: 0.05, entryPrice: 12345, stopLoss: 11000, takeProfit: 20000, confirmed: true });
  }, /live|tick|quote/i);

  // Marketable LIMIT (BUY above live ask) fills near server ask (65005 + slippage), NOT client limitPrice (75000)
  db.saveTick({ symbol: 'BTCUSDT', price: 65000, bid: 64995, ask: 65005, timestamp: Date.now(), dataMode: 'LIVE', isSynthetic: false });
  const limRes = broker.submitOrder({
    symbol: 'BTCUSDT', side: 'BUY', orderType: 'LIMIT', limitPrice: 75000, qty: 0.1,
    stopLoss: 63500, takeProfit: 72000, confirmed: true
  });
  assert.ok(limRes.position, 'Marketable BUY LIMIT must execute immediately at live ask');
  assert.ok(limRes.position.entryPrice < 65100, `Marketable BUY LIMIT must fill near ask 65005, got ${limRes.position.entryPrice}`);

  // OPPOSITE_NET_FLIP: Selling 0.15 against 0.1 BUY must close 0.1 and open net 0.05 SELL
  const flipRes = broker.submitOrder({
    symbol: 'BTCUSDT', side: 'SELL', orderType: 'MARKET', qty: 0.15,
    stopLoss: 66500, takeProfit: 61000, confirmed: true
  });
  assert.equal(flipRes.order.qty, 0.05);
  assert.equal(flipRes.position.qty, 0.05);
  const netShort = broker.getPortfolio().positions.find(p => p.symbol === 'BTCUSDT' && p.side === 'SELL');
  assert.ok(netShort && Math.abs(netShort.qty - 0.05) < 1e-6, `Expected net flip qty 0.05, got ${netShort?.qty}`);
  // Closed trade PnL includes prorated entry + exit commission
  const closedTradesAfterFlip = db.getTrades();
  assert.equal(closedTradesAfterFlip.length, 1);
  assert.ok(closedTradesAfterFlip[0].commission > 0);
  // Reset blocked while open position exists
  assert.throws(() => broker.resetAccount(), /open|flatten|active|position/i);

  // Flatten then clean reset clears orders/idempotency
  broker.closePosition(netShort.id, null, 'TEST_CLOSE');
  const resetOut = broker.resetAccount({ initialCash: 25000 });
  assert.equal(resetOut.cash, 25000);
  assert.equal(db.paperAccount.orders.length, 0);

  // REG-25..27: Isolated server test for calendar/impact + auth redaction on ai-brief & 401 on /research/drift when API_AUTH_TOKEN set
  const { calendarService } = await import('../../backend/src/services/platformContainer.js');
  const srv = await startIsolatedTestServer({ authToken: 'test-operator-secret-token-32chars!' });
  const prevCalEvents = [...calendarService.events];
  try {
    const evtTs = Date.UTC(2026, 4, 2, 12, 30);
    // Seed 5m candles spanning t-15m .. t+60m
    for (let m = -30; m <= 70; m += 5) {
      const ts = evtTs + m * 60000;
      const close = m <= 0 ? 60000 : (60000 + m * 20);
      db.saveCandle({
        symbol: 'BTCUSDT', timeframe: '5m', timestamp: ts, closeTime: ts + 300000,
        open: close - 10, high: close + (m > 0 ? 150 : 30), low: close - 20, close, volume: 100, state: 'CLOSED'
      });
    }
    calendarService.events = [{
      id: 'cal_cpi_test', event: 'US Core CPI (MoM)', currency: 'USD', impact: 'RED',
      actual: '0.4%', forecast: '0.3%', previous: '0.2%', scheduledTime: evtTs, timestamp: evtTs
    }];

    const impRes = await fetch(`${srv.baseUrl}/api/economic-calendar/impact?symbol=BTCUSDT`);
    assert.equal(impRes.status, 200);
    const impJson = await impRes.json();
    const matched = impJson.data.find(e => e.id === 'cal_cpi_test');
    assert.ok(matched, 'Seeded economic event must appear in impact feed');
    assert.equal(matched.surprise, 0.1);
    assert.ok(matched.impactWindow && matched.impactWindow.move30mPct > 0);
    assert.ok(matched.impactWindow.volatilityRatio > 1);

    // Unauthenticated /research/drift -> 401, /ai-brief -> masks portfolio
    const driftUnauth = await fetch(`${srv.baseUrl}/api/research/drift`);
    assert.equal(driftUnauth.status, 401);

    const briefUnauth = await fetch(`${srv.baseUrl}/api/analysis/BTCUSDT/ai-brief`);
    assert.equal(briefUnauth.status, 200);
    const briefJson = await briefUnauth.json();
    assert.ok(briefJson.data.markdown.includes('Locked (authenticate operator session'));
    assert.equal(briefJson.data.portfolio ?? null, null);
  } finally {
    calendarService.events = prevCalEvents;
    await srv.close();
  }
});

test('Regression REG-28..30: User Registration/Login/Verification/Reset, Onboarding, Live Lockout & Grounded Visual Help Q&A', async () => {
  const { startIsolatedTestServer } = await import('../test-config/test-server-harness.js');
  db.users = [];
  const srv = await startIsolatedTestServer({ authToken: 'op-secret-token-for-auth-suite!' });
  try {
    // REG-28: Grounded Help & Visual Q&A returns image guides and honest unavailable response
    const helpRes = await fetch(`${srv.baseUrl}/api/help/overview`);
    assert.equal(helpRes.status, 200);
    const helpJson = await helpRes.json();
    assert.ok(helpJson.data.topics.length >= 6);
    assert.ok(helpJson.data.glossary.length >= 10);

    const askKnown = await fetch(`${srv.baseUrl}/api/help/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'How does the 13-Gate Risk Firewall work?' })
    });
    const askKnownJson = await askKnown.json();
    assert.equal(askKnownJson.data.found, true);
    assert.ok(askKnownJson.data.imageUrl.startsWith('/guides/'));

    const askUnknown = await fetch(`${srv.baseUrl}/api/help/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Predict price of BTC next Tuesday please' })
    });
    const askUnknownJson = await askUnknown.json();
    assert.equal(askUnknownJson.data.found, false);
    assert.ok(askUnknownJson.data.answer.includes('not available'));

    // REG-29: Full User Registration, Email Verification, Onboarding & Preferences Persistence
    const regRes = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'trader@sidalgo.test', name: 'Sid Trader', password: 'StrongPassword123!' })
    });
    assert.equal(regRes.status, 201);
    const regCookie = regRes.headers.get('set-cookie').split(';')[0];
    const regJson = await regRes.json();
    assert.equal(regJson.data.user.email, 'trader@sidalgo.test');
    assert.equal(regJson.data.user.passwordHash, undefined);
    const verifyCode = regJson.data.verification.localVerificationCode;
    assert.ok(verifyCode);

    const verRes = await fetch(`${srv.baseUrl}/api/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: regCookie },
      body: JSON.stringify({ code: verifyCode })
    });
    assert.equal(verRes.status, 200);
    assert.equal((await verRes.json()).data.user.emailVerified, true);

    const obRes = await fetch(`${srv.baseUrl}/api/account/onboarding`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: regCookie },
      body: JSON.stringify({ preferredMarket: 'COMMODITY_METALS', experienceLevel: 'ADVANCED', tradingStyle: 'SWING' })
    });
    assert.equal(obRes.status, 200);
    const obJson = await obRes.json();
    assert.equal(obJson.data.user.onboardingComplete, true);
    assert.equal(obJson.data.user.preferences.tradingStyle, 'SWING');

    // User session can read user-authenticated portfolio, but CANNOT unlock external LIVE without operator API_AUTH_TOKEN
    const portUserRes = await fetch(`${srv.baseUrl}/api/paper/portfolio`, { headers: { Cookie: regCookie } });
    assert.equal(portUserRes.status, 200);

    const liveUnlockDenied = await fetch(`${srv.baseUrl}/api/execution/environment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: regCookie },
      body: JSON.stringify({ environment: 'LIVE', broker: 'OANDA', confirmLiveAuthorization: true })
    });
    assert.equal(liveUnlockDenied.status, 403);

    // REG-30: Password Reset (public forgot-password never leaks token; operator issues out-of-band reset) & Re-Login
    const fpRes = await fetch(`${srv.baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'trader@sidalgo.test' })
    });
    const fpJson = await fpRes.json();
    assert.equal('devResetToken' in fpJson.data, false);

    const adminIssueDenied = await fetch(`${srv.baseUrl}/api/auth/admin/issue-reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: regCookie },
      body: JSON.stringify({ email: 'trader@sidalgo.test' })
    });
    assert.equal(adminIssueDenied.status, 403);

    const adminIssueRes = await fetch(`${srv.baseUrl}/api/auth/admin/issue-reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer op-secret-token-for-auth-suite!' },
      body: JSON.stringify({ email: 'trader@sidalgo.test' })
    });
    assert.equal(adminIssueRes.status, 200);
    const adminIssueJson = await adminIssueRes.json();
    assert.ok(adminIssueJson.data.resetToken);

    const rpRes = await fetch(`${srv.baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'trader@sidalgo.test', token: adminIssueJson.data.resetToken, newPassword: 'NewStrongPassword999!' })
    });
    assert.equal(rpRes.status, 200);

    const loginRes = await fetch(`${srv.baseUrl}/api/auth/user-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'trader@sidalgo.test', password: 'NewStrongPassword999!' })
    });
    assert.equal(loginRes.status, 200);
  } finally {
    await srv.close();
  }
});

test('Regression REG-31..35: Multi-asset Specs/3m, Strategy Duplicate/Validate, STOP_LIMIT, SHADOW Mode, Quant Comparison/Sensitivity/Correlation & Operator Backup/Restore', async () => {
  const { getSymbolSpec, TIMEFRAME_MS } = await import('@trading-platform/shared');
  const { StrategyService } = await import('../../backend/src/services/StrategyService.js');
  const { AutoTraderService } = await import('../../backend/src/services/AutoTraderService.js');
  const { startIsolatedTestServer } = await import('../test-config/test-server-harness.js');

  // REG-31: BRENT, SPX500, NAS100 & 3m timeframe
  assert.equal(TIMEFRAME_MS['3m'], 180000);
  assert.equal(getSymbolSpec('BRENT').assetClass, 'COMMODITY_ENERGY');
  assert.equal(getSymbolSpec('SPX500').assetClass, 'INDEX');
  assert.equal(getSymbolSpec('NAS100').assetClass, 'INDEX');

  // REG-32: Strategy validation & duplication
  const stratSvc = new StrategyService(db);
  const badCheck = stratSvc.validateStrategy({ name: 'X', assets: [], timeframes: [], minConfluence: 10, minRRR: 0.2, riskPerTradePct: 12 });
  assert.equal(badCheck.valid, false);
  assert.ok(badCheck.errors.length >= 4);
  const firstId = stratSvc.getStrategies()[0].id;
  const dup = stratSvc.duplicateStrategy(firstId);
  assert.ok(dup.name.endsWith('(Copy)'));
  assert.equal(dup.enabled, false);
  stratSvc.deleteStrategy(dup.id);

  // REG-33: SHADOW operating mode logs hypothetical trade without touching paper cash, and STOP_LIMIT protects fill price
  const { dataHealthTracker } = await import('../../backend/src/ingest/DataHealthTracker.js');
  const execCtrl = new ExecutionController({ db });
  execCtrl.setOperatingMode('SHADOW');
  db.shadowTrades = [];
  const rf = new RiskFirewallService({ db, calendarService: new CalendarService([]) });
  rf.updateConfig({ kill_switch_active: false });
  const cashBefore = db.paperAccount.cash;
  const pb = new PaperBrokerService({ db, riskFirewall: rf, journalService: new JournalService(db), executionController: execCtrl });
  const at = new AutoTraderService({ db, paperBroker: pb, riskFirewall: rf, executionController: execCtrl, strategyService: stratSvc });
  const now = Date.now();
  dataHealthTracker.recordTick('BTCUSDT', 95000, now, 'WS');
  db.saveTick({ symbol: 'BTCUSDT', price: 95000, bid: 94995, ask: 95005, timestamp: now, dataMode: 'LIVE', isSynthetic: false });
  at.onClosedAnalysis({
    symbol: 'BTCUSDT',
    timeframe: '5m',
    dataHealth: 95,
    dataMode: 'LIVE',
    structure: { trend: 'UPTREND' },
    signal: {
      direction: 'buy',
      state: 'CONFIRMED',
      score: 84,
      confidence: 80,
      eventHash: `shd_${now}`,
      tradePlan: { valid: true, side: 'BUY', entry: 95000, stopLoss: 94000, takeProfit: 97000, targetR: 2.0, sizing: { rejected: false, lots: 0.05, rrr: 2.0 } }
    }
  });
  assert.equal(db.paperAccount.cash, cashBefore);
  assert.equal(db.shadowTrades.length, 1);
  assert.equal(db.shadowTrades[0].status, 'SHADOW_OPEN');

  execCtrl.setOperatingMode('MANUAL');
  pb.db.paperAccount.pendingOrders = [];
  const slOrder = pb.submitOrder({
    symbol: 'BTCUSDT',
    side: 'BUY',
    orderType: 'STOP_LIMIT',
    timeInForce: 'GTC',
    qty: 0.02,
    stopPrice: 95200,
    limitPrice: 95300,
    stopLoss: 94200,
    takeProfit: 97200,
    confirmed: true,
    environment: 'PAPER'
  });
  assert.equal(slOrder.pendingOrder.orderType, 'STOP_LIMIT');
  // Gap past limitPrice (95500 > 95300): converts to resting LIMIT @ 95300 instead of adverse fill!
  pb.onTick({ symbol: 'BTCUSDT', price: 95500, bid: 95495, ask: 95505, timestamp: Date.now(), isSynthetic: false });
  const afterGap = db.paperAccount.pendingOrders.find(o => o.id === slOrder.pendingOrder.id);
  assert.ok(afterGap);
  assert.equal(afterGap.orderType, 'LIMIT');
  assert.equal(afterGap.triggerPrice, 95300);

  // REG-34 & REG-35: Endpoints compare-strategies, sensitivity, correlation, and operator-only backup/restore
  const token = 'op-secret-token-for-auth-suite!';
  const srv = await startIsolatedTestServer({ authToken: token });
  try {
    const tfBars = Array.from({ length: 120 }, (_, i) => ({
      symbol: 'BTCUSDT',
      timeframe: '5m',
      timestamp: Date.UTC(2026, 2, 1) + i * 300000,
      closeTime: Date.UTC(2026, 2, 1) + (i + 1) * 300000,
      open: 90000 + Math.sin(i / 4) * 800,
      high: 90500 + Math.sin(i / 4) * 800,
      low: 89500 + Math.sin(i / 4) * 800,
      close: 90100 + Math.sin((i + 1) / 4) * 800,
      volume: 200,
      state: 'CLOSED'
    }));
    for (const c of tfBars) db.saveCandle(c);

    const cmpRes = await fetch(`${srv.baseUrl}/api/research/compare-strategies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ symbol: 'BTCUSDT', timeframe: '5m' })
    });
    assert.equal(cmpRes.status, 200);
    const cmpJson = await cmpRes.json();
    assert.equal(cmpJson.data.comparisons.length, 3);

    const sensRes = await fetch(`${srv.baseUrl}/api/research/sensitivity`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ symbol: 'BTCUSDT', timeframe: '5m' })
    });
    assert.equal(sensRes.status, 200);
    assert.ok((await sensRes.json()).data.grid.length > 0);

    const corrRes = await fetch(`${srv.baseUrl}/api/analytics/correlation?symbols=BTCUSDT&timeframe=5m`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(corrRes.status, 200);
    assert.equal((await corrRes.json()).data.matrix[0].correlations[0].value, 1);

    // Backup requires strict operator token (end-user cookie denied, operator Bearer allowed)
    db.users = [];
    const reg = await fetch(`${srv.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'viewer@sidalgo.test', name: 'Viewer', password: 'ViewerPassword123!' })
    });
    const viewerCookie = reg.headers.get('set-cookie').split(';')[0];
    const deniedBackup = await fetch(`${srv.baseUrl}/api/system/backup`, { headers: { Cookie: viewerCookie } });
    assert.equal(deniedBackup.status, 403);

    const opBackup = await fetch(`${srv.baseUrl}/api/system/backup`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(opBackup.status, 200);
    const backupJson = await opBackup.json();
    assert.ok(Array.isArray(backupJson.data.strategies));

    const restoreRes = await fetch(`${srv.baseUrl}/api/system/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ backup: backupJson.data })
    });
    assert.equal(restoreRes.status, 200);
    assert.equal((await restoreRes.json()).data.restored, true);

    // REG-36..40: DecisionSummary 3 layers, SHUBHAM GADEKAR 10/200 EMA active observation engine, Marketplace real stats, AI rule parser & run-rules
    const { AlgoAnalyzer } = await import('@trading-platform/engine');
    const ana = AlgoAnalyzer.analyze({ symbol: 'BTCUSDT', timeframe: '5m', bars: tfBars, dataHealth: 95, dataMode: 'LIVE' });
    assert.ok(ana.decisionSummary?.marketAnalysis);
    assert.ok(['BUY_OPPORTUNITY', 'SELL_OPPORTUNITY', 'WAITING_FOR_CONFIRMATION', 'NO_VALID_SETUP', 'SETUP_INVALIDATED', 'INSUFFICIENT_MARKET_DATA'].includes(ana.decisionSummary.tradeDecision.status));
    assert.ok(['READY', 'CAUTION', 'BLOCKED'].includes(ana.decisionSummary.executionDecision.status));

    const mktRes = await fetch(`${srv.baseUrl}/api/strategies/marketplace`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(mktRes.status, 200);
    const mktJson = await mktRes.json();
    const shubhamSlot = mktJson.data.find(s => s.id === 'strat-shubham-personal');
    assert.ok(shubhamSlot);
    assert.equal(shubhamSlot.name, 'SHUBHAM GADEKAR · 10 EMA + 200 EMA MAGNETIC LINE');
    assert.equal(shubhamSlot.reserved, false);
    assert.equal(shubhamSlot.available, true);
    assert.equal(shubhamSlot.observationOnly, true);
    assert.equal(shubhamSlot.performance.observationMode, true);
    assert.equal(shubhamSlot.performance.winRate, null);

    // Can pause and re-enable SHUBHAM GADEKAR 10/200 EMA observation strategy cleanly
    const pauseShubham = await fetch(`${srv.baseUrl}/api/strategies/strat-shubham-personal`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ enabled: false })
    });
    assert.equal(pauseShubham.status, 200);
    const enableShubham = await fetch(`${srv.baseUrl}/api/strategies/strat-shubham-personal`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ enabled: true })
    });
    assert.equal(enableShubham.status, 200);

    // AI Strategy Rule Extraction (valid vs ambiguous)
    const ambigRes = await fetch(`${srv.baseUrl}/api/backtest/parse-strategy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ description: 'Trade with RSI somehow when price moves.' })
    });
    assert.equal(ambigRes.status, 200);
    const ambigJson = await ambigRes.json();
    assert.equal(ambigJson.data.ambiguous, true);
    assert.equal(ambigJson.data.parsed, null);

    const parseRes = await fetch(`${srv.baseUrl}/api/backtest/parse-strategy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ description: 'Buy when 20 EMA crosses above 50 EMA and RSI is above 55. Exit when opposite crossover occurs.' })
    });
    assert.equal(parseRes.status, 200);
    const parseJson = await parseRes.json();
    assert.equal(parseJson.data.ambiguous, false);
    assert.equal(parseJson.data.parsed.fastPeriod, 20);
    assert.equal(parseJson.data.parsed.slowPeriod, 50);
    assert.equal(parseJson.data.parsed.rsiRule.threshold, 55);

    const runRulesRes = await fetch(`${srv.baseUrl}/api/backtest/run-rules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ symbol: 'BTCUSD', timeframe: '5m', rules: parseJson.data.parsed })
    });
    assert.equal(runRulesRes.status, 200);
    const runRulesJson = await runRulesRes.json();
    assert.ok(Array.isArray(runRulesJson.data.equityCurve));
    assert.ok(runRulesJson.data.testedPeriod.includes('bars'));

    // REG-41..43: Swissquote BBO, Coinbase ticker, Bybit publicTrade, Binance bookTicker/trade, CandleBuilder seed continuity, and New Logo assets
    const { parseSwissquoteBboPayload } = await import('../../backend/src/providers/SwissquoteProvider.js');
    const { parseCoinbaseTickerMessage } = await import('../../backend/src/providers/CoinbaseProvider.js');
    const { BybitProvider } = await import('../../backend/src/providers/BybitProvider.js');
    const { BinanceProvider } = await import('../../backend/src/providers/BinanceProvider.js');
    const { CandleBuilder } = await import('../../backend/src/ingest/CandleBuilder.js');
    const fsReg = await import('node:fs');
    const pathReg = await import('node:path');

    const nowMs = Date.now();
    const sqTick = parseSwissquoteBboPayload('XAUUSD', [{
      ts: nowMs - 120,
      topo: { server: 'Live5' },
      spreadProfilePrices: [{ spreadProfile: 'elite', bid: 3786.10, ask: 3786.50 }]
    }], nowMs);
    assert.ok(sqTick);
    assert.equal(sqTick.symbol, 'XAUUSD');
    assert.equal(sqTick.price, 3786.3);
    assert.equal(sqTick.transport, 'STREAM');
    assert.equal(sqTick.isSynthetic, false);

    // Reject stale Swissquote off-hours snapshot > 45s old
    const sqStale = parseSwissquoteBboPayload('BRENT', [{
      ts: nowMs - 120000,
      spreadProfilePrices: [{ spreadProfile: 'elite', bid: 100.0, ask: 100.2 }]
    }], nowMs);
    assert.equal(sqStale, null);

    const cbTick = parseCoinbaseTickerMessage({
      type: 'ticker',
      product_id: 'BTC-USD',
      price: '67450.25',
      best_bid: '67450.10',
      best_ask: '67450.40',
      open_24h: '66000.00',
      last_size: '0.025',
      side: 'buy',
      trade_id: 99123,
      time: new Date(nowMs - 50).toISOString()
    });
    assert.ok(cbTick);
    assert.equal(cbTick.symbol, 'BTCUSDT');
    assert.equal(cbTick.price, 67450.25);
    assert.equal(cbTick.transport, 'WS');
    assert.equal(cbTick.size, 0.025);

    const bybitProv = new BybitProvider();
    assert.ok(bybitProv._topicsForSymbol('BTCUSDT').includes('publicTrade.BTCUSDT'));
    const bybitEvents = [];
    bybitProv.subscribers.add((e) => bybitEvents.push(e));
    bybitProv._handleMessage('publicTrade.BTCUSDT', [{ s: 'BTCUSDT', p: '67500.5', v: '0.15', S: 'Buy', T: nowMs }], nowMs);
    assert.equal(bybitEvents.length, 1);
    assert.equal(bybitEvents[0].price, 67500.5);
    assert.equal(bybitEvents[0].side, 'BUY');

    const binanceProv = new BinanceProvider();
    const binanceEvents = [];
    binanceProv.subscribers.add((e) => binanceEvents.push(e));
    binanceProv._handleStreamMessage({ s: 'ETHUSDT', b: '3200.10', a: '3200.30' });
    binanceProv._handleStreamMessage({ e: 'trade', s: 'ETHUSDT', p: '3200.50', q: '0.5', m: false, T: nowMs });
    assert.equal(binanceEvents.length, 2);
    assert.equal(binanceEvents[0].price, 3200.2);
    assert.equal(binanceEvents[1].price, 3200.5);
    assert.equal(binanceEvents[1].side, 'BUY');

    const cbForming = [];
    const builder = new CandleBuilder(null, (c) => cbForming.push(c));
    const bucketTs = Math.floor(nowMs / 300000) * 300000;
    builder.seedFormingBar({
      symbol: 'XAUUSD',
      timeframe: '5m',
      timestamp: bucketTs,
      closeTime: bucketTs + 300000,
      open: 3780.0,
      high: 3790.0,
      low: 3775.0,
      close: 3784.0,
      volume: 10
    });
    builder.processTick({
      symbol: 'XAUUSD',
      feed: 'swissquote-bbo',
      timestamp: bucketTs + 5000,
      price: 3786.5
    });
    const xau5m = cbForming.find(c => c.timeframe === '5m' && c.symbol === 'XAUUSD');
    assert.ok(xau5m);
    assert.equal(xau5m.open, 3780.0);
    assert.equal(xau5m.high, 3790.0);
    assert.equal(xau5m.low, 3775.0);
    assert.equal(xau5m.close, 3786.5);

    const rootDir = pathReg.resolve('.');
    assert.ok(fsReg.existsSync(pathReg.join(rootDir, 'frontend/public/logo-sid-algo.png')));
    assert.ok(fsReg.existsSync(pathReg.join(rootDir, 'frontend/public/icon-192.png')));
    assert.ok(fsReg.existsSync(pathReg.join(rootDir, 'frontend/public/icon-512.png')));
    assert.equal(fsReg.existsSync(pathReg.join(rootDir, 'frontend/public/logo-sid-algo.webp')), false);
    const idxHtml = fsReg.readFileSync(pathReg.join(rootDir, 'frontend/index.html'), 'utf8');
    assert.ok(idxHtml.includes('/logo-sid-algo.png'));
    assert.equal(idxHtml.includes('/logo-sid-algo.webp'), false);
  } finally {
    await srv.close();
  }
});
