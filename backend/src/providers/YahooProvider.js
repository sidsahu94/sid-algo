/**
 * Yahoo Finance Live & Historical Market Data Provider
 * Applies resilient query2 -> query1 failover from day-trader-skill for Equities, ETFs, FX, and Gold.
 */

import { MarketDataProvider } from './MarketDataProvider.js';

const UA = 'Mozilla/5.0 (compatible; trading-platform/2.0; day-trader-skill)';
const HOSTS = ['https://query2.finance.yahoo.com', 'https://query1.finance.yahoo.com'];

const SYMBOL_MAP = {
  XAUUSD: 'GC=F',
  EURUSD: 'EURUSD=X',
  GBPUSD: 'GBPUSD=X',
  USDJPY: 'USDJPY=X',
  AUDUSD: 'AUDUSD=X',
  USDCAD: 'USDCAD=X',
  SPX500: '^GSPC',
  NAS100: '^IXIC',
  DXY: 'DX-Y.NYB'
};

const REVERSE_MAP = Object.fromEntries(
  Object.entries(SYMBOL_MAP).map(([canon, y]) => [y, canon])
);

const TIMEFRAME_PARAMS = {
  '1m': { interval: '1m', range: '2d', stepMs: 60000 },
  '5m': { interval: '5m', range: '5d', stepMs: 300000 },
  '15m': { interval: '15m', range: '1mo', stepMs: 900000 },
  '30m': { interval: '30m', range: '1mo', stepMs: 1800000 },
  '1H': { interval: '60m', range: '3mo', stepMs: 3600000 },
  '4H': { interval: '60m', range: '6mo', stepMs: 14400000 },
  '1D': { interval: '1d', range: '1y', stepMs: 86400000 },
  '1W': { interval: '1wk', range: '3y', stepMs: 604800000 }
};

export class YahooProvider extends MarketDataProvider {
  constructor() {
    super('yahoo-finance', 'Yahoo Finance Live & Delayed Equities/FX/Metals');
    this.subscribers = new Set();
    this.pollTimer = null;
    this.subscribedSymbols = [];
    this.cache = new Map();
  }

  toYahooSymbol(symbol) {
    const clean = symbol.toUpperCase().trim();
    if (SYMBOL_MAP[clean]) return SYMBOL_MAP[clean];
    if (clean.endsWith('USDT')) return `${clean.slice(0, -4)}-USD`;
    return clean.replace('.', '-');
  }

  toCanonicalSymbol(yahooSym) {
    if (REVERSE_MAP[yahooSym]) return REVERSE_MAP[yahooSym];
    if (yahooSym.endsWith('-USD')) return `${yahooSym.slice(0, -4)}USDT`;
    return yahooSym.replace('-', '.');
  }

  capabilities() {
    return {
      id: this.id,
      assetClasses: ['EQUITY', 'ETF', 'FOREX', 'COMMODITY_METALS'],
      timeframes: ['1m', '5m', '15m', '30m', '1H', '4H', '1D', '1W'],
      realtime: true,
      delayMinutes: 0,
      volumeType: 'real',
      hasBidAsk: true,
      hasTrades: false,
      streaming: 'poll',
      maxHistoryBars: 2000,
      rateLimit: { requests: 120, perMs: 60000 },
      symbolMap: SYMBOL_MAP
    };
  }

