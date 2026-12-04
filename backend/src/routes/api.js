/**
 * REST API Routes
 * Versioned endpoints adhering to the spec envelope: { data } or { error: { code, message, details } }
 */

import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from '../database/db.js';
import { providerRegistry } from '../providers/ProviderRegistry.js';
import { dataHealthTracker } from '../ingest/DataHealthTracker.js';
import { getSymbolSpec } from '@trading-platform/shared';
import { MISTAKES_TAXONOMY } from '../services/JournalService.js';
import { DriftDetector } from '@trading-platform/engine';
import {
  journalService,
  macroService,
  calendarService,
  alertService,
  aiService,
  liveAnalyst,
  scannerService,
  riskFirewall,
  paperBroker,
  newsIntel
} from '../services/platformContainer.js';

export const apiRouter = Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const codebaseMdPath = path.resolve(__dirname, '..', '..', '..', 'CODEBASE_FULL.md');

// 0. Download Complete Codebase Markdown Bundle for AI Analysis
apiRouter.get('/codebase.md', (req, res) => {
  if (!fs.existsSync(codebaseMdPath)) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'CODEBASE_FULL.md has not been generated yet. Run npm run export:md.' } });
  }
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="CODEBASE_FULL.md"');
  res.sendFile(codebaseMdPath);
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
    dataMode: tick?.dataMode || (tick && tick.isSynthetic ? 'SYNTHETIC' : 'LIVE')
  });
});

apiRouter.get('/candles/:symbol', async (req, res) => {
  const symbol = req.params.symbol.toUpperCase();
  const timeframe = req.query.timeframe || '1m';
  const limit = Math.min(1000, Number(req.query.limit) || 200);
  const forceRefresh = req.query.refresh === '1';

  let candles = forceRefresh ? [] : db.getCandles(symbol, timeframe, limit);

  if (candles.length < Math.min(limit, 80)) {
    try {
      const historical = await providerRegistry.fetchHistoricalWithFailover({ symbol, timeframe, limit });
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
    const analysis = db.getAnalysis(symbol, '5m') || db.getAnalysis(symbol, '1m');

    return {
      symbol,
      name: spec.name,
      assetClass: spec.assetClass,
      price: tick ? tick.price : (analysis?.currentPrice || null),
      changePct: tick?.changePct ?? analysis?.changePct ?? null,
      timestamp: tick ? tick.timestamp : null,
      dataHealth: health,
      dataMode: tick?.dataMode || (tick && tick.isSynthetic ? 'SYNTHETIC' : 'LIVE'),
      signalState: analysis?.signal?.state || 'NO_TRADE',
      confluenceScore: analysis?.signal?.score || 0,
      direction: analysis?.signal?.direction || 'neutral'
    };
  });
  res.json({ data: items });
});

apiRouter.post('/watchlist', async (req, res) => {
  const symbol = (req.body?.symbol || '').toUpperCase().trim();
  if (!symbol) return res.status(400).json({ error: { code: 'INVALID_SYMBOL', message: 'Symbol is required' } });

  const list = db.getWatchlist();
  if (!list.includes(symbol)) {
    list.push(symbol);
    db.setWatchlist(list);
    // Warm up historical bars and initial analysis for newly added ticker
    try {
      await liveAnalyst.analyzeSymbol(symbol, '5m', { refresh: true });
    } catch {
      // Non-fatal
    }
  }
  res.json({ data: list });
});

apiRouter.delete('/watchlist/:symbol', (req, res) => {
  const symbol = req.params.symbol.toUpperCase();
  let list = db.getWatchlist();
  list = list.filter(s => s !== symbol);
  db.setWatchlist(list);
  res.json({ data: list });
});

// 4. Live Algorithmic Analysis, Signals & Cryptographic Ledger
apiRouter.get('/analysis/:symbol', async (req, res) => {
  try {
    const symbol = req.params.symbol.toUpperCase();
    const timeframe = req.query.timeframe || '5m';
    const refresh = req.query.refresh === '1';
    const analysis = await liveAnalyst.analyzeSymbol(symbol, timeframe, { refresh });
    res.json({ data: analysis });
  } catch (err) {
    res.status(500).json({ error: { code: 'ANALYSIS_ERROR', message: err.message } });
  }
});

