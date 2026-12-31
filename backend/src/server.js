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
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { apiRouter } from './routes/api.js';
import { WebSocketGateway } from './websocket/gateway.js';
import { IngestionPipeline } from './ingest/pipeline.js';
import { providerRegistry } from './providers/ProviderRegistry.js';
import { getSymbolSpec } from '@trading-platform/shared';
import { db } from './database/db.js';
import {
  runtimeState,
  liveAnalyst,
  paperBroker,
  autoTrader,
  executionController,
  vaultService,
  alertService,
  macroService,
  calendarService,
  emaObserver,
  kronosService,
  footprintService,
  setBroadcastHandler
} from './services/platformContainer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDistDir = path.resolve(__dirname, '..', '..', 'frontend', 'dist');
const snapshotPath = process.env.SNAPSHOT_PATH || path.resolve(__dirname, '..', '..', 'database', 'runtime-snapshot.json');

// Enforce strict ZERO_MOCK_MODE precedence over synthetic fallback
if (process.env.ZERO_MOCK_MODE === 'true' && process.env.ENABLE_SYNTHETIC_FALLBACK === 'true') {
  console.warn('[Config] ZERO_MOCK_MODE=true overrides ENABLE_SYNTHETIC_FALLBACK -> false');
  process.env.ENABLE_SYNTHETIC_FALLBACK = 'false';
}

// Fail-closed strict auth check in production when API_AUTH_TOKEN is missing
if (process.env.NODE_ENV === 'production' && !process.env.API_AUTH_TOKEN && process.env.ALLOW_UNAUTHENTICATED_PRODUCTION !== 'true') {
  console.error('[Security] Fatal: NODE_ENV=production requires API_AUTH_TOKEN to be set.');
  process.exit(1);
}

// Enable durable disk state restoration & autosave (PostgreSQL initialized before listening in startServer)
db.enablePersistence(snapshotPath);
paperBroker.restoreFromDb();
alertService.restoreFromDb();
autoTrader.restoreFromDb();
executionController.restoreFromDb();
vaultService.restoreFromDb();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', (process.env.TRUST_PROXY === 'true' || process.env.RENDER === 'true') ? 1 : false);
const PORT = Number(process.env.PORT || 5000);
const HOST = process.env.HOST || '0.0.0.0';

// HTTP Security & CSP Headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (process.env.NODE_ENV === 'production' || req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  const extraConnect = process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(',').map(s => s.trim()).filter(Boolean).join(' ')
    : '';
  const prodDirective = process.env.NODE_ENV === 'production' ? '; upgrade-insecure-requests' : '';
  res.setHeader(
    'Content-Security-Policy',
    `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws: wss:${extraConnect ? ` ${extraConnect}` : ''}; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'${prodDirective}`
  );
  next();
});

const allowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map(s => s.trim()).filter(Boolean)
  : null;

app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true); // Same-origin / server-to-server / CLI
    if (allowedOrigins) {
      if (allowedOrigins.includes(origin)) return cb(null, true);
      const err = new Error('Origin not allowed by CORS');
      err.status = 403;
      return cb(err);
    }
    if (process.env.NODE_ENV !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
      return cb(null, true);
    }
    if (process.env.RENDER_EXTERNAL_URL && origin === process.env.RENDER_EXTERNAL_URL) {
      return cb(null, true);
    }
    const err = new Error('Origin not allowed by CORS');
    err.status = 403;
    return cb(err);
  },
  credentials: true
}));
app.use(express.json({ limit: '128kb' }));

// Lightweight native Gzip compression for JSON & text assets >= 1KB (zero external dependencies)
const COMPRESSIBLE_CT = /^(application\/json|application\/javascript|text\/)/i;
app.use((req, res, next) => {
  const acceptEnc = String(req.headers['accept-encoding'] || '');
  if (!acceptEnc.includes('gzip') || req.method === 'HEAD') return next();

  const origJson = res.json.bind(res);
  res.json = (body) => {
    let jsonStr;
    try {
      jsonStr = JSON.stringify(body);
    } catch {
      return origJson(body);
    }
    const raw = Buffer.from(jsonStr || 'null', 'utf8');
    if (raw.length < 1024 || res.headersSent) {
      if (!res.headersSent) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Length', raw.length);
      }
      return res.end(raw);
    }
    zlib.gzip(raw, (err, gz) => {
      if (err || res.headersSent) {
        if (!res.headersSent) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Content-Length', raw.length);
          res.end(raw);
        }
        return;
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', gz.length);
      res.end(gz);
    });
    return res;
  };

  const origSend = res.send.bind(res);
  res.send = (chunk) => {
    const ct = String(res.getHeader('Content-Type') || '');
    if (
      res.headersSent
      || res.getHeader('Content-Encoding')
      || (!Buffer.isBuffer(chunk) && typeof chunk !== 'string')
      || (ct && !COMPRESSIBLE_CT.test(ct))
    ) {
      return origSend(chunk);
    }
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
    if (buf.length < 1024) return origSend(chunk);
    zlib.gzip(buf, (err, gz) => {
      if (err || res.headersSent) return origSend(chunk);
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.removeHeader('Content-Length');
      res.end(gz);
    });
    return res;
  };
  next();
});

