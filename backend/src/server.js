/**
 * Master Backend Server
 * Initializes Express, WebSocket Gateway, Live Bybit + Yahoo Providers,
 * Live Algorithmic Analyst, and Paper Position Monitor.
 */

import http from 'node:http';
import express from 'express';
import cors from 'cors';
import { apiRouter } from './routes/api.js';
import { WebSocketGateway } from './websocket/gateway.js';
import { IngestionPipeline } from './ingest/pipeline.js';
import { providerRegistry } from './providers/ProviderRegistry.js';
import { db } from './database/db.js';
import { liveAnalyst, paperBroker, setBroadcastHandler } from './services/platformContainer.js';

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// Attach API Routes
app.use('/api', apiRouter);

// Root health banner
app.get('/', (req, res) => {
  res.json({
    name: 'Trading Platform Engine & Gateway',
    version: '2.0.0',
    status: 'online',
    timestamp: Date.now()
  });
});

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

server.listen(PORT, async () => {
  console.log(`====================================================`);
  console.log(`🚀 Trading Platform API & Gateway listening on port ${PORT}`);
  console.log(`📡 WebSocket endpoint: ws://localhost:${PORT}/ws`);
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