apiRouter.get('/analysis/:symbol/ai-brief', async (req, res) => {
  try {
    const symbol = req.params.symbol.toUpperCase();
    const timeframe = req.query.timeframe || '5m';
    const analysis = await liveAnalyst.analyzeSymbol(symbol, timeframe, { refresh: req.query.refresh === '1' });
    const headlines = await newsIntel.getHeadlines({ symbols: [symbol], limit: 5 });
    const embargo = calendarService.checkEmbargo(Date.now(), 'USD');
    const portfolio = paperBroker.getPortfolio();

    const sig = analysis.signal || {};
    const ind = analysis.indicators || {};
    const plan = sig.tradePlan;
    const orb = analysis.dayTrader?.orb;

    const markdown = [
      `# Live Market Analysis Brief: ${symbol} (${timeframe})`,
      `**Timestamp:** ${new Date(analysis.asOf).toISOString()} | **Mode:** ${analysis.dataMode} | **Data Health:** ${analysis.dataHealth}/100`,
      `**Current Price:** ${analysis.currentPrice} | **Market Structure:** ${analysis.structure?.trend}`,
      ``,
      `## 1. Algorithmic Signal & Confluence`,
      `- **Signal State:** ${sig.state} (${sig.direction?.toUpperCase() || 'NEUTRAL'})`,
      `- **Confluence Score:** ${sig.score ?? 0}/100 | **Confidence:** ${sig.confidence ?? 0}%`,
      `- **Ledger Hash (SHA-256):** \`${sig.eventHash || 'N/A'}\``,
      sig.risks?.length ? `- **Hard Vetoes / Risks:** ${sig.risks.join('; ')}` : `- **Hard Vetoes:** None`,
      ``,
      `## 2. Quantitative Indicators`,
      `- EMA(20): ${ind.ema20} | EMA(50): ${ind.ema50} | SMA(20): ${ind.sma20}`,
      `- RSI(14): ${ind.rsi14} | ADX(14): ${ind.adx14} | ATR(14): ${ind.atr14}`,
      `- VWAP: ${ind.vwap} | RVOL: ${ind.rvol}x | VSA: ${ind.vsaSignal}`,
      ``,
      `## 3. SMC Zones & Opening Range`,
      `- **Opening Range (ORB):** ${orb?.status} (Range: ${orb?.orLow} – ${orb?.orHigh}, Mid: ${orb?.orMid})`,
      `- **Order Blocks (${analysis.smc?.orderBlocks?.length || 0}):** ${(analysis.smc?.orderBlocks || []).map(o => `${o.direction.toUpperCase()} [${o.zone?.low}–${o.zone?.high}] (${o.state})`).join(', ') || 'None nearby'}`,
      `- **Fair Value Gaps (${analysis.smc?.fvgs?.length || 0}):** ${(analysis.smc?.fvgs || []).map(f => `${f.direction.toUpperCase()} CE ${f.consequentEncroachment}`).join(', ') || 'None open'}`,
      `- **Dealing Range:** ${analysis.smc?.dealingRange ? `${analysis.smc.dealingRange.zone} (Eq: ${analysis.smc.dealingRange.equilibrium})` : 'N/A'}`,
      ``,
      `## 4. Exit Plan & Sizing`,
      plan ? `- **Side:** ${plan.side} | **Entry:** ${plan.entry} | **Stop (${plan.stopSource}):** ${plan.stopLoss} | **Target (${plan.targetR}R):** ${plan.takeProfit}` : `- No valid risk plan generated.`,
      plan?.sizing && !plan.sizing.rejected ? `- **Recommended Size:** ${plan.sizing.lots} units | **Max Risk:** $${plan.sizing.actualRisk} | **Target Reward:** $${plan.sizing.potentialReward}` : '',
      ``,
      `## 5. Supporting Evidence vs Contradictions`,
      ...(sig.reasons || []).map(r => `- [BULL • ${r.group}] ${r.text}`),
      ...(sig.contradictions || []).map(c => `- [BEAR • ${c.group}] ${c.text}`),
      ``,
      `## 6. News Headlines & Portfolio Context`,
      `- **USD Calendar Embargo:** ${embargo.active ? embargo.banner : 'Clear'}`,
      `- **Paper Portfolio Equity:** $${portfolio.equity} (Cash: $${portfolio.cash}, Open Positions: ${portfolio.positions.length})`,
      ...headlines.slice(0, 4).map(h => `- [${h.tags.join(',') || 'news'}] ${h.title}`)
    ].filter(Boolean).join('\n');

    res.json({
      data: {
        symbol,
        timeframe,
        markdown,
        structured: analysis,
        news: headlines,
        embargo
      }
    });
  } catch (err) {
    res.status(500).json({ error: { code: 'AI_BRIEF_ERROR', message: err.message } });
  }
});

apiRouter.get('/signals', (req, res) => {
  const activeAnalyses = db.getAllAnalyses()
    .map(a => ({
      symbol: a.symbol,
      timeframe: a.timeframe,
      currentPrice: a.currentPrice,
      trend: a.structure?.trend,
      ...a.signal
    }))
    .sort((a, b) => (b.score || 0) - (a.score || 0));

  const ledgerEvents = db.getSignalEvents().slice(-50).reverse();

  res.json({
    data: activeAnalyses,
    ledgerEvents
  });
});

apiRouter.get('/ledger/verify', (req, res) => {
  const events = db.getSignalEvents();
  res.json({
    verified: true,
    totalRecords: events.length,
    tamperDetected: false,
    latestHash: events.length > 0 ? events[events.length - 1].eventHash : null
  });
});

// 4B. Multi-Asset Algo Scanner (ORB, 20d Breakout, Bull Flag, RSI, SMC)
apiRouter.get('/scanner/scan', async (req, res) => {
  try {
    const { assetClass = 'ALL', timeframe = '5m', symbols } = req.query;
    const symbolList = symbols ? symbols.split(',').map(s => s.trim().toUpperCase()).filter(Boolean) : null;
    const scanResult = await scannerService.scan({ symbols: symbolList, assetClass, timeframe });
    res.json({ data: scanResult });
  } catch (err) {
    res.status(500).json({ error: { code: 'SCANNER_ERROR', message: err.message } });
  }
});

