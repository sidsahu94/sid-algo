/**
 * Coinbase Exchange Real-Time WebSocket Provider
 * Streams per-millisecond public trade fills & BBO quotes (`ticker` channel)
 * and serves globally across US & EU cloud regions as a zero-geo-block crypto feed.
 */

import WebSocket from 'ws';
import { MarketDataProvider } from './MarketDataProvider.js';

const COINBASE_WS_URL = 'wss://ws-feed.exchange.coinbase.com';

const PRODUCT_TO_CANONICAL = {
  'BTC-USD': 'BTCUSDT',
  'ETH-USD': 'ETHUSDT',
  'SOL-USD': 'SOLUSDT',
  'XRP-USD': 'XRPUSDT',
  'ADA-USD': 'ADAUSDT',
  'DOGE-USD': 'DOGEUSDT',
  'AVAX-USD': 'AVAXUSDT',
  'LINK-USD': 'LINKUSDT',
  'LTC-USD': 'LTCUSDT',
  'DOT-USD': 'DOTUSDT',
  'MATIC-USD': 'MATICUSDT',
  'POL-USD': 'POLUSDT',
  'UNI-USD': 'UNIUSDT'
};

const CANONICAL_TO_PRODUCT = Object.fromEntries(
  Object.entries(PRODUCT_TO_CANONICAL).map(([prod, canon]) => [canon, prod])
);

export function toCoinbaseProductId(symbol) {
  const clean = String(symbol || '').toUpperCase().replace(/[/_-]/g, '').trim();
  if (CANONICAL_TO_PRODUCT[clean]) return CANONICAL_TO_PRODUCT[clean];
  if (clean.endsWith('USDT')) return `${clean.slice(0, -4)}-USD`;
  if (clean.endsWith('USD') && clean.length > 3) return `${clean.slice(0, -3)}-USD`;
  return null;
}

export function parseCoinbaseTickerMessage(msg) {
  if (!msg || msg.type !== 'ticker' || !msg.product_id) return null;
  const canonicalSymbol = PRODUCT_TO_CANONICAL[msg.product_id]
    || `${String(msg.product_id).split('-')[0]}USDT`;

  const price = Number(msg.price);
  if (!Number.isFinite(price) || price <= 0) return null;

  const bid = Number(msg.best_bid);
  const ask = Number(msg.best_ask);
  const hasBidAsk = Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask >= bid;

  const open24h = Number(msg.open_24h);
  const changePct = Number.isFinite(open24h) && open24h > 0
    ? Number((((price - open24h) / open24h) * 100).toFixed(2))
    : undefined;

  const parsedTs = msg.time ? Date.parse(msg.time) : Date.now();
  const timestamp = Number.isFinite(parsedTs) && parsedTs > 0 ? parsedTs : Date.now();

  const size = Number(msg.last_size);
  const side = msg.side ? String(msg.side).toUpperCase() : undefined;

  return {
    type: 'tick',
    symbol: canonicalSymbol,
    price,
    bid: hasBidAsk ? bid : undefined,
    ask: hasBidAsk ? ask : undefined,
    prevClose: Number.isFinite(open24h) && open24h > 0 ? open24h : undefined,
    changePct,
    volume24h: Number.isFinite(Number(msg.volume_24h)) ? Number(msg.volume_24h) : undefined,
    size: Number.isFinite(size) && size > 0 ? size : undefined,
    side,
    tradeId: msg.trade_id ?? undefined,
    timestamp,
    feed: 'coinbase-spot',
    transport: 'WS',
    priceSide: hasBidAsk ? 'bid_ask' : 'last',
    dataMode: 'LIVE',
    isSynthetic: false
  };
}

export class CoinbaseProvider extends MarketDataProvider {
  constructor() {
    super('coinbase-spot', 'Coinbase Exchange Live Spot');
    this.ws = null;
    this.subscribers = new Set();
    this.subscribedSymbols = new Set();
    this.subscribedProducts = new Set();
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.isClosing = false;
  }

  capabilities() {
    return {
      id: this.id,
      assetClasses: ['CRYPTO'],
      timeframes: ['1m', '3m', '5m', '15m', '30m', '1H', '4H', '1D', '1W'],
      realtime: true,
      delayMinutes: 0,
      volumeType: 'real',
      hasBidAsk: true,
      hasTrades: true,
      streaming: 'ws',
      maxHistoryBars: 300,
      rateLimit: { requests: 10, perMs: 1000 },
      symbolMap: CANONICAL_TO_PRODUCT
    };
  }

