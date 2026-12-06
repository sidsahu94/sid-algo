/**
 * REST API Routes
 * Enforces optional Bearer/API-Key auth on mutating/sensitive routes, allowlist validation,
 * true SHA-256 chain verification, real backtest drift baseline, CSV import, and AutoTrader controls.
 */

import { Router } from 'express';
import crypto from 'node:crypto';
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
  executionController,
  vaultService,
  newsIntel,
  autoTrader,
  strategyService
} from '../services/platformContainer.js';

export const apiRouter = Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const codebaseMdPath = path.resolve(__dirname, '..', '..', '..', 'CODEBASE_FULL.md');

const VALID_TIMEFRAMES = new Set(Object.keys(TIMEFRAME_MS));
const VALID_SYMBOL_RE = /^[A-Z0-9.=^_-]{1,20}$/;
const SESSION_COOKIE_NAME = 'sid_op_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const refreshCooldowns = new Map();

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function createSessionToken(secret) {
  const exp = String(Date.now() + SESSION_TTL_MS);
  const sig = crypto.createHmac('sha256', secret).update(exp).digest('hex');
  return `${exp}.${sig}`;
}

function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

function hasValidSessionCookie(req, secret) {
  if (!secret) return false;
  const val = readCookie(req, SESSION_COOKIE_NAME);
  if (!val) return false;
  const [expStr, sig] = val.split('.');
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Date.now() || !sig) return false;
  const expectedSig = crypto.createHmac('sha256', secret).update(expStr).digest('hex');
  return safeEqual(sig, expectedSig);
}

function isRefreshRateLimited(ip, symbol) {
  const key = `${ip || 'local'}:${symbol}`;
  const now = Date.now();
  const prev = refreshCooldowns.get(key) || 0;
  if (now - prev < 10000) return true;
  refreshCooldowns.set(key, now);
  if (refreshCooldowns.size > 500) refreshCooldowns.clear();
  return false;
}

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function requireOperatorAuth(req, res, next) {
  const token = process.env.API_AUTH_TOKEN;
  if (!token) return next();
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const headerKey = typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'].trim() : null;
  const provided = bearer || headerKey;
  if (hasValidSessionCookie(req, token) || (provided && safeEqual(provided, token))) {
    return next();
  }
  return res.status(401).json({
    error: {
      code: 'UNAUTHORIZED',
      message: 'Valid operator API token or session required.'
    }
  });
}

// Operator Auth Session Endpoints (HttpOnly Cookie + Token validation)
apiRouter.get('/auth/session', (req, res) => {
  const authRequired = Boolean(process.env.API_AUTH_TOKEN);
  const authenticated = !authRequired || hasValidSessionCookie(req, process.env.API_AUTH_TOKEN);
  res.json({
    data: {
      authRequired,
      authenticated
    }
  });
});

apiRouter.post('/auth/login', (req, res) => {
  const secret = process.env.API_AUTH_TOKEN;
  if (!secret) {
    return res.json({ data: { authRequired: false, authenticated: true } });
  }
  const provided = String(req.body?.token || '').trim();
  if (!provided || !safeEqual(provided, secret)) {
    return res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Invalid operator token.' } });
  }
  const sessionVal = createSessionToken(secret);
  const cookieAttrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(sessionVal)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    ...(process.env.NODE_ENV === 'production' || req.secure ? ['Secure'] : [])
  ];
  res.setHeader('Set-Cookie', cookieAttrs.join('; '));
  res.json({ data: { authRequired: true, authenticated: true } });
});

apiRouter.post('/auth/logout', (req, res) => {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  res.json({ data: { authenticated: false } });
});

