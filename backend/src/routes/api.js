/**
 * REST API Routes
 * Enforces optional Bearer/API-Key auth on mutating/sensitive routes, allowlist validation,
 * true SHA-256 chain verification, real backtest drift baseline, CSV import, and AutoTrader controls.
 */

import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from '../database/db.js';
import { providerRegistry } from '../providers/ProviderRegistry.js';
import { dataHealthTracker } from '../ingest/DataHealthTracker.js';
import { getSymbolSpec, TIMEFRAME_MS } from '@trading-platform/shared';
import { MISTAKES_TAXONOMY } from '../services/JournalService.js';
import {
  DriftDetector,
  verifySignalChain,
  BacktestEngine,
  calculateEMA,
  calculateATR
} from '@trading-platform/engine';
import {
  runtimeState,
  journalService,
  macroService,
  calendarService,
  alertService,
  aiService,
  liveAnalyst,
  scannerService,
  riskFirewall,
  paperBroker,
  newsIntel,
  autoTrader
} from '../services/platformContainer.js';

export const apiRouter = Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const codebaseMdPath = path.resolve(__dirname, '..', '..', '..', 'CODEBASE_FULL.md');

const VALID_TIMEFRAMES = new Set(Object.keys(TIMEFRAME_MS));
const VALID_SYMBOL_RE = /^[A-Z0-9.=^_-]{1,20}$/;

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function requireOperatorAuth(req, res, next) {
  const token = process.env.API_AUTH_TOKEN;
  if (!token) return next();
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const headerKey = req.headers['x-api-key'];
  const provided = bearer || headerKey;
  if (provided && provided === token) return next();
  return res.status(401).json({
    error: {
      code: 'UNAUTHORIZED',
      message: 'Valid operator API token required (Authorization: Bearer <token> or X-API-Key).'
    }
  });
}

function validateSymbolParam(raw) {
  const sym = String(raw || '').toUpperCase().replace(/[/_-]/g, '').trim();
  if (!sym || !VALID_SYMBOL_RE.test(sym)) return null;
  return sym;
}

// 0. Download Complete Codebase Markdown Bundle for AI Analysis (gated in production)
apiRouter.get('/codebase.md', requireOperatorAuth, (req, res) => {
  if (process.env.NODE_ENV === 'production' && process.env.ENABLE_CODEBASE_EXPORT !== 'true') {
    return res.status(403).json({
      error: { code: 'FORBIDDEN_IN_PROD', message: 'Codebase export disabled when NODE_ENV=production unless ENABLE_CODEBASE_EXPORT=true.' }
    });
  }
  if (!fs.existsSync(codebaseMdPath)) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'CODEBASE_FULL.md has not been generated yet.' } });
  }
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="CODEBASE_FULL.md"');
  res.sendFile(codebaseMdPath);
});

// 1. Health & Readiness
apiRouter.get('/healthz', (req, res) => {
  res.json({ status: 'ok', timestamp: Date.now() });
});

apiRouter.get('/readyz', (req, res) => {
  if (!runtimeState.isReady) {
    return res.status(503).json({
      status: 'initializing',
      startedAt: runtimeState.startedAt,
      timestamp: Date.now()
    });
  }
  res.json({
    status: 'ready',
    lastPrefillAt: runtimeState.lastPrefillAt,
    lastMacroSyncAt: runtimeState.lastMacroSyncAt,
    lastCalendarSyncAt: runtimeState.lastCalendarSyncAt,
    timestamp: Date.now()
  });
});

apiRouter.get('/status', (req, res) => {
  const telemetry = dataHealthTracker.getLatencyPercentiles();
  res.json({
    status: 'online',
    ready: runtimeState.isReady,
    uptime: process.uptime(),
    timestamp: Date.now(),
    latency: telemetry,
    quarantineCount: db.getQuarantine().length,
    autoTraderEnabled: autoTrader.getConfig().enabled
  });
});