// Lightweight Sliding-Window Rate Limiter on mutating/expensive routes (120/min) + global per-IP envelope (2400/min reads, 450/min writes/compute)
const rateBuckets = new Map();
app.use('/api', (req, res, next) => {
  if (req.path === '/healthz' || req.path === '/readyz') return next();
  const now = Date.now();
  const winMs = 60000;
  const ip = req.ip || 'local';
  const expensive = req.method !== 'GET' || req.path.startsWith('/research/') || req.path.startsWith('/ai/') || req.path.startsWith('/auth/');

  // Tighter per-IP envelope on mutating & compute endpoints (450/min); higher allowance on read-only cached feeds (2400/min)
  const ipGlobalKey = `${ip}:${expensive ? '__WRITE_GLOBAL__' : '__READ_GLOBAL__'}`;
  let globalBucket = rateBuckets.get(ipGlobalKey);
  if (!globalBucket || now - globalBucket.start > winMs) {
    globalBucket = { start: now, count: 0 };
    rateBuckets.set(ipGlobalKey, globalBucket);
  }
  globalBucket.count += 1;
  const globalLimit = expensive ? 450 : 2400;
  if (globalBucket.count > globalLimit) {
    res.setHeader('Retry-After', String(Math.max(1, Math.ceil((globalBucket.start + winMs - now) / 1000))));
    return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Global rate limit exceeded; retry shortly.' } });
  }

  const limit = expensive ? 120 : 2000;
  const segs = req.path.split('/').filter(Boolean);
  const scope = expensive ? (segs.slice(0, Math.min(2, segs.length)).join('/') || 'root') : 'GET_ALL';
  const key = `${ip}:${scope}`;
  let bucket = rateBuckets.get(key);
  if (!bucket || now - bucket.start > winMs) {
    bucket = { start: now, count: 0 };
    rateBuckets.set(key, bucket);
    if (rateBuckets.size > 2000) {
      for (const [oldKey, oldVal] of rateBuckets.entries()) {
        if (now - oldVal.start > winMs) rateBuckets.delete(oldKey);
        if (rateBuckets.size <= 1600) break;
      }
      if (rateBuckets.size > 2000) {
        let evict = 200;
        for (const oldKey of rateBuckets.keys()) {
          rateBuckets.delete(oldKey);
          if (--evict <= 0) break;
        }
      }
    }
  }
  bucket.count += 1;
  if (bucket.count > limit) {
    res.setHeader('Retry-After', String(Math.max(1, Math.ceil((bucket.start + winMs - now) / 1000))));
    return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Rate limit exceeded; retry shortly.' } });
  }
  next();
});

// Attach API Routes
app.use('/api', apiRouter);

