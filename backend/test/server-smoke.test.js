import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from 'ws';
import express from 'express';
import cors from 'cors';
import { apiRouter } from '../src/routes/api.js';
import { WebSocketGateway } from '../src/websocket/gateway.js';
import { IngestionPipeline } from '../src/ingest/pipeline.js';
import { providerRegistry } from '../src/providers/ProviderRegistry.js';
import { db } from '../src/database/db.js';

test('Backend server, REST API, and WebSocket gateway smoke test', async () => {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.use('/api', apiRouter);

  const server = http.createServer(app);
  const wsGateway = new WebSocketGateway(server);
  const pipeline = new IngestionPipeline((evt) => wsGateway.broadcast(evt));

  // Seed a sample tick & candle
  pipeline.processRawTick({ symbol: 'BTCUSDT', price: 65000, timestamp: Date.now() }, 'binance-spot');
  pipeline.processRawCandle({
    symbol: 'BTCUSDT',
    timestamp: Date.now() - 60000,
    open: 64900,
    high: 65100,
    low: 64850,
    close: 65000,
    volume: 120,
    state: 'CLOSED'
  }, 'binance-spot');

  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  // 1. Test GET /api/status
  const statusRes = await fetch(`http://localhost:${port}/api/status`);
  assert.equal(statusRes.status, 200);
  const statusData = await statusRes.json();
  assert.equal(statusData.status, 'online');
  assert.ok(statusData.latency);

  // 2. Test GET /api/watchlist
  const watchRes = await fetch(`http://localhost:${port}/api/watchlist`);
  assert.equal(watchRes.status, 200);
  const watchData = await watchRes.json();
  assert.ok(Array.isArray(watchData.data));
  assert.ok(watchData.data.some(w => w.symbol === 'BTCUSDT'));

  // 3. Test GET /api/candles/BTCUSDT
  const candleRes = await fetch(`http://localhost:${port}/api/candles/BTCUSDT`);
  assert.equal(candleRes.status, 200);
  const candleData = await candleRes.json();
  assert.ok(Array.isArray(candleData.data));
  assert.ok(candleData.data.length > 0);

  // 4. Test WebSocket connection
  const wsReceived = await new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${port}/ws`);
    ws.on('open', () => {});
    ws.on('message', (msg) => {
      const parsed = JSON.parse(msg.toString());
      ws.close();
      resolve(parsed);
    });
    ws.on('error', reject);
    setTimeout(() => reject(new Error('WS timeout')), 3000);
  });

  assert.equal(wsReceived.type, 'connected');

  // Teardown
  wsGateway.close();
  await new Promise((resolve) => server.close(resolve));
});
