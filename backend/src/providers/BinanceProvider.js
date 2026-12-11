/**
 * Binance Market Data Provider (Crypto Spot)
 * Streams real-time klines and trades; backfills via public REST.
 */

import WebSocket from 'ws';
import { MarketDataProvider } from './MarketDataProvider.js';
import { getSymbolSpec } from '@trading-platform/shared';

const TIMEFRAME_MAP = {
  '1m': '1m',
  '3m': '3m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1H': '1h',
  '4H': '4h',
  '1D': '1d',
  '1W': '1w'
};

export class BinanceProvider extends MarketDataProvider {
  constructor() {
    super('binance-spot', 'Binance Spot Live');
    this.ws = null;
    this.subscribedStreams = new Set();
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.isClosing = false;
    this.subscribers = new Set();
  }

  capabilities() {
    return {
      id: this.id,
      assetClasses: ['CRYPTO'],
      timeframes: ['1m', '3m', '5m', '15m', '30m', '1H', '4H', '1D', '1W'],
      realtime: true,
      delayMinutes: 0,
      volumeType: 'real',
      hasBidAsk: false,
      hasTrades: true,
      streaming: 'ws',
      maxHistoryBars: 1000,
      rateLimit: { requests: 1200, perMs: 60000 },
      symbolMap: {
        'BTCUSDT': 'BTCUSDT',
        'ETHUSDT': 'ETHUSDT'
      }
    };
  }

  async getServerTime() {
    try {
      const res = await fetch('https://api.binance.com/api/v3/time', { signal: AbortSignal.timeout(3000) });
      const data = await res.json();
      return data.serverTime || Date.now();
    } catch {
      return Date.now();
    }
  }

  async healthCheck() {
    if (this._healthCache && Date.now() - this._healthCache.checkedAt < 30000) {
      return this._healthCache.result;
    }
    const start = Date.now();
    try {
      const res = await fetch('https://api.binance.com/api/v3/ping', { signal: AbortSignal.timeout(1500) });
      const result = res.ok
        ? { healthy: true, latencyMs: Date.now() - start }
        : { healthy: false, latencyMs: Date.now() - start, error: `HTTP ${res.status}` };
      this._healthCache = { checkedAt: Date.now(), result };
      return result;
    } catch (err) {
      const result = { healthy: false, latencyMs: Date.now() - start, error: err.message };
      this._healthCache = { checkedAt: Date.now(), result };
      return result;
    }
  }

