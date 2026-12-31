/**
 * Kronos Foundation Model Client & Sidecar Lifecycle Service
 * Bridges SID ALGO OHLCV stores with services/kronos (shiyu-coder/Kronos).
 * Enforces strict zero-fabrication rules: never simulates forecasts when worker is offline.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { getSymbolSpec } from '@trading-platform/shared';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const VALID_TIMEFRAMES = new Set(['1m', '3m', '5m', '15m', '30m', '1H', '4H', '1D', '1W']);
const VALID_MODELS = new Set(['kronos-mini', 'kronos-small', 'kronos-base']);
const CACHE_MAX = 50;

export class KronosService {
  constructor({ db, dataHealthTracker = null, fetchFn = null } = {}) {
    this.db = db;
    this.dataHealthTracker = dataHealthTracker;
    this.fetchFn = fetchFn || ((...args) => fetch(...args));

    const rawEnvUrl = String(process.env.KRONOS_SERVICE_URL || '').trim().replace(/\/+$/, '');
    const normalizedEnvUrl = rawEnvUrl
      ? (/^https?:\/\//i.test(rawEnvUrl) ? rawEnvUrl : `http://${rawEnvUrl}`)
      : '';
    this.externalUrl = /^https?:\/\/[^\s]+$/i.test(normalizedEnvUrl) ? normalizedEnvUrl : null;

    this.host = process.env.KRONOS_HOST || '127.0.0.1';
    this.port = Number(process.env.KRONOS_PORT || 8787);
    this.localUrl = `http://${this.host}:${this.port}`;

    this.kronosDir = path.resolve(__dirname, '../../../services/kronos');
    this.venvPython = path.join(
      this.kronosDir,
      '.venv',
      process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'
    );
    this.serverScript = path.join(this.kronosDir, 'server.py');
    this.hasLocalVenv = fs.existsSync(this.venvPython) && fs.existsSync(this.serverScript);
    this.autoStart = process.env.KRONOS_AUTO_START !== 'false';

    this._child = null;
    this._startPromise = null;
    this._lastError = null;
    this._cache = new Map();
  }

  getActiveBaseUrl() {
    if (this.externalUrl) return this.externalUrl;
    if (this.hasLocalVenv) return this.localUrl;
    return null;
  }

  async _fetchHealth(baseUrl, timeoutMs = 2000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await this.fetchFn(`${baseUrl}/health`, {
        method: 'GET',
        signal: controller.signal
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async getStatus() {
    const baseUrl = this.getActiveBaseUrl();
    const mode = this.externalUrl
      ? 'EXTERNAL_URL'
      : (this.hasLocalVenv ? 'LOCAL_SIDECAR' : 'UNCONFIGURED');

    if (!baseUrl) {
      return {
        available: false,
        configured: false,
        canAutoStart: false,
        state: 'WORKER_OFFLINE',
        mode,
        defaultModel: 'kronos-mini',
        loadedModel: null,
        device: null,
        error: 'Kronos Python worker is not configured on this runtime. Set KRONOS_SERVICE_URL or install services/kronos/.venv locally.',
        models: [
          { key: 'kronos-mini', name: 'Kronos-mini', params: '4.1M', maxContext: 512 },
          { key: 'kronos-small', name: 'Kronos-small', params: '24.7M', maxContext: 512 },
          { key: 'kronos-base', name: 'Kronos-base', params: '102.3M', maxContext: 512 }
        ]
      };
    }

    const health = await this._fetchHealth(baseUrl, 3500);
    if (!health) {
      return {
        available: false,
        configured: true,
        canAutoStart: Boolean(!this.externalUrl && this.hasLocalVenv && this.autoStart),
        state: !this.externalUrl && this.hasLocalVenv && this.autoStart ? 'STANDBY_LOCAL' : 'WORKER_OFFLINE',
        mode,
        defaultModel: process.env.KRONOS_DEFAULT_MODEL || 'kronos-mini',
        loadedModel: null,
        device: null,
        error: this._lastError || (!this.externalUrl && this.hasLocalVenv && this.autoStart
          ? 'Local Kronos sidecar is standing by and will auto-start on the first forecast request.'
          : 'Configured Kronos worker is unreachable.'),
        models: [
          { key: 'kronos-mini', name: 'Kronos-mini', params: '4.1M', maxContext: 512 },
          { key: 'kronos-small', name: 'Kronos-small', params: '24.7M', maxContext: 512 },
          { key: 'kronos-base', name: 'Kronos-base', params: '102.3M', maxContext: 512 }
        ]
      };
    }

    return {
      available: true,
      configured: true,
      canAutoStart: Boolean(!this.externalUrl && this.hasLocalVenv && this.autoStart),
      state: health.status || 'READY',
      mode,
      defaultModel: health.defaultModel || 'kronos-mini',
      loadedModel: health.loadedModel || null,
      device: health.device || 'cpu',
      torchVersion: health.torchVersion || null,
      lastLoadMs: health.lastLoadMs || null,
      error: health.lastError || null,
      models: Array.isArray(health.models) ? health.models : []
    };
  }

  async ensureWorkerReady() {
    if (this.externalUrl) {
      const health = await this._fetchHealth(this.externalUrl, 15000);
      if (!health) {
        const err = new Error('Configured external KRONOS_SERVICE_URL is unreachable');
        err.code = 'KRONOS_WORKER_OFFLINE';
        err.status = 503;
        throw err;
      }
      return this.externalUrl;
    }

    if (!this.hasLocalVenv) {
      const err = new Error('Kronos Python worker is unavailable in this deployment (services/kronos/.venv not installed and KRONOS_SERVICE_URL unset).');
      err.code = 'KRONOS_WORKER_OFFLINE';
      err.status = 503;
      throw err;
    }

    const existing = await this._fetchHealth(this.localUrl, 1200);
    if (existing) return this.localUrl;

    if (!this.autoStart) {
      const err = new Error('Local Kronos worker is not running and KRONOS_AUTO_START is disabled.');
      err.code = 'KRONOS_WORKER_OFFLINE';
      err.status = 503;
      throw err;
    }

    if (this._startPromise) return this._startPromise;

    this._startPromise = (async () => {
      try {
        if (!this._child || this._child.exitCode !== null) {
          this._child = spawn(this.venvPython, ['server.py'], {
            cwd: this.kronosDir,
            env: {
              ...process.env,
              KRONOS_HOST: this.host,
              KRONOS_PORT: String(this.port)
            },
            stdio: ['ignore', 'pipe', 'pipe']
          });

          this._child.stderr?.on('data', (chunk) => {
            const msg = String(chunk).trim();
            if (msg) this._lastError = msg.slice(-240);
          });
          this._child.on('exit', (code) => {
            if (code !== 0 && code !== null) {
              this._lastError = `Kronos worker exited with code ${code}`;
            }
            this._child = null;
          });
        }

        const deadline = Date.now() + 30000;
        while (Date.now() < deadline) {
          if (this._child && this._child.exitCode !== null) break;
          const h = await this._fetchHealth(this.localUrl, 1000);
          if (h) {
            this._lastError = null;
            return this.localUrl;
          }
          await new Promise((r) => setTimeout(r, 400));
        }

        const err = new Error(this._lastError || 'Timed out waiting for local Kronos worker to start.');
        err.code = 'KRONOS_WORKER_OFFLINE';
        err.status = 503;
        throw err;
      } finally {
        this._startPromise = null;
      }
    })();

    return this._startPromise;
  }

  stopWorker() {
    if (this._child && this._child.exitCode === null) {
      try {
        this._child.kill();
      } catch {}
    }
    this._child = null;
  }

  async forecast({
    symbol = 'BTCUSDT',
    timeframe = '5m',
    predLen = 16,
    modelKey = process.env.KRONOS_DEFAULT_MODEL || 'kronos-mini',
    temperature = 0.8,
    topP = 0.9,
    sampleCount = 1
  } = {}) {
    const cleanSymbol = String(symbol || '').trim().toUpperCase();
    if (!/^[A-Z0-9.-]{2,20}$/.test(cleanSymbol) || cleanSymbol.includes('..') || cleanSymbol.startsWith('.') || cleanSymbol.endsWith('.')) {
      const err = new Error(`Unsupported instrument symbol: ${cleanSymbol}`);
      err.code = 'INVALID_SYMBOL';
      err.status = 400;
      throw err;
    }
    const spec = getSymbolSpec(cleanSymbol);
    if (!spec) {
      const err = new Error(`Unsupported instrument symbol: ${cleanSymbol}`);
      err.code = 'INVALID_SYMBOL';
      err.status = 400;
      throw err;
    }

    const tf = VALID_TIMEFRAMES.has(timeframe) ? timeframe : '5m';
    const normModel = VALID_MODELS.has(modelKey) ? modelKey : 'kronos-mini';
    const normPredLen = Math.max(1, Math.min(48, Math.round(Number(predLen) || 16)));
    const normSamples = Math.max(1, Math.min(3, Math.round(Number(sampleCount) || 1)));
    const normTemp = Math.max(0.2, Math.min(1.5, Number(temperature) || 0.8));
    const normTopP = Math.max(0.1, Math.min(1.0, Number(topP) || 0.9));

    const rawCandles = this.db?.getCandles(cleanSymbol, tf, 512) || [];
    const closedCandles = rawCandles.filter(
      (b) => b && b.state !== 'FORMING' && Number.isFinite(b.open) && Number.isFinite(b.high) && Number.isFinite(b.low) && Number.isFinite(b.close) && b.close > 0
    );

    if (closedCandles.length < 32) {
      const err = new Error(`Insufficient verified closed bars for ${cleanSymbol} (${tf}): need >= 32, have ${closedCandles.length}`);
      err.code = 'INSUFFICIENT_REAL_HISTORY';
      err.status = 422;
      throw err;
    }

    const lastBar = closedCandles[closedCandles.length - 1];
    const cacheKey = `${cleanSymbol}:${tf}:${lastBar.timestamp}:${normPredLen}:${normModel}:${normTemp}:${normTopP}:${normSamples}`;
    if (this._cache.has(cacheKey)) {
      const hit = this._cache.get(cacheKey);
      this._cache.delete(cacheKey);
      this._cache.set(cacheKey, hit);
      return { ...hit, cached: true };
    }

    const baseUrl = await this.ensureWorkerReady();
    const payload = {
      symbol: cleanSymbol,
      timeframe: tf,
      candles: closedCandles.slice(-512).map((b) => ({
        timestamp: Number(b.timestamp),
        open: Number(b.open),
        high: Number(b.high),
        low: Number(b.low),
        close: Number(b.close),
        volume: Number.isFinite(Number(b.volume)) ? Number(b.volume) : 0
      })),
      predLen: normPredLen,
      modelKey: normModel,
      temperature: normTemp,
      topP: normTopP,
      sampleCount: normSamples
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90000);
    let json;
    try {
      const res = await this.fetchFn(`${baseUrl}/forecast`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      json = await res.json().catch(() => null);
      if (!res.ok || !json?.data) {
        const msg = json?.detail || `Kronos worker error (${res.status})`;
        const err = new Error(msg);
        err.code = res.status === 400 ? 'INVALID_INPUT' : 'KRONOS_WORKER_ERROR';
        err.status = res.status >= 400 ? res.status : 502;
        throw err;
      }
    } finally {
      clearTimeout(timer);
    }

    const health = this.dataHealthTracker?.getStatus?.(cleanSymbol) || null;
    const enriched = {
      ...json.data,
      precision: spec.pricePrecision ?? 2,
      dataSource: lastBar.source || spec.defaultSource || 'MARKET_FEED',
      dataFreshness: health ? (health.fresh ? 'FRESH' : 'STALE') : 'HISTORICAL',
      healthScore: health?.score ?? null,
      cached: false,
      note: 'Autoregressive foundation-model K-line continuation derived from verified OHLCV bars; probabilistic research output only.'
    };

    if (this._cache.size >= CACHE_MAX) {
      const oldest = this._cache.keys().next().value;
      this._cache.delete(oldest);
    }
    this._cache.set(cacheKey, enriched);
    return enriched;
  }
}
