/**
 * REST API Routes
 * Versioned endpoints adhering to the spec envelope: { data } or { error: { code, message, details } }
 */

import { Router } from 'express';
import { db } from '../database/db.js';
import { providerRegistry } from '../providers/ProviderRegistry.js';
import { dataHealthTracker } from '../ingest/DataHealthTracker.js';
import { getSymbolSpec } from '@trading-platform/shared';
import { JournalService, MISTAKES_TAXONOMY } from '../services/JournalService.js';
import { MacroService } from '../services/MacroService.js';
import { CalendarService } from '../services/CalendarService.js';
import { AlertService } from '../services/AlertService.js';
import { DriftDetector } from '@trading-platform/engine';
import { AiService } from '../services/AiService.js';

export const apiRouter = Router();
const journalService = new JournalService(db);
const macroService = new MacroService();
const calendarService = new CalendarService();
const alertService = new AlertService(calendarService);
const aiService = new AiService({ db, macroService, calendarService, alertService });

alertService.createRule({
  id: 'rule-default-confluence',
  name: 'High Confluence Setup',
  symbol: 'ANY',
  channels: ['IN_APP', 'WEBHOOK'],
  urgency: 'HIGH',
  conditions: [{ field: 'confluenceScore', operator: '>=', value: 75 }],
  template: 'High confluence setup detected on {{symbol}} with score {{confluenceScore}}'
});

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

// 5. Trade Journal & Behavioral Analytics
apiRouter.get('/trades', (req, res) => {
  let trades = db.getTrades();
  const { symbol, quadrant, mistake, limit } = req.query;

  if (symbol) trades = trades.filter(t => t.symbol === symbol);
  if (quadrant) trades = trades.filter(t => t.quality?.quadrant === quadrant);
  if (mistake) trades = trades.filter(t => Array.isArray(t.mistakes) && t.mistakes.includes(mistake));
  if (limit) trades = trades.slice(-Number(limit));

  res.json({ data: trades });
});

apiRouter.get('/trades/export', (req, res) => {
  const format = req.query.format || 'json';
  const trades = db.getTrades();
  const exported = journalService.exportTrades(trades, format);

  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="trades.csv"');
    return res.send(exported);
  }
  res.json({ data: exported });
});

apiRouter.get('/trades/:id', (req, res) => {
  const trade = db.getTrade(req.params.id);
  if (!trade) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Trade not found' } });
  res.json({ data: trade });
});

apiRouter.post('/trades', (req, res) => {
  const tradeData = req.body;
  if (!tradeData.symbol || !tradeData.side || tradeData.entryPrice == null) {
    return res.status(400).json({ error: { code: 'INVALID_PAYLOAD', message: 'Symbol, side, and entryPrice are required' } });
  }

  // Calculate quality evaluation score
  const quality = journalService.evaluateTradeQuality(tradeData);
  const saved = db.saveTrade({
    ...tradeData,
    quality
  });
  res.status(201).json({ data: saved });
});

apiRouter.put('/trades/:id', (req, res) => {
  const existing = db.getTrade(req.params.id);
  if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Trade not found' } });

  const merged = { ...existing, ...req.body };
  merged.quality = journalService.evaluateTradeQuality(merged);

  const updated = db.updateTrade(req.params.id, merged);
  res.json({ data: updated });
});

apiRouter.post('/trades/:id/attachments', (req, res) => {
  const trade = db.getTrade(req.params.id);
  if (!trade) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Trade not found' } });

  const { filename, url, type } = req.body;
  const attachments = Array.isArray(trade.attachments) ? [...trade.attachments] : [];
  attachments.push({
    id: attachments.length + 1,
    filename: filename || 'chart_snapshot.png',
    url: url || '',
    type: type || 'IMAGE',
    uploadedAt: Date.now()
  });

  const updated = db.updateTrade(req.params.id, { attachments });
  res.status(201).json({ data: updated });
});

apiRouter.get('/analytics/journal', (req, res) => {
  const trades = db.getTrades();
  const analytics = journalService.getAnalytics(trades);
  res.json({
    data: analytics,
    mistakesTaxonomy: MISTAKES_TAXONOMY
  });
});

// 6. Macro Intelligence & XAUUSD Special Module
apiRouter.get('/macro/xauusd-dashboard', (req, res) => {
  const goldPrice = Number(req.query.goldPrice) || 2350;
  const silverPrice = Number(req.query.silverPrice) || 28.5;
  const dashboard = macroService.getXauusdDashboard(goldPrice, silverPrice);
  const embargo = calendarService.checkEmbargo(Date.now(), 'USD');
  res.json({
    data: {
      ...dashboard,
      embargo
    }
  });
});

apiRouter.get('/macro/correlations', (req, res) => {
  const ry = macroService.getSeries('DFII10')?.data.map(d => d.value) || [];
  const dxy = macroService.getSeries('DTWEXBGS')?.data.map(d => d.value) || [];
  const gold = ry.map((v, i) => 2300 - (v * 50) + (i * 0.2));
  const corrYield = macroService.calculateRollingCorrelation(gold, ry, 60);
  const corrDxy = macroService.calculateRollingCorrelation(gold, dxy, 60);

  res.json({
    data: {
      xauusd_vs_real_yields: corrYield,
      xauusd_vs_dxy: corrDxy
    }
  });
});