apiRouter.get('/status/providers', asyncHandler(async (req, res) => {
  const providers = providerRegistry.getAll();
  const results = await Promise.all(providers.map(async (p) => ({
    id: p.id,
    name: p.name,
    capabilities: p.capabilities(),
    health: await p.healthCheck()
  })));
  res.json({ data: results });
}));

apiRouter.get('/data-health/:symbol', (req, res) => {
  const sym = validateSymbolParam(req.params.symbol);
  if (!sym) return res.status(400).json({ error: { code: 'INVALID_SYMBOL', message: 'Invalid symbol' } });
  const diag = dataHealthTracker.getSymbolDiagnostics(sym);
  res.json({
    ...diag,
    threshold: 60
  });
});

// 2. Market Data & Candles
apiRouter.get('/market/:symbol', (req, res) => {
  const sym = validateSymbolParam(req.params.symbol);
  if (!sym) return res.status(400).json({ error: { code: 'INVALID_SYMBOL', message: 'Invalid symbol' } });

  const tick = db.getLatestTick(sym);
  const spec = getSymbolSpec(sym);
  const diag = dataHealthTracker.getSymbolDiagnostics(sym);

  res.json({
    symbol: sym,
    spec,
    latestTick: tick,
    dataHealth: diag.score,
    dataMode: tick?.dataMode || (tick?.isSynthetic ? 'SYNTHETIC' : (tick ? 'LIVE' : 'OFFLINE'))
  });
});

apiRouter.get('/candles/:symbol', asyncHandler(async (req, res) => {
  const sym = validateSymbolParam(req.params.symbol);
  if (!sym) return res.status(400).json({ error: { code: 'INVALID_SYMBOL', message: 'Invalid symbol' } });

  const timeframe = String(req.query.timeframe || '1m');
  if (!VALID_TIMEFRAMES.has(timeframe)) {
    return res.status(400).json({ error: { code: 'INVALID_TIMEFRAME', message: `Unsupported timeframe: ${timeframe}` } });
  }

  const limit = Math.min(1000, Math.max(10, Number(req.query.limit) || 200));
  const forceRefresh = req.query.refresh === '1';

  let candles = forceRefresh ? [] : db.getCandles(sym, timeframe, limit);

  if (candles.length < Math.min(limit, 80)) {
    try {
      const historical = await providerRegistry.fetchHistoricalWithFailover({ symbol: sym, timeframe, limit });
      for (const bar of historical) {
        db.saveCandle(bar);
      }
      candles = db.getCandles(sym, timeframe, limit);
    } catch (err) {
      console.warn(`[API] Failed historical fetch for ${sym}:`, err.message);
    }
  }

  res.json({
    symbol: sym,
    timeframe,
    count: candles.length,
    data: candles
  });
}));

// 3. Watchlist (with live dynamic provider subscription)
apiRouter.get('/watchlist', (req, res) => {
  const list = db.getWatchlist();
  const items = list.map(symbol => {
    const tick = db.getLatestTick(symbol);
    const spec = getSymbolSpec(symbol);
    const diag = dataHealthTracker.getSymbolDiagnostics(symbol);
    const analysis = db.getAnalysis(symbol, '5m') || db.getAnalysis(symbol, '1m');

    return {
      symbol,
      name: spec.name,
      assetClass: spec.assetClass,
      pricePrecision: spec.pricePrecision,
      price: tick ? tick.price : (analysis?.currentPrice || null),
      changePct: tick?.changePct ?? analysis?.changePct ?? null,
      timestamp: tick ? tick.timestamp : null,
      dataHealth: diag.known ? diag.score : (analysis?.dataHealth ?? 0),
      dataMode: tick?.dataMode || analysis?.dataMode || (tick ? 'LIVE' : 'OFFLINE'),
      signalState: analysis?.signal?.state || 'NO_TRADE',
      confluenceScore: analysis?.signal?.score || 0,
      direction: analysis?.signal?.direction || 'neutral'
    };
  });
  res.json({ data: items });
});

