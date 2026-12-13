import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from 'ws';
import { AuthService } from '../src/services/AuthService.js';
import { CandleBuilder } from '../src/ingest/CandleBuilder.js';
import { normalizeTick } from '../src/ingest/Normalizer.js';
import { DataHealthTracker } from '../src/ingest/DataHealthTracker.js';
import { isPrivateOrReservedIp } from '../src/services/AlertService.js';
import { WebSocketGateway } from '../src/websocket/gateway.js';
import { db } from '../src/database/db.js';
import {
  EMARelationshipAnalyzer,
  HistoricalValidationEngine,
  calculateMetrics
} from '@trading-platform/engine';

test('AUD-02: AuthService.forgotPassword never leaks devResetToken in HTTP payload', () => {
  const auth = new AuthService(db);
  const email = `audit_${Date.now()}@example.com`;
  auth.register({ email, name: 'Audit Trader', password: 'StrongPassword123!' });
  const resetRes = auth.forgotPassword(email);

  assert.equal(resetRes.accepted, true);
  assert.equal('devResetToken' in resetRes, false, 'devResetToken must never be returned');
});

test('AUD-04: CandleBuilder preserves active forming bar across provider failover', () => {
  const closed = [];
  const builder = new CandleBuilder((bar) => closed.push(bar));
  const baseTs = Math.floor(Date.now() / 60000) * 60000;

  // Primary feed opens the 1m candle at 100, spikes high to 105
  builder.processTick({ symbol: 'XAUUSD', feed: 'swissquote-bbo', price: 100, timestamp: baseTs + 1000 });
  builder.processTick({ symbol: 'XAUUSD', feed: 'swissquote-bbo', price: 105, timestamp: baseTs + 10000 });

  // Failover feed takes over mid-minute at 102 — must extend existing bar, not reset open/high
  builder.processTick({ symbol: 'XAUUSD', feed: 'yahoo-finance', price: 102, timestamp: baseTs + 25000 });

  const forming = builder.getFormingCandle('yahoo-finance', 'XAUUSD', '1m');
  assert.ok(forming, 'forming candle should exist under canonical symbol:timeframe key');
  assert.equal(forming.open, 100, 'original open must be preserved across failover');
  assert.equal(forming.high, 105, 'original high must be preserved across failover');
  assert.equal(forming.close, 102, 'latest close must reflect failover tick');
  assert.equal(closed.length, 0, 'bar must not prematurely close on feed switch');
});

test('MASTER-AUDIT: SSRF IPv6 & RFC6890 CIDR blocks, Normalizer metadata preservation & Heartbeat health', () => {
  assert.equal(isPrivateOrReservedIp('198.18.0.1'), true);
  assert.equal(isPrivateOrReservedIp('203.0.113.5'), true);
  assert.equal(isPrivateOrReservedIp('fe81::1'), true);
  assert.equal(isPrivateOrReservedIp('::127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('64:ff9b::1'), true);
  assert.equal(isPrivateOrReservedIp('2002::1'), true);
  assert.equal(isPrivateOrReservedIp('1.1.1.1'), false);

  const norm = normalizeTick({
    symbol: 'BTCUSDT',
    price: 90000,
    latencyEligible: false,
    marketState: 'CLOSED',
    timestamp: Date.now() - 5000
  }, 'binance-spot');
  assert.equal(norm.latencyEligible, false);
  assert.equal(norm.marketState, 'CLOSED');

  const tracker = new DataHealthTracker();
  tracker.recordTick('XAUUSD', Date.now() - 1000, Date.now() - 9000, { transport: 'STREAM', dataMode: 'LIVE' });
  assert.equal(tracker.getFeedFreshness('XAUUSD').fresh, false);
  tracker.recordHeartbeat('XAUUSD', Date.now());
  assert.equal(tracker.getFeedFreshness('XAUUSD').fresh, true);
});

test('MASTER-AUDIT: Metrics null rMultiple, EMARelationship & Sideways-before-Duplicate replay attribution', () => {
  const m = calculateMetrics([
    { pnl: 100, rMultiple: 2.0 },
    { pnl: 50, rMultiple: null }
  ], 10000);
  assert.equal(m.averageR, 2.0, 'null rMultiple must not coerce to 0 and halve averageR');

  const bars = [];
  const base = Date.UTC(2026, 5, 1, 8, 0);
  for (let i = 0; i < 240; i++) {
    const px = 2700 + (i < 120 ? Math.sin(i * 0.4) * 2 : (i - 120) * 1.2);
    bars.push({
      symbol: 'XAUUSD',
      timeframe: '5m',
      timestamp: base + i * 300000,
      closeTime: base + (i + 1) * 300000,
      open: px - 0.5,
      high: px + 1.0,
      low: px - 1.0,
      close: px,
      volume: 100,
      state: 'CLOSED'
    });
  }

  const rel = new EMARelationshipAnalyzer().evaluate({
    ema10Series: Array.from({ length: 240 }, (_, i) => (i < 220 ? 2700 : 2725)),
    ema200Series: Array.from({ length: 240 }, () => 2710),
    candles: bars
  });
  assert.equal(rel.available, true);
  assert.equal(rel.alignment, 'BULLISH_STACK');

  const hve = new HistoricalValidationEngine();
  const report = hve.run({ symbol: 'XAUUSD', timeframe: '5m', bars });
  assert.ok(report.filtering.suppressedSidewaysCount >= 0);
  assert.ok(report.filtering.alertsBeforeFiltering >= report.filtering.alertsAfterFiltering);
});

test('MASTER-AUDIT: WebSocketGateway delivers analysis snapshots and strips private ema_observer.alert when unauth', async () => {
  const prevToken = process.env.API_AUTH_TOKEN;
  const prevWsAuth = process.env.REQUIRE_WS_AUTH;
  process.env.API_AUTH_TOKEN = 'test-ws-isolation-token';
  delete process.env.REQUIRE_WS_AUTH;

  const srv = http.createServer();
  const gw = new WebSocketGateway(srv);
  await new Promise((r) => srv.listen(0, r));
  const port = srv.address().port;

  try {
    const received = [];
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      ws.on('open', () => {
        gw.broadcast({ type: 'ema_observer.alert', channel: 'alerts', symbol: 'XAUUSD', data: { secret: true } });
        gw.broadcast({ type: 'ema_observer.snapshot', channel: 'analysis', symbol: 'XAUUSD', timeframe: '5m', data: { livePrice: 2750 } });
        setTimeout(() => {
          ws.close();
          resolve();
        }, 120);
      });
      ws.on('message', (buf) => {
        try { received.push(JSON.parse(buf.toString())); } catch {}
      });
      ws.on('error', reject);
    });

    assert.equal(received.some(f => f.type === 'ema_observer.snapshot'), true, 'analysis channel snapshot must be forwarded');
    assert.equal(received.some(f => f.type === 'ema_observer.alert'), false, 'private ema_observer.alert must be stripped on unauth WS');
  } finally {
    gw.close();
    await new Promise((r) => srv.close(r));
    if (prevToken !== undefined) process.env.API_AUTH_TOKEN = prevToken;
    else delete process.env.API_AUTH_TOKEN;
    if (prevWsAuth !== undefined) process.env.REQUIRE_WS_AUTH = prevWsAuth;
  }
});