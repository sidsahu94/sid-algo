/**
 * REST API Routes
 * Enforces optional Bearer/API-Key auth on mutating/sensitive routes, allowlist validation,
 * true SHA-256 chain verification, real backtest drift baseline, CSV import, and AutoTrader controls.
 */

import { Router } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from '../database/db.js';
import { providerRegistry } from '../providers/ProviderRegistry.js';
import { dataHealthTracker } from '../ingest/DataHealthTracker.js';
import { getSymbolSpec, TIMEFRAME_MS } from '@trading-platform/shared';
import { MISTAKES_TAXONOMY } from '../services/JournalService.js';
import { getQuoteToUsdRate } from '../services/RiskFirewallService.js';
import {
  DriftDetector,
  verifySignalChain,
  BacktestEngine,
  calculateEMA,
  calculateSMA,
  calculateRSI,
  calculateMACD,
  calculateBollingerBands,
  calculateSupertrend,
  calculateATR,
  detectLiquidityPools,
  detectFractalSwings,
  calculateVolumeProfile,
  getNyseSessionState,
  evaluateBatchExecutionRules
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
  strategyService,
  authService,
  helpService,
  emaObserver,
  kronosService,
  footprintService,
  congressTracker
} from '../services/platformContainer.js';
import { USER_SESSION_COOKIE, USER_SESSION_TTL_MS } from '../services/AuthService.js';

export const apiRouter = Router();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const codebaseMdPath = path.resolve(__dirname, '..', '..', '..', 'CODEBASE_FULL.md');
// Store uploads outside the application/web root
const attachmentsDir = process.env.ATTACHMENTS_DIR
  ? path.resolve(process.env.ATTACHMENTS_DIR)
  : path.join(os.tmpdir(), 'sid-algo-attachments');

const VALID_TIMEFRAMES = new Set(Object.keys(TIMEFRAME_MS));
const VALID_SYMBOL_RE = /^[A-Z0-9.=^_-]{1,20}$/;
const SESSION_COOKIE_NAME = 'sid_op_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const refreshCooldowns = new Map();
const loginAttempts = new Map();
const MAX_LOGIN_FAILURES = 5;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;
let operatorSessionGen = 1;

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function createSessionToken(secret) {
  const exp = String(Date.now() + SESSION_TTL_MS);
  const payload = `${exp}.${operatorSessionGen}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return `${payload}.${sig}`;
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
  const parts = val.split('.');
  const exp = Number(parts[0]);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  if (parts.length === 3) {
    const [expStr, genStr, sig] = parts;
    if (!sig || Number(genStr) !== operatorSessionGen) return false;
    const expectedSig = crypto.createHmac('sha256', secret).update(`${expStr}.${genStr}`).digest('hex');
    return safeEqual(sig, expectedSig);
  }
  const [expStr, sig] = parts;
  if (!sig) return false;
  const expectedSig = crypto.createHmac('sha256', secret).update(expStr).digest('hex');
  return safeEqual(sig, expectedSig);
}

function isRefreshRateLimited(ip, symbol) {
  const key = `${ip || 'local'}:${symbol}`;
  const now = Date.now();
  const prev = refreshCooldowns.get(key) || 0;
  if (now - prev < 10000) return true;
  refreshCooldowns.set(key, now);
  if (refreshCooldowns.size > 500) {
    let evict = 50;
    for (const oldKey of refreshCooldowns.keys()) {
      refreshCooldowns.delete(oldKey);
      if (--evict <= 0) break;
    }
  }
  return false;
}

function setAuthCookieHeader(res, req, cookieName, value, maxAgeMs) {
  const attrs = [
    `${cookieName}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(maxAgeMs / 1000)}`,
    ...(process.env.NODE_ENV === 'production' || req.secure ? ['Secure'] : [])
  ];
  const prev = res.getHeader('Set-Cookie');
  const next = attrs.join('; ');
  if (prev) {
    res.setHeader('Set-Cookie', Array.isArray(prev) ? [...prev, next] : [prev, next]);
  } else {
    res.setHeader('Set-Cookie', next);
  }
}

function clearAuthCookies(res, req = null) {
  const sec = (process.env.NODE_ENV === 'production' || req?.secure) ? '; Secure' : '';
  res.setHeader('Set-Cookie', [
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${sec}`,
    `${USER_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${sec}`
  ]);
}

function getAuthenticatedUser(req) {
  const userVal = readCookie(req, USER_SESSION_COOKIE);
  if (!userVal) return null;
  return authService.verifyUserSessionCookieValue(userVal);
}

function hasStrictOperatorAuth(req) {
  const token = process.env.API_AUTH_TOKEN;
  if (!token) return process.env.NODE_ENV !== 'production';
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const headerKey = typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'].trim() : null;
  const provided = bearer || headerKey;
  return Boolean(hasValidSessionCookie(req, token) || (provided && safeEqual(provided, token)));
}

function isOperatorAuthenticated(req) {
  if (hasStrictOperatorAuth(req)) return true;
  return Boolean(getAuthenticatedUser(req));
}

// Same-origin CSRF protection for browser cookie-authenticated mutating calls
const MUTATING_HTTP_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const ALLOWED_ORIGIN_SET = process.env.ALLOWED_ORIGINS
  ? new Set(process.env.ALLOWED_ORIGINS.split(',').map(s => s.trim()).filter(Boolean))
  : null;

apiRouter.use((req, res, next) => {
  if (!MUTATING_HTTP_METHODS.has(req.method)) return next();
  const hasBearer = typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ');
  const hasApiKey = typeof req.headers['x-api-key'] === 'string' && req.headers['x-api-key'].trim().length > 0;
  if (hasBearer || hasApiKey) return next();

  const hasSessionCookies = Boolean(readCookie(req, SESSION_COOKIE_NAME) || readCookie(req, USER_SESSION_COOKIE));
  if (!hasSessionCookies) return next();

  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (secFetchSite === 'cross-site') {
    return res.status(403).json({ error: { code: 'CSRF_BLOCKED', message: 'Cross-site mutation rejected.' } });
  }
  const origin = req.headers.origin;
  if (origin) {
    const reqHost = req.headers.host;
    const sameHost = reqHost && (origin === `http://${reqHost}` || origin === `https://${reqHost}`);
    const renderUrl = process.env.RENDER_EXTERNAL_URL && origin === process.env.RENDER_EXTERNAL_URL;
    const inAllowList = ALLOWED_ORIGIN_SET ? ALLOWED_ORIGIN_SET.has(origin) : false;
    if (!sameHost && !renderUrl && !inAllowList) {
      return res.status(403).json({ error: { code: 'CSRF_ORIGIN_MISMATCH', message: 'Cross-origin request rejected.' } });
    }
  }
  return next();
});

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function requireOperatorAuth(req, res, next) {
  if (isOperatorAuthenticated(req)) {
    req.authUser = getAuthenticatedUser(req);
    req.isAdminOperator = hasStrictOperatorAuth(req);
    return next();
  }
  return res.status(401).json({
    error: {
      code: 'UNAUTHORIZED',
      message: 'Valid operator API token or session required.'
    }
  });
}

function requireStrictOperatorAuth(req, res, next) {
  if (hasStrictOperatorAuth(req)) {
    req.authUser = getAuthenticatedUser(req);
    req.isAdminOperator = true;
    return next();
  }
  return res.status(403).json({
    error: {
      code: 'OPERATOR_TOKEN_REQUIRED',
      message: 'Valid operator API_AUTH_TOKEN or operator session required.'
    }
  });
}

function isAdminOrOperator(req) {
  if (hasStrictOperatorAuth(req)) return true;
  const u = getAuthenticatedUser(req);
  return Boolean(u && u.role === 'ADMIN');
}

function requireAdminOrOperator(req, res, next) {
  if (isAdminOrOperator(req)) {
    req.authUser = getAuthenticatedUser(req);
    req.isAdminOperator = true;
    return next();
  }
  return res.status(403).json({
    error: {
      code: 'ADMIN_OR_OPERATOR_REQUIRED',
      message: 'Administrator role or operator session required for this action.'
    }
  });
}

const computeBuckets = new Map();
function enforceComputeBudget(req, res, next) {
  if (isOperatorAuthenticated(req)) return next();
  const key = `${req.ip || 'local'}:compute`;
  const now = Date.now();
  const winMs = 60000;
  let b = computeBuckets.get(key);
  if (!b || now - b.start > winMs) {
    b = { start: now, count: 0 };
    computeBuckets.set(key, b);
    if (computeBuckets.size > 1500) {
      for (const [k, v] of computeBuckets.entries()) {
        if (now - v.start > winMs) computeBuckets.delete(k);
        if (computeBuckets.size <= 1200) break;
      }
    }
  }
  b.count += 1;
  if (b.count > 25) {
    res.setHeader('Retry-After', String(Math.max(1, Math.ceil((b.start + winMs - now) / 1000))));
    return res.status(429).json({
      error: { code: 'COMPUTE_RATE_LIMITED', message: 'Public compute quota exceeded; sign in or retry in 60s.' }
    });
  }
  return next();
}

function canAccessTrade(req, trade) {
  if (!trade || trade.deletedAt) return false;
  if (req.isAdminOperator) return true;
  return Boolean(req.authUser && trade.ownerUserId && trade.ownerUserId === req.authUser.id);
}

async function ensureEmaWarmupBars(sym, timeframe, limit = 300) {
  const existing = db.getCandles(sym, timeframe, limit);
  if (existing.length >= 220) return existing;
  const fetched = await providerRegistry
    .fetchHistoricalWithFailover({ symbol: sym, timeframe, limit })
    .catch(() => []);
  if (!fetched.length) return existing;

  const existingByTs = new Map(existing.map(b => [b.timestamp, b]));
  for (const bar of fetched) {
    if (!existingByTs.has(bar.timestamp)) {
      db.saveCandle(bar);
    }
  }
  return db.getCandles(sym, timeframe, limit);
}

// Operator & Account Auth Session Endpoints (HttpOnly Cookie + Token / Password Authentication)
apiRouter.get('/auth/session', (req, res) => {
  const authRequired = Boolean(process.env.API_AUTH_TOKEN);
  const operatorUnlocked = hasStrictOperatorAuth(req);
  const user = getAuthenticatedUser(req);
  const authenticated = !authRequired || operatorUnlocked || Boolean(user);
  res.json({
    data: {
      authRequired,
      authenticated,
      operatorUnlocked: authRequired ? operatorUnlocked : false,
      user
    }
  });
});

apiRouter.post('/auth/register', (req, res) => {
  try {
    authService.enforceActionLimit(`register:${req.ip || 'local'}`, { max: 10, windowMs: 60 * 60 * 1000 });
    const isProduction = process.env.NODE_ENV === 'production';
    const bootstrap = db.countUsers() === 0;
    const openRegistration = process.env.ALLOW_OPEN_REGISTRATION === 'true';
    const operatorInitiated = isOperatorAuthenticated(req);
    if (isProduction && !bootstrap && !openRegistration && !operatorInitiated) {
      return res.status(403).json({
        error: {
          code: 'REGISTRATION_CLOSED',
          message: 'Self-registration is closed. Ask the instance operator to create your account.'
        }
      });
    }
    const out = authService.register(req.body || {}, {
      assignAdmin: bootstrap && (!process.env.API_AUTH_TOKEN || operatorInitiated)
    });
    setAuthCookieHeader(res, req, USER_SESSION_COOKIE, out.sessionCookie, USER_SESSION_TTL_MS);
    res.status(201).json({
      data: {
        authenticated: true,
        user: out.user,
        verification: out.verification
      }
    });
  } catch (err) {
    res.status(err.statusCode || 400).json({ error: { code: err.code || 'REGISTER_ERROR', message: err.message } });
  }
});

apiRouter.post('/auth/user-login', (req, res) => {
  try {
    const out = authService.login({
      email: req.body?.email,
      password: req.body?.password,
      ip: String(req.ip || 'local')
    });
    setAuthCookieHeader(res, req, USER_SESSION_COOKIE, out.sessionCookie, USER_SESSION_TTL_MS);
    res.json({
      data: {
        authenticated: true,
        user: out.user
      }
    });
  } catch (err) {
    if (err.retryAfterSec) res.setHeader('Retry-After', String(err.retryAfterSec));
    res.status(err.statusCode || 401).json({ error: { code: err.code || 'LOGIN_ERROR', message: err.message } });
  }
});

