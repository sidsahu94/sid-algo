import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { BybitProvider } from '../../backend/src/providers/BybitProvider.js';
import { CalendarService } from '../../backend/src/services/CalendarService.js';
import { DataHealthTracker } from '../../backend/src/ingest/DataHealthTracker.js';
import { Sequencer } from '../../backend/src/ingest/Sequencer.js';
import { startIsolatedTestServer } from '../test-config/test-server-harness.js';

test('Reliability: Bybit US HTTP 403 triggers live Coinbase Exchange L2 failover & empty-book guard', async () => {
  const bp = new BybitProvider();
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url) => {
      if (String(url).includes('bybit.com')) return new Response('Forbidden', { status: 403 });
      if (String(url).includes('coinbase.com/products/SOL-USD/book')) {
        return new Response(JSON.stringify({ bids: [['148.5', '10', 1]], asks: [['148.6', '8', 1]] }), { status: 200 });
      }
      if (String(url).includes('coinbase.com/products/SOL-USD/stats')) {
        return new Response(JSON.stringify({ volume: '50000' }), { status: 200 });
      }
      return new Response('', { status: 404 });
    };
    const r = await bp.getDerivativesTelemetry('SOLUSDT');
    assert.equal(r.available, true);
    assert.equal(r.source, 'COINBASE_EXCHANGE_LIVE');
    assert.equal(r.bestBid, 148.5);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('Reliability: Calendar mirror fallback retains CACHED_WEEKLY events under 429 rate-limits', async () => {
  const cal = new CalendarService();
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url) => {
      if (String(url).includes('cdn-nfs.faireconomy.media')) {
        return new Response(JSON.stringify([{ title: 'US ISM PMI', country: 'USD', impact: 'High', date: '2026-12-10T15:00:00Z' }]), { status: 200 });
      }
      return new Response('Too many requests', { status: 429 });
    };
    await cal.refreshLiveEvents();
    assert.equal(cal.source, 'LIVE_CALENDAR');

    globalThis.fetch = async () => new Response('Rate limit', { status: 429 });
    const cached = await cal.refreshLiveEvents();
    assert.equal(cached.source, 'CACHED_WEEKLY');
    assert.equal(cached.count, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('Reliability: DataHealthTracker degrades stale ticks & rejects SYNTHETIC feed health cleanly', () => {
  const dht = new DataHealthTracker();
  const now = Date.now();
  dht.recordTick('BTCUSDT', now - 200, now, { isSynthetic: false, dataMode: 'LIVE' });
  assert.ok(dht.getHealthScore('BTCUSDT') >= 95);

  // Stale tick > 5 minutes old drops health drastically
  dht.recordTick('EURUSD', now - 400000, now, { isSynthetic: false, dataMode: 'LIVE' });
  assert.ok(dht.getHealthScore('EURUSD') <= 60);

  // Synthetic tick forced to health = 0
  dht.recordTick('XRPUSDT', now, now, { isSynthetic: true, dataMode: 'SYNTHETIC' });
  assert.equal(dht.getHealthScore('XRPUSDT'), 0);

  // Duplicate event storm collapsed by Sequencer
  const seq = new Sequencer();
  const frame = { feed: 'ws', symbol: 'BTCUSDT', timestamp: now, price: 64000, size: 1, side: 'buy' };
  let accepted = 0;
  for (let i = 0; i < 50; i++) {
    if (seq.processTick(frame).accepted) accepted++;
  }
  assert.equal(accepted, 1);
});

test('Reliability: WebSocket interruption recovery & clean graceful server shutdown', async () => {
  const srv = await startIsolatedTestServer();
  let ws = new WebSocket(srv.wsUrl);
  await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
  ws.terminate(); // Abrupt drop

  srv.wsGateway.broadcast({ type: 'tick', channel: 'ticks', symbol: 'BTCUSDT', data: { price: 64250 } });
  const reconnectWs = new WebSocket(`${srv.wsUrl}?sinceSeq=0`);
  const recovered = [];
  reconnectWs.on('message', (d) => recovered.push(JSON.parse(d.toString())));
  await new Promise((res, rej) => { reconnectWs.once('open', res); reconnectWs.once('error', rej); });
  await new Promise((r) => setTimeout(r, 80));

  assert.ok(recovered.some(m => m.symbol === 'BTCUSDT'), 'Reconnecting client must recover missed sequence frame');
  reconnectWs.close();
  await assert.doesNotReject(() => srv.close());
});
