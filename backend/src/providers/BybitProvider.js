/**
 * Bybit V5 Public Spot Market Data Provider (Crypto Spot Live)
 * Provides dynamic sub-second WebSocket ticks & 1m/5m klines + historical OHLCV backfill across timeframes.
 */

import WebSocket from 'ws';
import { TIMEFRAME_MS } from '@trading-platform/shared';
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

const WS_INTERVAL_TO_TF = {
  '1': '1m',
  '5': '5m'
};

export class BybitProvider extends MarketDataProvider {
  constructor() {
    super('bybit-spot', 'Bybit Spot Live');
    this.ws = null;
    this.pingTimer = null;
    this.reconnectTimer = null;
    this.reconnectAttempts = 0;
    this.isClosing = false;
    this.subscribers = new Set();
    this.errorSubscribers = new Set();
    this.desiredSymbols = new Set();
    this.activeTopics = new Set();
    this.serverTimeOffsetMs = 0;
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
      rateLimit: { requests: 600, perMs: 5000 }
    };
  }

  getServerTime() {
    return Date.now() + this.serverTimeOffsetMs;
  }

  async healthCheck() {
    const start = Date.now();
    try {
      const res = await fetch('https://api.bybit.com/v5/market/time', {
        signal: AbortSignal.timeout(4000)
      });
      if (res.ok) {
        const json = await res.json();
        const serverMs = Number(json?.time || (Number(json?.result?.timeSecond) * 1000));
        if (Number.isFinite(serverMs) && serverMs > 0) {
          this.serverTimeOffsetMs = serverMs - Date.now();
        }
        return { healthy: json?.retCode === 0, latencyMs: Date.now() - start };
      }
      return { healthy: false, latencyMs: Date.now() - start, error: `HTTP ${res.status}` };
    } catch (err) {
      return { healthy: false, latencyMs: Date.now() - start, error: err.message };
    }
  }

  async _fetchWithBackoff(url, retries = 2) {
    for (let attempt = 0; attempt <= retries; attempt++) {
      const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (res.status === 429 || res.status >= 500) {
        if (attempt < retries) {
          const waitMs = 400 * Math.pow(2, attempt);
          await new Promise(r => setTimeout(r, waitMs));
          continue;
        }
      }
      if (!res.ok) throw new Error(`Bybit HTTP ${res.status}`);
      const json = await res.json();
      if (json?.retCode !== undefined && json.retCode !== 0) {
        throw new Error(`Bybit retCode ${json.retCode}: ${json.retMsg || 'error'}`);
      }
      return json;
    }
  }

  async getHistoricalCandles({ symbol, timeframe = '1m', limit = 200 }) {
    const interval = TIMEFRAME_MAP[timeframe] || '1';
    const sym = String(symbol || '').toUpperCase().replace(/[/_-]/g, '');
    const count = Math.min(1000, Math.max(10, limit));
    const url = `https://api.bybit.com/v5/market/kline?category=spot&symbol=${sym}&interval=${interval}&limit=${count}`;

    try {
      const json = await this._fetchWithBackoff(url);
      const rows = json?.result?.list;
      if (!Array.isArray(rows) || rows.length === 0) return [];

      const stepMs = TIMEFRAME_MS[timeframe] || 60000;
      const now = this.getServerTime();
      const sorted = [...rows].reverse();

      return sorted.map((bar) => {
        const ts = Number(bar[0]);
        const closeTime = ts + stepMs;
        return {
          symbol: sym,
          timeframe,
          timestamp: ts,
          closeTime,
          open: Number(bar[1]),
          high: Number(bar[2]),
          low: Number(bar[3]),
          close: Number(bar[4]),
          volume: Number(bar[5]),
          turnover: Number(bar[6] || 0),
          feed: this.id,
          priceSide: 'last',
          volumeType: 'REAL',
          state: closeTime > now ? 'FORMING' : 'CLOSED',
          dataMode: 'LIVE',
          isSynthetic: false
        };
      });
    } catch (err) {
      console.warn(`[BybitProvider] REST error for ${symbol}:`, err.message);
      return [];
    }
  }

  _topicsForSymbol(symbol) {
    const sym = String(symbol || '').toUpperCase().replace(/[/_-]/g, '');
    return [`publicTrade.${sym}`, `tickers.${sym}`, `kline.1.${sym}`];
  }

  subscribe({ symbols = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'], onData, onError }) {
    this.isClosing = false;
    this.subscribers.add(onData);
    if (onError) this.errorSubscribers.add(onError);

    this.subscribeSymbols(symbols);
    this._connectWs();

    return () => {
      this.subscribers.delete(onData);
      if (onError) this.errorSubscribers.delete(onError);
      if (this.subscribers.size === 0) {
        this.isClosing = true;
        if (this.pingTimer) clearInterval(this.pingTimer);
        if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
        this.pingTimer = null;
        this.reconnectTimer = null;
        if (this.ws) {
          this.ws.close();
          this.ws = null;
        }
        this.activeTopics.clear();
      }
    };
  }

  subscribeSymbols(symbols = []) {
    const newlyAddedTopics = [];
    for (const s of symbols) {
      const sym = String(s || '').toUpperCase().replace(/[/_-]/g, '');
      if (!sym) continue;
      if (!this.desiredSymbols.has(sym)) {
        this.desiredSymbols.add(sym);
        for (const t of this._topicsForSymbol(sym)) {
          if (!this.activeTopics.has(t)) {
            newlyAddedTopics.push(t);
          }
        }
      }
    }

    if (newlyAddedTopics.length > 0 && this.ws && this.ws.readyState === WebSocket.OPEN) {
      for (let i = 0; i < newlyAddedTopics.length; i += 10) {
        const chunk = newlyAddedTopics.slice(i, i + 10);
        this.ws.send(JSON.stringify({ op: 'subscribe', args: chunk }));
        chunk.forEach(t => this.activeTopics.add(t));
      }
    }
  }

  unsubscribeSymbols(symbols = []) {
    const topicsToDrop = [];
    for (const s of symbols) {
      const sym = String(s || '').toUpperCase().replace(/[/_-]/g, '');
      if (!sym) continue;
      this.desiredSymbols.delete(sym);
      for (const t of this._topicsForSymbol(sym)) {
        if (this.activeTopics.has(t)) {
          topicsToDrop.push(t);
          this.activeTopics.delete(t);
        }
      }
    }
    if (topicsToDrop.length > 0 && this.ws && this.ws.readyState === WebSocket.OPEN) {
      for (let i = 0; i < topicsToDrop.length; i += 10) {
        this.ws.send(JSON.stringify({ op: 'unsubscribe', args: topicsToDrop.slice(i, i + 10) }));
      }
    }
  }

  _connectWs() {
    if (this.isClosing) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const url = 'wss://stream.bybit.com/v5/public/spot';
    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.on('open', () => {
        if (this.isClosing) {
          ws.close();
          return;
        }
        this.reconnectAttempts = 0;
        this.activeTopics.clear();
        const allTopics = Array.from(this.desiredSymbols).flatMap(s => this._topicsForSymbol(s));
        for (let i = 0; i < allTopics.length; i += 10) {
          const chunk = allTopics.slice(i, i + 10);
          ws.send(JSON.stringify({ op: 'subscribe', args: chunk }));
          chunk.forEach(t => this.activeTopics.add(t));
        }

        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => {
          if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ op: 'ping' }));
          }
        }, 20000);
        this.pingTimer.unref?.();
        console.log(`[BybitProvider] Live WebSocket connected (${allTopics.length} streams)`);
      });

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (!msg.topic || !msg.data) return;
          this._handleMessage(msg.topic, msg.data, msg.ts);
        } catch (err) {
          for (const onErr of this.errorSubscribers) onErr(err);
        }
      });

      ws.on('error', (err) => {
        console.warn('[BybitProvider] WS error:', err.message);
        for (const onErr of this.errorSubscribers) onErr(err);
      });

      ws.on('close', () => {
        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = null;
        this.ws = null;
        this.activeTopics.clear();

        if (!this.isClosing && this.subscribers.size > 0) {
          const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts++), 30000);
          this.reconnectTimer = setTimeout(() => this._connectWs(), delay);
          this.reconnectTimer.unref?.();
        }
      });
    } catch (err) {
      console.warn('[BybitProvider] WS init failed:', err.message);
    }
  }

  _handleMessage(topic, data, serverTs) {
    const numericServerTs = Number(serverTs);
    if (Number.isFinite(numericServerTs) && numericServerTs > 0) {
      this.serverTimeOffsetMs = numericServerTs - Date.now();
    }

    if (topic.startsWith('publicTrade.')) {
      const trades = Array.isArray(data) ? data : [data];
      for (const trade of trades) {
        const symbol = trade?.s || topic.split('.')[1];
        const price = Number(trade?.p);
        if (!symbol || !Number.isFinite(price) || price <= 0) continue;
        const size = Number(trade?.v);
        const side = trade?.S ? String(trade.S).toUpperCase() : undefined;
        const event = {
          type: 'tick',
          symbol,
          price,
          size: Number.isFinite(size) && size > 0 ? size : undefined,
          side,
          tradeId: trade?.i,
          timestamp: Number(trade?.T) || numericServerTs || Date.now(),
          feed: this.id,
          transport: 'WS',
          priceSide: 'last',
          dataMode: 'LIVE',
          isSynthetic: false
        };
        for (const sub of this.subscribers) {
          try { sub(event); } catch (e) { console.warn('[BybitProvider] subscriber error:', e.message); }
        }
      }
      return;
    }

    if (topic.startsWith('tickers.')) {
      const symbol = data.symbol || topic.split('.')[1];
      const lastPrice = Number(data.lastPrice);
      if (!Number.isFinite(lastPrice) || lastPrice <= 0) return;

      const prev24h = Number(data.prevPrice24h);
      const changePct = prev24h > 0 ? Number((((lastPrice - prev24h) / prev24h) * 100).toFixed(2)) : undefined;

      const bid = Number(data.bid1Price);
      const ask = Number(data.ask1Price);
      const hasValidQuote = Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask > 0 && ask >= bid;

      const event = {
        type: 'tick',
        symbol,
        price: lastPrice,
        bid: hasValidQuote ? bid : undefined,
        ask: hasValidQuote ? ask : undefined,
        prevClose: Number.isFinite(prev24h) && prev24h > 0 ? prev24h : undefined,
        changePct,
        volume24h: Number.isFinite(Number(data.volume24h)) ? Number(data.volume24h) : undefined,
        timestamp: Number(serverTs) || Date.now(),
        feed: this.id,
        priceSide: hasValidQuote ? 'bid_ask' : 'last',
        dataMode: 'LIVE',
        isSynthetic: false
      };

      for (const sub of this.subscribers) {
        try { sub(event); } catch (e) { console.warn('[BybitProvider] subscriber error:', e.message); }
      }
    } else if (topic.startsWith('kline.')) {
      const parts = topic.split('.');
      const interval = parts[1];
      const symbol = parts[2];
      const timeframe = WS_INTERVAL_TO_TF[interval] || '1m';
      const rows = Array.isArray(data) ? data : [data];
      for (const k of rows) {
        const event = {
          type: 'candle',
          symbol,
          timeframe,
          timestamp: Number(k.start),
          closeTime: Number(k.end) + 1,
          open: Number(k.open),
          high: Number(k.high),
          low: Number(k.low),
          close: Number(k.close),
          volume: Number(k.volume),
          tickCount: Number(k.turnover || 0) > 0 ? 1 : 0,
          state: k.confirm ? 'CLOSED' : 'FORMING',
          feed: this.id,
          priceSide: 'last',
          volumeType: 'REAL',
          dataMode: 'LIVE',
          isSynthetic: false
        };
        for (const sub of this.subscribers) {
          try { sub(event); } catch (e) { console.warn('[BybitProvider] subscriber error:', e.message); }
        }
      }
    }
  }

  /**
   * Fetches real live L2 Order Book (top bids/asks), Perpetual Funding Rate, and Open Interest.
   * Uses Bybit v5 public REST and fails over cleanly to Coinbase Exchange L2 if Bybit blocks the region (e.g. US HTTP 403).
   */
  async getDerivativesTelemetry(symbol = 'BTCUSDT') {
    const clean = String(symbol || '').toUpperCase().replace(/[/_-]/g, '');
    if (!clean.endsWith('USDT') && !clean.endsWith('USDC')) {
      return { available: false, symbol: clean, reason: 'Perpetual derivatives telemetry available for crypto pairs' };
    }
    try {
      const [obRes, tkRes] = await Promise.all([
        fetch(`https://api.bybit.com/v5/market/orderbook?category=linear&symbol=${clean}&limit=10`, { signal: AbortSignal.timeout(4000) }).catch(() => null),
        fetch(`https://api.bybit.com/v5/market/tickers?category=linear&symbol=${clean}`, { signal: AbortSignal.timeout(4000) }).catch(() => null)
      ]);
      const obJson = obRes?.ok ? await obRes.json().catch(() => null) : null;
      const tkJson = tkRes?.ok ? await tkRes.json().catch(() => null) : null;
      const ob = obJson?.result;
      const tk = tkJson?.result?.list?.[0];

      let bids = (ob?.b || []).slice(0, 8).map(([p, q]) => ({ price: Number(p), size: Number(q) })).filter(x => Number.isFinite(x.price) && Number.isFinite(x.size));
      let asks = (ob?.a || []).slice(0, 8).map(([p, q]) => ({ price: Number(p), size: Number(q) })).filter(x => Number.isFinite(x.price) && Number.isFinite(x.size));
      let source = 'BYBIT_V5_LIVE';
      let timestamp = Number(ob?.ts) || Date.now();
      let fundingRatePct = tk?.fundingRate != null ? Number((Number(tk.fundingRate) * 100).toFixed(4)) : null;
      let nextFundingTime = Number(tk?.nextFundingTime) || null;
      let openInterest = tk?.openInterest != null ? Number(tk.openInterest) : null;
      let openInterestValue = tk?.openInterestValue != null ? Number(tk.openInterestValue) : null;
      let spotVolume24h = null;

      // Failover to Coinbase Exchange L2 Spot Order Book (accessible in US datacenters such as Render Oregon)
      if (bids.length === 0 || asks.length === 0) {
        const base = clean.replace(/USDT$|USDC$/, '');
        const pair = `${base}-USD`;
        const [cbObRes, cbStatsRes] = await Promise.all([
          fetch(`https://api.exchange.coinbase.com/products/${pair}/book?level=2`, {
            headers: { 'User-Agent': 'sid-algo-terminal/2.2', 'Accept': 'application/json' },
            signal: AbortSignal.timeout(4000)
          }).catch(() => null),
          fetch(`https://api.exchange.coinbase.com/products/${pair}/stats`, {
            headers: { 'User-Agent': 'sid-algo-terminal/2.2', 'Accept': 'application/json' },
            signal: AbortSignal.timeout(4000)
          }).catch(() => null)
        ]);
        const cbOb = cbObRes?.ok ? await cbObRes.json().catch(() => null) : null;
        const cbStats = cbStatsRes?.ok ? await cbStatsRes.json().catch(() => null) : null;
        if (cbOb && Array.isArray(cbOb.bids) && Array.isArray(cbOb.asks) && cbOb.bids.length > 0 && cbOb.asks.length > 0) {
          bids = cbOb.bids.slice(0, 8).map(([p, q]) => ({ price: Number(p), size: Number(q) })).filter(x => Number.isFinite(x.price) && Number.isFinite(x.size));
          asks = cbOb.asks.slice(0, 8).map(([p, q]) => ({ price: Number(p), size: Number(q) })).filter(x => Number.isFinite(x.price) && Number.isFinite(x.size));
          source = 'COINBASE_EXCHANGE_LIVE';
          timestamp = Date.now();
          if (cbStats?.volume != null && Number.isFinite(Number(cbStats.volume))) {
            spotVolume24h = Number(cbStats.volume);
          }
        }
      }

      if (bids.length === 0 || asks.length === 0) {
        return { available: false, symbol: clean, source: 'UNAVAILABLE', reason: 'L2 order book unavailable from primary and failover venues' };
      }

      const bidVol = bids.reduce((s, x) => s + x.size, 0);
      const askVol = asks.reduce((s, x) => s + x.size, 0);
      const totalDepth = bidVol + askVol;
      const imbalancePct = totalDepth > 0 ? Number((((bidVol - askVol) / totalDepth) * 100).toFixed(1)) : 0;

      return {
        available: true,
        symbol: clean,
        source,
        timestamp,
        bestBid: bids[0]?.price ?? null,
        bestAsk: asks[0]?.price ?? null,
        spread: bids[0] && asks[0] ? Number((asks[0].price - bids[0].price).toFixed(6)) : null,
        imbalancePct,
        bids,
        asks,
        fundingRatePct,
        nextFundingTime,
        openInterest,
        openInterestValue,
        spotVolume24h
      };
    } catch (err) {
      return { available: false, symbol: clean, reason: err.message };
    }
  }
}