apiRouter.post('/watchlist', requireOperatorAuth, asyncHandler(async (req, res) => {
  const symbol = validateSymbolParam(req.body?.symbol);
  if (!symbol) return res.status(400).json({ error: { code: 'INVALID_SYMBOL', message: 'Valid symbol is required' } });

  const list = db.getWatchlist();
  if (!list.includes(symbol)) {
    list.push(symbol);
    db.setWatchlist(list);
    providerRegistry.syncWatchlistSubscription(symbol, 'add');
    try {
      await liveAnalyst.analyzeSymbol(symbol, '5m', { refresh: true, readOnly: true });
    } catch {
      // Non-fatal
    }
  }
  res.json({ data: list });
}));

apiRouter.delete('/watchlist/:symbol', requireOperatorAuth, (req, res) => {
  const symbol = validateSymbolParam(req.params.symbol);
  if (!symbol) return res.status(400).json({ error: { code: 'INVALID_SYMBOL', message: 'Invalid symbol' } });

  const next = db.getWatchlist().filter(s => s !== symbol);
  db.setWatchlist(next);
  providerRegistry.syncWatchlistSubscription(symbol, 'remove');
  res.json({ data: next });
});

// 4. Live Algorithmic Analysis, Signals & Cryptographic Ledger (GET is idempotent & read-only)
apiRouter.get('/analysis/:symbol', asyncHandler(async (req, res) => {
  const sym = validateSymbolParam(req.params.symbol);
  if (!sym) return res.status(400).json({ error: { code: 'INVALID_SYMBOL', message: 'Invalid symbol' } });
  const timeframe = String(req.query.timeframe || '5m');
  if (!VALID_TIMEFRAMES.has(timeframe)) {
    return res.status(400).json({ error: { code: 'INVALID_TIMEFRAME', message: `Unsupported timeframe: ${timeframe}` } });
  }
  const refresh = req.query.refresh === '1';
  const analysis = await liveAnalyst.analyzeSymbol(sym, timeframe, { refresh, readOnly: true });
  res.json({ data: analysis });
}));