// Serve built responsive PWA frontend directly on port 5000
if (fs.existsSync(frontendDistDir)) {
  app.use(express.static(frontendDistDir, {
    setHeaders: (res, filePath) => {
      if (filePath.includes(`${path.sep}assets${path.sep}`)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) {
        res.setHeader('Cache-Control', 'no-store');
      }
    }
  }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
    const accept = req.headers.accept || '';
    if (!accept.includes('text/html') && accept.includes('application/json') && req.path === '/') {
      return res.json({ name: 'Sid Algo Terminal & Gateway', version: '2.2.0', status: runtimeState.isReady ? 'online' : 'warming', timestamp: Date.now() });
    }
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(frontendDistDir, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res.json({
      name: 'Sid Algo Terminal & Gateway',
      version: '2.2.0',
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
      emaObserver.onTick(tick);
      footprintService.onTick(tick);
    },
    onCandle: (candle) => {
      liveAnalyst.onMarketEvent({ ...candle, type: 'candle' });
      emaObserver.onCandleEvent(candle);
    }
  }
);

console.log('[Ingestion] Attaching live market data providers...');
const watchlist = db.getWatchlist();
const cryptoSymbols = watchlist.filter(s => s.endsWith('USDT') || s.endsWith('USDC'));
const yahooSymbols = watchlist.filter(s => !s.endsWith('USDT') && !s.endsWith('USDC'));

const bybit = providerRegistry.get('bybit-spot');
const binance = providerRegistry.get('binance-spot');
const coinbase = providerRegistry.get('coinbase-spot');
const swissquote = providerRegistry.get('swissquote-bbo');
const yahoo = providerRegistry.get('yahoo-finance');
let bybitStallTimer = null;

// Arbitrates primary live feed per symbol so overlapping backup feeds never interleave ticks/volume,
// while automatically failing over in <4s if the primary exchange WS blocks or stalls (e.g. Render US).
const FEED_PRIORITY = {
  'bybit-spot': 1,
  'swissquote-bbo': 1,
  'binance-spot': 2,
  'oanda-v20': 2,
  'coinbase-spot': 3,
  'yahoo-finance': 5
};
const activeFeedBySymbol = new Map();

function routeMarketEvent(event, feedId) {
  const sym = event?.symbol;
  if (!sym) return;
  const now = Date.now();
  const prio = FEED_PRIORITY[feedId] ?? 4;
  const active = activeFeedBySymbol.get(sym);

  if (!active || active.feed === feedId || prio <= active.prio || (now - active.lastSeenAt > 4000)) {
    if (!activeFeedBySymbol.has(sym) && activeFeedBySymbol.size >= 500) {
      activeFeedBySymbol.delete(activeFeedBySymbol.keys().next().value);
    }
    activeFeedBySymbol.set(sym, { feed: feedId, prio, lastSeenAt: now });
    pipeline.processRawEvent(event, feedId);
  }
}

if (bybit && cryptoSymbols.length > 0) {
  let cryptoPromotedToYahoo = false;
  let lastCryptoWsAt = Date.now();
  bybit.subscribe({
    symbols: cryptoSymbols,
    onData: (event) => {
      lastCryptoWsAt = Date.now();
      routeMarketEvent(event, 'bybit-spot');
    },
    onError: (err) => {
      console.warn('[Ingestion] Bybit notice:', err.message);
    }
  });

  if (binance && process.env.BINANCE_ENABLED !== 'false') {
    binance.subscribe({
      symbols: cryptoSymbols,
      onData: (event) => {
        lastCryptoWsAt = Date.now();
        routeMarketEvent(event, 'binance-spot');
      },
      onError: () => {}
    });
  }

  if (coinbase) {
    coinbase.subscribe({
      symbols: cryptoSymbols,
      onData: (event) => {
        lastCryptoWsAt = Date.now();
        routeMarketEvent(event, 'coinbase-spot');
      },
      onError: () => {}
    });
  }

  bybitStallTimer = setInterval(() => {
    if (!cryptoPromotedToYahoo && yahoo && Date.now() - lastCryptoWsAt > 15000) {
      cryptoPromotedToYahoo = true;
      console.warn('[Ingestion] All crypto WS feeds stalled 15s; activating Yahoo crypto fallback for', cryptoSymbols.join(', '));
      yahoo.subscribeSymbols(cryptoSymbols);
    }
  }, 5000);
  bybitStallTimer.unref?.();
}

// Keep core FX reference rates warm for accurate USD account currency conversion without polluting UI watchlist
const fxReferenceSymbols = ['USDCAD', 'EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD', 'USDINR'].filter(s => !yahooSymbols.includes(s));
const allNonCryptoSymbols = [...new Set([...yahooSymbols, ...fxReferenceSymbols])];

const swissquoteSymbols = swissquote
  ? allNonCryptoSymbols.filter(s => swissquote.supportsSymbol(s))
  : [];
const swissquoteSet = new Set(swissquoteSymbols);
let lastSwissquoteOkAt = Date.now();
let swissquotePromotedToYahoo = false;

if (swissquote && swissquoteSymbols.length > 0) {
  swissquote.subscribe({
    symbols: swissquoteSymbols,
    pollIntervalMs: 250,
    onData: (event) => {
      lastSwissquoteOkAt = Date.now();
      routeMarketEvent(event, 'swissquote-bbo');
    },
    onHeartbeat: (sym) => {
      lastSwissquoteOkAt = Date.now();
      dataHealthTracker.recordHeartbeat(sym);
    },
    onError: () => {}
  });
}

const yahooOnlySymbols = allNonCryptoSymbols.filter(s => !swissquoteSet.has(s));
if (yahoo && allNonCryptoSymbols.length > 0) {
  yahoo.subscribe({
    symbols: yahooOnlySymbols,
    pollIntervalMs: 2500,
    onData: (event) => routeMarketEvent(event, 'yahoo-finance')
  });
  if (swissquoteSymbols.length > 0) {
    const sqStallTimer = setInterval(() => {
      if (!swissquotePromotedToYahoo && Date.now() - lastSwissquoteOkAt > 12000) {
        swissquotePromotedToYahoo = true;
        console.warn('[Ingestion] Swissquote stalled 12s; enabling Yahoo fallback for', swissquoteSymbols.join(', '));
        yahoo.subscribeSymbols(swissquoteSymbols);
      }
    }, 5000);
    sqStallTimer.unref?.();
  }
}

const CORE_PRIORITY_SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'XAUUSD', 'XAGUSD', 'EURUSD', 'USDJPY'];

async function prefillSymbol(sym) {
  try {
    const [bars5m, bars1h] = await Promise.all([
      providerRegistry.fetchHistoricalWithFailover({ symbol: sym, timeframe: '5m', limit: 240 }),
      providerRegistry.fetchHistoricalWithFailover({ symbol: sym, timeframe: '1H', limit: 80 })
    ]);
    if (bars5m.length > 0 && bars5m[bars5m.length - 1].feed === 'swissquote-spot-aligned') {
      db.replaceCandles(sym, '5m', bars5m);
    } else {
      for (const bar of bars5m) db.saveCandle(bar);
    }
    if (bars1h.length > 0 && bars1h[bars1h.length - 1].feed === 'swissquote-spot-aligned') {
      db.replaceCandles(sym, '1H', bars1h);
    } else {
      for (const bar of bars1h) db.saveCandle(bar);
    }

    const now = Date.now();
    const last5m = bars5m[bars5m.length - 1];
    const last1h = bars1h[bars1h.length - 1];
    if (last5m && last5m.closeTime > now) pipeline.candleBuilder.seedFormingBar(last5m);
    if (last1h && last1h.closeTime > now) pipeline.candleBuilder.seedFormingBar(last1h);

    if (swissquote && swissquote.supportsSymbol(sym)) {
      const sqQuote = await swissquote.fetchLatestQuote(sym).catch(() => null);
      if (sqQuote) routeMarketEvent(sqQuote, 'swissquote-bbo');
    }

    if (bars5m.length > 0 && !db.getLatestTick(sym)) {
      const last = bars5m[bars5m.length - 1];
      db.saveTick({
        symbol: sym,
        price: last.close,
        timestamp: last.timestamp,
        feed: last.feed,
        isSynthetic: Boolean(last.isSynthetic),
        dataMode: last.isSynthetic ? 'SYNTHETIC' : (last.exchangeDelayMinutes > 0 ? 'DELAYED' : 'CACHED')
      });
    }
    await liveAnalyst.analyzeSymbol(sym, '5m', { readOnly: false, commit: true, recordAll: false, skipFetch: true, skipHtfFetch: true });
  } catch (err) {
    console.warn(`[Ingestion] Pre-fill notice for ${sym}:`, err.message);
  }
}

async function prefillInitialData() {
  console.log(`[Ingestion] Staggered priority pre-fill, live macro/calendar sync & multi-TF scan across ${watchlist.length} symbols...`);

  // Run Macro + Calendar sync concurrently alongside priority candles (non-blocking for core readiness)
  const macroCalPromise = Promise.all([
    macroService.refreshLiveData(providerRegistry.yahoo),
    calendarService.refreshLiveEvents()
  ]).catch((err) => {
    console.warn('[Macro/Calendar] Initial external sync partial:', err.message);
    return [
      { lastLiveRefresh: Date.now(), sources: { DFII10: 'BOOTSTRAP' }, cotLive: false },
      { source: 'BOOTSTRAP', count: 0 }
    ];
  });

  const coreSet = new Set(CORE_PRIORITY_SYMBOLS);
  const coreSymbols = CORE_PRIORITY_SYMBOLS.filter(s => watchlist.includes(s));
  const secondarySymbols = watchlist.filter(s => !coreSet.has(s));

  const runInBoundedPools = async (syms, poolSize = 3) => {
    for (let i = 0; i < syms.length; i += poolSize) {
      await Promise.all(syms.slice(i, i + poolSize).map(prefillSymbol));
    }
  };

  // Warm core pairs first in small pools of 3 to avoid upstream 429 throttling
  await runInBoundedPools(coreSymbols, 3);
  runtimeState.lastPrefillAt = Date.now();
  runtimeState.isReady = true;

  // Warm remaining symbols in bounded batches after /api/readyz is live
  await runInBoundedPools(secondarySymbols, 3);
  runtimeState.lastPrefillAt = Date.now();

  const [macroRes, calRes] = await macroCalPromise;
  runtimeState.lastMacroSyncAt = macroRes?.lastLiveRefresh || Date.now();
  runtimeState.lastCalendarSyncAt = Date.now();

  console.log(`[Macro/Calendar] Synced FRED=${macroRes?.sources?.DFII10 || 'BOOTSTRAP'}, CFTC=${macroRes?.cotLive}, Calendar=${calRes?.source} (${calRes?.count} events)`);
  emaObserver.warmupSubscribed().then((w) => {
    console.log(`[EmaObserver] SHUBHAM GADEKAR 10 EMA + 200 EMA MAGNETIC LINE warmed (${w.warmed} TF histories synced).`);
  }).catch(() => {});
  console.log('[Ingestion] Staggered priority pre-fill, live macro sync & initial algo analysis complete.');
}

// Refresh calendar & macro periodically (every 30 mins)
const macroRefreshTimer = setInterval(() => {
  macroService.refreshLiveData(providerRegistry.yahoo).catch(() => {});
  calendarService.refreshLiveEvents().catch(() => {});
}, 30 * 60000);
macroRefreshTimer.unref?.();

// 5-second background position/margin reconciliation & flat_by cutoff watchdog
const reconcileTimer = setInterval(() => {
  try {
    paperBroker.reconcilePositions({ quietOnClean: true });

    const riskCfg = riskFirewall.getConfig();
    if (riskCfg?.enforce_equity_window && riskCfg?.flat_by) {
      const nyNow = new Date().toLocaleTimeString('en-GB', {
        timeZone: 'America/New_York',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      });
      const nyDay = new Date().toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short' });
      const isWeekday = !['Sat', 'Sun'].includes(nyDay);
      if (isWeekday && nyNow >= riskCfg.flat_by && nyNow <= '20:00') {
        const acct = paperBroker.getAccountSnapshot();
        for (const pos of (acct.positions || [])) {
          const spec = getSymbolSpec(pos.symbol);
          if ((spec.assetClass === 'EQUITY' || spec.assetClass === 'ETF') && (!spec.exchange || spec.exchange === 'NASDAQ' || spec.exchange === 'NYSE')) {
            paperBroker.closePosition(pos.id, null, 'SESSION_FLAT_CUTOFF');
          }
        }
      }
    }
  } catch {
    // Non-fatal
  }
}, 5000);
reconcileTimer.unref?.();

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

async function startServer() {
  try {
    const pgConnected = await db.initPostgres();
    if (pgConnected) {
      paperBroker.restoreFromDb();
      alertService.restoreFromDb();
      autoTrader.restoreFromDb();
      executionController.restoreFromDb();
      vaultService.restoreFromDb();
      emaObserver.restoreFromDb();
    }
  } catch (err) {
    console.warn('[DB] PostgreSQL startup restore notice:', err.message);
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
}

startServer();

let shuttingDown = false;
async function handleShutdown(signal = 'SIGTERM') {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[Server] ${signal} received: flushing snapshot & shutting down gracefully...`);
  clearInterval(macroRefreshTimer);
  clearInterval(reconcileTimer);
  if (bybitStallTimer) clearInterval(bybitStallTimer);
  pipeline.close();
  wsGateway.close();
  kronosService.stopWorker();

  const forceTimer = setTimeout(() => {
    console.warn('[Server] Forced exit after 5s shutdown grace timeout.');
    process.exit(1);
  }, 5000);
  forceTimer.unref?.();

  try {
    await db.flushSnapshotAsync();
    await db.closePostgres();
  } catch (err) {
    console.warn('[Server] Shutdown persistence notice:', err.message);
  }

  server.close(() => {
    clearTimeout(forceTimer);
    console.log('[Server] Closed all listeners cleanly. Exit.');
    process.exit(0);
  });
}

process.on('SIGINT', () => handleShutdown('SIGINT'));
process.on('SIGTERM', () => handleShutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  console.error('[Process] Unhandled promise rejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[Process] Uncaught exception:', err);
  handleShutdown('uncaughtException');
});