  async getHistoricalCandles({ symbol, timeframe = '1m', limit = 500 }) {
    const tf = TIMEFRAME_MAP[timeframe] || '1m';
    const sym = symbol.toUpperCase().replace(/[/_-]/g, '');
    const url = `https://api.binance.com/api/v3/klines?symbol=${sym}&interval=${tf}&limit=${limit}`;

    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
      if (!res.ok) {
        throw new Error(`Binance REST klines returned status ${res.status}`);
      }
      const raw = await res.json();
      const now = Date.now();

      return raw.map(bar => ({
        symbol: sym,
        timeframe,
        timestamp: Number(bar[0]),
        closeTime: Number(bar[6]),
        open: Number(bar[1]),
        high: Number(bar[2]),
        low: Number(bar[3]),
        close: Number(bar[4]),
        volume: Number(bar[5]),
        tickCount: Number(bar[8]),
        feed: this.id,
        priceSide: 'last',
        volumeType: 'REAL',
        state: Number(bar[6]) > now ? 'FORMING' : 'CLOSED',
        isSynthetic: false
      }));
    } catch (err) {
      console.warn(`[BinanceProvider] REST fetch error for ${symbol}:`, err.message);
      return [];
    }
  }

  subscribe({ symbols = ['BTCUSDT'], onData, onError }) {
    this.isClosing = false;
    this.subscribers.add(onData);

    const streams = [];
    for (const s of symbols) {
      const lower = s.toLowerCase().replace(/[/_-]/g, '');
      streams.push(`${lower}@kline_1m`);
      streams.push(`${lower}@trade`);
      streams.push(`${lower}@bookTicker`);
      streams.push(`${lower}@miniTicker`);
    }

    this.subscribedStreams = new Set(streams);
    this._connectWs(streams, onError);

    return () => {
      this.subscribers.delete(onData);
      if (this.subscribers.size === 0) {
        this.isClosing = true;
        if (this.reconnectTimer) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        if (this.ws) {
          this.ws.close();
        }
      }
    };
  }

  _connectWs(streams, onError) {
    if (this.isClosing) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;

    // Always follow the current desired subscription set so symbols added while
    // the socket was down are included on reconnect.
    const desiredStreams = Array.from(this.subscribedStreams?.size ? this.subscribedStreams : (streams || []));
    const streamParam = desiredStreams.join('/');
    const url = `wss://stream.binance.com:9443/stream?streams=${streamParam}`;

    try {
      this.ws = new WebSocket(url);

      this.ws.on('open', () => {
        this.reconnectAttempts = 0;
        console.log(`[BinanceProvider] WebSocket connected to stream: ${desiredStreams.length} feeds`);
      });

      this.ws.on('message', (data) => {
        try {
          const msg = JSON.parse(data.toString());
          if (msg.stream && msg.data) {
            this._handleStreamMessage(msg.data);
          }
        } catch (err) {
          if (onError) onError(err);
        }
      });

      this.ws.on('error', (err) => {
        console.warn('[BinanceProvider] WS error:', err.message);
        if (onError) onError(err);
      });

      this.ws.on('close', () => {
        this.ws = null;
        if (!this.isClosing && this.subscribers.size > 0) {
          const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts++), 30000) + (Math.random() * 500);
          console.log(`[BinanceProvider] Disconnected. Reconnecting in ${Math.round(delay)}ms...`);
          if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
          this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            this._connectWs(streams, onError);
          }, delay);
          this.reconnectTimer.unref?.();
        }
      });
    } catch (err) {
      console.warn('[BinanceProvider] Failed to initiate WS:', err.message);
    }
  }

  _handleStreamMessage(data) {
    if (data.e === 'kline') {
      const k = data.k;
      const event = {
        type: 'candle',
        symbol: data.s,
        timeframe: '1m',
        timestamp: k.t,
        closeTime: k.T,
        open: Number(k.o),
        high: Number(k.h),
        low: Number(k.l),
        close: Number(k.c),
        volume: Number(k.v),
        tickCount: k.n,
        state: k.x ? 'CLOSED' : 'FORMING',
        feed: this.id,
        priceSide: 'mid',
        volumeType: 'REAL'
      };

      for (const sub of this.subscribers) {
        sub(event);
      }
    } else if (data.e === 'trade') {
      const price = Number(data.p);
      if (!Number.isFinite(price) || price <= 0) return;
      const size = Number(data.q);
      const event = {
        type: 'tick',
        symbol: data.s,
        price,
        size: Number.isFinite(size) && size > 0 ? size : undefined,
        side: data.m ? 'SELL' : 'BUY',
        tradeId: data.t,
        timestamp: Number(data.T || data.E) || Date.now(),
        feed: this.id,
        transport: 'WS',
        priceSide: 'last',
        dataMode: 'LIVE',
        isSynthetic: false
      };
      for (const sub of this.subscribers) {
        sub(event);
      }
    } else if (!data.e && data.s && data.b !== undefined && data.a !== undefined) {
      const bid = Number(data.b);
      const ask = Number(data.a);
      if (!Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask < bid) return;
      const event = {
        type: 'tick',
        symbol: data.s,
        price: Number(((bid + ask) / 2).toFixed(6)),
        bid,
        ask,
        timestamp: Date.now(),
        feed: this.id,
        transport: 'WS',
        priceSide: 'bid_ask',
        dataMode: 'LIVE',
        isSynthetic: false,
        // Binance bookTicker has no exchange event time; Date.now() here is an
        // ingest clock, so exclude it from latency statistics.
        latencyEligible: false,
        timestampSource: 'INGEST'
      };
      for (const sub of this.subscribers) {
        sub(event);
      }
    } else if (data.e === '24hrMiniTicker') {
      const last = Number(data.c);
      const open24h = Number(data.o);
      const changePct = open24h > 0 ? Number((((last - open24h) / open24h) * 100).toFixed(2)) : undefined;
      const event = {
        type: 'tick',
        symbol: data.s,
        price: last,
        prevClose: open24h > 0 ? open24h : undefined,
        changePct,
        volume24h: Number.isFinite(Number(data.v)) ? Number(data.v) : undefined,
        timestamp: data.E || Date.now(),
        feed: this.id,
        transport: 'WS',
        dataMode: 'LIVE',
        isSynthetic: false
      };
      for (const sub of this.subscribers) {
        sub(event);
      }
    }
  }

  subscribeSymbols(symbols = []) {
    const params = [];
    for (const s of symbols) {
      const lower = String(s || '').toLowerCase().replace(/[/_-]/g, '');
      if (!lower) continue;
      for (const suffix of ['@kline_1m', '@trade', '@bookTicker', '@miniTicker']) {
        const stream = `${lower}${suffix}`;
        if (!this.subscribedStreams?.has(stream)) {
          this.subscribedStreams?.add(stream);
          params.push(stream);
        }
      }
    }
    // If the socket is down, the desired set is updated above and the
    // reconnect path will include these streams.
    if (params.length > 0 && this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ method: 'SUBSCRIBE', params, id: Date.now() }));
      } catch {}
    }
  }

  unsubscribeSymbols(symbols = []) {
    const params = [];
    for (const s of symbols) {
      const lower = String(s || '').toLowerCase().replace(/[/_-]/g, '');
      if (!lower) continue;
      for (const suffix of ['@kline_1m', '@trade', '@bookTicker', '@miniTicker']) {
        const stream = `${lower}${suffix}`;
        if (this.subscribedStreams?.has(stream)) {
          this.subscribedStreams.delete(stream);
          params.push(stream);
        }
      }
    }
    if (params.length > 0 && this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ method: 'UNSUBSCRIBE', params, id: Date.now() }));
      } catch {}
    }
  }
}
