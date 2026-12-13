/**
 * Swissquote Public Institutional BBO Market Data Provider
 * Streams real sub-second FX & Commodity (XAUUSD, XAGUSD, USOIL, Majors) Bid/Ask quotes
 * from Swissquote's live institutional spread feed without synthetic interpolation.
 */

import { MarketDataProvider } from './MarketDataProvider.js';

const SWISSQUOTE_BASE_URL = 'https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument';
const STALE_QUOTE_MAX_AGE_MS = 45000;

const SYMBOL_PAIR_MAP = {
  XAUUSD: ['XAU', 'USD'],
  XAGUSD: ['XAG', 'USD'],
  USOIL: ['OIL', 'USD'],
  EURUSD: ['EUR', 'USD'],
  GBPUSD: ['GBP', 'USD'],
  USDJPY: ['USD', 'JPY'],
  AUDUSD: ['AUD', 'USD'],
  USDCAD: ['USD', 'CAD']
};

export function parseSwissquoteBboPayload(symbol, payload, nowMs = Date.now()) {
  if (!Array.isArray(payload) || payload.length === 0) return null;

  let chosen = null;
  let chosenPrice = null;

  for (const entry of payload) {
    const ts = Number(entry?.ts);
    const profiles = Array.isArray(entry?.spreadProfilePrices) ? entry.spreadProfilePrices : [];
    const profile = profiles.find((p) => p.spreadProfile === 'elite')
      || profiles.find((p) => p.spreadProfile === 'prime')
      || profiles[0];
    if (!profile) continue;

    const bid = Number(profile.bid);
    const ask = Number(profile.ask);
    if (!Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask < bid) continue;

    const tsNum = Number.isFinite(ts) && ts > 0 ? ts : nowMs;
    if (!chosen || tsNum > Number(chosen.ts || 0)) {
      chosen = { ...entry, ts: tsNum };
      chosenPrice = { bid, ask, mid: Number(((bid + ask) / 2).toFixed(6)), profile: profile.spreadProfile || 'elite' };
    }
  }

  if (!chosen || !chosenPrice) return null;

  // Reject stalled/closed quotes (e.g. off-hours/weekend static snapshots or inactive instruments)
  const quoteAgeMs = nowMs - chosen.ts;
  if (quoteAgeMs > STALE_QUOTE_MAX_AGE_MS) {
    return null;
  }

  return {
    type: 'tick',
    symbol,
    price: chosenPrice.mid,
    bid: chosenPrice.bid,
    ask: chosenPrice.ask,
    spread: Number((chosenPrice.ask - chosenPrice.bid).toFixed(6)),
    timestamp: chosen.ts,
    feed: 'swissquote-bbo',
    transport: 'STREAM',
    priceSide: 'bid_ask',
    dataMode: 'LIVE',
    isSynthetic: false,
    providerServer: chosen?.topo?.server || null
  };
}

export class SwissquoteProvider extends MarketDataProvider {
  constructor() {
    super('swissquote-bbo', 'Swissquote Interbank BBO');
    this.subscribers = new Set();
    this.subscribedSymbols = new Set();
    this.pollTimer = null;
    this.isPolling = false;
    this.lastQuoteBySym = new Map();
    this.errorBackoffMs = 300;
    this.backoffUntil = 0;
  }

  supportsSymbol(symbol) {
    const clean = String(symbol || '').toUpperCase().replace(/[/_-]/g, '').trim();
    return Boolean(SYMBOL_PAIR_MAP[clean]);
  }

  capabilities() {
    return {
      id: this.id,
      assetClasses: ['FOREX', 'COMMODITY_METALS', 'COMMODITIES'],
      timeframes: ['1m', '3m', '5m', '15m', '30m', '1H', '4H', '1D', '1W'],
      realtime: true,
      delayMinutes: 0,
      volumeType: 'none',
      hasBidAsk: true,
      hasTrades: false,
      streaming: 'stream',
      maxHistoryBars: 0,
      rateLimit: { requests: 20, perMs: 1000 },
      symbolMap: SYMBOL_PAIR_MAP
    };
  }

  async getHistoricalCandles() {
    // Swissquote BBO exposes real-time bid/ask streams; historical bars remain served by Yahoo/OANDA
    return [];
  }

