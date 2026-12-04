/**
 * Bybit V5 Public Spot Market Data Provider (Crypto Spot Live)
 * Provides sub-second WebSocket ticks & klines + historical OHLCV backfill across timeframes.
 */

import WebSocket from 'ws';
import { MarketDataProvider } from './MarketDataProvider.js';

const TIMEFRAME_MAP = {
  '1m': '1',
  '5m': '5',
  '15m': '15',
  '30m': '30',
  '1H': '60',
  '4H': '240',
  '1D': 'D',
  '1W': 'W'
};

export class BybitProvider extends MarketDataProvider {
  constructor() {
    super('bybit-spot', 'Bybit Spot Live');
    this.ws = null;
    this.pingTimer = null;
    this.reconnectAttempts = 0;
    this.isClosing = false;
    this.subscribers = new Set();
    this.lastSymbols = [];
  }

  capabilities() {
    return {
      id: this.id,
      assetClasses: ['CRYPTO'],
      timeframes: ['1m', '5m', '15m', '30m', '1H', '4H', '1D', '1W'],
      realtime: true,
      delayMinutes: 0,
      volumeType: 'real',
      hasBidAsk: true,
      hasTrades: true,
      streaming: 'ws',
      maxHistoryBars: 1000,
      rateLimit: { requests: 600, perMs: 5000 },
      symbolMap: {
        BTCUSDT: 'BTCUSDT',
        ETHUSDT: 'ETHUSDT',
        SOLUSDT: 'SOLUSDT',
        BNBUSDT: 'BNBUSDT',
        XRPUSDT: 'XRPUSDT'
      }
    };
  }

  async healthCheck() {
    const start = Date.now();
    try {
      const res = await fetch('https://api.bybit.com/v5/market/time', {
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) {
        return { healthy: true, latencyMs: Date.now() - start };
      }
      return { healthy: false, latencyMs: Date.now() - start, error: `HTTP ${res.status}` };
    } catch (err) {
      return { healthy: false, latencyMs: Date.now() - start, error: err.message };
    }
  }

  async getHistoricalCandles({ symbol, timeframe = '1m', limit = 200 }) {
    const interval = TIMEFRAME_MAP[timeframe] || '1';
    const sym = symbol.toUpperCase().replace(/[/_-]/g, '');
    const count = Math.min(1000, Math.max(10, limit));
    const url = `https://api.bybit.com/v5/market/kline?category=spot&symbol=${sym}&interval=${interval}&limit=${count}`;

    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (!res.ok) {
        throw new Error(`Bybit klines HTTP ${res.status}`);
      }
      const json = await res.json();
      const rows = json?.result?.list;
      if (!Array.isArray(rows) || rows.length === 0) return [];

      // Bybit returns newest first -> reverse to oldest first
      const tfMsMap = {
        '1m': 60000, '5m': 300000, '15m': 900000, '30m': 1800000,
        '1H': 3600000, '4H': 14400000, '1D': 86400000, '1W': 604800000
      };
      const stepMs = tfMsMap[timeframe] || 60000;

      const sorted = [...rows].reverse();
      return sorted.map((bar, idx) => {
        const ts = Number(bar[0]);
        const isLast = idx === sorted.length - 1;
        return {
          symbol: sym,
          timeframe,
          timestamp: ts,
          closeTime: ts + stepMs,
          open: Number(bar[1]),
          high: Number(bar[2]),
          low: Number(bar[3]),
          close: Number(bar[4]),
          volume: Number(bar[5]),
          turnover: Number(bar[6] || 0),
          tickCount: 100,
          feed: this.id,
          priceSide: 'last',
          volumeType: 'REAL',
          state: isLast ? 'FORMING' : 'CLOSED',
          isSynthetic: false
        };
      });
    } catch (err) {
      console.warn(`[BybitProvider] REST error for ${symbol}:`, err.message);
      return [];
    }
  }

  subscribe({ symbols = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'], onData, onError }) {
    this.subscribers.add(onData);
    this.lastSymbols = symbols;

    const topics = [];
    for (const s of symbols) {
      const sym = s.toUpperCase().replace(/[/_-]/g, '');
      topics.push(`tickers.${sym}`);
      topics.push(`kline.1.${sym}`);
    }

    this._connectWs(topics, onError);

    return () => {
      this.subscribers.delete(onData);
      if (this.subscribers.size === 0 && this.ws) {
        this.isClosing = true;
        if (this.pingTimer) clearInterval(this.pingTimer);
        this.ws.close();
      }
    };
  }

  _connectWs(topics, onError) {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const url = 'wss://stream.bybit.com/v5/public/spot';
    try {
      this.ws = new WebSocket(url);

      this.ws.on('open', () => {
        this.reconnectAttempts = 0;
        for (let i = 0; i < topics.length; i += 10) {
          this.ws.send(JSON.stringify({ op: 'subscribe', args: topics.slice(i, i + 10) }));
        }
        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => {
          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ op: 'ping' }));
          }
        }, 20000);
        console.log(`[BybitProvider] Live WebSocket connected (${topics.length} streams)`);
      });

      this.ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (!msg.topic || !msg.data) return;
          this._handleMessage(msg.topic, msg.data, msg.ts);
        } catch (err) {
          if (onError) onError(err);
        }
      });

      this.ws.on('error', (err) => {
        console.warn('[BybitProvider] WS error:', err.message);
        if (onError) onError(err);
      });

      this.ws.on('close', () => {
        if (this.pingTimer) clearInterval(this.pingTimer);
        if (!this.isClosing) {
          const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts++), 30000);
          setTimeout(() => this._connectWs(topics, onError), delay);
        }
      });
    } catch (err) {
      console.warn('[BybitProvider] WS init failed:', err.message);
    }
  }

  _handleMessage(topic, data, serverTs) {
    if (topic.startsWith('tickers.')) {
      const symbol = data.symbol || topic.split('.')[1];
      const lastPrice = Number(data.lastPrice);
      if (!Number.isFinite(lastPrice) || lastPrice <= 0) return;

      const prev24h = Number(data.prevPrice24h);
      const changePct = prev24h > 0 ? Number((((lastPrice - prev24h) / prev24h) * 100).toFixed(2)) : 0;

      const event = {
        type: 'tick',
        symbol,
        price: lastPrice,
        bid: Number(data.bid1Price) || lastPrice,
        ask: Number(data.ask1Price) || lastPrice,
        prevClose: prev24h || null,
        changePct,
        volume24h: Number(data.volume24h) || 0,
        timestamp: Number(serverTs) || Date.now(),
        feed: this.id,
        isSynthetic: false
      };

      for (const sub of this.subscribers) sub(event);
    } else if (topic.startsWith('kline.')) {
      const parts = topic.split('.');
      const symbol = parts[2];
      const rows = Array.isArray(data) ? data : [data];
      for (const k of rows) {
        const event = {
          type: 'candle',
          symbol,
          timeframe: '1m',
          timestamp: Number(k.start),
          closeTime: Number(k.end) + 1,
          open: Number(k.open),
          high: Number(k.high),
          low: Number(k.low),
          close: Number(k.close),
          volume: Number(k.volume),
          tickCount: 50,
          state: k.confirm ? 'CLOSED' : 'FORMING',
          feed: this.id,
          priceSide: 'last',
          volumeType: 'REAL',
          isSynthetic: false
        };
        for (const sub of this.subscribers) sub(event);
      }
    }
  }
}