  async _fetchJson(path) {
    let lastErr = null;
    for (const host of HOSTS) {
      try {
        const res = await fetch(`${host}${path}`, {
          headers: { 'User-Agent': UA, Accept: 'application/json' },
          signal: AbortSignal.timeout(6000)
        });
        if (res.status === 429 || res.status >= 500) {
          lastErr = new Error(`HTTP ${res.status}`);
          continue;
        }
        return await res.json();
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error('Yahoo hosts unreachable');
  }

  async healthCheck() {
    const start = Date.now();
    try {
      await this._fetchJson('/v8/finance/chart/SPY?range=1d&interval=5m');
      return { healthy: true, latencyMs: Date.now() - start };
    } catch (err) {
      return { healthy: false, latencyMs: Date.now() - start, error: err.message };
    }
  }

  /**
   * Fetches full chart historical candles for any timeframe, including optional 60d/5m Time Machine fetch.
   */
  async getHistoricalCandles({ symbol, timeframe = '1m', limit = 200, customRange = null }) {
    const ySym = this.toYahooSymbol(symbol);
    const params = TIMEFRAME_PARAMS[timeframe] || TIMEFRAME_PARAMS['5m'];
    const range = customRange || params.range;
    const interval = customRange === '60d' ? '5m' : params.interval;
    const cacheKey = `${ySym}:${timeframe}:${range}:${interval}`;

    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < 15000) {
      return cached.bars.slice(-limit);
    }

    try {
      const path = `/v8/finance/chart/${encodeURIComponent(ySym)}?range=${range}&interval=${interval}`;
      const json = await this._fetchJson(path);
      const res = json?.chart?.result?.[0];
      if (!res) return [];

      const meta = res.meta || {};
      const timestamps = res.timestamp || [];
      const quote = res.indicators?.quote?.[0] || {};
      const opens = quote.open || [];
      const highs = quote.high || [];
      const lows = quote.low || [];
      const closes = quote.close || [];
      const volumes = quote.volume || [];

      const rawBars = [];
      for (let i = 0; i < timestamps.length; i++) {
        const tsSec = timestamps[i];
        const o = opens[i];
        const h = highs[i];
        const l = lows[i];
        const c = closes[i];
        if (tsSec == null || o == null || h == null || l == null || c == null) continue;

        const tsMs = tsSec * 1000;
        rawBars.push({
          symbol: symbol.toUpperCase(),
          yahooSymbol: ySym,
          timeframe: timeframe === '4H' ? '1H' : timeframe,
          timestamp: tsMs,
          closeTime: tsMs + (interval === '60m' ? 3600000 : params.stepMs),
          open: Number(o),
          high: Number(h),
          low: Number(l),
          close: Number(c),
          volume: Number(volumes[i] || 0),
          tickCount: 50,
          feed: this.id,
          priceSide: 'last',
          volumeType: ySym.includes('=X') ? 'TICK' : 'REAL',
          exchangeDelayMinutes: Number(meta.exchangeDataDelayedBy || 0),
          state: i === timestamps.length - 1 ? 'FORMING' : 'CLOSED',
          isSynthetic: false
        });
      }

      const finalBars = timeframe === '4H' ? this._aggregate4H(rawBars, symbol.toUpperCase()) : rawBars;
      this.cache.set(cacheKey, { fetchedAt: Date.now(), bars: finalBars });
      return finalBars.slice(-limit);
    } catch (err) {
      console.warn(`[YahooProvider] Chart fetch failed for ${symbol} (${ySym}):`, err.message);
      return [];
    }
  }

  _aggregate4H(bars1h, symbol) {
    const out = [];
    let bucket = null;
    const fourH = 14400000;
    for (const b of bars1h) {
      const bucketTs = Math.floor(b.timestamp / fourH) * fourH;
      if (!bucket || bucket.timestamp !== bucketTs) {
        if (bucket) out.push(bucket);
        bucket = {
          ...b,
          symbol,
          timeframe: '4H',
          timestamp: bucketTs,
          closeTime: bucketTs + fourH
        };
      } else {
        bucket.high = Math.max(bucket.high, b.high);
        bucket.low = Math.min(bucket.low, b.low);
        bucket.close = b.close;
        bucket.volume += b.volume;
        bucket.state = b.state;
      }
    }
    if (bucket) out.push(bucket);
    return out;
  }

  /**
   * Fetches up to 20 symbols in a single fast HTTP request via Yahoo spark endpoint.
   */
  async getSparkQuotes(symbols) {
    if (!symbols || symbols.length === 0) return {};
    const out = {};
    for (let i = 0; i < symbols.length; i += 20) {
      const batch = symbols.slice(i, i + 20);
      const mapped = batch.map(s => this.toYahooSymbol(s));
      const path = `/v7/finance/spark?symbols=${encodeURIComponent(mapped.join(','))}&range=1d&interval=5m`;

      try {
        const json = await this._fetchJson(path);
        const results = json?.spark?.result || [];
        for (const item of results) {
          const res = item?.response?.[0];
          const meta = res?.meta;
          if (!meta) continue;

          const price = Number(meta.regularMarketPrice);
          const prevClose = Number(meta.chartPreviousClose || meta.previousClose);
          const canon = batch.find(b => this.toYahooSymbol(b) === item.symbol) || this.toCanonicalSymbol(item.symbol);
          const changePct = prevClose > 0 ? Number((((price - prevClose) / prevClose) * 100).toFixed(2)) : 0;

          const closes = res?.indicators?.quote?.[0]?.close || [];
          const timestamps = res?.timestamp || [];
          out[canon] = {
            symbol: canon,
            yahooSymbol: item.symbol,
            price,
            prevClose,
            changePct,
            volume: Number(meta.regularMarketVolume || 0),
            delayMinutes: Number(meta.exchangeDataDelayedBy || 0),
            timestamp: (Number(meta.regularMarketTime) || Math.floor(Date.now() / 1000)) * 1000,
            closes,
            timestamps,
            shortName: meta.shortName || meta.symbol
          };
        }
      } catch (err) {
        console.warn('[YahooProvider] Spark batch error:', err.message);
      }
    }
    return out;
  }

  subscribe({ symbols = ['XAUUSD', 'EURUSD', 'TSLA', 'NVDA', 'AAPL', 'SPY'], onData, pollIntervalMs = 8000 }) {
    this.subscribers.add(onData);
    this.subscribedSymbols = [...new Set([...this.subscribedSymbols, ...symbols])];

    const pollOnce = async () => {
      if (this.subscribedSymbols.length === 0) return;
      const quotes = await this.getSparkQuotes(this.subscribedSymbols);
      const now = Date.now();
      for (const [sym, q] of Object.entries(quotes)) {
        if (!Number.isFinite(q.price) || q.price <= 0) continue;
        const event = {
          type: 'tick',
          symbol: sym,
          price: q.price,
          bid: q.price,
          ask: q.price,
          prevClose: q.prevClose,
          changePct: q.changePct,
          volume: q.volume,
          timestamp: now,
          observedAt: q.timestamp,
          feed: this.id,
          dataMode: q.delayMinutes > 0 ? 'DELAYED' : 'LIVE',
          isSynthetic: false
        };
        for (const sub of this.subscribers) sub(event);
      }
    };

    pollOnce().catch(() => {});

    if (!this.pollTimer) {
      this.pollTimer = setInterval(() => {
        pollOnce().catch(() => {});
      }, pollIntervalMs);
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