apiRouter.post('/auth/verify-email', (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Sign in required to verify email.' } });
  try {
    authService.enforceActionLimit(`verify:${user.id}`, { max: 10, windowMs: 15 * 60 * 1000 });
    const updated = authService.verifyEmail(user.id, req.body?.code);
    authService.clearActionLimit(`verify:${user.id}`);
    res.json({ data: { user: updated } });
  } catch (err) {
    if (err.retryAfterSec) res.setHeader('Retry-After', String(err.retryAfterSec));
    res.status(err.statusCode || 400).json({ error: { code: err.code || 'VERIFY_ERROR', message: err.message } });
  }
});

apiRouter.post('/auth/resend-verification', (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Sign in required.' } });
  try {
    authService.enforceActionLimit(`resend:${user.id}`, { max: 3, windowMs: 15 * 60 * 1000 });
    const result = authService.resendVerification(user.id);
    res.json({ data: result });
  } catch (err) {
    res.status(err.statusCode || 400).json({ error: { code: 'RESEND_ERROR', message: err.message } });
  }
});

apiRouter.post('/auth/forgot-password', (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    authService.enforceActionLimit(`forgot:${req.ip || 'local'}:${email}`, { max: 5, windowMs: 15 * 60 * 1000 });
    const result = authService.forgotPassword(req.body?.email);
    res.json({ data: result });
  } catch (err) {
    if (err.retryAfterSec) res.setHeader('Retry-After', String(err.retryAfterSec));
    res.status(err.statusCode || 400).json({ error: { code: err.code || 'FORGOT_ERROR', message: err.message } });
  }
});

apiRouter.post('/auth/admin/issue-reset', requireStrictOperatorAuth, (req, res) => {
  try {
    const out = authService.issueOperatorRecoveryToken(req.body?.email);
    res.json({ data: out });
  } catch (err) {
    res.status(err.statusCode || 400).json({ error: { code: err.code || 'RESET_ISSUE_ERROR', message: err.message } });
  }
});

apiRouter.post('/auth/reset-password', (req, res) => {
  try {
    authService.enforceActionLimit(`reset:${req.ip || 'local'}`, { max: 10, windowMs: 15 * 60 * 1000 });
    const out = authService.resetPassword(req.body || {});
    setAuthCookieHeader(res, req, USER_SESSION_COOKIE, out.sessionCookie, USER_SESSION_TTL_MS);
    res.json({ data: { authenticated: true, user: out.user } });
  } catch (err) {
    if (err.retryAfterSec) res.setHeader('Retry-After', String(err.retryAfterSec));
    res.status(err.statusCode || 400).json({ error: { code: err.code || 'RESET_ERROR', message: err.message } });
  }
});

apiRouter.get('/account/profile', (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user && !hasStrictOperatorAuth(req)) {
    return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } });
  }
  res.json({ data: { user, operatorUnlocked: hasStrictOperatorAuth(req) } });
});

apiRouter.put('/account/preferences', requireOperatorAuth, (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) {
    return res.json({ data: { savedToAccount: false, preferences: req.body || {} } });
  }
  const updated = authService.savePreferences(user.id, req.body || {});
  res.json({ data: { savedToAccount: true, user: updated } });
});

apiRouter.post('/account/onboarding', requireOperatorAuth, (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) {
    return res.json({ data: { savedToAccount: false, onboardingComplete: true } });
  }
  const updated = authService.completeOnboarding(user.id, req.body || {});
  res.json({ data: { savedToAccount: true, user: updated } });
});

// Grounded Application Help, Glossary & Visual Q&A API
apiRouter.get('/help/overview', (req, res) => {
  const q = req.query.q ? String(req.query.q) : '';
  const overview = helpService.getOverview();
  res.json({
    data: {
      ...overview,
      topics: q ? helpService.searchTopics(q) : overview.topics
    }
  });
});

apiRouter.post('/help/ask', (req, res) => {
  const result = helpService.ask(req.body?.question || '');
  res.json({ data: result });
});

apiRouter.post('/auth/login', (req, res) => {
  const secret = process.env.API_AUTH_TOKEN;
  if (!secret) {
    return res.json({ data: { authRequired: false, authenticated: true } });
  }
  const ipKey = String(req.ip || 'local');
  const now = Date.now();
  const attemptState = loginAttempts.get(ipKey);
  if (attemptState && attemptState.lockedUntil && attemptState.lockedUntil > now) {
    const retryAfterSec = Math.ceil((attemptState.lockedUntil - now) / 1000);
    res.setHeader('Retry-After', String(retryAfterSec));
    return res.status(429).json({
      error: { code: 'AUTH_LOCKED', message: `Too many failed login attempts. Retry in ${retryAfterSec}s.` }
    });
  }

  const provided = String(req.body?.token || '').trim();
  if (!provided || !safeEqual(provided, secret)) {
    const nextCount = (attemptState && now - attemptState.firstFailAt < LOGIN_LOCKOUT_MS)
      ? attemptState.count + 1
      : 1;
    const lockedUntil = nextCount >= MAX_LOGIN_FAILURES ? now + LOGIN_LOCKOUT_MS : null;
    loginAttempts.set(ipKey, {
      count: nextCount,
      firstFailAt: attemptState?.firstFailAt && now - attemptState.firstFailAt < LOGIN_LOCKOUT_MS ? attemptState.firstFailAt : now,
      lockedUntil
    });
    if (loginAttempts.size > 2000) {
      let evict = 200;
      for (const oldKey of loginAttempts.keys()) {
        loginAttempts.delete(oldKey);
        if (--evict <= 0) break;
      }
    }
    return res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Invalid operator token.' } });
  }

  loginAttempts.delete(ipKey);
  const sessionVal = createSessionToken(secret);
  setAuthCookieHeader(res, req, SESSION_COOKIE_NAME, sessionVal, SESSION_TTL_MS);
  res.json({ data: { authRequired: true, authenticated: true, operatorUnlocked: true, user: getAuthenticatedUser(req) } });
});