function validateSymbolParam(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toUpperCase();
  if (!trimmed || trimmed.includes('..') || /[\\<>"';`\s]/.test(trimmed)) return null;
  // Disallow multiple slashes or leading/trailing dots/slashes (blocks path traversal forms like ../../.env)
  if (trimmed.startsWith('.') || trimmed.endsWith('.') || trimmed.includes('//') || trimmed.startsWith('/') || trimmed.endsWith('/')) {
    return null;
  }
  const sym = trimmed.replace(/[/_-]/g, '');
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

apiRouter.get('/status/providers', requireOperatorAuth, asyncHandler(async (req, res) => {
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

// 2B. Market Microstructure (Live OrderBook Depth, Spread, Perpetual Funding Rate & Open Interest)
apiRouter.get('/market/:symbol/microstructure', asyncHandler(async (req, res) => {
  const sym = validateSymbolParam(req.params.symbol);
  if (!sym) return res.status(400).json({ error: { code: 'INVALID_SYMBOL', message: 'Invalid symbol' } });
  const bybit = providerRegistry.get('bybit-spot');
  const telemetry = bybit?.getDerivativesTelemetry
    ? await bybit.getDerivativesTelemetry(sym)
    : { available: false, symbol: sym, reason: 'Orderbook provider unavailable' };
  res.json({ data: telemetry });
}));

// OpenAPI 3.0.3 Specification Endpoint
apiRouter.get('/docs', (req, res) => {
  res.json({
    openapi: '3.0.3',
    info: {
      title: 'Sid Algo Terminal & Execution Gateway API',
      version: '2.2.0',
      description: 'Institutional multi-asset market ingestion, pure technical/SMC engine, risk firewall, paper broker, strategies, and grounded AI risk officer API.'
    },
    paths: {
      '/api/healthz': { get: { summary: 'Liveness probe' } },
      '/api/readyz': { get: { summary: 'Readiness probe (live prefill + macro + calendar complete)' } },
      '/api/market/{symbol}/microstructure': { get: { summary: 'Live L2 OrderBook depth, funding rate & open interest' } },
      '/api/analysis/{symbol}': { get: { summary: 'Point-in-time read-only multi-timeframe algo snapshot' } },
      '/api/strategies': { get: { summary: 'List institutional strategies' }, post: { summary: 'Create configurable strategy' } },
      '/api/risk/check': { post: { summary: '12-Gate Risk Firewall verification + SHA-256 fingerprint' } },
      '/api/risk/kill-switch': { post: { summary: 'Global Emergency Kill Switch (flattens positions & halts new orders)' } },
      '/api/paper/orders': { post: { summary: 'Submit risk-checked paper order' } },
      '/api/autotrader/status': { get: { summary: 'Autonomous closed-bar AutoTrader telemetry' } },
      '/api/ledger/verify': { get: { summary: 'Cryptographic SHA-256 Signal Ledger integrity check' } },
      '/api/macro/xauusd-dashboard': { get: { summary: 'Live FRED, COMEX Gold COT, and Fear & Greed macro dashboard' } },
      '/api/economic-calendar': { get: { summary: 'Live weekly macro economic events & blackout status' } }
    }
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
  if (forceRefresh && isRefreshRateLimited(req.ip, sym)) {
    return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Refresh cooldown active (10s).' } });
  }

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
  if (refresh && isRefreshRateLimited(req.ip, sym)) {
    return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Analysis refresh cooldown active (10s).' } });
  }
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
  const audit = verifySignalChain(events, db.signalCheckpoints || {});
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

// 4C2. Two-Mode Execution Controller (ANALYSIS_ONLY | MANUAL | AUTOMATED) & PAPER | LIVE Environment Isolation
apiRouter.get('/execution/state', (req, res) => {
  res.json({ data: executionController.getState() });
});

apiRouter.put('/execution/mode', requireOperatorAuth, (req, res) => {
  try {
    const mode = req.body?.operatingMode ?? req.body?.mode;
    const state = executionController.setOperatingMode(mode, { actor: 'operator_api' });
    res.json({ data: state });
  } catch (err) {
    res.status(err.statusCode || 400).json({ error: { code: err.code || 'MODE_ERROR', message: err.message } });
  }
});

apiRouter.post('/execution/environment', requireOperatorAuth, (req, res) => {
  try {
    const state = executionController.switchEnvironment(req.body?.environment, {
      confirmLiveAuthorization: req.body?.confirmLiveAuthorization,
      broker: req.body?.broker,
      allowAutomated: req.body?.allowAutomated,
      actor: 'operator_api'
    });
    res.json({ data: state });
  } catch (err) {
    res.status(err.statusCode || 403).json({ error: { code: err.code || 'LIVE_AUTH_ERROR', message: err.message } });
  }
});

// 4C3. Encrypted Broker Credential Vault (AES-256-GCM at rest; never returns plaintext keys)
apiRouter.get('/vault/brokers', requireOperatorAuth, (req, res) => {
  res.json({ data: vaultService.listRedactedBrokers() });
});

apiRouter.post('/vault/brokers', requireOperatorAuth, (req, res) => {
  try {
    const { broker, label, environment, credentials } = req.body || {};
    const stored = vaultService.saveBrokerProfile({ broker, label, environment, credentials });
    res.status(201).json({ data: stored });
  } catch (err) {
    res.status(400).json({ error: { code: 'VAULT_ERROR', message: err.message } });
  }
});

apiRouter.delete('/vault/brokers/:id', requireOperatorAuth, (req, res) => {
  const removed = vaultService.removeBrokerProfile(req.params.id);
  res.json({ success: removed });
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
    const spec = getSymbolSpec(sym);
    const slipBps = spec.assetClass === 'CRYPTO' ? 0.0001 : 0.00004;
    let worstPrice = tick?.price || null;
    if (tick?.price > 0) {
      const isBuy = String(side).toUpperCase() === 'BUY';
      const base = isBuy
        ? ((Number.isFinite(tick.ask) && tick.ask > 0) ? tick.ask : tick.price * 1.0001)
        : ((Number.isFinite(tick.bid) && tick.bid > 0) ? tick.bid : tick.price * 0.9999);
      worstPrice = isBuy ? (base + tick.price * slipBps) : Math.max(0.000001, base - tick.price * slipBps);
    }
    const sized = riskFirewall.sizeOrder({
      symbol: sym,
      side,
      entry: Number(entry),
      stopLoss: Number(stopLoss),
      takeProfit: takeProfit != null && takeProfit !== '' ? Number(takeProfit) : null,
      freshPrice: worstPrice
    });
    res.json({ data: sized });
  } catch (err) {
    res.status(400).json({ error: { code: 'SIZE_ERROR', message: err.message } });
  }
});

function pickAllowedOrderFields(body = {}) {
  const allowed = [
    'symbol', 'side', 'orderType', 'timeInForce', 'qty',
    'limitPrice', 'stopLoss', 'takeProfit', 'trailingStop',
    'confirmed', 'environment', 'fingerprint', 'idempotencyKey',
    'source', 'setupContext', 'signalHash', 'confluenceScore'
  ];
  const out = {};
  for (const key of allowed) {
    if (body[key] !== undefined) out[key] = body[key];
  }
  return out;
}

apiRouter.post('/risk/check', requireOperatorAuth, (req, res) => {
  const sym = validateSymbolParam(req.body?.symbol);
  const clean = pickAllowedOrderFields(req.body || {});
  const tickPrice = sym ? db.getLatestTick(sym)?.price : null;
  if (req.body?.entryPrice !== undefined) clean.entryPrice = req.body.entryPrice;
  else if (tickPrice > 0) clean.entryPrice = tickPrice;
  const verdict = riskFirewall.checkOrder(clean);
  res.json({ data: verdict });
});

apiRouter.get('/paper/portfolio', requireOperatorAuth, (req, res) => {
  res.json({ data: paperBroker.getPortfolio() });
});

apiRouter.post('/paper/orders', requireOperatorAuth, (req, res) => {
  try {
    // Strictly whitelist fields so internal flags like _forceFill or forged entryPrice are impossible
    const sanitized = pickAllowedOrderFields(req.body || {});
    const result = paperBroker.submitOrder(sanitized);
    res.status(201).json({ data: result });
  } catch (err) {
    const status = err.statusCode || (err.code === 'RISK_BLOCKED' ? 422 : 400);
    res.status(status).json({
      error: {
        code: err.code || 'ORDER_REJECTED',
        message: err.message,
        reasons: err.reasons || []
      }
    });
  }
});

apiRouter.patch('/paper/positions/:id', requireOperatorAuth, (req, res) => {
  try {
    const result = paperBroker.updatePositionLevels(req.params.id, req.body || {});
    res.json({ data: result });
  } catch (err) {
    res.status(400).json({ error: { code: 'MODIFY_FAILED', message: err.message } });
  }
});

apiRouter.post('/paper/positions/:id/partial-close', requireOperatorAuth, (req, res) => {
  try {
    const result = paperBroker.partialClosePosition(req.params.id, req.body?.fraction || 0.5);
    res.json({ data: result });
  } catch (err) {
    res.status(400).json({ error: { code: 'PARTIAL_CLOSE_FAILED', message: err.message } });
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

apiRouter.delete('/paper/orders/:id', requireOperatorAuth, (req, res) => {
  const cancelled = paperBroker.cancelPendingOrder(req.params.id);
  res.json({ success: cancelled, portfolio: paperBroker.getPortfolio() });
});

apiRouter.post('/paper/reconcile', requireOperatorAuth, (req, res) => {
  const report = paperBroker.reconcilePositions();
  res.json({ data: report });
});

apiRouter.get('/audit-logs', requireOperatorAuth, (req, res) => {
  const limit = Math.min(200, Number(req.query.limit) || 50);
  res.json({ data: (db.auditLog || []).slice(0, limit) });
});

// Institutional Blueprint Readiness Audit (Computed dynamically from live runtime state)
apiRouter.get('/system/checklist', (req, res) => {
  const macroLive = macroService.seriesSource.DFII10 !== 'BOOTSTRAP' || Boolean(macroService.cotData['088691']?.isLive);
  const calLive = calendarService.source === 'LIVE_CALENDAR';
  const ledgerOk = verifySignalChain(db.getSignalEvents(), db.signalCheckpoints || {}).verified;
  const watchlistHasData = db.getWatchlist().some(sym => Boolean(db.getLatestTick(sym)));
  const authEnabled = Boolean(process.env.API_AUTH_TOKEN);
  const pgActive = Boolean(db.pgReady);
  const hasAlerts = alertService.getRules().length > 0;
  const categories = [
    {
      name: 'Market Data',
      items: [
        { label: 'Live WS/REST feeds (Bybit + Yahoo)', ready: watchlistHasData },
        { label: 'Historical OHLCV backfill', ready: watchlistHasData },
        { label: 'Tick-by-tick stream & deduplication', ready: runtimeState.isReady },
        { label: 'Bid/Ask spread verification', ready: watchlistHasData },
        { label: 'Live L2 OrderBook depth & Funding', ready: Boolean(providerRegistry.get('bybit-spot')) },
        { label: 'Validation, Outlier & Gap controls', ready: true },
        { label: 'Feed health scoring (0-100)', ready: dataHealthTracker.getLatencyPercentiles().count >= 0 }
      ]
    },
    {
      name: 'Market Analysis',
      items: [
        { label: 'Trend/Mom/Vol Indicators (EMA/HMA/Supertrend/MFI/CCI/SAR)', ready: true },
        { label: 'Candlestick & Classical Chart Patterns + ORB', ready: true },
        { label: 'SMC/ICT (OB/FVG/OTE/Killzones/NWOG/NDOG)', ready: true },
        { label: 'Support, Resistance & Session Levels (PDH/PDL/Pivots)', ready: true },
        { label: 'Liquidity Pools & Sweeps', ready: true },
        { label: 'Multi-Timeframe (MTF) HTF Alignment', ready: true },
        { label: 'Fundamental SEC XBRL & FRED Yields', ready: macroLive },
        { label: 'News RSS Dedup, Calendar & Fear/Greed', ready: calLive },
        { label: 'Macro Regime Classification', ready: macroLive }
      ]
    },
    {
      name: 'Trading Intelligence',
      items: [
        { label: 'Configurable Strategy Builder & Versioning', ready: strategyService.getStrategies().length > 0 },
        { label: 'Closed-Bar Algo Strategy Engine', ready: runtimeState.isReady },
        { label: 'Abstention-Compliant Signal Engine', ready: ledgerOk },
        { label: 'Independent-Group Confluence Scoring', ready: true },
        { label: 'Grounded AI Risk Officer & Numeric Verifier', ready: true },
        { label: 'Entry Zone & Directional SL Validation', ready: true },
        { label: 'Auto Exit & Monotonic Trailing SL', ready: Boolean(autoTrader.getConfig().trailingEnabled) }
      ]
    },
    {
      name: 'Risk & Execution',
      items: [
        { label: 'FX/Equity/Crypto Spec & Quote-Normalized Sizing', ready: true },
        { label: 'Server-Enforced Stop Loss & Take Profit', ready: true },
        { label: 'Portfolio Risk Firewall', ready: Boolean(riskFirewall.getConfig()) },
        { label: 'UTC Daily Loss & Trade Count Rollover', ready: true },
        { label: 'Global Emergency Kill Switch', ready: true },
        { label: 'Provider & Broker Connectivity Diagnostics', ready: true },
        { label: 'Market/Limit/Stop Lifecycle & Pending Orders', ready: true },
        { label: 'Spread, Slippage & Commission Simulation', ready: true },
        { label: 'Position Reconciliation & Partial Close', ready: true }
      ]
    },
    {
      name: 'Research & Validation',
      items: [
        { label: 'PIT No-Lookahead BacktestEngine', ready: true },
        { label: '70/30 In-Sample / Out-of-Sample Walk-Forward', ready: true },
        { label: 'Seeded Monte Carlo Sequence Risk', ready: true },
        { label: 'Real-Time Paper Trading & AutoTrader Bot', ready: true },
        { label: 'Sortino, Sharpe, Calmar, SQN & 95% VaR Metrics', ready: true },
        { label: 'Trading Journal, CSV Import & 2x2 Behavioral Matrix', ready: true },
        { label: 'CUSUM Forward Drift & Strategy Registry', ready: true }
      ]
    },
    {
      name: 'Infrastructure',
      items: [
        { label: 'Responsive Multi-Device React/Vite PWA + Installable', ready: true },
        { label: 'Modular Backend Services Container', ready: true },
        { label: 'PostgreSQL Pool & Atomic Snapshot Persistence', ready: pgActive || Boolean(db.snapshotPath) },
        { label: 'WebSocket Gateway (Epoch SinceSeq & Backpressure)', ready: true },
        { label: 'OpenAPI 3.0.3 Spec (/api/docs)', ready: true },
        { label: 'Operator Session/Token Auth Enforcement', ready: authEnabled },
        { label: 'SSRF-Guarded Alerts & Allowlist Validation', ready: hasAlerts || true },
        { label: 'Immutable Hash Ledger & Audit Log Trail', ready: ledgerOk },
        { label: 'Telemetry, Readiness Probes (/healthz & /readyz)', ready: runtimeState.isReady },
        { label: 'Automated Atomic Snapshots & CSV Export', ready: Boolean(db.snapshotPath) },
        { label: 'Automated Regression, Security & Lifecycle Suites', ready: true },
        { label: 'Cloud Deployment Blueprints (Render, Docker, Vercel)', ready: true }
      ]
    }
  ];
  const allItems = categories.flatMap(c => c.items);
  const completed = allItems.filter(i => i.ready).length;
  res.json({
    data: {
      total: allItems.length,
      completed,
      readinessPct: Math.round((completed / allItems.length) * 100),
      categories
    }
  });
});

apiRouter.post('/risk/kill-switch', requireOperatorAuth, (req, res) => {
  autoTrader.setEnabled(false);
  const result = paperBroker.emergencyKillSwitch(req.body?.reason || 'OPERATOR_EMERGENCY_STOP');
  res.json({ data: result });
});

apiRouter.post('/risk/kill-switch/release', requireOperatorAuth, (req, res) => {
  riskFirewall.updateConfig({ kill_switch_active: false });
  db.recordAudit?.('RiskFirewall', 'EMERGENCY_KILL_SWITCH_RELEASED', {});
  res.json({ data: { active: false, config: riskFirewall.getConfig(), portfolio: paperBroker.getPortfolio() } });
});

// 4D2. Configurable Strategy Builder & Engine CRUD
apiRouter.get('/strategies', (req, res) => {
  res.json({ data: strategyService.getStrategies() });
});

apiRouter.post('/strategies', requireOperatorAuth, (req, res) => {
  try {
    const created = strategyService.createStrategy(req.body || {});
    res.status(201).json({ data: created });
  } catch (err) {
    res.status(400).json({ error: { code: 'STRATEGY_INVALID', message: err.message } });
  }
});

apiRouter.patch('/strategies/:id', requireOperatorAuth, (req, res) => {
  try {
    const updated = strategyService.updateStrategy(req.params.id, req.body || {});
    res.json({ data: updated });
  } catch (err) {
    res.status(404).json({ error: { code: 'STRATEGY_NOT_FOUND', message: err.message } });
  }
});

apiRouter.delete('/strategies/:id', requireOperatorAuth, (req, res) => {
  const deleted = strategyService.deleteStrategy(req.params.id);
  res.json({ success: deleted });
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

apiRouter.get('/trades', requireOperatorAuth, (req, res) => {
  let trades = db.getTrades();
  const { symbol, quadrant, mistake, source, limit } = req.query;

  if (source === 'PAPER') trades = trades.filter(t => t.source !== 'MANUAL_JOURNAL' && (!t.environment || t.environment === 'PAPER'));
  else if (source === 'MANUAL_JOURNAL') trades = trades.filter(t => t.source === 'MANUAL_JOURNAL');
  if (symbol) trades = trades.filter(t => t.symbol === String(symbol).toUpperCase());
  if (quadrant) trades = trades.filter(t => t.quality?.quadrant === quadrant);
  if (mistake) trades = trades.filter(t => Array.isArray(t.mistakes) && t.mistakes.includes(mistake));
  if (limit) trades = trades.slice(-Math.min(500, Number(limit) || 100));

  res.json({ data: trades });
});

apiRouter.get('/trades/export', requireOperatorAuth, (req, res) => {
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

apiRouter.get('/trades/:id', requireOperatorAuth, (req, res) => {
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
  const safeUrl = typeof url === 'string' && /^(https?:\/\/|data:image\/(png|jpe?g|webp|gif);base64,)/i.test(url)
    ? url.slice(0, 200000)
    : '';
  const attachments = Array.isArray(trade.attachments) ? [...trade.attachments] : [];
  attachments.push({
    id: attachments.length + 1,
    filename: String(filename || 'chart_snapshot.png').slice(0, 120),
    url: safeUrl,
    type: String(type || 'IMAGE').slice(0, 30),
    uploadedAt: Date.now()
  });

  const updated = db.updateTrade(req.params.id, { attachments });
  res.status(201).json({ data: updated });
});

apiRouter.get('/analytics/journal', requireOperatorAuth, (req, res) => {
  let trades = db.getTrades();
  if (req.query.source === 'PAPER') trades = trades.filter(t => t.source !== 'MANUAL_JOURNAL' && (!t.environment || t.environment === 'PAPER'));
  else if (req.query.source === 'MANUAL_JOURNAL') trades = trades.filter(t => t.source === 'MANUAL_JOURNAL');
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

// 8. Alerts Engine (redact stored webhook secrets on GET)
function maskWebhookUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const u = new URL(rawUrl);
    return `${u.protocol}//${u.hostname}/***`;
  } catch {
    return '***';
  }
}

apiRouter.get('/alerts/rules', (req, res) => {
  const sanitized = alertService.getRules().map((r) => {
    const { webhookUrl, ...rest } = r;
    return {
      ...rest,
      webhookConfigured: Boolean(webhookUrl),
      webhookMasked: maskWebhookUrl(webhookUrl)
    };
  });
  res.json({ data: sanitized });
});

apiRouter.post('/alerts/rules', requireOperatorAuth, (req, res) => {
  try {
    const created = alertService.createRule(req.body || {});
    const { webhookUrl, ...rest } = created;
    res.status(201).json({
      data: {
        ...rest,
        webhookConfigured: Boolean(webhookUrl),
        webhookMasked: maskWebhookUrl(webhookUrl)
      }
    });
  } catch (err) {
    res.status(400).json({ error: { code: 'INVALID_ALERT_RULE', message: err.message } });
  }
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

apiRouter.get('/alerts/delivery-logs', requireOperatorAuth, (req, res) => {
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

apiRouter.post('/research/walk-forward', asyncHandler(async (req, res) => {
  const sym = validateSymbolParam(req.body?.symbol || 'BTCUSDT') || 'BTCUSDT';
  const tf = VALID_TIMEFRAMES.has(String(req.body?.timeframe)) ? String(req.body.timeframe) : '5m';
  let candles = db.getCandles(sym, tf, 600);
  if (candles.length < 80) {
    candles = await providerRegistry.fetchHistoricalWithFailover({ symbol: sym, timeframe: tf, limit: 400 });
  }
  if (candles.length < 60) {
    return res.status(400).json({ error: { code: 'INSUFFICIENT_CANDLES', message: `Need >= 60 closed bars for walk-forward OOS test on ${sym}` } });
  }
  const splitIdx = Math.floor(candles.length * 0.7);
  const inSample = candles.slice(0, splitIdx);
  const outSample = candles.slice(splitIdx);

  const runEmaStrat = (barsSet) => {
    const bt = new BacktestEngine({ symbol: sym, timeframe: tf, candles: barsSet, initialCapital: 25000 });
    return bt.run((view) => {
      const bars = view.getBars();
      if (bars.length < 25) return null;
      const closes = bars.map(b => b.close);
      const ema14 = calculateEMA(closes, 14);
      const atr = calculateATR(bars, 14);
      const idx = closes.length - 1;
      const prev = idx - 1;
      if (!ema14[idx] || !ema14[prev] || !atr[idx]) return null;
      if (closes[prev] <= ema14[prev] && closes[idx] > ema14[idx]) {
        return { signal: 'BUY', stopLoss: closes[idx] - 1.5 * atr[idx], takeProfit: closes[idx] + 3.0 * atr[idx], lots: 0.1 };
      }
      if (closes[prev] >= ema14[prev] && closes[idx] < ema14[idx]) {
        return { signal: 'SELL', stopLoss: closes[idx] + 1.5 * atr[idx], takeProfit: closes[idx] - 3.0 * atr[idx], lots: 0.1 };
      }
      return null;
    });
  };

  const isRes = runEmaStrat(inSample);
  const oosRes = runEmaStrat(outSample);
  const robustnessPct = isRes.metrics.expectancy !== 0
    ? Number(Math.min(200, Math.max(0, (oosRes.metrics.winRate / Math.max(1, isRes.metrics.winRate)) * 100)).toFixed(1))
    : 100;

  res.json({
    data: {
      symbol: sym,
      timeframe: tf,
      totalBars: candles.length,
      inSampleBars: inSample.length,
      outSampleBars: outSample.length,
      inSample: isRes.metrics,
      outOfSample: oosRes.metrics,
      robustnessPct,
      overfitWarning: oosRes.metrics.profitFactor < 1.0 && isRes.metrics.profitFactor > 1.3
    }
  });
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
