/**
 * OANDA v20 Provider (FX & Spot Metals)
 * Connects to real OANDA v20 REST APIs when credentials are provided; otherwise marks unconfigured cleanly.
 */

import { MarketDataProvider } from './MarketDataProvider.js';
import { TIMEFRAME_MS } from '@trading-platform/shared';

const SYMBOL_MAP = {
  XAUUSD: 'XAU_USD',
  XAGUSD: 'XAG_USD',
  EURUSD: 'EUR_USD',
  GBPUSD: 'GBP_USD',
  USDJPY: 'USD_JPY',
  AUDUSD: 'AUD_USD',
  USDCAD: 'USD_CAD'
};

const TF_MAP = {
  '1m': 'M1',
  '5m': 'M5',
  '15m': 'M15',
  '30m': 'M30',
  '1H': 'H1',
  '4H': 'H4',
  '1D': 'D',
  '1W': 'W'
};

export class OandaProvider extends MarketDataProvider {
  constructor() {
    super('oanda-v20', 'OANDA v20 FX & Metals');
    this.apiKey = process.env.OANDA_API_KEY || null;
    this.accountId = process.env.OANDA_ACCOUNT_ID || null;
    this.env = process.env.OANDA_ENVIRONMENT === 'live' ? 'live' : 'practice';
    this.isConfigured = Boolean(this.apiKey && this.accountId);
    this.isLiveConfigured = Boolean(this.apiKey && this.accountId && this.env === 'live');
    this.baseUrl = this.env === 'live'
      ? 'https://api-fxtrade.oanda.com/v3'
      : 'https://api-fxpractice.oanda.com/v3';
    this.serverTimeOffsetMs = 0;
    this.subscribers = new Set();
    this.subscribedSymbols = new Set();
    this.pollTimer = null;
  }

  capabilities() {
    return {
      id: this.id,
      assetClasses: ['FOREX', 'COMMODITY_METALS'],
      timeframes: ['1m', '5m', '15m', '30m', '1H', '4H', '1D', '1W'],
      realtime: this.isConfigured,
      delayMinutes: 0,
      volumeType: 'tick',
      hasBidAsk: this.isConfigured,
      hasTrades: false,
      streaming: this.isConfigured ? 'poll' : 'none',
      maxHistoryBars: 5000,
      rateLimit: { requests: 100, perMs: 1000 },
      symbolMap: SYMBOL_MAP
    };
  }

  _headers() {
    return {
      Authorization: `Bearer ${this.apiKey}`,
      'Content-Type': 'application/json'
    };
  }

  async healthCheck() {
    if (!this.isConfigured) {
      return {
        healthy: false,
        configured: false,
        latencyMs: 0,
        error: 'OANDA_API_KEY / OANDA_ACCOUNT_ID not set.'
      };
    }
    const start = Date.now();
    try {
      const res = await fetch(`${this.baseUrl}/accounts/${this.accountId}/summary`, {
        headers: this._headers(),
        signal: AbortSignal.timeout(5000)
      });
      return {
        healthy: res.ok,
        configured: true,
        latencyMs: Date.now() - start,
        error: res.ok ? null : `HTTP ${res.status}`
      };
    } catch (err) {
      return { healthy: false, configured: true, latencyMs: Date.now() - start, error: err.message };
    }
  }

  async getHistoricalCandles({ symbol, timeframe = '1m', limit = 200 }) {
    if (!this.isConfigured) return [];
    const canon = String(symbol || '').toUpperCase().replace(/[/_-]/g, '');
    const instrument = SYMBOL_MAP[canon];
    if (!instrument) return [];

    const granularity = TF_MAP[timeframe] || 'M5';
    const count = Math.min(5000, Math.max(10, limit));
    const stepMs = TIMEFRAME_MS[timeframe] || 60000;

    try {
      const url = `${this.baseUrl}/instruments/${instrument}/candles?granularity=${granularity}&count=${count}&price=M`;
      const res = await fetch(url, { headers: this._headers(), signal: AbortSignal.timeout(6000) });
      if (!res.ok) return [];
      const json = await res.json();
      const rows = json?.candles || [];

      return rows.map((c) => {
        const ts = Date.parse(c.time);
        const mid = c.mid || {};
        return {
          symbol: canon,
          timeframe,
          timestamp: ts,
          closeTime: ts + stepMs,
          open: Number(mid.o),
          high: Number(mid.h),
          low: Number(mid.l),
          close: Number(mid.c),
          volume: Number(c.volume || 0),
          tickCount: Number(c.volume || 0),
          feed: this.id,
          priceSide: 'mid',
          volumeType: 'TICK',
          dataMode: 'LIVE',
          state: c.complete ? 'CLOSED' : 'FORMING',
          isSynthetic: false
        };
      });
    } catch (err) {
      console.warn(`[OandaProvider] Candles failed for ${canon}:`, err.message);
      return [];
    }
  }

  subscribe({ symbols = [], onData, pollIntervalMs = 2000 }) {
    if (!this.isConfigured) return () => {};
    this.subscribers.add(onData);
    symbols.forEach(s => {
      const canon = String(s || '').toUpperCase().replace(/[/_-]/g, '');
      if (SYMBOL_MAP[canon]) this.subscribedSymbols.add(canon);
    });

    const pollOnce = async () => {
      if (this.subscribedSymbols.size === 0) return;
      const list = Array.from(this.subscribedSymbols).map(s => SYMBOL_MAP[s]).filter(Boolean);
      if (list.length === 0) return;
      try {
        const url = `${this.baseUrl}/accounts/${this.accountId}/pricing?instruments=${encodeURIComponent(list.join(','))}`;
        const res = await fetch(url, { headers: this._headers(), signal: AbortSignal.timeout(4000) });
        if (!res.ok) return;
        const dateHdr = res.headers?.get?.('date');
        if (dateHdr) {
          const srvTs = Date.parse(dateHdr);
          if (Number.isFinite(srvTs)) this.serverTimeOffsetMs = srvTs - Date.now();
        }
        const json = await res.json();
        for (const p of (json?.prices || [])) {
          const canon = Object.keys(SYMBOL_MAP).find(k => SYMBOL_MAP[k] === p.instrument);
          const bid = Number(p.bids?.[0]?.price);
          const ask = Number(p.asks?.[0]?.price);
          if (!canon || !Number.isFinite(bid) || !Number.isFinite(ask)) continue;
          const mid = Number(((bid + ask) / 2).toFixed(6));
          const event = {
            type: 'tick',
            symbol: canon,
            price: mid,
            bid,
            ask,
            timestamp: Date.parse(p.time) || Date.now(),
            feed: this.id,
            priceSide: 'bid_ask',
            dataMode: 'LIVE',
            isSynthetic: false
          };
          for (const sub of this.subscribers) sub(event);
        }
      } catch {
        // Ignore transient pricing poll errors
      }
    };

    if (!this.pollTimer) {
      this.pollTimer = setInterval(() => { pollOnce().catch(() => {}); }, pollIntervalMs);
      this.pollTimer.unref?.();
    }
    return () => {
      this.subscribers.delete(onData);
      if (this.subscribers.size === 0 && this.pollTimer) {
        clearInterval(this.pollTimer);
        this.pollTimer = null;
      }
    };
  }
}