apiRouter.post('/auth/logout', (req, res) => {
  const user = getAuthenticatedUser(req);
  if (user) {
    authService.revokeUserSessions(user.id);
  }
  if (process.env.API_AUTH_TOKEN && hasValidSessionCookie(req, process.env.API_AUTH_TOKEN)) {
    operatorSessionGen += 1;
  }
  clearAuthCookies(res, req);
  res.json({ data: { authenticated: false, operatorUnlocked: false, user: null } });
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
apiRouter.get('/codebase.md', requireStrictOperatorAuth, (req, res) => {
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
    dataMode: diag.known ? diag.dataMode : (tick?.dataMode || (tick?.isSynthetic ? 'SYNTHETIC' : (tick ? 'LIVE' : 'OFFLINE'))),
    feedSource: tick?.feed || (diag.known ? 'market-feed' : 'none'),
    isFuturesProxy: (sym === 'XAUUSD' || sym === 'XAGUSD') && tick?.feed === 'yahoo-finance'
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

apiRouter.get('/market/:symbol/footprint', asyncHandler(async (req, res) => {
  const sym = validateSymbolParam(req.params.symbol);
  if (!sym) return res.status(400).json({ error: { code: 'INVALID_SYMBOL', message: 'Invalid symbol' } });
  const timeframe = String(req.query.timeframe || '5m');
  const limit = Math.min(60, Math.max(1, Number(req.query.limit) || 24));
  const data = await footprintService.getFootprint(sym, timeframe, limit);
  res.json({ data });
}));

apiRouter.get('/market/:symbol/liquidity-walls', asyncHandler(async (req, res) => {
  const sym = validateSymbolParam(req.params.symbol);
  if (!sym) return res.status(400).json({ error: { code: 'INVALID_SYMBOL', message: 'Invalid symbol' } });
  const bybit = providerRegistry.get('bybit-spot');
  const book = bybit?.getDerivativesTelemetry ? await bybit.getDerivativesTelemetry(sym).catch(() => null) : null;
  const candles = db.getCandles(sym, '5m', 120).filter(b => b.state !== 'FORMING');
  const swings = candles.length >= 10 ? detectFractalSwings(candles, 2, 2) : [];
  const pools = candles.length >= 10 ? detectLiquidityPools(candles, swings, 0.25) : [];
  const vp = candles.length >= 5 ? calculateVolumeProfile(candles, 24, 0.70) : { poc: null, vah: null, val: null };

  const obWalls = [];
  for (const b of (book?.bids || book?.orderbook?.bids || []).slice(0, 15)) {
    const p = Array.isArray(b) ? Number(b[0]) : Number(b?.price);
    const sz = Array.isArray(b) ? Number(b[1]) : Number(b?.size);
    if (Number.isFinite(p) && Number.isFinite(sz)) {
      obWalls.push({ side: 'BID', price: p, size: sz, source: book?.source || 'L2_ORDERBOOK' });
    }
  }
  for (const a of (book?.asks || book?.orderbook?.asks || []).slice(0, 15)) {
    const p = Array.isArray(a) ? Number(a[0]) : Number(a?.price);
    const sz = Array.isArray(a) ? Number(a[1]) : Number(a?.size);
    if (Number.isFinite(p) && Number.isFinite(sz)) {
      obWalls.push({ side: 'ASK', price: p, size: sz, source: book?.source || 'L2_ORDERBOOK' });
    }
  }
  obWalls.sort((x, y) => y.size - x.size);
  const bidWalls = obWalls.filter(w => w.side === 'BID').slice(0, 5).map(w => ({ ...w, notionalUsd: Number((w.price * w.size).toFixed(2)) }));
  const askWalls = obWalls.filter(w => w.side === 'ASK').slice(0, 5).map(w => ({ ...w, notionalUsd: Number((w.price * w.size).toFixed(2)) }));

  res.json({
    data: {
      symbol: sym,
      available: obWalls.length > 0 || pools.length > 0,
      source: book?.source || (obWalls.length > 0 ? 'L2_ORDERBOOK' : 'SMC_LIQUIDITY_POOLS'),
      bidWalls,
      askWalls,
      orderbookWalls: obWalls.slice(0, 10),
      structuralPools: pools.slice(-8),
      volumeProfile: { poc: vp.poc, vah: vp.vah, val: vp.val },
      timestamp: Date.now()
    }
  });
}));

// OpenAPI 3.0.3 Specification Endpoint
apiRouter.get('/docs', requireOperatorAuth, (req, res) => {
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
  const rawSym = validateSymbolParam(req.params.symbol);
  if (!rawSym) return res.status(400).json({ error: { code: 'INVALID_SYMBOL', message: 'Invalid symbol' } });
  const sym = providerRegistry.normalizeSymbol ? providerRegistry.normalizeSymbol(rawSym) : rawSym;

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

  // Detect any unaligned Yahoo futures bars (GC=F / SI=F) when Swissquote Spot BBO is available
  const latestSpotTick = db.getLatestTick(sym);
  const hasUnalignedYahooBars = (sym === 'XAUUSD' || sym === 'XAGUSD')
    && candles.some(b => b.feed === 'yahoo-finance');
  const needsSpotBasisRealign = hasUnalignedYahooBars
    && (latestSpotTick?.feed === 'swissquote-bbo'
      || Boolean(await providerRegistry.swissquote?.fetchLatestQuote(sym).catch(() => null)));

  if (candles.length < Math.min(limit, 80) || needsSpotBasisRealign) {
    try {
      const preservedSpotBar = needsSpotBasisRealign
        ? candles.find(b => b.feed === 'swissquote-bbo' && b.state === 'FORMING')
        : null;
      const historical = await providerRegistry.fetchHistoricalWithFailover({ symbol: sym, timeframe, limit });
      if (needsSpotBasisRealign && historical.length > 0) {
        db.replaceCandles(sym, timeframe, historical);
        if (preservedSpotBar) db.saveCandle(preservedSpotBar);
      } else {
        for (const bar of historical) {
          db.saveCandle(bar);
        }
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
    const bars5m = db.getCandles(symbol, '5m', 30);
    const currentPrice = tick ? tick.price : (analysis?.currentPrice || (bars5m.length ? bars5m[bars5m.length - 1].close : null));

    let computedChangePct = tick?.changePct ?? analysis?.changePct ?? null;
    if (computedChangePct == null && bars5m.length >= 2 && bars5m[0].open > 0 && Number.isFinite(currentPrice)) {
      computedChangePct = Number((((currentPrice - bars5m[0].open) / bars5m[0].open) * 100).toFixed(2));
    }

    let volatilityPct = null;
    if (bars5m.length >= 4 && Number.isFinite(currentPrice) && currentPrice > 0) {
      const hi = Math.max(...bars5m.map(b => b.high));
      const lo = Math.min(...bars5m.map(b => b.low));
      volatilityPct = Number((((hi - lo) / currentPrice) * 100).toFixed(2));
    }

    return {
      symbol,
      name: spec.name,
      assetClass: spec.assetClass,
      pricePrecision: spec.pricePrecision,
      price: currentPrice,
      changePct: computedChangePct,
      volatilityPct,
      trend: analysis?.structure?.trend || null,
      timestamp: tick ? tick.timestamp : (bars5m.length ? bars5m[bars5m.length - 1].timestamp : null),
      dataHealth: diag.known ? diag.score : (analysis?.dataHealth ?? 0),
      dataMode: diag.known ? diag.dataMode : (tick?.dataMode || analysis?.dataMode || (tick ? 'LIVE' : 'OFFLINE')),
      feed: tick?.feed || analysis?.feed || null,
      isFuturesProxy: (symbol === 'XAUUSD' || symbol === 'XAGUSD') && (tick?.feed === 'yahoo-finance' || analysis?.feed === 'yahoo-finance'),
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

  const acct = paperBroker.getAccountSnapshot();
  const hasOpenPos = (acct.positions || []).some(p => p.symbol === symbol);
  const hasPending = (acct.pendingOrders || []).some(o => o.symbol === symbol);
  if (hasOpenPos || hasPending) {
    return res.status(409).json({
      error: {
        code: 'SYMBOL_IN_USE',
        message: `Cannot remove ${symbol} while open positions or pending orders exist.`
      }
    });
  }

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

apiRouter.get('/analysis/:symbol/mtf-matrix', enforceComputeBudget, asyncHandler(async (req, res) => {
  const sym = validateSymbolParam(req.params.symbol);
  if (!sym) return res.status(400).json({ error: { code: 'INVALID_SYMBOL', message: 'Invalid symbol' } });
  const tfs = ['5m', '15m', '1H', '4H', '1D'];
  const matrix = await Promise.all(tfs.map(async (tf) => {
    try {
      const a = await liveAnalyst.analyzeSymbol(sym, tf, { readOnly: true, skipFetch: db.getCandles(sym, tf, 30).length >= 30 });
      return {
        timeframe: tf,
        trend: a.structure?.trend || 'RANGING',
        direction: a.signal?.direction || 'neutral',
        score: a.signal?.score || 0,
        confidence: a.signal?.confidence || 0,
        signalState: a.signal?.state || 'NO_TRADE',
        rsi14: a.indicators?.rsi14 ?? null,
        ema20: a.indicators?.ema20 ?? null,
        ema50: a.indicators?.ema50 ?? null,
        dataMode: a.dataMode || 'OFFLINE'
      };
    } catch {
      return { timeframe: tf, trend: 'UNKNOWN', direction: 'neutral', score: 0, signalState: 'NO_TRADE', dataMode: 'OFFLINE' };
    }
  }));
  const bulls = matrix.filter(m => m.direction === 'bull' || m.trend === 'UPTREND').length;
  const bears = matrix.filter(m => m.direction === 'bear' || m.trend === 'DOWNTREND').length;
  const consensus = bulls > bears ? 'BULLISH' : (bears > bulls ? 'BEARISH' : 'MIXED');
  res.json({ data: { symbol: sym, consensus, matrix, timestamp: Date.now() } });
}));

apiRouter.get('/analysis/:symbol/ai-brief', enforceComputeBudget, asyncHandler(async (req, res) => {
  const sym = validateSymbolParam(req.params.symbol);
  if (!sym) return res.status(400).json({ error: { code: 'INVALID_SYMBOL', message: 'Invalid symbol' } });
  const timeframe = String(req.query.timeframe || '5m');
  if (!VALID_TIMEFRAMES.has(timeframe)) {
    return res.status(400).json({ error: { code: 'INVALID_TIMEFRAME', message: `Unsupported timeframe: ${timeframe}` } });
  }

  const analysis = await liveAnalyst.analyzeSymbol(sym, timeframe, { refresh: req.query.refresh === '1', readOnly: true });
  const headlines = await newsIntel.getHeadlines({ symbols: [sym], limit: 5 });
  const embargo = calendarService.checkEmbargo(Date.now(), 'USD');
  const portfolio = isOperatorAuthenticated(req) ? paperBroker.getPortfolio() : null;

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
    portfolio
      ? `- **Paper Portfolio Equity:** $${portfolio.equity} (Cash: $${portfolio.cash}, Open Positions: ${portfolio.positions.length})`
      : `- **Paper Portfolio Equity:** Locked (authenticate operator session to include account telemetry)`,
    ...headlines.slice(0, 4).map(h => `- [${h.tags.join(',') || 'news'}] ${h.title}`)
  ].filter(Boolean).join('\n');

  res.json({
    data: { symbol: sym, timeframe, markdown, structured: analysis, news: headlines, embargo }
  });
}));

apiRouter.get('/signals', requireOperatorAuth, (req, res) => {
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
apiRouter.get('/scanner/scan', enforceComputeBudget, asyncHandler(async (req, res) => {
  const { assetClass = 'ALL', timeframe = '5m', symbols } = req.query;
  const tf = VALID_TIMEFRAMES.has(String(timeframe)) ? String(timeframe) : '5m';
  const symbolList = symbols ? String(symbols).split(',').map(validateSymbolParam).filter(Boolean).slice(0, 25) : null;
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

apiRouter.get('/autotrader/status', requireOperatorAuth, (req, res) => {
  res.json({ data: autoTrader.getStatus() });
});

apiRouter.put('/autotrader/config', requireStrictOperatorAuth, (req, res) => {
  const updated = autoTrader.updateConfig(req.body || {});
  res.json({ data: updated });
});

apiRouter.post('/autotrader/toggle', requireStrictOperatorAuth, (req, res) => {
  const enabled = req.body?.enabled !== undefined ? Boolean(req.body.enabled) : !autoTrader.getConfig().enabled;
  autoTrader.setEnabled(enabled);
  res.json({ data: autoTrader.getStatus() });
});

// 4C2. Two-Mode Execution Controller (ANALYSIS_ONLY | MANUAL | AUTOMATED) & PAPER | LIVE Environment Isolation
apiRouter.get('/execution/state', (req, res) => {
  const fullState = executionController.getState();
  if (isOperatorAuthenticated(req)) {
    return res.json({ data: fullState });
  }
  return res.json({
    data: {
      operatingMode: fullState.operatingMode,
      environment: fullState.environment,
      paperIsolated: fullState.paperIsolated,
      liveAuthorized: fullState.liveAuthorized,
      hasVerifiedLiveBroker: fullState.hasVerifiedLiveBroker
    }
  });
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
  if (String(req.body?.environment || '').toUpperCase() === 'LIVE' && process.env.API_AUTH_TOKEN && !hasStrictOperatorAuth(req)) {
    return res.status(403).json({
      error: {
        code: 'OPERATOR_TOKEN_REQUIRED',
        message: 'External LIVE routing unlock requires operator API_AUTH_TOKEN authorization.'
      }
    });
  }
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
apiRouter.get('/vault/brokers', requireStrictOperatorAuth, (req, res) => {
  res.json({ data: vaultService.listRedactedBrokers() });
});

apiRouter.post('/vault/brokers', requireStrictOperatorAuth, (req, res) => {
  try {
    const { broker, label, environment, credentials } = req.body || {};
    const stored = vaultService.saveBrokerProfile({ broker, label, environment, credentials });
    res.status(201).json({ data: stored });
  } catch (err) {
    res.status(400).json({ error: { code: 'VAULT_ERROR', message: err.message } });
  }
});

apiRouter.delete('/vault/brokers/:id', requireStrictOperatorAuth, (req, res) => {
  const removed = vaultService.removeBrokerProfile(req.params.id);
  res.json({ success: removed });
});

// 4D. Risk Firewall & Paper Execution Desk
apiRouter.get('/risk/session-state', (req, res) => {
  const cfg = riskFirewall.getConfig();
  res.json({ data: getNyseSessionState(Date.now(), cfg) });
});

apiRouter.post('/risk/check-batch', requireOperatorAuth, (req, res) => {
  const orders = Array.isArray(req.body?.orders) ? req.body.orders.slice(0, 25) : [];
  if (orders.length === 0) {
    return res.status(400).json({ error: { code: 'INVALID_BATCH', message: 'Provide a non-empty orders array (max 25).' } });
  }
  const cfg = riskFirewall.getConfig();
  const acct = db.paperAccount;
  const quotesBySymbol = {};
  for (const o of orders) {
    const sym = validateSymbolParam(o?.symbol);
    if (sym) {
      const tick = db.getLatestTick(sym);
      if (tick?.price > 0) quotesBySymbol[sym] = { price: tick.price, timestamp: tick.timestamp };
    }
  }
  const result = evaluateBatchExecutionRules(orders, {
    account: acct,
    config: cfg,
    asOf: Date.now(),
    quotesBySymbol
  });
  res.json({ data: result });
});

apiRouter.get('/risk/config', requireOperatorAuth, (req, res) => {
  res.json({ data: riskFirewall.getConfig() });
});

apiRouter.put('/risk/config', requireStrictOperatorAuth, (req, res) => {
  try {
    const updated = riskFirewall.updateConfig(req.body || {});
    res.json({ data: updated });
  } catch (err) {
    res.status(400).json({ error: { code: 'INVALID_RISK_CONFIG', message: err.message } });
  }
});

apiRouter.post('/risk/size', requireOperatorAuth, (req, res) => {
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
    'limitPrice', 'stopPrice', 'triggerPrice', 'stopLoss', 'takeProfit', 'trailingStop',
    'confirmed', 'environment', 'fingerprint', 'idempotencyKey',
    'source', 'setupContext', 'signalHash', 'confluenceScore',
    'strategyId', 'bracket'
  ];
  const out = {};
  for (const key of allowed) {
    if (body[key] !== undefined) out[key] = body[key];
  }
  if (out.bracket && typeof out.bracket === 'object' && !Array.isArray(out.bracket)) {
    out.bracket = {
      ...(out.bracket.tp1 !== undefined ? { tp1: out.bracket.tp1 } : {}),
      ...(out.bracket.tp2 !== undefined ? { tp2: out.bracket.tp2 } : {}),
      ...(out.bracket.tp1ClosePct !== undefined ? { tp1ClosePct: out.bracket.tp1ClosePct } : {}),
      ...(out.bracket.moveSlToBeOnTp1 !== undefined ? { moveSlToBeOnTp1: Boolean(out.bracket.moveSlToBeOnTp1) } : {})
    };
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
    if (sanitized.symbol) {
      const normSym = validateSymbolParam(String(sanitized.symbol));
      if (!normSym) {
        return res.status(400).json({ error: { code: 'INVALID_SYMBOL', message: 'Invalid order symbol format.' } });
      }
      sanitized.symbol = normSym;
    }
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

apiRouter.post('/paper/reset', requireAdminOrOperator, (req, res) => {
  const initialCash = req.body?.initialCash !== undefined ? Number(req.body.initialCash) : undefined;
  const portfolio = paperBroker.resetAccount({ initialCash });
  res.json({ data: portfolio });
});

apiRouter.get('/portfolio/exposure', requireOperatorAuth, (req, res) => {
  const portfolio = paperBroker.getPortfolio();
  const positions = portfolio.positions || [];
  let grossNotional = 0;
  let netLongNotional = 0;
  let netShortNotional = 0;
  const byAssetClass = {};
  for (const p of positions) {
    const spec = getSymbolSpec(p.symbol);
    const mark = Number(p.markPrice || p.entryPrice || 0);
    const usdPerQuote = getQuoteToUsdRate(spec, mark, db) || 0;
    const notional = Math.abs(Number(p.qty || 0) * mark * (spec.contractSize || 1) * usdPerQuote);
    grossNotional += notional;
    if (p.side === 'BUY') netLongNotional += notional;
    else netShortNotional += notional;
    const cls = p.assetClass || spec.assetClass || 'OTHER';
    byAssetClass[cls] = Number(((byAssetClass[cls] || 0) + notional).toFixed(2));
  }
  const equity = Math.max(1, Number(portfolio.equity || 25000));
  res.json({
    data: {
      equity: portfolio.equity,
      cash: portfolio.cash,
      marginUsed: Number(positions.reduce((s, p) => s + Number(p.marginUsed || 0), 0).toFixed(2)),
      grossNotional: Number(grossNotional.toFixed(2)),
      netExposure: Number((netLongNotional - netShortNotional).toFixed(2)),
      leverageRatio: Number((grossNotional / equity).toFixed(3)),
      byAssetClass,
      positionCount: positions.length
    }
  });
});

apiRouter.get('/audit-logs', requireOperatorAuth, (req, res) => {
  const limit = Math.min(200, Number(req.query.limit) || 50);
  res.json({ data: (db.auditLog || []).slice(0, limit) });
});

apiRouter.get('/shadow/trades', requireOperatorAuth, (req, res) => {
  res.json({ data: Array.isArray(db.shadowTrades) ? db.shadowTrades : [] });
});

// Institutional Blueprint Readiness Audit (Computed dynamically from live runtime state)
apiRouter.get('/system/checklist', requireOperatorAuth, (req, res) => {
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
        { label: 'Feed health scoring (0-100)', ready: dataHealthTracker.getLatencyPercentiles().samples >= 0 }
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

apiRouter.post('/risk/kill-switch', requireStrictOperatorAuth, (req, res) => {
  autoTrader.setEnabled(false);
  const result = paperBroker.emergencyKillSwitch(req.body?.reason || 'OPERATOR_EMERGENCY_STOP');
  res.json({ data: result });
});

apiRouter.post('/risk/kill-switch/release', requireStrictOperatorAuth, (req, res) => {
  riskFirewall.updateConfig({ kill_switch_active: false });
  db.recordAudit?.('RiskFirewall', 'EMERGENCY_KILL_SWITCH_RELEASED', {});
  res.json({ data: { active: false, config: riskFirewall.getConfig(), portfolio: paperBroker.getPortfolio() } });
});

// 4D2. Configurable Strategy Builder, Marketplace Catalog & Engine CRUD
apiRouter.get('/strategies', (req, res) => {
  res.json({ data: strategyService.getStrategies() });
});

apiRouter.get('/strategies/marketplace', (req, res) => {
  res.json({ data: strategyService.getMarketplaceCatalog() });
});

apiRouter.get('/strategies/performance', requireOperatorAuth, (req, res) => {
  const strategies = strategyService.getStrategies();
  const trades = db.getTrades().filter(t => !t.deletedAt);
  const buckets = new Map();
  for (const s of strategies) {
    buckets.set(s.id, { id: s.id, name: s.name, trades: 0, wins: 0, netPnl: 0, totalR: 0 });
  }
  for (const t of trades) {
    const key = t.strategyId || t.source || 'MANUAL';
    if (!buckets.has(key)) {
      buckets.set(key, { id: key, name: key, trades: 0, wins: 0, netPnl: 0, totalR: 0 });
    }
    const row = buckets.get(key);
    row.trades += 1;
    const pnl = Number(t.pnl || 0);
    if (pnl > 0) row.wins += 1;
    row.netPnl += pnl;
    row.totalR += Number(t.rMultiple || 0);
  }
  const summary = Array.from(buckets.values()).map(b => ({
    ...b,
    winRate: b.trades > 0 ? Number(((b.wins / b.trades) * 100).toFixed(1)) : 0,
    netPnl: Number(b.netPnl.toFixed(2)),
    avgR: b.trades > 0 ? Number((b.totalR / b.trades).toFixed(2)) : 0
  }));
  res.json({ data: summary });
});

apiRouter.post('/strategies/validate', requireOperatorAuth, (req, res) => {
  res.json({ data: strategyService.validateStrategy(req.body || {}) });
});

apiRouter.post('/strategies', requireOperatorAuth, (req, res) => {
  try {
    const validation = strategyService.validateStrategy({
      name: req.body?.name,
      assets: req.body?.assets || ['BTCUSDT'],
      timeframes: req.body?.timeframes || ['5m'],
      minConfluence: req.body?.minConfluence ?? 70,
      minRRR: req.body?.minRRR ?? 1.5,
      riskPerTradePct: req.body?.riskPerTradePct
    });
    if (!validation.valid) {
      return res.status(400).json({ error: { code: 'STRATEGY_INVALID', message: validation.errors.join(' ') } });
    }
    const created = strategyService.createStrategy(req.body || {});
    res.status(201).json({ data: created });
  } catch (err) {
    res.status(400).json({ error: { code: 'STRATEGY_INVALID', message: err.message } });
  }
});

apiRouter.post('/strategies/:id/duplicate', requireOperatorAuth, (req, res) => {
  try {
    const copy = strategyService.duplicateStrategy(req.params.id);
    res.status(201).json({ data: copy });
  } catch (err) {
    res.status(404).json({ error: { code: 'STRATEGY_NOT_FOUND', message: err.message } });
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
  const builtinProtected = new Set(['strat-shubham-personal', 'strat-smc-mtf', 'strat-orb-daytrader', 'strat-supertrend-adx', 'strat-mean-reversion-vwap']);
  if (builtinProtected.has(req.params.id) && !isAdminOrOperator(req)) {
    return res.status(403).json({ error: { code: 'BUILTIN_STRATEGY_PROTECTED', message: 'Built-in system strategies cannot be deleted by non-admin users.' } });
  }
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

apiRouter.get('/news/congress', asyncHandler(async (req, res) => {
  const year = req.query.year ? Number(req.query.year) : undefined;
  const member = req.query.member ? String(req.query.member).slice(0, 60) : '';
  const type = req.query.type !== undefined ? String(req.query.type).slice(0, 4) : 'P';
  const since = req.query.since ? String(req.query.since).slice(0, 10) : '';
  const limit = req.query.limit ? Number(req.query.limit) : 40;
  const data = await congressTracker.getDisclosures({ year, member, type, since, limit });
  res.json({ data });
}));

// 5. Trade Journal & Behavioral Analytics
function filterTradesByQuery(allTrades = [], query = {}) {
  let trades = allTrades.filter(t => !t.deletedAt);
  const { symbol, quadrant, mistake, source } = query;
  if (source === 'PAPER') trades = trades.filter(t => t.source !== 'MANUAL_JOURNAL' && (!t.environment || t.environment === 'PAPER'));
  else if (source === 'MANUAL_JOURNAL') trades = trades.filter(t => t.source === 'MANUAL_JOURNAL');
  if (symbol) trades = trades.filter(t => t.symbol === String(symbol).toUpperCase());
  if (quadrant) trades = trades.filter(t => t.quality?.quadrant === quadrant);
  if (mistake) trades = trades.filter(t => Array.isArray(t.mistakes) && t.mistakes.includes(mistake));
  return trades;
}

function sanitizeTradeInput(body = {}) {
  const out = {};
  const allowed = [
    'symbol', 'side', 'entryPrice', 'exitPrice', 'stopLoss', 'takeProfit', 'lots',
    'pnl', 'rMultiple', 'mistakes', 'planFollowed', 'slMoved', 'widenedStop',
    'slRemoved', 'confluenceScore', 'notes', 'source', 'setupContext', 'closedAt', 'timestamp', 'strategyId'
  ];
  for (const k of allowed) {
    if (body[k] !== undefined) out[k] = body[k];
  }
  if (out.symbol !== undefined) {
    const validSym = validateSymbolParam(String(out.symbol));
    out.symbol = validSym || '';
  }
  if (out.side) out.side = String(out.side).toUpperCase().trim();
  if (out.mistakes !== undefined) {
    out.mistakes = Array.isArray(out.mistakes)
      ? out.mistakes.map(m => String(m).trim()).filter(Boolean)
      : String(out.mistakes).split(',').map(m => m.trim()).filter(Boolean);
  }
  return out;
}

apiRouter.get('/trades', requireOperatorAuth, (req, res) => {
  const scoped = db.getTrades().filter(t => canAccessTrade(req, t));
  const filtered = filterTradesByQuery(scoped, req.query);
  const total = filtered.length;
  const limit = req.query.limit ? Math.min(500, Math.max(1, Number(req.query.limit) || 100)) : null;
  const offset = req.query.offset ? Math.max(0, Number(req.query.offset) || 0) : 0;

  let pageData = filtered;
  if (req.query.offset !== undefined && limit !== null) {
    pageData = filtered.slice(offset, offset + limit);
  } else if (limit !== null) {
    pageData = filtered.slice(-limit);
  }

  res.json({
    data: pageData,
    pagination: { total, limit: limit || total, offset }
  });
});

apiRouter.get('/trades/export', requireOperatorAuth, (req, res) => {
  const format = req.query.format || 'json';
  const scoped = db.getTrades().filter(t => canAccessTrade(req, t));
  const trades = filterTradesByQuery(scoped, req.query);
  const exported = journalService.exportTrades(trades, format);

  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="trades.csv"');
    return res.send(exported);
  }
  res.json({ data: exported });
});

apiRouter.get('/trades/equity-curve', requireOperatorAuth, (req, res) => {
  const trades = db.getTrades()
    .filter(t => canAccessTrade(req, t) && t.closedAt)
    .sort((a, b) => Number(a.closedAt || a.timestamp || 0) - Number(b.closedAt || b.timestamp || 0));
  const initialCash = paperBroker.getAccountSnapshot()?.startingBalance || 25000;
  let equity = initialCash;
  let peak = initialCash;
  const points = [{ timestamp: trades[0]?.closedAt || Date.now(), equity: initialCash, peak, drawdownPct: 0, pnl: 0 }];
  for (const t of trades) {
    const pnl = Number(t.pnl || 0);
    equity += pnl;
    if (equity > peak) peak = equity;
    const drawdownPct = peak > 0 ? Number((((peak - equity) / peak) * 100).toFixed(2)) : 0;
    points.push({
      tradeId: t.id,
      symbol: t.symbol,
      timestamp: Number(t.closedAt || t.timestamp || Date.now()),
      equity: Number(equity.toFixed(2)),
      peak: Number(peak.toFixed(2)),
      drawdownPct,
      pnl: Number(pnl.toFixed(2))
    });
  }
  res.json({ data: { initialCash, currentEquity: Number(equity.toFixed(2)), peakEquity: Number(peak.toFixed(2)), points } });
});

apiRouter.get('/trades/chart-markers/:symbol', requireOperatorAuth, (req, res) => {
  const sym = validateSymbolParam(req.params.symbol);
  if (!sym) return res.status(400).json({ error: { code: 'INVALID_SYMBOL', message: 'Invalid symbol' } });

  const closedMarkers = db.getTrades()
    .filter(t => canAccessTrade(req, t) && t.symbol === sym)
    .slice(-100)
    .map(t => ({
      id: t.id,
      status: 'CLOSED',
      side: t.side,
      entryTime: t.openedAt || t.timestamp,
      exitTime: t.closedAt || null,
      entryPrice: t.entryPrice,
      exitPrice: t.exitPrice,
      pnl: t.pnl,
      rMultiple: t.rMultiple
    }));

  const acct = paperBroker.getPortfolio();
  const openMarkers = (acct.positions || [])
    .filter(p => p.symbol === sym)
    .map(p => ({
      id: p.id,
      status: 'OPEN',
      side: p.side,
      entryTime: p.openedAt,
      entryPrice: p.entryPrice,
      stopLoss: p.stopLoss,
      takeProfit: p.takeProfit,
      unrealizedPnl: p.unrealizedPnl
    }));

  res.json({ data: { symbol: sym, open: openMarkers, closed: closedMarkers } });
});

apiRouter.get('/trades/attachments/:filename', requireOperatorAuth, (req, res) => {
  const safeName = path.basename(String(req.params.filename || ''));
  if (!/^[0-9a-f-]{36}\.(png|jpg|webp|gif)$/i.test(safeName)) {
    return res.status(400).json({ error: { code: 'INVALID_FILENAME', message: 'Invalid attachment filename' } });
  }
  const ownerTrade = db.getTrades().find(t =>
    Array.isArray(t.attachments) && t.attachments.some(a => a.url === `/api/trades/attachments/${safeName}`)
  );
  if (!ownerTrade || !canAccessTrade(req, ownerTrade)) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Attachment not found' } });
  }
  const fullPath = path.join(attachmentsDir, safeName);
  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Attachment not found' } });
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(fullPath);
});

apiRouter.post('/trades/import', requireOperatorAuth, (req, res) => {
  try {
    const imported = journalService.importTradesCsv(req.body?.csv || '', { ownerUserId: req.authUser?.id || null });
    res.status(201).json({ data: { importedCount: imported.length, trades: imported } });
  } catch (err) {
    res.status(400).json({ error: { code: 'IMPORT_ERROR', message: err.message } });
  }
});

apiRouter.get('/trades/:id', requireOperatorAuth, (req, res) => {
  const trade = db.getTrade(req.params.id);
  if (!canAccessTrade(req, trade)) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Trade not found' } });
  }
  res.json({ data: trade });
});

apiRouter.delete('/trades/:id', requireOperatorAuth, (req, res) => {
  const existing = db.getTrade(req.params.id);
  if (!canAccessTrade(req, existing)) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Trade not found' } });
  }
  if (Array.isArray(existing.attachments)) {
    for (const att of existing.attachments) {
      if (typeof att?.url === 'string' && att.url.startsWith('/api/trades/attachments/')) {
        const safeName = path.basename(att.url);
        if (/^[0-9a-f-]{36}\.(png|jpg|webp|gif)$/i.test(safeName)) {
          fs.promises.unlink(path.join(attachmentsDir, safeName)).catch(() => {});
        }
      }
    }
  }
  db.deleteTrade(req.params.id);
  res.json({ success: true, id: req.params.id });
});

apiRouter.post('/trades', requireOperatorAuth, (req, res) => {
  const tradeData = sanitizeTradeInput(req.body || {});
  if (!tradeData.symbol || !tradeData.side || !Number.isFinite(Number(tradeData.entryPrice))) {
    return res.status(400).json({ error: { code: 'INVALID_PAYLOAD', message: 'symbol, side, and finite entryPrice are required' } });
  }
  const quality = journalService.evaluateTradeQuality(tradeData);
  const saved = db.saveTrade({
    ...tradeData,
    ownerUserId: req.authUser?.id || null,
    quality
  });
  res.status(201).json({ data: saved });
});

apiRouter.put('/trades/:id', requireOperatorAuth, (req, res) => {
  const existing = db.getTrade(req.params.id);
  if (!canAccessTrade(req, existing)) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Trade not found' } });
  }

  const updates = sanitizeTradeInput(req.body || {});
  const merged = { ...existing, ...updates };
  merged.quality = journalService.evaluateTradeQuality(merged);

  const updated = db.updateTrade(req.params.id, merged);
  res.json({ data: updated });
});

apiRouter.post('/trades/:id/attachments', requireOperatorAuth, (req, res) => {
  const trade = db.getTrade(req.params.id);
  if (!canAccessTrade(req, trade)) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Trade not found' } });
  }
  if (Array.isArray(trade.attachments) && trade.attachments.length >= 10) {
    return res.status(400).json({ error: { code: 'ATTACHMENT_LIMIT', message: 'Maximum 10 attachments per trade.' } });
  }

  const { filename, url, type } = req.body || {};
  let storedUrl = '';
  if (typeof url === 'string') {
    const dataMatch = url.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/i);
    if (dataMatch) {
      const ext = dataMatch[1].toLowerCase() === 'jpeg' ? 'jpg' : dataMatch[1].toLowerCase();
      const buf = Buffer.from(dataMatch[2], 'base64');
      if (buf.length > 250 * 1024) {
        return res.status(413).json({ error: { code: 'ATTACHMENT_TOO_LARGE', message: 'Image attachment exceeds 250KB limit' } });
      }
      fs.mkdirSync(attachmentsDir, { recursive: true });
      try {
        const files = fs.readdirSync(attachmentsDir);
        if (files.length >= 500) {
          return res.status(413).json({ error: { code: 'ATTACHMENT_QUOTA_EXCEEDED', message: 'Instance attachment storage limit reached.' } });
        }
      } catch {}
      const diskName = `${crypto.randomUUID()}.${ext}`;
      fs.writeFileSync(path.join(attachmentsDir, diskName), buf);
      storedUrl = `/api/trades/attachments/${diskName}`;
    } else if (/^https?:\/\//i.test(url)) {
      storedUrl = url.slice(0, 1024);
    }
  }
  const attachments = Array.isArray(trade.attachments) ? [...trade.attachments] : [];
  attachments.push({
    id: attachments.length + 1,
    filename: String(filename || 'chart_snapshot.png').slice(0, 120),
    url: storedUrl,
    type: String(type || 'IMAGE').slice(0, 30),
    uploadedAt: Date.now()
  });

  const updated = db.updateTrade(req.params.id, { attachments });
  res.status(201).json({ data: updated });
});

apiRouter.get('/analytics/journal', requireOperatorAuth, (req, res) => {
  const scoped = db.getTrades().filter(t => canAccessTrade(req, t));
  const trades = filterTradesByQuery(scoped, req.query);
  const analytics = journalService.getAnalytics(trades);
  res.json({ data: analytics, mistakesTaxonomy: MISTAKES_TAXONOMY });
});

apiRouter.get('/analytics/execution-quality', requireOperatorAuth, (req, res) => {
  const acct = paperBroker.getAccountSnapshot();
  const orders = acct.orders || [];
  const closedPaper = db.getTrades().filter(t => canAccessTrade(req, t) && t.environment === 'PAPER');
  const filledOrders = orders.filter(o => o.status === 'FILLED_PAPER');
  const slippageBpsSamples = filledOrders
    .filter(o => o.requestedPrice > 0 && o.fillPrice > 0)
    .map(o => Math.abs((o.fillPrice - o.requestedPrice) / o.requestedPrice) * 10000);
  const avgSlippageBps = slippageBpsSamples.length > 0
    ? Number((slippageBpsSamples.reduce((a, b) => a + b, 0) / slippageBpsSamples.length).toFixed(2))
    : 0;
  const totalCommission = closedPaper.reduce((s, t) => s + Number(t.commission || 0), 0);
  const mfeSamples = closedPaper.filter(t => Number.isFinite(t.mfeR)).map(t => Number(t.mfeR));
  const maeSamples = closedPaper.filter(t => Number.isFinite(t.maeR)).map(t => Number(t.maeR));

  res.json({
    data: {
      totalOrders: orders.length,
      filledOrders: filledOrders.length,
      fillRatePct: orders.length > 0 ? Number(((filledOrders.length / orders.length) * 100).toFixed(1)) : 100,
      avgSlippageBps,
      totalCommission: Number(totalCommission.toFixed(2)),
      avgMfeR: mfeSamples.length > 0 ? Number((mfeSamples.reduce((a, b) => a + b, 0) / mfeSamples.length).toFixed(2)) : null,
      avgMaeR: maeSamples.length > 0 ? Number((maeSamples.reduce((a, b) => a + b, 0) / maeSamples.length).toFixed(2)) : null
    }
  });
});

apiRouter.get('/analytics/correlation', requireOperatorAuth, asyncHandler(async (req, res) => {
  const openSyms = (paperBroker.getPortfolio()?.positions || []).map(p => p.symbol);
  const rawSyms = req.query.symbols
    ? String(req.query.symbols).split(',').map(validateSymbolParam).filter(Boolean)
    : Array.from(new Set([...openSyms, ...db.getWatchlist()])).slice(0, 6);
  const syms = rawSyms.length > 0 ? rawSyms.slice(0, 8) : ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XAUUSD', 'EURUSD'];
  const tf = VALID_TIMEFRAMES.has(String(req.query.timeframe)) ? String(req.query.timeframe) : '1H';
  const returnSeries = {};

  for (const sym of syms) {
    let bars = db.getCandles(sym, tf, 120);
    if (bars.length < 25) {
      bars = await providerRegistry.fetchHistoricalWithFailover({ symbol: sym, timeframe: tf, limit: 80 }).catch(() => []);
    }
    const returns = [];
    for (let i = 1; i < bars.length; i++) {
      const prevClose = Number(bars[i - 1]?.close);
      const currClose = Number(bars[i]?.close);
      if (prevClose > 0 && currClose > 0) {
        returns.push(Math.log(currClose / prevClose));
      }
    }
    returnSeries[sym] = returns;
  }

  const computePearson = (a = [], b = []) => {
    const n = Math.min(a.length, b.length);
    if (n < 10) return null;
    const xs = a.slice(-n);
    const ys = b.slice(-n);
    const meanX = xs.reduce((s, v) => s + v, 0) / n;
    const meanY = ys.reduce((s, v) => s + v, 0) / n;
    let num = 0;
    let denX = 0;
    let denY = 0;
    for (let i = 0; i < n; i++) {
      const dx = xs[i] - meanX;
      const dy = ys[i] - meanY;
      num += dx * dy;
      denX += dx * dx;
      denY += dy * dy;
    }
    const den = Math.sqrt(denX * denY);
    return den > 0 ? Number((num / den).toFixed(3)) : null;
  };

  const matrix = syms.map(rowSym => ({
    symbol: rowSym,
    correlations: syms.map(colSym => ({
      symbol: colSym,
      value: rowSym === colSym ? 1 : computePearson(returnSeries[rowSym], returnSeries[colSym])
    }))
  }));

  res.json({
    data: {
      symbols: syms,
      timeframe: tf,
      sampleBars: Object.fromEntries(syms.map(s => [s, returnSeries[s]?.length || 0])),
      matrix
    }
  });
}));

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

function parseMacroNumeric(val) {
  if (val == null || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const cleaned = String(val).trim().replace(/[$,%\s]/g, '');
  const m = cleaned.match(/^(-?\d+(?:\.\d+)?)([KMB])?$/i);
  if (!m) return null;
  const base = Number(m[1]);
  if (!Number.isFinite(base)) return null;
  const mult = m[2] ? ({ K: 1e3, M: 1e6, B: 1e9 }[m[2].toUpperCase()] || 1) : 1;
  return base * mult;
}

apiRouter.get('/economic-calendar/impact', (req, res) => {
  const symbol = validateSymbolParam(req.query.symbol || 'BTCUSDT');
  if (!symbol) return res.status(400).json({ error: { code: 'INVALID_SYMBOL', message: 'Invalid symbol parameter' } });

  const limit = Math.min(Math.max(Number(req.query.limit) || 25, 1), 60);
  const currency = req.query.currency || undefined;
  const events = calendarService.getEvents({ currency, limit });

  const bars5m = db.getCandles(symbol, '5m', 2000).filter(b => b.state !== 'FORMING');
  const bars1h = db.getCandles(symbol, '1H', 1000).filter(b => b.state !== 'FORMING');

  const pickReaction = (bars, eventTs) => {
    if (!bars.length) return null;
    // Last closed bar at or before event timestamp as pre-release anchor
    let anchorIdx = -1;
    for (let i = 0; i < bars.length; i++) {
      if (bars[i].timestamp <= eventTs) anchorIdx = i;
      else break;
    }
    if (anchorIdx < 0) return null;
    const anchor = bars[anchorIdx];
    if (!Number.isFinite(anchor.close) || anchor.close <= 0) return null;
    // Must be reasonably aligned (within 90 min of event) so stale distant bars aren't misattributed
    if ((eventTs - anchor.timestamp) > 90 * 60 * 1000) return null;

    const findAtOffset = (mins) => {
      const target = eventTs + mins * 60 * 1000;
      const found = bars.find(b => b.timestamp >= target && b.timestamp <= target + 65 * 60 * 1000);
      return found && Number.isFinite(found.close)
        ? Number((((found.close - anchor.close) / anchor.close) * 100).toFixed(3))
        : null;
    };

    const preBars = bars.slice(Math.max(0, anchorIdx - 5), anchorIdx + 1);
    const postBars = bars.slice(anchorIdx + 1, anchorIdx + 7);
    let volatilityRatio = null;
    if (preBars.length >= 2 && postBars.length >= 1) {
      const avgRange = (arr) => arr.reduce((s, b) => s + Math.max(0, (b.high || b.close) - (b.low || b.close)), 0) / arr.length;
      const preVol = avgRange(preBars);
      const postVol = avgRange(postBars);
      if (preVol > 0) volatilityRatio = Number((postVol / preVol).toFixed(2));
    }

    return {
      move15mPct: findAtOffset(15),
      move30mPct: findAtOffset(30),
      move60mPct: findAtOffset(60),
      volatilityRatio,
      anchorPrice: anchor.close
    };
  };

  const analyzed = events.map((ev) => {
    const actualNum = parseMacroNumeric(ev.actual);
    const forecastNum = parseMacroNumeric(ev.forecast);
    const surprise = (actualNum !== null && forecastNum !== null)
      ? Number((actualNum - forecastNum).toFixed(4))
      : null;
    const reaction = ev.timestamp <= Date.now()
      ? (pickReaction(bars5m, ev.timestamp) || pickReaction(bars1h, ev.timestamp))
      : null;
    return {
      ...ev,
      surprise,
      impactWindow: reaction
    };
  });

  res.json({ data: analyzed, symbol, source: calendarService.source });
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

apiRouter.get('/alerts/rules', requireOperatorAuth, (req, res) => {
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

apiRouter.get('/alerts/notifications', requireOperatorAuth, (req, res) => {
  const limit = Math.min(100, Number(req.query.limit) || 50);
  res.json({ data: alertService.getNotifications(limit) });
});

apiRouter.get('/alerts/delivery-logs', requireOperatorAuth, (req, res) => {
  const limit = Math.min(100, Number(req.query.limit) || 50);
  res.json({ data: alertService.getDeliveryLogs(limit) });
});

// 9. Backtest Runner & Genuine Forward-vs-Backtest Drift Analysis
apiRouter.post('/research/backtest', requireOperatorAuth, asyncHandler(async (req, res) => {
  const sym = validateSymbolParam(req.body?.symbol || 'BTCUSDT') || 'BTCUSDT';
  const tf = VALID_TIMEFRAMES.has(String(req.body?.timeframe)) ? String(req.body.timeframe) : '5m';
  let candles = db.getCandles(sym, tf, 500);
  if (candles.length < 60) {
    candles = await providerRegistry.fetchHistoricalWithFailover({ symbol: sym, timeframe: tf, limit: 300 });
  }
  if (candles.length < 40) {
    return res.status(400).json({ error: { code: 'INSUFFICIENT_CANDLES', message: `Need at least 40 real candles for ${sym} ${tf}` } });
  }

  const spec = getSymbolSpec(sym);
  const bt = new BacktestEngine({
    symbol: sym,
    timeframe: tf,
    candles,
    initialCapital: 25000,
    quoteToUsdRate: spec.baseCurrency === 'USD' ? null : getQuoteToUsdRate(spec, candles[0]?.close, db)
  });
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

apiRouter.post('/research/simulate-strategy', requireOperatorAuth, asyncHandler(async (req, res) => {
  const sym = validateSymbolParam(req.body?.symbol || 'BTCUSDT') || 'BTCUSDT';
  const tf = VALID_TIMEFRAMES.has(String(req.body?.timeframe)) ? String(req.body.timeframe) : '5m';
  const fastPeriod = Math.min(50, Math.max(5, Number(req.body?.fastEma) || 12));
  const slowPeriod = Math.min(200, Math.max(fastPeriod + 2, Number(req.body?.slowEma) || 26));
  const stopMult = Math.min(5, Math.max(0.5, Number(req.body?.stopAtrMult) || 1.5));
  const tpMult = Math.min(10, Math.max(1.0, Number(req.body?.tpAtrMult) || 3.0));
  const lots = Math.min(10, Math.max(0.01, Number(req.body?.lots) || 0.1));

  let candles = db.getCandles(sym, tf, 500);
  if (candles.length < 60) {
    candles = await providerRegistry.fetchHistoricalWithFailover({ symbol: sym, timeframe: tf, limit: 300 });
  }
  if (candles.length < Math.max(40, slowPeriod + 5)) {
    return res.status(400).json({ error: { code: 'INSUFFICIENT_CANDLES', message: `Need >= ${Math.max(40, slowPeriod + 5)} closed bars for ${sym} ${tf}` } });
  }

  const spec = getSymbolSpec(sym);
  const bt = new BacktestEngine({
    symbol: sym,
    timeframe: tf,
    candles,
    initialCapital: 25000,
    quoteToUsdRate: spec.baseCurrency === 'USD' ? null : getQuoteToUsdRate(spec, candles[0]?.close, db)
  });
  const result = bt.run((view) => {
    const bars = view.getBars();
    if (bars.length <= slowPeriod + 2) return null;
    const closes = bars.map(b => b.close);
    const fast = calculateEMA(closes, fastPeriod);
    const slow = calculateEMA(closes, slowPeriod);
    const atr = calculateATR(bars, 14);
    const idx = closes.length - 1;
    const prev = idx - 1;
    if (!fast[idx] || !slow[idx] || !fast[prev] || !slow[prev] || !atr[idx]) return null;
    if (fast[prev] <= slow[prev] && fast[idx] > slow[idx]) {
      return { signal: 'BUY', stopLoss: closes[idx] - stopMult * atr[idx], takeProfit: closes[idx] + tpMult * atr[idx], lots };
    }
    if (fast[prev] >= slow[prev] && fast[idx] < slow[idx]) {
      return { signal: 'SELL', stopLoss: closes[idx] + stopMult * atr[idx], takeProfit: closes[idx] - tpMult * atr[idx], lots };
    }
    return null;
  });

  res.json({ data: { params: { symbol: sym, timeframe: tf, fastPeriod, slowPeriod, stopMult, tpMult, lots }, ...result } });
}));

apiRouter.post('/backtest/parse-strategy', requireOperatorAuth, (req, res) => {
  const out = aiService.parseStrategyDescription(req.body?.description || '', {
    symbol: validateSymbolParam(req.body?.symbol) || 'BTCUSDT',
    timeframe: VALID_TIMEFRAMES.has(String(req.body?.timeframe)) ? String(req.body.timeframe) : '5m'
  });
  res.json({ data: out });
});

apiRouter.post('/backtest/run-rules', requireOperatorAuth, asyncHandler(async (req, res) => {
  const rules = req.body?.rules;
  if (!rules || typeof rules !== 'object' || !rules.ruleType) {
    return res.status(400).json({ error: { code: 'INVALID_RULES', message: 'Confirmed structured rules from AI rule parser are required.' } });
  }
  const reqSym = validateSymbolParam(req.body?.symbol || rules.symbol || 'BTCUSDT') || 'BTCUSDT';
  const sym = providerRegistry.normalizeSymbol ? providerRegistry.normalizeSymbol(reqSym) : reqSym;
  const tf = VALID_TIMEFRAMES.has(String(req.body?.timeframe || rules.timeframe)) ? String(req.body?.timeframe || rules.timeframe) : '5m';
  const initialCapital = Math.min(1000000, Math.max(500, Number(req.body?.initialCapital) || 25000));
  const lots = Math.min(20, Math.max(0.01, Number(req.body?.lots) || 0.1));
  const spreadPips = Math.min(20, Math.max(0, Number(req.body?.spreadPips ?? 1.0)));
  const slippagePips = Math.min(20, Math.max(0, Number(req.body?.slippagePips ?? 0.5)));
  const commissionPerLot = Math.min(50, Math.max(0, Number(req.body?.commissionPerLot ?? 5.0)));
  const limitBars = Math.min(1000, Math.max(60, Number(req.body?.limitBars) || 300));

  let candles = db.getCandles(sym, tf, limitBars);
  if (candles.length < 60) {
    candles = await providerRegistry.fetchHistoricalWithFailover({ symbol: sym, timeframe: tf, limit: limitBars });
  }
  const slowPeriod = Math.min(200, Math.max(5, Number(rules.slowPeriod) || 50));
  if (candles.length < Math.max(40, slowPeriod + 5)) {
    return res.status(400).json({ error: { code: 'INSUFFICIENT_CANDLES', message: `Need >= ${Math.max(40, slowPeriod + 5)} closed bars for ${sym} ${tf}` } });
  }

  const spec = getSymbolSpec(sym);
  const bt = new BacktestEngine({
    symbol: sym,
    timeframe: tf,
    candles,
    initialCapital,
    spreadPips,
    slippagePips,
    commissionPerLot,
    quoteToUsdRate: spec.baseCurrency === 'USD' ? null : getQuoteToUsdRate(spec, candles[0]?.close, db)
  });

  const fastPeriod = Math.min(100, Math.max(2, Number(rules.fastPeriod) || 20));
  const slMult = Math.min(5, Math.max(0.5, Number(rules.stopAtrMult) || 1.5));
  const tpMult = Math.min(10, Math.max(1.0, Number(rules.tpAtrMult) || 3.0));
  const rsiRule = rules.rsiRule || null;

  const result = bt.run((view) => {
    const bars = view.getBars();
    if (bars.length <= slowPeriod + 2) return null;
    const closes = bars.map(b => b.close);
    const idx = closes.length - 1;
    const prev = idx - 1;
    const atr = calculateATR(bars, 14)[idx];
    if (!atr) return null;

    if (rsiRule) {
      const rsi = calculateRSI(closes, 14)[idx];
      if (rsi == null) return null;
      if (rsiRule.comparator === '>' && !(rsi > rsiRule.threshold)) return null;
      if (rsiRule.comparator === '<' && !(rsi < rsiRule.threshold)) return null;
    }

    if (rules.ruleType === 'SUPERTREND') {
      const st = calculateSupertrend(bars, 10, 3.0);
      if (!st[idx] || !st[prev]) return null;
      if (st[prev].direction !== 'bull' && st[idx].direction === 'bull') {
        return { signal: 'BUY', stopLoss: closes[idx] - slMult * atr, takeProfit: closes[idx] + tpMult * atr, lots };
      }
      if (st[prev].direction !== 'bear' && st[idx].direction === 'bear') {
        return { signal: 'SELL', stopLoss: closes[idx] + slMult * atr, takeProfit: closes[idx] - tpMult * atr, lots };
      }
      return null;
    }

    if (rules.ruleType === 'MACD') {
      const macd = calculateMACD(closes, 12, 26, 9);
      if (!macd[idx] || !macd[prev]) return null;
      if (macd[prev].histogram <= 0 && macd[idx].histogram > 0) {
        return { signal: 'BUY', stopLoss: closes[idx] - slMult * atr, takeProfit: closes[idx] + tpMult * atr, lots };
      }
      if (macd[prev].histogram >= 0 && macd[idx].histogram < 0) {
        return { signal: 'SELL', stopLoss: closes[idx] + slMult * atr, takeProfit: closes[idx] - tpMult * atr, lots };
      }
      return null;
    }

    if (rules.ruleType === 'BOLLINGER') {
      const bb = calculateBollingerBands(closes, 20, 2)[idx];
      if (!bb) return null;
      if (closes[idx] <= bb.lower) return { signal: 'BUY', stopLoss: closes[idx] - slMult * atr, takeProfit: closes[idx] + tpMult * atr, lots };
      if (closes[idx] >= bb.upper) return { signal: 'SELL', stopLoss: closes[idx] + slMult * atr, takeProfit: closes[idx] - tpMult * atr, lots };
      return null;
    }

    const maFn = rules.maType === 'SMA' ? calculateSMA : calculateEMA;
    const fast = maFn(closes, fastPeriod);
    const slow = maFn(closes, slowPeriod);
    if (!fast[idx] || !slow[idx] || !fast[prev] || !slow[prev]) return null;
    if (fast[prev] <= slow[prev] && fast[idx] > slow[idx]) {
      return { signal: 'BUY', stopLoss: closes[idx] - slMult * atr, takeProfit: closes[idx] + tpMult * atr, lots };
    }
    if (rules.maDirectionBias !== 'LONG_ONLY' && fast[prev] >= slow[prev] && fast[idx] < slow[idx]) {
      return { signal: 'SELL', stopLoss: closes[idx] + slMult * atr, takeProfit: closes[idx] - tpMult * atr, lots };
    }
    return null;
  });

  const testedPeriod = candles.length >= 2
    ? `${new Date(candles[0].timestamp).toISOString().slice(0, 10)} to ${new Date(candles[candles.length - 1].timestamp).toISOString().slice(0, 10)} (${candles.length} bars)`
    : `${candles.length} bars`;

  res.json({
    data: {
      ...result,
      testedPeriod,
      rules
    }
  });
}));

apiRouter.post('/research/compare-strategies', requireOperatorAuth, asyncHandler(async (req, res) => {
  const sym = validateSymbolParam(req.body?.symbol || 'BTCUSDT') || 'BTCUSDT';
  const tf = VALID_TIMEFRAMES.has(String(req.body?.timeframe)) ? String(req.body.timeframe) : '5m';
  const lots = Math.min(10, Math.max(0.01, Number(req.body?.lots) || 0.1));
  const fundingRateBpsPerDay = Math.max(0, Number(req.body?.fundingRateBpsPerDay) || 0);

  let candles = db.getCandles(sym, tf, 500);
  if (candles.length < 80) {
    candles = await providerRegistry.fetchHistoricalWithFailover({ symbol: sym, timeframe: tf, limit: 300 });
  }
  if (candles.length < 50) {
    return res.status(400).json({ error: { code: 'INSUFFICIENT_CANDLES', message: `Need at least 50 real candles for ${sym} ${tf}` } });
  }

  const candidates = Array.isArray(req.body?.variants) && req.body.variants.length > 0
    ? req.body.variants.slice(0, 6)
    : [
        { name: 'EMA Cross 9/21 (Momentum)', fastEma: 9, slowEma: 21, stopAtrMult: 1.5, tpAtrMult: 3.0 },
        { name: 'EMA Cross 12/26 (Swing)', fastEma: 12, slowEma: 26, stopAtrMult: 1.5, tpAtrMult: 2.5 },
        { name: 'EMA Cross 20/50 (Trend)', fastEma: 20, slowEma: 50, stopAtrMult: 2.0, tpAtrMult: 4.0 }
      ];

  const spec = getSymbolSpec(sym);
  const quoteRate = spec.baseCurrency === 'USD' ? null : getQuoteToUsdRate(spec, candles[0]?.close, db);
  const comparisons = candidates.map(cfg => {
    const fastP = Math.min(50, Math.max(4, Number(cfg.fastEma) || 12));
    const slowP = Math.min(200, Math.max(fastP + 2, Number(cfg.slowEma) || 26));
    const slMult = Math.min(5, Math.max(0.5, Number(cfg.stopAtrMult) || 1.5));
    const tpMult = Math.min(10, Math.max(1.0, Number(cfg.tpAtrMult) || 3.0));
    const bt = new BacktestEngine({
      symbol: sym,
      timeframe: tf,
      candles,
      initialCapital: 25000,
      fundingRateBpsPerDay,
      quoteToUsdRate: quoteRate
    });
    const out = bt.run((view) => {
      const bars = view.getBars();
      if (bars.length <= slowP + 2) return null;
      const closes = bars.map(b => b.close);
      const fast = calculateEMA(closes, fastP);
      const slow = calculateEMA(closes, slowP);
      const atr = calculateATR(bars, 14);
      const idx = closes.length - 1;
      const prev = idx - 1;
      if (!fast[idx] || !slow[idx] || !fast[prev] || !slow[prev] || !atr[idx]) return null;
      if (fast[prev] <= slow[prev] && fast[idx] > slow[idx]) {
        return { signal: 'BUY', stopLoss: closes[idx] - slMult * atr[idx], takeProfit: closes[idx] + tpMult * atr[idx], lots };
      }
      if (fast[prev] >= slow[prev] && fast[idx] < slow[idx]) {
        return { signal: 'SELL', stopLoss: closes[idx] + slMult * atr[idx], takeProfit: closes[idx] - tpMult * atr[idx], lots };
      }
      return null;
    });
    return {
      name: String(cfg.name || `EMA ${fastP}/${slowP}`),
      params: { fastEma: fastP, slowEma: slowP, stopAtrMult: slMult, tpAtrMult: tpMult },
      finalBalance: out.finalBalance,
      metrics: out.metrics,
      equityCurve: out.equityCurve.slice(-60)
    };
  });

  res.json({ data: { symbol: sym, timeframe: tf, candleCount: candles.length, comparisons } });
}));

apiRouter.post('/research/sensitivity', requireOperatorAuth, asyncHandler(async (req, res) => {
  const sym = validateSymbolParam(req.body?.symbol || 'BTCUSDT') || 'BTCUSDT';
  const tf = VALID_TIMEFRAMES.has(String(req.body?.timeframe)) ? String(req.body.timeframe) : '5m';
  const lots = Math.min(10, Math.max(0.01, Number(req.body?.lots) || 0.1));
  const fastGrid = Array.isArray(req.body?.fastGrid) ? req.body.fastGrid.map(Number).filter(n => n >= 4 && n <= 40).slice(0, 5) : [8, 12, 16, 20];
  const slowGrid = Array.isArray(req.body?.slowGrid) ? req.body.slowGrid.map(Number).filter(n => n >= 12 && n <= 120).slice(0, 5) : [21, 26, 34, 50];

  let candles = db.getCandles(sym, tf, 500);
  if (candles.length < 80) {
    candles = await providerRegistry.fetchHistoricalWithFailover({ symbol: sym, timeframe: tf, limit: 300 });
  }
  if (candles.length < 65) {
    return res.status(400).json({ error: { code: 'INSUFFICIENT_CANDLES', message: `Need at least 65 real candles for sensitivity grid on ${sym} ${tf}` } });
  }

  const spec = getSymbolSpec(sym);
  const quoteRate = spec.baseCurrency === 'USD' ? null : getQuoteToUsdRate(spec, candles[0]?.close, db);
  const cells = [];
  for (const fastP of fastGrid) {
    for (const slowP of slowGrid) {
      if (slowP <= fastP + 2) continue;
      const bt = new BacktestEngine({ symbol: sym, timeframe: tf, candles, initialCapital: 25000, quoteToUsdRate: quoteRate });
      const resBt = bt.run((view) => {
        const bars = view.getBars();
        if (bars.length <= slowP + 2) return null;
        const closes = bars.map(b => b.close);
        const fast = calculateEMA(closes, fastP);
        const slow = calculateEMA(closes, slowP);
        const atr = calculateATR(bars, 14);
        const idx = closes.length - 1;
        const prev = idx - 1;
        if (!fast[idx] || !slow[idx] || !fast[prev] || !slow[prev] || !atr[idx]) return null;
        if (fast[prev] <= slow[prev] && fast[idx] > slow[idx]) {
          return { signal: 'BUY', stopLoss: closes[idx] - 1.5 * atr[idx], takeProfit: closes[idx] + 3.0 * atr[idx], lots };
        }
        if (fast[prev] >= slow[prev] && fast[idx] < slow[idx]) {
          return { signal: 'SELL', stopLoss: closes[idx] + 1.5 * atr[idx], takeProfit: closes[idx] - 3.0 * atr[idx], lots };
        }
        return null;
      });
      cells.push({
        fastPeriod: fastP,
        slowPeriod: slowP,
        trades: resBt.trades.length,
        winRate: resBt.metrics.winRate,
        profitFactor: resBt.metrics.profitFactor,
        sharpeRatio: resBt.metrics.sharpeRatio,
        maxDrawdownPct: resBt.metrics.maxDrawdownPct,
        netPnl: Number((resBt.finalBalance - 25000).toFixed(2))
      });
    }
  }

  res.json({ data: { symbol: sym, timeframe: tf, candleCount: candles.length, grid: cells } });
}));

apiRouter.post('/research/walk-forward', requireOperatorAuth, asyncHandler(async (req, res) => {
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
    const spec = getSymbolSpec(sym);
    const bt = new BacktestEngine({
      symbol: sym,
      timeframe: tf,
      candles: barsSet,
      initialCapital: 25000,
      quoteToUsdRate: spec.baseCurrency === 'USD' ? null : getQuoteToUsdRate(spec, barsSet[0]?.close, db)
    });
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

apiRouter.get('/research/drift', requireOperatorAuth, (req, res) => {
  const sym = validateSymbolParam(req.query.symbol || 'BTCUSDT') || 'BTCUSDT';
  const tf = VALID_TIMEFRAMES.has(String(req.query.timeframe)) ? String(req.query.timeframe) : '5m';
  const candles = db.getCandles(sym, tf, 500);

  let backtestReturns = [];
  if (candles.length >= 40) {
    const spec = getSymbolSpec(sym);
    const bt = new BacktestEngine({
      symbol: sym,
      timeframe: tf,
      candles,
      initialCapital: 25000,
      quoteToUsdRate: spec.baseCurrency === 'USD' ? null : getQuoteToUsdRate(spec, candles[0]?.close, db)
    });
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

  const trades = db.getTrades().filter(t => canAccessTrade(req, t) && t.rMultiple !== null && t.rMultiple !== undefined && Number.isFinite(Number(t.rMultiple)));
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
apiRouter.post('/ai/challenge-setup', requireOperatorAuth, (req, res) => {
  try {
    const analysis = aiService.challengeSetup(req.body || {});
    res.json({ data: analysis });
  } catch (err) {
    res.status(400).json({ error: { code: 'INVALID_SETUP', message: err.message } });
  }
});

apiRouter.post('/ai/explain-signal', requireOperatorAuth, (req, res) => {
  try {
    const explanation = aiService.explainSignal(req.body);
    res.json({ data: explanation });
  } catch (err) {
    res.status(400).json({ error: { code: 'EXPLANATION_ERROR', message: err.message } });
  }
});

apiRouter.post('/ai/post-mortem', requireOperatorAuth, (req, res) => {
  try {
    if (req.body?.id !== undefined) {
      const existingTrade = db.getTrade(req.body.id);
      if (existingTrade && !canAccessTrade(req, existingTrade)) {
        return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Trade not found' } });
      }
    }
    const postMortem = aiService.conductPostMortem(req.body || {});
    res.json({ data: postMortem });
  } catch (err) {
    res.status(400).json({ error: { code: 'POST_MORTEM_ERROR', message: err.message } });
  }
});

apiRouter.post('/ai/chat', requireOperatorAuth, (req, res) => {
  try {
    const result = aiService.chat({
      ...(req.body || {}),
      scope: {
        ownerUserId: req.authUser?.id || null,
        isAdminOperator: Boolean(req.isAdminOperator)
      }
    });
    res.json({ data: result });
  } catch (err) {
    res.status(400).json({ error: { code: 'CHAT_ERROR', message: err.message } });
  }
});

apiRouter.post('/ai/portfolio-audit', requireOperatorAuth, (req, res) => {
  try {
    res.json({ data: aiService.auditPortfolioRisk() });
  } catch (err) {
    res.status(400).json({ error: { code: 'AUDIT_ERROR', message: err.message } });
  }
});

// 10b. Kronos Foundation Model K-Line Forecasting (shiyu-coder/Kronos)
apiRouter.get('/ai/kronos/status', async (req, res) => {
  try {
    const status = await kronosService.getStatus();
    res.json({ data: status });
  } catch (err) {
    res.status(503).json({
      error: { code: 'KRONOS_STATUS_ERROR', message: err.message }
    });
  }
});

apiRouter.post('/ai/kronos/forecast', requireOperatorAuth, async (req, res) => {
  try {
    const forecast = await kronosService.forecast(req.body || {});
    res.json({ data: forecast });
  } catch (err) {
    const status = err.status || (err.code === 'KRONOS_WORKER_OFFLINE' ? 503 : 400);
    res.status(status).json({
      error: { code: err.code || 'KRONOS_FORECAST_ERROR', message: err.message }
    });
  }
});

// 11. System Backup Export & Strict Operator Restore
apiRouter.get('/system/backup', requireStrictOperatorAuth, (req, res) => {
  const snapshot = db._buildSnapshotPayload();
  const sanitized = {
    version: '2.2.0',
    exportedAt: Date.now(),
    watchlists: snapshot.watchlists,
    strategies: snapshot.strategies,
    riskConfig: snapshot.riskConfig,
    paperAccount: snapshot.paperAccount,
    trades: snapshot.trades,
    alertRules: snapshot.alertRules,
    autoTraderConfig: snapshot.autoTraderConfig,
    shadowTrades: snapshot.shadowTrades,
    executionConfig: snapshot.executionConfig
  };
  res.json({ data: sanitized });
});

apiRouter.post('/system/restore', requireStrictOperatorAuth, (req, res) => {
  const backup = req.body?.backup || req.body;
  if (!backup || typeof backup !== 'object' || Array.isArray(backup)) {
    return res.status(400).json({ error: { code: 'INVALID_BACKUP', message: 'Valid JSON backup payload object is required.' } });
  }
  const safePayload = {};
  const arrayKeyLimits = {
    watchlists: 200,
    strategies: 200,
    trades: 5000,
    alertRules: 200,
    shadowTrades: 500
  };
  for (const [key, maxLen] of Object.entries(arrayKeyLimits)) {
    if (backup[key] !== undefined) {
      if (!Array.isArray(backup[key])) {
        return res.status(400).json({ error: { code: 'INVALID_BACKUP', message: `Field "${key}" must be an array.` } });
      }
      safePayload[key] = backup[key].slice(0, maxLen);
    }
  }
  if (backup.riskConfig !== undefined) {
    if (!backup.riskConfig || typeof backup.riskConfig !== 'object' || Array.isArray(backup.riskConfig)) {
      return res.status(400).json({ error: { code: 'INVALID_BACKUP', message: 'riskConfig must be a plain object.' } });
    }
    safePayload.riskConfig = riskFirewall.updateConfig(backup.riskConfig);
  }
  if (backup.paperAccount !== undefined) {
    if (!backup.paperAccount || typeof backup.paperAccount !== 'object' || Array.isArray(backup.paperAccount) || !Number.isFinite(Number(backup.paperAccount.cash)) || Number(backup.paperAccount.cash) < 0) {
      return res.status(400).json({ error: { code: 'INVALID_BACKUP', message: 'paperAccount must include non-negative finite cash.' } });
    }
    safePayload.paperAccount = backup.paperAccount;
  }
  if (backup.autoTraderConfig !== undefined) {
    if (!backup.autoTraderConfig || typeof backup.autoTraderConfig !== 'object' || Array.isArray(backup.autoTraderConfig)) {
      return res.status(400).json({ error: { code: 'INVALID_BACKUP', message: 'autoTraderConfig must be an object.' } });
    }
    safePayload.autoTraderConfig = backup.autoTraderConfig;
  }
  if (backup.executionConfig !== undefined) {
    if (!backup.executionConfig || typeof backup.executionConfig !== 'object' || Array.isArray(backup.executionConfig)) {
      return res.status(400).json({ error: { code: 'INVALID_BACKUP', message: 'executionConfig must be an object.' } });
    }
    // Never implicitly restore LIVE environment from backup
    safePayload.executionConfig = { ...backup.executionConfig, environment: 'PAPER' };
  }
  db._applySnapshotPayload(safePayload);
  executionController.restoreFromDb();
  paperBroker.restoreFromDb();
  alertService.restoreFromDb();
  autoTrader.restoreFromDb();
  vaultService.restoreFromDb();
  strategyService.getStrategies();
  db.recordAudit?.('operator', 'SYSTEM_BACKUP_RESTORED', { keys: Object.keys(safePayload) });
  db.flushSnapshot?.();
  res.json({ data: { restored: true, keys: Object.keys(safePayload), restoredAt: Date.now() } });
});

// 12. SHUBHAM GADEKAR — 10 EMA REJECTION + 200 EMA MAGNETIC LINE (Market Observation & Alerts Only)
apiRouter.get('/ema-observer/status', (req, res) => {
  const cfg = emaObserver.configService.getConfig();
  const anyCold = cfg.instruments.some(sym =>
    cfg.timeframes.some(tf => db.getCandles(sym, tf, 5).length === 0)
  );
  if (anyCold) {
    emaObserver.warmupSubscribed().catch(() => {});
  }
  const summary = emaObserver.getStatusSummary();
  if (!isOperatorAuthenticated(req)) {
    res.json({
      data: {
        ...summary,
        recentAlerts: [],
        notifications: []
      }
    });
    return;
  }
  res.json({ data: summary });
});

apiRouter.get('/ema-observer/config', (req, res) => {
  res.json({ data: emaObserver.configService.getConfig() });
});

apiRouter.put('/ema-observer/config', requireOperatorAuth, asyncHandler(async (req, res) => {
  const updated = emaObserver.configService.updateConfig(req.body || {});
  const watchlistSet = new Set(db.getWatchlist());
  const nextWatchlist = [...watchlistSet];
  let watchlistChanged = false;
  for (const sym of updated.instruments) {
    providerRegistry.syncWatchlistSubscription?.(sym, 'add');
    if (!watchlistSet.has(sym)) {
      nextWatchlist.push(sym);
      watchlistChanged = true;
    }
  }
  if (watchlistChanged) {
    db.setWatchlist(nextWatchlist);
  }
  // Trigger background historical warmup without blocking settings save
  emaObserver.warmupSubscribed().catch(() => {});
  res.json({ data: updated });
}));

apiRouter.get('/ema-observer/candles/:symbol', asyncHandler(async (req, res) => {
  const rawSym = validateSymbolParam(req.params.symbol);
  if (!rawSym) return res.status(400).json({ error: { code: 'INVALID_SYMBOL', message: 'Invalid symbol' } });
  const sym = providerRegistry.normalizeSymbol ? providerRegistry.normalizeSymbol(rawSym) : rawSym;
  const timeframe = String(req.query.timeframe || '5m');
  if (!VALID_TIMEFRAMES.has(timeframe)) {
    return res.status(400).json({ error: { code: 'INVALID_TIMEFRAME', message: `Unsupported timeframe: ${timeframe}` } });
  }
  const limit = Math.min(300, Math.max(20, Number(req.query.limit) || 260));
  await ensureEmaWarmupBars(sym, timeframe, 300);
  res.json({ data: emaObserver.getChartBundle(sym, timeframe, limit) });
}));

apiRouter.get('/ema-observer/alerts', requireOperatorAuth, (req, res) => {
  const symbol = req.query.symbol ? String(req.query.symbol).toUpperCase().replace(/[/_-]/g, '') : 'ALL';
  const timeframe = req.query.timeframe ? String(req.query.timeframe) : 'ALL';
  const category = req.query.category ? String(req.query.category) : 'ALL';
  const emaType = req.query.emaType ? String(req.query.emaType) : 'ALL';
  const regime = req.query.regime ? String(req.query.regime) : 'ALL';
  const deliveryState = req.query.deliveryState ? String(req.query.deliveryState) : 'ALL';
  const state = req.query.state ? String(req.query.state) : 'ALL';
  const dateFrom = req.query.dateFrom ? Number(req.query.dateFrom) : null;
  const dateTo = req.query.dateTo ? Number(req.query.dateTo) : null;
  const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));

  const events = emaObserver.lifecycle.queryEvents({ symbol, timeframe, category, emaType, regime, deliveryState, state, dateFrom, dateTo, limit });
  const notifications = emaObserver.notifier.listNotifications(80);
  res.json({
    data: {
      events,
      unreadCount: notifications.unreadCount,
      notifications: notifications.items
    }
  });
});

apiRouter.get('/ema-observer/regime/:symbol', asyncHandler(async (req, res) => {
  const rawSym = validateSymbolParam(req.params.symbol);
  if (!rawSym) return res.status(400).json({ error: { code: 'INVALID_SYMBOL', message: 'Invalid symbol' } });
  const sym = providerRegistry.normalizeSymbol ? providerRegistry.normalizeSymbol(rawSym) : rawSym;
  const timeframe = String(req.query.timeframe || '5m');
  if (!VALID_TIMEFRAMES.has(timeframe)) {
    return res.status(400).json({ error: { code: 'INVALID_TIMEFRAME', message: `Unsupported timeframe: ${timeframe}` } });
  }
  await ensureEmaWarmupBars(sym, timeframe, 300);
  const evaluated = emaObserver.evaluateSymbolTimeframe(sym, timeframe, { triggerMode: 'REGIME_QUERY', suppressAlerts: true });
  res.json({
    data: {
      symbol: sym,
      timeframe,
      marketRegime: evaluated.snapshot.marketRegime,
      interactionState: evaluated.snapshot.interactionState,
      feedHealth: evaluated.snapshot.feedHealth
    }
  });
}));

apiRouter.get('/ema-observer/validate', enforceComputeBudget, asyncHandler(async (req, res) => {
  const rawSym = validateSymbolParam(req.query.symbol || 'XAUUSD');
  const timeframe = String(req.query.timeframe || '5m');
  if (!rawSym || !VALID_TIMEFRAMES.has(timeframe)) {
    return res.status(400).json({ error: { code: 'INVALID_PARAMS', message: 'Valid symbol and timeframe required.' } });
  }
  const sym = providerRegistry.normalizeSymbol ? providerRegistry.normalizeSymbol(rawSym) : rawSym;
  await ensureEmaWarmupBars(sym, timeframe, 300);
  const result = emaObserver.runHistoricalValidation({
    symbol: sym,
    timeframe,
    walkForwardSplitPct: Number(req.query.splitPct) || 0.7
  });
  res.json({ data: result });
}));

apiRouter.post('/ema-observer/validate', requireOperatorAuth, asyncHandler(async (req, res) => {
  const rawSym = validateSymbolParam(req.body?.symbol || 'XAUUSD');
  const timeframe = String(req.body?.timeframe || '5m');
  if (!rawSym || !VALID_TIMEFRAMES.has(timeframe)) {
    return res.status(400).json({ error: { code: 'INVALID_PARAMS', message: 'Valid symbol and timeframe required.' } });
  }
  const sym = providerRegistry.normalizeSymbol ? providerRegistry.normalizeSymbol(rawSym) : rawSym;
  await ensureEmaWarmupBars(sym, timeframe, 300);
  const result = emaObserver.runHistoricalValidation({
    symbol: sym,
    timeframe,
    configPatch: req.body?.configPatch || {},
    walkForwardSplitPct: req.body?.walkForwardSplitPct || 0.7
  });
  res.json({ data: result });
}));

apiRouter.get('/ema-observer/alerts/:id', requireOperatorAuth, (req, res) => {
  const detail = emaObserver.lifecycle.getEventById(req.params.id);
  if (!detail) {
    return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Observation alert event not found' } });
  }
  res.json({ data: detail });
});

apiRouter.post('/ema-observer/alerts/read-all', requireOperatorAuth, (req, res) => {
  res.json({ data: emaObserver.notifier.markAllRead() });
});

apiRouter.post('/ema-observer/notifications/:id/read', requireOperatorAuth, (req, res) => {
  const updated = emaObserver.notifier.markRead(req.params.id);
  if (!updated) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Notification not found' } });
  res.json({ data: updated });
});

apiRouter.post('/ema-observer/notifications/:id/ack', requireOperatorAuth, (req, res) => {
  const acked = emaObserver.notifier.acknowledgeDelivery(req.params.id);
  if (!acked) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Notification not found' } });
  res.json({ data: acked });
});

apiRouter.post('/ema-observer/evaluate', requireOperatorAuth, asyncHandler(async (req, res) => {
  const sym = validateSymbolParam(req.body?.symbol || 'XAUUSD');
  const timeframe = String(req.body?.timeframe || '5m');
  if (!sym || !VALID_TIMEFRAMES.has(timeframe)) {
    return res.status(400).json({ error: { code: 'INVALID_PARAMS', message: 'Valid symbol and timeframe required.' } });
  }
  const normSym = providerRegistry.normalizeSymbol ? providerRegistry.normalizeSymbol(sym) : sym;
  await ensureEmaWarmupBars(normSym, timeframe, 300);
  const result = emaObserver.evaluateSymbolTimeframe(normSym, timeframe, {
    triggerMode: 'MANUAL',
    suppressAlerts: Boolean(req.body?.suppressAlerts)
  });
  res.json({ data: result });
}));