  async fetchLatestQuote(symbol, timeoutMs = 3000) {
    const clean = String(symbol || '').toUpperCase().replace(/[/_-]/g, '').trim();
    const pair = SYMBOL_PAIR_MAP[clean];
    if (!pair) return null;

    // Return cached live BBO immediately when fresh (< 2000ms) during prefill/historical basis checks
    const cached = this.lastQuoteBySym.get(clean);
    if (timeoutMs >= 2500 && cached && Date.now() - cached.fetchedAt < 2000) {
      return {
        type: 'tick',
        symbol: clean,
        price: Number(((cached.bid + cached.ask) / 2).toFixed(6)),
        bid: cached.bid,
        ask: cached.ask,
        spread: Number((cached.ask - cached.bid).toFixed(6)),
        timestamp: cached.timestamp,
        feed: this.id,
        transport: 'STREAM',
        priceSide: 'bid_ask',
        dataMode: 'LIVE',
        isSynthetic: false
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const url = `${SWISSQUOTE_BASE_URL}/${pair[0]}/${pair[1]}`;
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' }
      });
      if (!res.ok) return null;
      const json = await res.json();
      return parseSwissquoteBboPayload(clean, json, Date.now());
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  subscribeSymbols(symbols = []) {
    for (const s of symbols) {
      const clean = String(s || '').toUpperCase().replace(/[/_-]/g, '').trim();
      if (clean && SYMBOL_PAIR_MAP[clean]) {
        this.subscribedSymbols.add(clean);
      }
    }
  }

  unsubscribeSymbols(symbols = []) {
    for (const s of symbols) {
      const clean = String(s || '').toUpperCase().replace(/[/_-]/g, '').trim();
      this.subscribedSymbols.delete(clean);
    }
  }

  subscribe({ symbols = [], pollIntervalMs = 500, onData, onError, onHeartbeat = null }) {
    this.subscribers.add(onData);
    if (typeof onHeartbeat === 'function') {
      this._heartbeatCallbacks = this._heartbeatCallbacks || new Set();
      this._heartbeatCallbacks.add(onHeartbeat);
    }
    this.subscribeSymbols(symbols);

    const cadenceMs = Math.max(200, Math.min(2000, Number(pollIntervalMs) || 500));
    if (!this.pollTimer) {
      this._pollOnce(onError);
      this.pollTimer = setInterval(() => this._pollOnce(onError), cadenceMs);
      this.pollTimer.unref?.();
    }

    return () => {
      this.subscribers.delete(onData);
      if (typeof onHeartbeat === 'function' && this._heartbeatCallbacks) {
        this._heartbeatCallbacks.delete(onHeartbeat);
      }
      if (this.subscribers.size === 0 && this.pollTimer) {
        clearInterval(this.pollTimer);
        this.pollTimer = null;
      }
    };
  }

  async _pollOnce(onError) {
    if (this.isPolling || this.subscribedSymbols.size === 0) return;
    if (Date.now() < this.backoffUntil) return;

    this.isPolling = true;
    const targets = Array.from(this.subscribedSymbols);

    try {
      const results = await Promise.allSettled(
        targets.map((sym) => this.fetchLatestQuote(sym, 1400))
      );

      let anySuccess = false;
      for (const item of results) {
        if (item.status !== 'fulfilled' || !item.value) continue;
        anySuccess = true;
        const tick = item.value;
        const prev = this.lastQuoteBySym.get(tick.symbol);
        const changed = !prev
          || prev.bid !== tick.bid
          || prev.ask !== tick.ask
          || prev.timestamp !== tick.timestamp;

        if (!changed) {
          if (this._heartbeatCallbacks) {
            for (const hb of this._heartbeatCallbacks) {
              try { hb(tick.symbol); } catch {}
            }
          }
          continue;
        }
        this.lastQuoteBySym.set(tick.symbol, {
          bid: tick.bid,
          ask: tick.ask,
          timestamp: tick.timestamp,
          fetchedAt: Date.now()
        });

        for (const sub of this.subscribers) {
          try { sub(tick); } catch (e) { console.warn('[SwissquoteProvider] subscriber error:', e.message); }
        }
      }

      if (anySuccess) {
        this.errorBackoffMs = 500;
        this.backoffUntil = 0;
      } else {
        this.errorBackoffMs = Math.min(10000, Math.max(500, this.errorBackoffMs) * 2);
        this.backoffUntil = Date.now() + this.errorBackoffMs;
        if (onError) onError(new Error('All Swissquote polls returned empty/unavailable'));
      }
    } catch (err) {
      this.errorBackoffMs = Math.min(10000, Math.max(500, this.errorBackoffMs) * 2);
      this.backoffUntil = Date.now() + this.errorBackoffMs;
      if (onError) onError(err);
    } finally {
      this.isPolling = false;
    }
  }

  async healthCheck() {
    const start = Date.now();
    try {
      const quote = await this.fetchLatestQuote('XAUUSD', 2500);
      return {
        healthy: Boolean(quote),
        latencyMs: Date.now() - start,
        samplePrice: quote?.price || null
      };
    } catch (err) {
      return { healthy: false, latencyMs: Date.now() - start, error: err.message };
    }
  }
}
