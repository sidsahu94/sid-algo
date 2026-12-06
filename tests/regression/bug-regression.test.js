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
  assert.equal(port.positions[0].entryPrice, 3500);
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