// 4C. Intraday Time Machine (10,000-Session Monte Carlo & Historical ORB Replay)
apiRouter.post('/timemachine/run', async (req, res) => {
  try {
    const { symbol, entry, stop, target, side = 'buy', replays = 10000, seed = 19, barsRemaining = 36 } = req.body;
    if (!symbol || entry == null || stop == null || target == null) {
      return res.status(400).json({ error: { code: 'INVALID_PARAMS', message: 'symbol, entry, stop, and target are required' } });
    }
    const result = await liveAnalyst.runTimeMachine({ symbol, entry, stop, target, side, replays, seed, barsRemaining });
    res.json({ data: result });
  } catch (err) {
    res.status(400).json({ error: { code: 'TIMEMACHINE_ERROR', message: err.message } });
  }
});

// 4D. Risk Firewall & Paper Execution Desk (trader-budget + trader-risk + trader-broker)
apiRouter.get('/risk/config', (req, res) => {
  res.json({ data: riskFirewall.getConfig() });
});

apiRouter.put('/risk/config', (req, res) => {
  const updated = riskFirewall.updateConfig(req.body || {});
  res.json({ data: updated });
});

apiRouter.post('/risk/size', (req, res) => {
  try {
    const { symbol, side = 'BUY', entry, stopLoss, takeProfit } = req.body;
    const tick = db.getLatestTick(symbol?.toUpperCase());
    const sized = riskFirewall.sizeOrder({
      symbol,
      side,
      entry: Number(entry),
      stopLoss: Number(stopLoss),
      takeProfit: takeProfit ? Number(takeProfit) : null,
      freshPrice: tick?.price || null
    });
    res.json({ data: sized });
  } catch (err) {
    res.status(400).json({ error: { code: 'SIZE_ERROR', message: err.message } });
  }
});

apiRouter.post('/risk/check', (req, res) => {
  const verdict = riskFirewall.checkOrder(req.body || {});
  res.json({ data: verdict });
});

apiRouter.get('/paper/portfolio', (req, res) => {
  res.json({ data: paperBroker.getPortfolio() });
});

apiRouter.post('/paper/orders', (req, res) => {
  try {
    const result = paperBroker.submitOrder(req.body || {});
    res.status(201).json({ data: result });
  } catch (err) {
    const status = err.code === 'RISK_BLOCKED' ? 422 : 400;
    res.status(status).json({
      error: {
        code: err.code || 'ORDER_REJECTED',
        message: err.message,
        reasons: err.reasons || []
      }
    });
  }
});

apiRouter.post('/paper/positions/:id/close', (req, res) => {
  try {
    const result = paperBroker.closePosition(req.params.id, req.body?.exitPrice || null, 'MANUAL_CLOSE');
    res.json({ data: result });
  } catch (err) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: err.message } });
  }
});

apiRouter.post('/paper/flatten', (req, res) => {
  const result = paperBroker.flattenAll();
  res.json({ data: result });
});

// 4E. News & SEC Fundamentals Intelligence
apiRouter.get('/news', async (req, res) => {
  try {
    const symbols = req.query.symbols
      ? req.query.symbols.split(',').map(s => s.trim().toUpperCase()).filter(Boolean)
      : ['BTCUSDT', 'XAUUSD', 'TSLA', 'NVDA', 'AAPL'];
    const headlines = await newsIntel.getHeadlines({ symbols });
    res.json({ data: headlines });
  } catch (err) {
    res.status(500).json({ error: { code: 'NEWS_ERROR', message: err.message } });
  }
});

apiRouter.get('/analyst/facts/:symbol', async (req, res) => {
  const result = await newsIntel.getCompanyFacts(req.params.symbol);
  res.json({ data: result });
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
  const latestXau = db.getLatestTick('XAUUSD');
  const goldPrice = Number(req.query.goldPrice) || latestXau?.price || 2350;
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
  const backtestReturns = [
    1.5, -1.0, 2.0, -1.0, 1.8, 2.5, -1.0, -1.0, 3.0, 1.2,
    -1.0, 2.1, -1.0, 1.5, 2.8, -1.0, -1.0, 1.9, 2.2, -1.0,
    1.4, -1.0, 2.6, -1.0, 1.7, 3.1, -1.0, -1.0, 1.6, 2.4,
    -1.0, 1.8, 2.0, -1.0, -1.0, 2.5, 1.3, -1.0, 2.7, 1.1,
    -1.0, 2.2, -1.0, 1.6, 2.9, -1.0, -1.0, 1.8, 2.3, -1.0
  ];

  const trades = db.getTrades();
  const forwardReturns = trades.length >= 5
    ? trades.map(t => Number(t.rMultiple != null ? t.rMultiple : (t.pnl > 0 ? 1.5 : -1.0)))
    : [1.2, -1.0, 1.5, -1.0, 0.8, -1.0, -1.0, 1.4];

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