apiRouter.get('/analysis/:symbol/ai-brief', asyncHandler(async (req, res) => {
  const sym = validateSymbolParam(req.params.symbol);
  if (!sym) return res.status(400).json({ error: { code: 'INVALID_SYMBOL', message: 'Invalid symbol' } });
  const timeframe = String(req.query.timeframe || '5m');
  if (!VALID_TIMEFRAMES.has(timeframe)) {
    return res.status(400).json({ error: { code: 'INVALID_TIMEFRAME', message: `Unsupported timeframe: ${timeframe}` } });
  }

  const analysis = await liveAnalyst.analyzeSymbol(sym, timeframe, { refresh: req.query.refresh === '1', readOnly: true });
  const headlines = await newsIntel.getHeadlines({ symbols: [sym], limit: 5 });
  const embargo = calendarService.checkEmbargo(Date.now(), 'USD');
  const portfolio = paperBroker.getPortfolio();

  const sig = analysis.signal || {};
  const ind = analysis.indicators || {};
  const plan = sig.tradePlan;
  const orb = analysis.dayTrader?.orb;

  const markdown = [
    `# Live Market Analysis Brief: ${sym} (${timeframe})`,
    `**Timestamp:** ${new Date(analysis.asOf).toISOString()} | **Mode:** ${analysis.dataMode} | **Data Health:** ${analysis.dataHealth}/100`,
    `**Current Price:** ${analysis.currentPrice} | **Structure Trend:** ${analysis.structure?.trend} | **HTF Bias (${analysis.htfBias?.trend || 'N/A'}):** ${analysis.htfBias?.bias?.toUpperCase() || 'NEUTRAL'}`,
    ``,
    `## 1. Algorithmic Signal & Confluence`,
    `- **Signal State:** ${sig.state} (${sig.direction?.toUpperCase() || 'NEUTRAL'})`,
    `- **Confluence Score:** ${sig.score ?? 0}/100 | **Confidence:** ${sig.confidence ?? 0}%`,
    `- **Ledger Hash (SHA-256):** \`${sig.eventHash || 'N/A'}\``,
    sig.risks?.length ? `- **Risks / Vetoes:** ${sig.risks.join('; ')}` : `- **Hard Vetoes:** None`,
    ``,
    `## 2. Quantitative Indicators & S/R Levels`,
    `- EMA(20): ${ind.ema20} | EMA(50): ${ind.ema50} | SMA(20): ${ind.sma20}`,
    `- RSI(14): ${ind.rsi14} | ADX(14): ${ind.adx14} | ATR(14): ${ind.atr14}`,
    `- VWAP: ${ind.vwap} | RVOL: ${ind.rvol}x | VSA: ${ind.vsaSignal}`,
    `- Nearest Support: ${analysis.structure?.nearestSupport?.level ?? 'N/A'} | Nearest Resistance: ${analysis.structure?.nearestResistance?.level ?? 'N/A'}`,
    ``,
    `## 3. SMC Zones & Opening Range`,
    `- **Opening Range (ORB):** ${orb?.status} (Range: ${orb?.orLow} – ${orb?.orHigh}, Mid: ${orb?.orMid})`,
    `- **Order Blocks (${analysis.smc?.orderBlocks?.length || 0}):** ${(analysis.smc?.orderBlocks || []).map(o => `${o.direction.toUpperCase()} [${o.zone?.low}–${o.zone?.high}] (${o.state})`).join(', ') || 'None nearby'}`,
    `- **Fair Value Gaps (${analysis.smc?.fvgs?.length || 0}):** ${(analysis.smc?.fvgs || []).map(f => `${f.direction.toUpperCase()} CE ${f.consequentEncroachment}`).join(', ') || 'None open'}`,
    `- **Dealing Range:** ${analysis.smc?.dealingRange ? `${analysis.smc.dealingRange.zone} (Eq: ${analysis.smc.dealingRange.equilibrium})` : 'N/A'}`,
    ``,
    `## 4. Exit Plan & Sizing`,
    plan ? `- **Side:** ${plan.side} | **Entry:** ${plan.entry} | **Stop (${plan.stopSource}):** ${plan.stopLoss} | **Target (${plan.targetR}R):** ${plan.takeProfit}` : `- Abstention active: No executable trade plan (${sig.state}).`,
    plan?.sizing && !plan.sizing.rejected ? `- **Calculated Size:** ${plan.sizing.lots} units | **Max Risk:** $${plan.sizing.actualRisk} | **Target Reward:** $${plan.sizing.potentialReward}` : '',
    ``,
    `## 5. Supporting Reasons vs Opposing Contradictions`,
    ...(sig.reasons || []).map(r => `- [SUPPORT • ${r.group}] ${r.text}`),
    ...(sig.contradictions || []).map(c => `- [OPPOSING • ${c.group}] ${c.text}`),
    ``,
    `## 6. News Headlines & Portfolio Context`,
    `- **USD Calendar Embargo:** ${embargo.active ? embargo.banner : 'Clear'}`,
    `- **Paper Portfolio Equity:** $${portfolio.equity} (Cash: $${portfolio.cash}, Open Positions: ${portfolio.positions.length})`,
    ...headlines.slice(0, 4).map(h => `- [${h.tags.join(',') || 'news'}] ${h.title}`)
  ].filter(Boolean).join('\n');

  res.json({
    data: { symbol: sym, timeframe, markdown, structured: analysis, news: headlines, embargo }
  });
}));

apiRouter.get('/signals', (req, res) => {
  const activeAnalyses = db.getAllAnalyses()
    .map(a => ({
      symbol: a.symbol,
      timeframe: a.timeframe,
      currentPrice: a.currentPrice,
      trend: a.structure?.trend,
      dataMode: a.dataMode,
      ...a.signal
    }))
    .sort((a, b) => (b.score || 0) - (a.score || 0));

  const ledgerEvents = db.getSignalEvents().slice(-100).reverse();
  res.json({ data: activeAnalyses, ledgerEvents });
});