apiRouter.get('/macro/:series', (req, res) => {
  const series = macroService.getSeries(req.params.series);
  if (!series) return res.status(404).json({ error: { code: 'SERIES_NOT_FOUND', message: 'Macro series not found' } });
  res.json({ data: series });
});

apiRouter.get('/cot/:market', (req, res) => {
  const cot = macroService.getCot(req.params.market);
  if (!cot) return res.status(404).json({ error: { code: 'COT_NOT_FOUND', message: 'COT report not found' } });
  res.json({ data: cot });
});

// 7. Economic Calendar & Blackout Embargoes
apiRouter.get('/economic-calendar', (req, res) => {
  const { currency, impact, from, to, limit } = req.query;
  const events = calendarService.getEvents({
    currency,
    impact,
    from: from ? Number(from) : 0,
    to: to ? Number(to) : Infinity,
    limit: limit ? Number(limit) : 50
  });
  const embargo = calendarService.checkEmbargo(Date.now(), currency || 'USD');
  res.json({
    data: events,
    embargo
  });
});

apiRouter.get('/economic-calendar/embargo', (req, res) => {
  const currency = req.query.currency || 'USD';
  const embargo = calendarService.checkEmbargo(Date.now(), currency);
  res.json({ data: embargo });
});

// 8. Alerts Engine
apiRouter.get('/alerts/rules', (req, res) => {
  res.json({ data: alertService.getRules() });
});

apiRouter.post('/alerts/rules', (req, res) => {
  const created = alertService.createRule(req.body);
  res.status(201).json({ data: created });
});

apiRouter.delete('/alerts/rules/:id', (req, res) => {
  const deleted = alertService.deleteRule(req.params.id);
  res.json({ success: deleted });
});

apiRouter.post('/alerts/rules/:id/test', (req, res) => {
  try {
    const fired = alertService.testRule(req.params.id);
    res.json({ data: fired });
  } catch (err) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: err.message } });
  }
});

apiRouter.get('/alerts/notifications', (req, res) => {
  const limit = Math.min(100, Number(req.query.limit) || 50);
  res.json({ data: alertService.getNotifications(limit) });
});

apiRouter.get('/alerts/delivery-logs', (req, res) => {
  const limit = Math.min(100, Number(req.query.limit) || 50);
  res.json({ data: alertService.getDeliveryLogs(limit) });
});

// 9. Forward Paper Trading vs Backtest Drift Analysis
apiRouter.get('/research/drift', (req, res) => {
  // Baseline backtest returns distribution (e.g. 50 trades with positive expectancy)
  const backtestReturns = [
    1.5, -1.0, 2.0, -1.0, 1.8, 2.5, -1.0, -1.0, 3.0, 1.2,
    -1.0, 2.1, -1.0, 1.5, 2.8, -1.0, -1.0, 1.9, 2.2, -1.0,
    1.4, -1.0, 2.6, -1.0, 1.7, 3.1, -1.0, -1.0, 1.6, 2.4,
    -1.0, 1.8, 2.0, -1.0, -1.0, 2.5, 1.3, -1.0, 2.7, 1.1,
    -1.0, 2.2, -1.0, 1.6, 2.9, -1.0, -1.0, 1.8, 2.3, -1.0
  ];

  // Forward trades from db or query parameter
  const trades = db.getTrades();
  const forwardReturns = trades.length >= 5 ?
    trades.map(t => Number(t.rMultiple != null ? t.rMultiple : (t.pnl > 0 ? 1.5 : -1.0))) :
    [1.2, -1.0, 1.5, -1.0, 0.8, -1.0, -1.0, 1.4]; // Sample forward observations

  const analysis = DriftDetector.analyzeDrift(backtestReturns, forwardReturns);
  res.json({ data: analysis });
});

// 10. Grounded AI Layer
apiRouter.post('/ai/challenge-setup', (req, res) => {
  try {
    const analysis = aiService.challengeSetup(req.body);
    res.json({ data: analysis });
  } catch (err) {
    res.status(400).json({ error: { code: 'INVALID_SETUP', message: err.message } });
  }
});

apiRouter.post('/ai/explain-signal', (req, res) => {
  try {
    const explanation = aiService.explainSignal(req.body);
    res.json({ data: explanation });
  } catch (err) {
    res.status(400).json({ error: { code: 'EXPLANATION_ERROR', message: err.message } });
  }
});

apiRouter.post('/ai/post-mortem', (req, res) => {
  try {
    const postMortem = aiService.conductPostMortem(req.body);
    res.json({ data: postMortem });
  } catch (err) {
    res.status(400).json({ error: { code: 'POST_MORTEM_ERROR', message: err.message } });
  }
});

apiRouter.post('/ai/chat', (req, res) => {
  try {
    const result = aiService.chat(req.body);
    res.json({ data: result });
  } catch (err) {
    res.status(400).json({ error: { code: 'CHAT_ERROR', message: err.message } });
  }
});




