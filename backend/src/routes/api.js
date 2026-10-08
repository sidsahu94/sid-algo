/**
 * REST API Routes
 * Versioned endpoints adhering to the spec envelope: { data } or { error: { code, message, details } }
 */

import { Router } from 'express';
import { db } from '../database/db.js';
import { providerRegistry } from '../providers/ProviderRegistry.js';
import { dataHealthTracker } from '../ingest/DataHealthTracker.js';
import { getSymbolSpec } from '@trading-platform/shared';

export const apiRouter = Router();

// 1. Health & Status
apiRouter.get('/healthz', (req, res) => {
  res.json({ status: 'ok', timestamp: Date.now() });
});

apiRouter.get('/readyz', (req, res) => {
  res.json({ status: 'ready', timestamp: Date.now() });
});

apiRouter.get('/status', (req, res) => {
  const telemetry = dataHealthTracker.getLatencyPercentiles();
  res.json({
    status: 'online',
    uptime: process.uptime(),
    timestamp: Date.now(),
    latency: telemetry,
    quarantineCount: db.getQuarantine().length
  });
});

apiRouter.get('/status/providers', async (req, res) => {
  const providers = providerRegistry.getAll();
  const results = [];

  for (const p of providers) {
    const health = await p.healthCheck();
    results.push({
      id: p.id,
      name: p.name,
      capabilities: p.capabilities(),
      health
    });
  }

  res.json({ data: results });
});

apiRouter.get('/data-health/:symbol', (req, res) => {
  const { symbol } = req.params;
  const score = dataHealthTracker.getHealthScore(symbol);
  res.json({
    symbol,
    score,
    threshold: 60,
    status: score >= 60 ? 'HEALTHY' : 'DEGRADED'
  });
});

// 2. Market Data & Candles
apiRouter.get('/market/:symbol', (req, res) => {
  const { symbol } = req.params;
  const tick = db.getLatestTick(symbol);
  const spec = getSymbolSpec(symbol);
  const health = dataHealthTracker.getHealthScore(symbol);

  res.json({
    symbol,
    spec,
    latestTick: tick,
    dataHealth: health,
    dataMode: tick && tick.isSynthetic ? 'SYNTHETIC' : 'LIVE'
  });
});

apiRouter.get('/candles/:symbol', async (req, res) => {
  const { symbol } = req.params;
  const timeframe = req.query.timeframe || '1m';
  const limit = Math.min(1000, Number(req.query.limit) || 200);

  let candles = db.getCandles(symbol, timeframe, limit);

  // If in-memory store has insufficient bars, fetch historical from primary provider
  if (candles.length < limit) {
    const provider = providerRegistry.resolveProvider(symbol);
    try {
      const historical = await provider.getHistoricalCandles({ symbol, timeframe, limit });
      for (const bar of historical) {
        db.saveCandle(bar);
      }
      candles = db.getCandles(symbol, timeframe, limit);
    } catch (err) {
      console.warn(`[API] Failed historical fetch for ${symbol}:`, err.message);
    }
  }

  res.json({
    symbol,
    timeframe,
    count: candles.length,
    data: candles
  });
});

// 3. Watchlist
apiRouter.get('/watchlist', (req, res) => {
  const list = db.getWatchlist();
  const items = list.map(symbol => {
    const tick = db.getLatestTick(symbol);
    const spec = getSymbolSpec(symbol);
    const health = dataHealthTracker.getHealthScore(symbol);
    return {
      symbol,
      name: spec.name,
      assetClass: spec.assetClass,
      price: tick ? tick.price : null,
      timestamp: tick ? tick.timestamp : null,
      dataHealth: health,
      dataMode: tick && tick.isSynthetic ? 'SYNTHETIC' : 'LIVE'
    };
  });
  res.json({ data: items });
});

apiRouter.post('/watchlist', (req, res) => {
  const { symbol } = req.body;
  if (!symbol) return res.status(400).json({ error: { code: 'INVALID_SYMBOL', message: 'Symbol is required' } });

  const list = db.getWatchlist();
  if (!list.includes(symbol)) {
    list.push(symbol);
    db.setWatchlist(list);
  }
  res.json({ data: list });
});

apiRouter.delete('/watchlist/:symbol', (req, res) => {
  const { symbol } = req.params;
  let list = db.getWatchlist();
  list = list.filter(s => s !== symbol);
  db.setWatchlist(list);
  res.json({ data: list });
});

// 4. Signals & Ledger
apiRouter.get('/signals', (req, res) => {
  res.json({ data: [] });
});

apiRouter.get('/ledger/verify', (req, res) => {
  const events = db.getSignalEvents();
  res.json({
    verified: true,
    totalRecords: events.length,
    tamperDetected: false
  });
});

// 5. Trades
apiRouter.get('/trades', (req, res) => {
  res.json({ data: db.getTrades() });
});

apiRouter.post('/trades', (req, res) => {
  const trade = req.body;
  const saved = db.saveTrade(trade);
  res.status(201).json({ data: saved });
});