  async getHistoricalCandles({ symbol, timeframe = '5m', limit = 200 } = {}) {
    const productId = toCoinbaseProductId(symbol);
    const granMap = { '1m': 60, '5m': 300, '15m': 900, '1H': 3600, '1D': 86400 };
    const granularity = granMap[timeframe];
    if (!productId || !granularity) return [];
    const safeLimit = Math.min(300, Math.max(10, Number(limit) || 200));
    try {
      const url = `https://api.exchange.coinbase.com/products/${productId}/candles?granularity=${granularity}`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'sid-algo-terminal/2.2', Accept: 'application/json' },
        signal: AbortSignal.timeout(4000)
      });
      if (!res.ok) return [];
      const rows = await res.json();
      if (!Array.isArray(rows)) return [];
      const canonSym = PRODUCT_TO_CANONICAL[productId] || `${productId.split('-')[0]}USDT`;
      const stepMs = granularity * 1000;
      return rows
        .slice(0, safeLimit)
        .map(([timeSec, low, high, open, close, volume]) => ({
          symbol: canonSym,
          timeframe,
          feed: this.id,
          timestamp: Number(timeSec) * 1000,
          closeTime: Number(timeSec) * 1000 + stepMs,
          open: Number(open),
          high: Number(high),
          low: Number(low),
          close: Number(close),
          volume: Number(volume) || 0,
          state: 'CLOSED'
        }))
        .filter(b => Number.isFinite(b.timestamp) && Number.isFinite(b.close) && b.close > 0)
        .sort((a, b) => a.timestamp - b.timestamp);
    } catch {
      return [];
    }
  }

  subscribeSymbols(symbols = []) {
    const newProducts = [];
    for (const s of symbols) {
      const product = toCoinbaseProductId(s);
      if (!product) continue;
      this.subscribedSymbols.add(s);
      if (!this.subscribedProducts.has(product)) {
        this.subscribedProducts.add(product);
        newProducts.push(product);
      }
    }
    if (newProducts.length > 0 && this.ws && this.ws.readyState === WebSocket.OPEN) {
      this._sendSubscribe(newProducts);
    }
  }

  unsubscribeSymbols(symbols = []) {
    const removed = [];
    for (const s of symbols) {
      const product = toCoinbaseProductId(s);
      this.subscribedSymbols.delete(s);
      if (product && this.subscribedProducts.has(product)) {
        this.subscribedProducts.delete(product);
        removed.push(product);
      }
    }
    if (removed.length > 0 && this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({
          type: 'unsubscribe',
          product_ids: removed,
          channels: ['ticker']
        }));
      } catch {
        // Ignore transient write errors
      }
    }
  }

  subscribe({ symbols = ['BTCUSDT', 'ETHUSDT'], onData, onError }) {
    this.isClosing = false;
    this.subscribers.add(onData);
    this.subscribeSymbols(symbols);
    this._connectWs(onError);

    return () => {
      this.subscribers.delete(onData);
      if (this.subscribers.size === 0) {
        this.isClosing = true;
        if (this.reconnectTimer) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        if (this.ws) {
          try { this.ws.close(); } catch {}
          this.ws = null;
        }
      }
    };
  }

  _sendSubscribe(productIds) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || productIds.length === 0) return;
    try {
      this.ws.send(JSON.stringify({
        type: 'subscribe',
        product_ids: productIds,
        channels: ['ticker']
      }));
    } catch (err) {
      console.warn('[CoinbaseProvider] Subscribe send error:', err.message);
    }
  }

  _connectWs(onError) {
    if (this.isClosing) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;

    try {
      this.ws = new WebSocket(COINBASE_WS_URL);

      this.ws.on('open', () => {
        this.reconnectAttempts = 0;
        const products = Array.from(this.subscribedProducts);
        if (products.length > 0) {
          this._sendSubscribe(products);
        }
        console.log(`[CoinbaseProvider] WebSocket connected (${products.length} products, millisecond ticker)`);
      });

      this.ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (msg.type === 'error') {
            if (onError) onError(new Error(msg.message || 'Coinbase WS error'));
            return;
          }
          const tick = parseCoinbaseTickerMessage(msg);
          if (!tick) return;
          for (const sub of this.subscribers) {
            try { sub(tick); } catch (e) { console.warn('[CoinbaseProvider] subscriber error:', e.message); }
          }
        } catch (err) {
          if (onError) onError(err);
        }
      });

      this.ws.on('error', (err) => {
        console.warn('[CoinbaseProvider] WS notice:', err.message);
        if (onError) onError(err);
      });

      this.ws.on('close', () => {
        this.ws = null;
        if (!this.isClosing && this.subscribers.size > 0) {
          const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts++), 30000);
          if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
          this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            this._connectWs(onError);
          }, delay);
          this.reconnectTimer.unref?.();
        }
      });
    } catch (err) {
      console.warn('[CoinbaseProvider] Connect error:', err.message);
      if (onError) onError(err);
    }
  }

  async healthCheck() {
    const start = Date.now();
    try {
      const res = await fetch('https://api.exchange.coinbase.com/products/BTC-USD/ticker');
      const data = await res.json();
      return {
        healthy: res.ok && Number(data?.price) > 0,
        latencyMs: Date.now() - start,
        samplePrice: Number(data?.price) || null
      };
    } catch (err) {
      return { healthy: false, latencyMs: Date.now() - start, error: err.message };
    }
  }
}
