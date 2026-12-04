/**
 * Master Backend Server
 * Initializes Express, WebSocket Gateway, Live Bybit + Yahoo Providers,
 * Live Algorithmic Analyst, Paper Position Monitor, and Static Frontend Serving for Multi-Device Access.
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
import { liveAnalyst, paperBroker, setBroadcastHandler } from './services/platformContainer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDistDir = path.resolve(__dirname, '..', '..', 'frontend', 'dist');

const app = express();
const PORT = Number(process.env.PORT || 5000);
const HOST = process.env.HOST || '0.0.0.0';

app.use(cors());
app.use(express.json());

// Attach API Routes
app.use('/api', apiRouter);

// Serve built responsive PWA frontend directly on port 5000 for instant unified desktop/tablet/mobile access
if (fs.existsSync(frontendDistDir)) {
  app.use(express.static(frontendDistDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
    const accept = req.headers.accept || '';
    if (!accept.includes('text/html') && accept.includes('application/json') && req.path === '/') {
      return res.json({ name: 'Apex Algo Terminal & Gateway', version: '2.0.0', status: 'online', timestamp: Date.now() });
    }
    res.sendFile(path.join(frontendDistDir, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res.json({
      name: 'Trading Platform Engine & Gateway',
      version: '2.0.0',
      status: 'online',
      timestamp: Date.now()
    });
  });
}

const server = http.createServer(app);

// Initialize WebSocket Gateway & wire broadcast to shared platform container
const wsGateway = new WebSocketGateway(server);
setBroadcastHandler((event) => wsGateway.broadcast(event));

// Initialize Ingestion Pipeline wired directly into LiveAnalyst + PaperBroker
const pipeline = new IngestionPipeline(
  (event) => wsGateway.broadcast(event),
  {
    onTick: (tick) => {
      paperBroker.onTick(tick);
      liveAnalyst.onMarketEvent({ ...tick, type: 'tick', timeframe: '1m' });
    },
    onCandle: (candle) => {
      liveAnalyst.onMarketEvent({ ...candle, type: 'candle' });
    }
  }
);

// Start Live Market Data Ingestion
console.log('[Ingestion] Attaching live market data providers...');

const watchlist = db.getWatchlist();
const cryptoSymbols = watchlist.filter(s => s.endsWith('USDT') || s.endsWith('USDC'));
const yahooSymbols = watchlist.filter(s => !s.endsWith('USDT') && !s.endsWith('USDC'));

// 1. Live Bybit Crypto Spot WebSocket (ticks + 1m klines)
const bybit = providerRegistry.get('bybit-spot');
if (bybit && cryptoSymbols.length > 0) {
  bybit.subscribe({
    symbols: cryptoSymbols,
    onData: (event) => pipeline.processRawEvent(event, 'bybit-spot'),
    onError: (err) => console.warn('[Ingestion] Bybit notice:', err.message)
  });
}

// 2. Live Yahoo Finance Quotes for US Equities, ETFs, FX & COMEX Gold (GC=F)
const yahoo = providerRegistry.get('yahoo-finance');
if (yahoo && yahooSymbols.length > 0) {
  yahoo.subscribe({
    symbols: yahooSymbols,
    pollIntervalMs: 8000,
    onData: (event) => pipeline.processRawEvent(event, 'yahoo-finance')
  });
}

// Pre-fill initial multi-asset candles & run initial algo analysis in parallel
async function prefillInitialData() {
  console.log(`[Ingestion] Parallel pre-fill & initial algorithmic scan across ${watchlist.length} symbols...`);

  await Promise.all(watchlist.map(async (sym) => {
    try {
      const bars = await providerRegistry.fetchHistoricalWithFailover({
        symbol: sym,
        timeframe: '5m',
        limit: 150
      });
      for (const bar of bars) {
        db.saveCandle(bar);
      }
      if (bars.length > 0) {
        const last = bars[bars.length - 1];
        db.saveTick({
          symbol: sym,
          price: last.close,
          timestamp: last.timestamp,
          feed: last.feed,
          isSynthetic: Boolean(last.isSynthetic),
          dataMode: last.isSynthetic ? 'SYNTHETIC' : 'LIVE'
        });
      }
      await liveAnalyst.analyzeSymbol(sym, '5m', { recordAll: false });
    } catch (err) {
      console.warn(`[Ingestion] Pre-fill notice for ${sym}:`, err.message);
    }
  }));

  console.log('[Ingestion] Parallel pre-fill & initial algo analysis complete.');
}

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
  console.log(`🚀 Apex Algo Terminal LIVE (Desktop / Tablet / Mobile PWA)`);
  console.log(`🏠 Local URL:   http://localhost:${PORT}`);
  for (const ip of lanIps) {
    console.log(`📱 Mobile/LAN:  http://${ip}:${PORT}`);
  }
  console.log(`📡 WebSocket:   ws://localhost:${PORT}/ws`);
  console.log(`====================================================`);
  await prefillInitialData();
});

function handleShutdown() {
  console.log('\n[Server] Shutting down gracefully...');
  wsGateway.close();
  server.close(() => {
    console.log('[Server] Closed all listeners. Exit.');
    process.exit(0);
  });
}

process.on('SIGINT', handleShutdown);
process.on('SIGTERM', handleShutdown);
