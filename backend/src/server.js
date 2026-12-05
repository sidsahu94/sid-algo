/**
 * Master Backend Server
 * Boots Express (CORS allowlist, 128kb JSON limit, global JSON error handler),
 * WebSocket Gateway, Ingestion Pipeline (1m -> 5m/15m/1H/4H/1D rollup),
 * AutoTrader Service, Real Macro/FRED/CFTC/Calendar Sync, Disk Persistence, and Static PWA Serving.
 */

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { apiRouter } from './routes/api.js';
import { WebSocketGateway } from './websocket/gateway.js';
import { IngestionPipeline } from './ingest/pipeline.js';
import { providerRegistry } from './providers/ProviderRegistry.js';
import { db } from './database/db.js';
import {
  runtimeState,
  liveAnalyst,
  paperBroker,
  autoTrader,
  executionController,
  alertService,
  macroService,
  calendarService,
  setBroadcastHandler
} from './services/platformContainer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDistDir = path.resolve(__dirname, '..', '..', 'frontend', 'dist');
const snapshotPath = process.env.SNAPSHOT_PATH || path.resolve(__dirname, '..', '..', 'database', 'runtime-snapshot.json');

// Enable durable disk state restoration & autosave + optional PostgreSQL pool
db.enablePersistence(snapshotPath);
alertService.restoreFromDb();
autoTrader.restoreFromDb();
executionController.restoreFromDb();
db.initPostgres().then((connected) => {
  if (connected) {
    alertService.restoreFromDb();
    autoTrader.restoreFromDb();
    executionController.restoreFromDb();
  }
}).catch(() => {});

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT || 5000);
const HOST = process.env.HOST || '0.0.0.0';

// HTTP Security Headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

const allowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map(s => s.trim()).filter(Boolean)
  : null;

app.use(cors(allowedOrigins ? { origin: allowedOrigins, credentials: true } : {}));
app.use(express.json({ limit: '128kb' }));

// Lightweight Sliding-Window Rate Limiter on expensive/mutating routes
const rateBuckets = new Map();
app.use('/api', (req, res, next) => {
  const expensive = req.method !== 'GET' || req.path.startsWith('/research/') || req.path.startsWith('/ai/');
  if (!expensive) return next();
  const key = `${req.ip || 'local'}:${req.path.split('/').slice(0, 3).join('/')}`;
  const now = Date.now();
  const winMs = 60000;
  let bucket = rateBuckets.get(key);
  if (!bucket || now - bucket.start > winMs) {
    bucket = { start: now, count: 0 };
    rateBuckets.set(key, bucket);
    if (rateBuckets.size > 1000) rateBuckets.clear();
  }
  bucket.count += 1;
  if (bucket.count > 120) {
    return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Rate limit exceeded; retry shortly.' } });
  }
  next();
});

// Attach API Routes
app.use('/api', apiRouter);

// Serve built responsive PWA frontend directly on port 5000
if (fs.existsSync(frontendDistDir)) {
  app.use(express.static(frontendDistDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
    const accept = req.headers.accept || '';
    if (!accept.includes('text/html') && accept.includes('application/json') && req.path === '/') {
      return res.json({ name: 'Sid Algo Terminal & Gateway', version: '2.2.0', status: runtimeState.isReady ? 'online' : 'warming', timestamp: Date.now() });
    }
    res.sendFile(path.join(frontendDistDir, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res.json({
      name: 'Trading Platform Engine & Gateway',
      version: '2.1.0',
      status: runtimeState.isReady ? 'online' : 'warming',
      timestamp: Date.now()
    });
  });
}

// Global JSON Error Middleware (eliminates default HTML stack responses)
app.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Malformed JSON request body' } });
  }
  console.error('[Server] Unhandled route error:', err?.message || err);
  res.status(err?.status || 500).json({
    error: {
      code: err?.code || 'INTERNAL_SERVER_ERROR',
      message: process.env.NODE_ENV === 'production' ? 'Internal server error' : (err?.message || 'Unexpected error')
    }
  });
});

const server = http.createServer(app);
const wsGateway = new WebSocketGateway(server);
setBroadcastHandler((event) => wsGateway.broadcast(event));

// Initialize Multi-Timeframe Ingestion Pipeline
const pipeline = new IngestionPipeline(
  (event) => wsGateway.broadcast(event),
  {
    onTick: (tick) => {
      paperBroker.onTick(tick);
      autoTrader.onTick(tick);
    },
    onCandle: (candle) => {
      liveAnalyst.onMarketEvent({ ...candle, type: 'candle' });
    }
  }
);

console.log('[Ingestion] Attaching live market data providers...');
const watchlist = db.getWatchlist();
const cryptoSymbols = watchlist.filter(s => s.endsWith('USDT') || s.endsWith('USDC'));
const yahooSymbols = watchlist.filter(s => !s.endsWith('USDT') && !s.endsWith('USDC'));