apiRouter.get('/ledger/verify', (req, res) => {
  const events = db.getSignalEvents();
  const audit = verifySignalChain(events);
  res.json(audit);
});

// 4B. Multi-Asset Algo Scanner
apiRouter.get('/scanner/scan', asyncHandler(async (req, res) => {
  const { assetClass = 'ALL', timeframe = '5m', symbols } = req.query;
  const tf = VALID_TIMEFRAMES.has(String(timeframe)) ? String(timeframe) : '5m';
  const symbolList = symbols ? String(symbols).split(',').map(validateSymbolParam).filter(Boolean) : null;
  const scanResult = await scannerService.scan({ symbols: symbolList, assetClass, timeframe: tf });
  res.json({ data: scanResult });
}));

// 4C. Intraday Time Machine & Auto-Trader Bot Controls
apiRouter.post('/timemachine/run', requireOperatorAuth, asyncHandler(async (req, res) => {
  const { symbol, entry, stop, target, side = 'buy', replays = 10000, seed = 19, barsRemaining = 36 } = req.body || {};
  const sym = validateSymbolParam(symbol);
  if (!sym || entry == null || stop == null || target == null) {
    return res.status(400).json({ error: { code: 'INVALID_PARAMS', message: 'valid symbol, entry, stop, and target are required' } });
  }
  const result = await liveAnalyst.runTimeMachine({ symbol: sym, entry, stop, target, side, replays, seed, barsRemaining });
  res.json({ data: result });
}));

apiRouter.get('/autotrader/status', (req, res) => {
  res.json({ data: autoTrader.getStatus() });
});

apiRouter.put('/autotrader/config', requireOperatorAuth, (req, res) => {
  const updated = autoTrader.updateConfig(req.body || {});
  res.json({ data: updated });
});

apiRouter.post('/autotrader/toggle', requireOperatorAuth, (req, res) => {
  const enabled = req.body?.enabled !== undefined ? Boolean(req.body.enabled) : !autoTrader.getConfig().enabled;
  autoTrader.setEnabled(enabled);
  res.json({ data: autoTrader.getStatus() });
});

// 4D. Risk Firewall & Paper Execution Desk
apiRouter.get('/risk/config', (req, res) => {
  res.json({ data: riskFirewall.getConfig() });
});

apiRouter.put('/risk/config', requireOperatorAuth, (req, res) => {
  try {
    const updated = riskFirewall.updateConfig(req.body || {});
    res.json({ data: updated });
  } catch (err) {
    res.status(400).json({ error: { code: 'INVALID_RISK_CONFIG', message: err.message } });
  }
});

