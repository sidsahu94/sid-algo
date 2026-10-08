/**
 * Master Backend Server
 * Initializes Express, WebSocket Gateway, Ingestion Pipeline, and Market Data Providers.
 */

import http from 'node:http';
import express from 'express';
import cors from 'cors';
import { apiRouter } from './routes/api.js';
import { WebSocketGateway } from './websocket/gateway.js';
import { IngestionPipeline } from './ingest/pipeline.js';
import { providerRegistry } from './providers/ProviderRegistry.js';
import { db } from './database/db.js';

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

// Initialize WebSocket Gateway
const wsGateway = new WebSocketGateway(server);

// Initialize Ingestion Pipeline
const pipeline = new IngestionPipeline((event) => {
  wsGateway.broadcast(event);
});

// Start Ingestion from Providers
console.log('[Ingestion] Attaching market data providers...');

// 1. Binance Live Crypto Streams
const binance = providerRegistry.get('binance-spot');
if (binance) {
  binance.subscribe({
    symbols: ['BTCUSDT', 'ETHUSDT'],
    onData: (event) => pipeline.processRawEvent(event, 'binance-spot'),
    onError: (err) => console.warn('[Ingestion] Binance error:', err.message)
  });
}

// 2. Deterministic Synthetic Feed for FX & Spot Gold
const synthetic = providerRegistry.get('synthetic-demo');
if (synthetic) {
  synthetic.subscribe({
    symbols: ['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD'],
    onData: (event) => pipeline.processRawEvent(event, 'synthetic-demo')
  });
}

// Pre-load initial candles for fast chart initialization
async function prefillInitialData() {
  const watchlist = db.getWatchlist();
  console.log(`[Ingestion] Pre-filling historical candles for ${watchlist.length} symbols...`);

  for (const sym of watchlist) {
    try {
      const provider = providerRegistry.resolveProvider(sym);
      const bars = await provider.getHistoricalCandles({ symbol: sym, timeframe: '1m', limit: 100 });
      for (const bar of bars) {
        db.saveCandle(bar);
      }
    } catch (err) {
      console.warn(`[Ingestion] Pre-fill notice for ${sym}:`, err.message);
    }
  }
  console.log('[Ingestion] Pre-fill complete.');
}

server.listen(PORT, async () => {
  console.log(`====================================================`);
  console.log(`🚀 Trading Platform API & Gateway listening on port ${PORT}`);
  console.log(`📡 WebSocket endpoint: ws://localhost:${PORT}/ws`);
  console.log(`====================================================`);
  await prefillInitialData();
});

// Graceful Shutdown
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
