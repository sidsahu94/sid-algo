import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { startIsolatedTestServer } from '../../test-config/test-server-harness.js';

test('Integration WebSocket: Subscribes per symbol filter, pongs pings, and replays sinceSeq frames', async () => {
  const srv = await startIsolatedTestServer();
  let ws1;
  let ws2;
  try {
    ws1 = new WebSocket(srv.wsUrl);
    await new Promise((res, rej) => {
      ws1.once('open', res);
      ws1.once('error', rej);
    });

    const received1 = [];
    ws1.on('message', (raw) => received1.push(JSON.parse(raw.toString())));

    ws1.send(JSON.stringify({ action: 'subscribe', symbols: ['XAUUSD'] }));
    ws1.send(JSON.stringify({ action: 'ping' }));
    await new Promise((r) => setTimeout(r, 80));

    assert.ok(received1.some(m => m.type === 'pong'), 'WebSocket ping must respond with pong');

    // Broadcast BTCUSDT (filtered out for ws1) and XAUUSD (delivered to ws1)
    srv.wsGateway.broadcast({ type: 'tick', channel: 'ticks', symbol: 'BTCUSDT', data: { price: 64200 } });
    srv.wsGateway.broadcast({ type: 'tick', channel: 'ticks', symbol: 'XAUUSD', data: { price: 2741.5 } });
    await new Promise((r) => setTimeout(r, 80));

    assert.equal(received1.some(m => m.symbol === 'BTCUSDT'), false);
    const xauFrame = received1.find(m => m.symbol === 'XAUUSD');
    assert.ok(xauFrame && xauFrame.seq > 0);

    // Second client connects with sinceSeq=0 and receives ring-buffer replay
    ws2 = new WebSocket(`${srv.wsUrl}?sinceSeq=0`);
    const replayed = [];
    ws2.on('message', (raw) => replayed.push(JSON.parse(raw.toString())));
    await new Promise((res, rej) => {
      ws2.once('open', res);
      ws2.once('error', rej);
    });
    await new Promise((r) => setTimeout(r, 100));
    assert.ok(replayed.some(m => m.symbol === 'XAUUSD'), 'sinceSeq=0 should replay recent buffered event');
  } finally {
    if (ws1) ws1.close();
    if (ws2) ws2.close();
    await srv.close();
  }
});