const bybit = providerRegistry.get('bybit-spot');
const yahoo = providerRegistry.get('yahoo-finance');

if (bybit && cryptoSymbols.length > 0) {
  let cryptoPromotedToYahoo = false;
  bybit.subscribe({
    symbols: cryptoSymbols,
    onData: (event) => pipeline.processRawEvent(event, 'bybit-spot'),
    onError: (err) => {
      console.warn('[Ingestion] Bybit notice:', err.message);
      if (!cryptoPromotedToYahoo && yahoo) {
        cryptoPromotedToYahoo = true;
        console.warn('[Ingestion] Activating Yahoo live crypto fallback feed for', cryptoSymbols.join(', '));
        yahoo.subscribeSymbols(cryptoSymbols);
      }
    }
  });
}

if (yahoo && yahooSymbols.length > 0) {
  yahoo.subscribe({
    symbols: yahooSymbols,
    pollIntervalMs: 8000,
    onData: (event) => pipeline.processRawEvent(event, 'yahoo-finance')
  });
}

async function prefillInitialData() {
  console.log(`[Ingestion] Parallel pre-fill, live macro/calendar sync & multi-TF scan across ${watchlist.length} symbols...`);

  // Sync calendar & macro first so initial closed-bar analysis incorporates active blackout & regime checks
  const [macroRes, calRes] = await Promise.all([
    macroService.refreshLiveData(providerRegistry.yahoo),
    calendarService.refreshLiveEvents()
  ]);
  runtimeState.lastMacroSyncAt = macroRes.lastLiveRefresh;
  runtimeState.lastCalendarSyncAt = Date.now();

  await Promise.all(watchlist.map(async (sym) => {
    try {
      const [bars5m, bars1h] = await Promise.all([
        providerRegistry.fetchHistoricalWithFailover({ symbol: sym, timeframe: '5m', limit: 180 }),
        providerRegistry.fetchHistoricalWithFailover({ symbol: sym, timeframe: '1H', limit: 80 })
      ]);
      for (const bar of bars5m) db.saveCandle(bar);
      for (const bar of bars1h) db.saveCandle(bar);

      if (bars5m.length > 0) {
        const last = bars5m[bars5m.length - 1];
        db.saveTick({
          symbol: sym,
          price: last.close,
          timestamp: last.timestamp,
          feed: last.feed,
          isSynthetic: Boolean(last.isSynthetic),
          dataMode: last.isSynthetic ? 'SYNTHETIC' : (last.exchangeDelayMinutes > 0 ? 'DELAYED' : 'LIVE')
        });
      }
      await liveAnalyst.analyzeSymbol(sym, '5m', { readOnly: false, commit: true, recordAll: false, skipFetch: true, skipHtfFetch: true });
    } catch (err) {
      console.warn(`[Ingestion] Pre-fill notice for ${sym}:`, err.message);
    }
  }));

  runtimeState.lastPrefillAt = Date.now();
  runtimeState.isReady = true;

  console.log(`[Macro/Calendar] Synced FRED=${macroRes.sources.DFII10}, CFTC=${macroRes.cotLive}, Calendar=${calRes.source} (${calRes.count} events)`);
  console.log('[Ingestion] Parallel pre-fill, live macro sync & initial algo analysis complete.');
}

// Refresh calendar & macro periodically (every 30 mins)
const macroRefreshTimer = setInterval(() => {
  macroService.refreshLiveData(providerRegistry.yahoo).catch(() => {});
  calendarService.refreshLiveEvents().catch(() => {});
}, 30 * 60000);
macroRefreshTimer.unref?.();

function getLanAddresses() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

server.listen(PORT, HOST, async () => {
  const lanIps = getLanAddresses();
  console.log(`====================================================`);
  console.log(`🚀 Sid Algo Terminal LIVE (Desktop / Tablet / Mobile PWA)`);
  console.log(`🏠 Local URL:   http://localhost:${PORT}`);
  for (const ip of lanIps) {
    console.log(`📱 Mobile/LAN:  http://${ip}:${PORT}`);
  }
  console.log(`📡 WebSocket:   ws://localhost:${PORT}/ws`);
  console.log(`🤖 AutoTrader:  ${autoTrader.getConfig().enabled ? 'ACTIVE (Paper Firewall Guarded)' : 'PAUSED'}`);
  console.log(`====================================================`);
  await prefillInitialData();
});

function handleShutdown() {
  console.log('\n[Server] Saving snapshot and shutting down gracefully...');
  clearInterval(macroRefreshTimer);
  pipeline.close();
  db.flushSnapshot();
  wsGateway.close();
  server.close(() => {
    console.log('[Server] Closed all listeners. Exit.');
    process.exit(0);
  });
}

process.on('SIGINT', handleShutdown);
process.on('SIGTERM', handleShutdown);