apiRouter.post('/risk/size', (req, res) => {
  try {
    const { symbol, side = 'BUY', entry, stopLoss, takeProfit } = req.body || {};
    const sym = validateSymbolParam(symbol);
    if (!sym) return res.status(400).json({ error: { code: 'INVALID_SYMBOL', message: 'Valid symbol required' } });

    const tick = db.getLatestTick(sym);
    const sized = riskFirewall.sizeOrder({
      symbol: sym,
      side,
      entry: Number(entry),
      stopLoss: Number(stopLoss),
      takeProfit: takeProfit != null && takeProfit !== '' ? Number(takeProfit) : null,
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

apiRouter.post('/paper/orders', requireOperatorAuth, (req, res) => {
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

apiRouter.post('/paper/positions/:id/close', requireOperatorAuth, (req, res) => {
  try {
    // Ignores arbitrary client exitPrice; closes strictly at live mark price
    const result = paperBroker.closePosition(req.params.id, null, 'MANUAL_CLOSE');
    res.json({ data: result });
  } catch (err) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: err.message } });
  }
});

apiRouter.post('/paper/flatten', requireOperatorAuth, (req, res) => {
  const result = paperBroker.flattenAll();
  res.json({ data: result });
});

// 4E. News & SEC Fundamentals Intelligence
apiRouter.get('/news', asyncHandler(async (req, res) => {
  const symbols = req.query.symbols
    ? String(req.query.symbols).split(',').map(validateSymbolParam).filter(Boolean)
    : ['BTCUSDT', 'XAUUSD', 'TSLA', 'NVDA', 'AAPL'];
  const headlines = await newsIntel.getHeadlines({ symbols });
  res.json({ data: headlines });
}));

apiRouter.get('/analyst/facts/:symbol', asyncHandler(async (req, res) => {
  const sym = validateSymbolParam(req.params.symbol);
  if (!sym) return res.status(400).json({ error: { code: 'INVALID_SYMBOL', message: 'Invalid symbol' } });
  const result = await newsIntel.getCompanyFacts(sym);
  res.json({ data: result });
}));

// 5. Trade Journal & Behavioral Analytics
function sanitizeTradeInput(body = {}) {
  const out = {};
  const allowed = [
    'symbol', 'side', 'entryPrice', 'exitPrice', 'stopLoss', 'takeProfit', 'lots',
    'pnl', 'rMultiple', 'mistakes', 'planFollowed', 'slMoved', 'widenedStop',
    'slRemoved', 'confluenceScore', 'notes', 'source', 'setupContext', 'closedAt', 'timestamp'
  ];
  for (const k of allowed) {
    if (body[k] !== undefined) out[k] = body[k];
  }
  if (out.symbol) out.symbol = String(out.symbol).toUpperCase().trim();
  if (out.side) out.side = String(out.side).toUpperCase().trim();
  return out;
}

apiRouter.get('/trades', (req, res) => {
  let trades = db.getTrades();
  const { symbol, quadrant, mistake, limit } = req.query;

  if (symbol) trades = trades.filter(t => t.symbol === String(symbol).toUpperCase());
  if (quadrant) trades = trades.filter(t => t.quality?.quadrant === quadrant);
  if (mistake) trades = trades.filter(t => Array.isArray(t.mistakes) && t.mistakes.includes(mistake));
  if (limit) trades = trades.slice(-Math.min(500, Number(limit) || 100));

  res.json({ data: trades });
});

apiRouter.get('/trades/export', (req, res) => {
  const format = req.query.format || 'json';
  const trades = db.getTrades();
  const exported = journalService.exportTrades(trades, format);

  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="trades.csv"');
    return res.send(exported);
  }
  res.json({ data: exported });
});

apiRouter.post('/trades/import', requireOperatorAuth, (req, res) => {
  try {
    const imported = journalService.importTradesCsv(req.body?.csv || '');
    res.status(201).json({ data: { importedCount: imported.length, trades: imported } });
  } catch (err) {
    res.status(400).json({ error: { code: 'IMPORT_ERROR', message: err.message } });
  }
});

apiRouter.get('/trades/:id', (req, res) => {
  const trade = db.getTrade(req.params.id);
  if (!trade) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Trade not found' } });
  res.json({ data: trade });
});

apiRouter.post('/trades', requireOperatorAuth, (req, res) => {
  const tradeData = sanitizeTradeInput(req.body || {});
  if (!tradeData.symbol || !tradeData.side || !Number.isFinite(Number(tradeData.entryPrice))) {
    return res.status(400).json({ error: { code: 'INVALID_PAYLOAD', message: 'symbol, side, and finite entryPrice are required' } });
  }
  const quality = journalService.evaluateTradeQuality(tradeData);
  const saved = db.saveTrade({ ...tradeData, quality });
  res.status(201).json({ data: saved });
});

apiRouter.put('/trades/:id', requireOperatorAuth, (req, res) => {
  const existing = db.getTrade(req.params.id);
  if (!existing) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Trade not found' } });

  const updates = sanitizeTradeInput(req.body || {});
  const merged = { ...existing, ...updates };
  merged.quality = journalService.evaluateTradeQuality(merged);

  const updated = db.updateTrade(req.params.id, merged);
  res.json({ data: updated });
});

apiRouter.post('/trades/:id/attachments', requireOperatorAuth, (req, res) => {
  const trade = db.getTrade(req.params.id);
  if (!trade) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Trade not found' } });

  const { filename, url, type } = req.body || {};
  const attachments = Array.isArray(trade.attachments) ? [...trade.attachments] : [];
  attachments.push({
    id: attachments.length + 1,
    filename: String(filename || 'chart_snapshot.png').slice(0, 120),
    url: typeof url === 'string' && /^(https?:\/\/|data:image\/)/i.test(url) ? url.slice(0, 200000) : '',
    type: String(type || 'IMAGE').slice(0, 30),
    uploadedAt: Date.now()
  });

  const updated = db.updateTrade(req.params.id, { attachments });
  res.status(201).json({ data: updated });
});

apiRouter.get('/analytics/journal', (req, res) => {
  const trades = db.getTrades();
  const analytics = journalService.getAnalytics(trades);
  res.json({ data: analytics, mistakesTaxonomy: MISTAKES_TAXONOMY });
});

// 6. Macro Intelligence & Real Intermarket Correlations
apiRouter.get('/macro/xauusd-dashboard', (req, res) => {
  const latestXau = db.getLatestTick('XAUUSD');
  const goldPrice = Number(req.query.goldPrice) || latestXau?.price || null;
  const silverPrice = req.query.silverPrice ? Number(req.query.silverPrice) : null;
  const dashboard = macroService.getXauusdDashboard(goldPrice, silverPrice);
  const embargo = calendarService.checkEmbargo(Date.now(), 'USD');
  res.json({ data: { ...dashboard, embargo } });
});

apiRouter.get('/macro/correlations', (req, res) => {
  res.json({ data: macroService.getCorrelations() });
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

// 7. Live Economic Calendar & Blackout Embargoes
apiRouter.get('/economic-calendar', (req, res) => {
  const { currency, impact, from, to, limit } = req.query;
  const events = calendarService.getEvents({
    currency,
    impact,
    from: from ? Number(from) : 0,
    to: to ? Number(to) : Infinity,
    limit: limit ? Number(limit) : 60
  });
  const embargo = calendarService.checkEmbargo(Date.now(), currency || 'USD');
  res.json({ data: events, source: calendarService.source, embargo });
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

apiRouter.post('/alerts/rules', requireOperatorAuth, (req, res) => {
  const created = alertService.createRule(req.body || {});
  res.status(201).json({ data: created });
});

apiRouter.delete('/alerts/rules/:id', requireOperatorAuth, (req, res) => {
  const deleted = alertService.deleteRule(req.params.id);
  res.json({ success: deleted });
});

apiRouter.post('/alerts/rules/:id/test', requireOperatorAuth, (req, res) => {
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

// 9. Backtest Runner & Genuine Forward-vs-Backtest Drift Analysis
apiRouter.post('/research/backtest', asyncHandler(async (req, res) => {
  const sym = validateSymbolParam(req.body?.symbol || 'BTCUSDT') || 'BTCUSDT';
  const tf = VALID_TIMEFRAMES.has(String(req.body?.timeframe)) ? String(req.body.timeframe) : '5m';
  let candles = db.getCandles(sym, tf, 500);
  if (candles.length < 60) {
    candles = await providerRegistry.fetchHistoricalWithFailover({ symbol: sym, timeframe: tf, limit: 300 });
  }
  if (candles.length < 40) {
    return res.status(400).json({ error: { code: 'INSUFFICIENT_CANDLES', message: `Need at least 40 real candles for ${sym} ${tf}` } });
  }

  const bt = new BacktestEngine({ symbol: sym, timeframe: tf, candles, initialCapital: 25000 });
  const result = bt.run((view) => {
    const bars = view.getBars();
    if (bars.length < 30) return null;
    const closes = bars.map(b => b.close);
    const ema20 = calculateEMA(closes, 20);
    const atr = calculateATR(bars, 14);
    const idx = closes.length - 1;
    const prev = idx - 1;
    if (!ema20[idx] || !ema20[prev] || !atr[idx]) return null;
    if (closes[prev] <= ema20[prev] && closes[idx] > ema20[idx]) {
      return { signal: 'BUY', stopLoss: closes[idx] - 1.5 * atr[idx], takeProfit: closes[idx] + 3.0 * atr[idx], lots: 0.1 };
    }
    if (closes[prev] >= ema20[prev] && closes[idx] < ema20[idx]) {
      return { signal: 'SELL', stopLoss: closes[idx] + 1.5 * atr[idx], takeProfit: closes[idx] - 3.0 * atr[idx], lots: 0.1 };
    }
    return null;
  });

  res.json({ data: result });
}));

apiRouter.get('/research/drift', (req, res) => {
  const sym = validateSymbolParam(req.query.symbol || 'BTCUSDT') || 'BTCUSDT';
  const tf = VALID_TIMEFRAMES.has(String(req.query.timeframe)) ? String(req.query.timeframe) : '5m';
  const candles = db.getCandles(sym, tf, 500);

  let backtestReturns = [];
  if (candles.length >= 40) {
    const bt = new BacktestEngine({ symbol: sym, timeframe: tf, candles, initialCapital: 25000 });
    const resBt = bt.run((view) => {
      const bars = view.getBars();
      if (bars.length < 25) return null;
      const closes = bars.map(b => b.close);
      const ema10 = calculateEMA(closes, 10);
      const atr = calculateATR(bars, 14);
      const idx = closes.length - 1;
      const prev = idx - 1;
      if (!ema10[idx] || !ema10[prev] || !atr[idx]) return null;
      if (closes[prev] <= ema10[prev] && closes[idx] > ema10[idx]) {
        return { signal: 'BUY', stopLoss: closes[idx] - 1.2 * atr[idx], takeProfit: closes[idx] + 2.4 * atr[idx], lots: 0.1 };
      }
      if (closes[prev] >= ema10[prev] && closes[idx] < ema10[idx]) {
        return { signal: 'SELL', stopLoss: closes[idx] + 1.2 * atr[idx], takeProfit: closes[idx] - 2.4 * atr[idx], lots: 0.1 };
      }
      return null;
    });
    backtestReturns = resBt.trades.map(t => t.rMultiple);
  }

  const trades = db.getTrades().filter(t => t.rMultiple !== null && t.rMultiple !== undefined && Number.isFinite(Number(t.rMultiple)));
  const forwardReturns = trades.map(t => Number(t.rMultiple));

  if (backtestReturns.length < 10) {
    return res.json({
      data: {
        status: forwardReturns.length === 0 ? 'INSUFFICIENT_FORWARD_DATA' : 'INSUFFICIENT_BACKTEST_HISTORY',
        driftDetected: false,
        baselineSource: 'LIVE_BACKTEST_PENDING',
        forwardTrades: forwardReturns.length,
        backtestBaseline: { tradesCount: backtestReturns.length, expectancy: 0, stdDev: 0 },
        statistics: { cusumSeries: [], cusumThreshold: 0, cusumAlarmTriggered: false },
        alertMessage: `Collected ${backtestReturns.length}/10 real backtest trades on ${sym} (${tf}) and ${forwardReturns.length} closed forward trades.`
      }
    });
  }

  const analysis = DriftDetector.analyzeDrift(backtestReturns, forwardReturns);
  res.json({
    data: {
      ...analysis,
      baselineSource: `LIVE_BACKTEST_${sym}_${tf}`,
      forwardTrades: forwardReturns.length
    }
  });
});

// 10. Grounded AI Layer
apiRouter.post('/ai/challenge-setup', (req, res) => {
  try {
    const analysis = aiService.challengeSetup(req.body || {});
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
    const postMortem = aiService.conductPostMortem(req.body || {});
    res.json({ data: postMortem });
  } catch (err) {
    res.status(400).json({ error: { code: 'POST_MORTEM_ERROR', message: err.message } });
  }
});

apiRouter.post('/ai/chat', (req, res) => {
  try {
    const result = aiService.chat(req.body || {});
    res.json({ data: result });
  } catch (err) {
    res.status(400).json({ error: { code: 'CHAT_ERROR', message: err.message } });
  }
});
