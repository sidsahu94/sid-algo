import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { WebSocketGateway } from '../../backend/src/websocket/gateway.js';
import { apiRouter } from '../../backend/src/routes/api.js';
import { db } from '../../backend/src/database/db.js';
import {
  riskFirewall,
  executionController,
  autoTrader,
  alertService,
  setBroadcastHandler
} from '../../backend/src/services/platformContainer.js';
import { FIXTURES_DIR, ROOT_DIR } from './test-constants.js';

export async function startIsolatedTestServer({ authToken = null, serveFrontend = false } = {}) {
  const prevToken = process.env.API_AUTH_TOKEN;
  if (authToken !== null) process.env.API_AUTH_TOKEN = authToken;
  else delete process.env.API_AUTH_TOKEN;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sid-algo-qa-'));
  const snapshotPath = path.join(tmpDir, 'test-snapshot.json');

  // Reset shared isolated state
  db.enablePersistence(snapshotPath);
  db.trades = [];
  db.quarantine = [];
  db.auditLog = [];
  db.signalEvents = [];
  db.signalCheckpoints = {};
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
  riskFirewall.updateConfig({
    kill_switch_active: false,
    blocked: [],
    budget: 25000,
    max_loss_per_trade_usd: 250,
    max_daily_loss_usd: 750,
    min_reward_risk: 1.5,
    enforce_equity_window: false,
    pdt_guard: false
  });
  executionController.setOperatingMode('AUTOMATED', { actor: 'test_harness' });
  executionController.switchEnvironment('PAPER', { actor: 'test_harness' });
  autoTrader.setEnabled(false);

  // Seed deterministic fixture candles & ticks for core symbols
  for (const sym of ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT', 'EURUSD', 'GBPUSD', 'XAUUSD']) {
    const file = path.join(FIXTURES_DIR, 'historical-candles', `${sym}_5m.json`);
    if (fs.existsSync(file)) {
      const bars = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const b of bars) db.saveCandle(b);
      const last = bars[bars.length - 1];
      db.saveTick({
        symbol: sym,
        price: last.close,
        bid: last.close * 0.9999,
        ask: last.close * 1.0001,
        timestamp: Date.now(),
        dataMode: 'LIVE',
        isSynthetic: false
      });
    }
  }

  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  });
  app.use(express.json({ limit: '128kb' }));
  app.use('/api', apiRouter);

  const frontendDist = path.join(ROOT_DIR, 'frontend', 'dist');
  if (serveFrontend && fs.existsSync(frontendDist)) {
    app.use(express.static(frontendDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
      res.sendFile(path.join(frontendDist, 'index.html'));
    });
  }

  app.use((err, req, res, _next) => {
    res.status(err.status || 500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } });
  });

  const server = http.createServer(app);
  const wsGateway = new WebSocketGateway(server);
  setBroadcastHandler((evt) => wsGateway.broadcast(evt));

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

  return {
    baseUrl,
    wsUrl,
    port: addr.port,
    server,
    wsGateway,
    snapshotPath,
    alertService,
    async close() {
      setBroadcastHandler(() => {});
      for (const client of wsGateway.clients) {
        try { client.close(); } catch {}
      }
      await new Promise((resolve) => wsGateway.wss.close(resolve));
      await new Promise((resolve) => server.close(resolve));
      if (prevToken !== undefined) process.env.API_AUTH_TOKEN = prevToken;
      else delete process.env.API_AUTH_TOKEN;
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    }
  };
}
