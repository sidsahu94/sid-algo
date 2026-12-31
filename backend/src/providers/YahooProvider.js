/**
 * Yahoo Finance Live & Historical Market Data Provider
 * Applies resilient query2 -> query1 failover with adaptive 429 backoff,
 * real regularMarketTime timestamps, dynamic subscriptions, and collision-safe LRU caching.
 */

import { MarketDataProvider } from './MarketDataProvider.js';
import { TIMEFRAME_MS } from '@trading-platform/shared';

const UA = 'Mozilla/5.0 (compatible; trading-platform/2.0; day-trader-skill)';
const HOSTS = ['https://query2.finance.yahoo.com', 'https://query1.finance.yahoo.com'];

const SYMBOL_MAP = {
  XAUUSD: 'GC=F',
  XAGUSD: 'SI=F',
  USOIL: 'CL=F',
  BRENT: 'BZ=F',
  BTCUSD: 'BTC-USD',
  ETHUSD: 'ETH-USD',
  EURUSD: 'EURUSD=X',
  GBPUSD: 'GBPUSD=X',
  USDJPY: 'USDJPY=X',
  AUDUSD: 'AUDUSD=X',
  USDCAD: 'USDCAD=X',
  USDINR: 'USDINR=X',
  SPX500: '^GSPC',
  NAS100: '^NDX',
  NIFTY50: '^NSEI',
  BANKNIFTY: '^NSEBANK',
  SENSEX: '^BSESN',
  INDIAVIX: '^INDIAVIX',
  DXY: 'DX-Y.NYB',
  US10Y: '^TNX',
  VIX: '^VIX'
};

const REVERSE_MAP = Object.fromEntries(
  Object.entries(SYMBOL_MAP).map(([canon, y]) => [y, canon])
);

const TIMEFRAME_PARAMS = {
  '1m': { interval: '1m', range: '2d', stepMs: 60000 },
  '3m': { interval: '1m', range: '2d', stepMs: 180000 },
  '5m': { interval: '5m', range: '5d', stepMs: 300000 },
  '15m': { interval: '15m', range: '1mo', stepMs: 900000 },
  '30m': { interval: '30m', range: '1mo', stepMs: 1800000 },
  '1H': { interval: '60m', range: '3mo', stepMs: 3600000 },
  '4H': { interval: '60m', range: '6mo', stepMs: 14400000 },
  '1D': { interval: '1d', range: '1y', stepMs: 86400000 },
  '1W': { interval: '1wk', range: '3y', stepMs: 604800000 }
};

const MAX_CACHE_ENTRIES = 200;

export class YahooProvider extends MarketDataProvider {
  constructor() {
    super('yahoo-finance', 'Yahoo Finance Equities/FX/Metals');
    this.subscribers = new Set();
    this.pollTimer = null;
    this.isPolling = false;
    this.subscribedSymbols = new Set();
    this.lastQuoteBySym = new Map();
    this.cache = new Map();
    this.backoffUntil = 0;
    this.backoffMs = 8000;
  }

  toYahooSymbol(symbol) {
    const clean = String(symbol || '').toUpperCase().trim();
    if (SYMBOL_MAP[clean]) return SYMBOL_MAP[clean];
    if (clean.endsWith('USDT')) return `${clean.slice(0, -4)}-USD`;
    return clean.replace('.', '-');
  }

  toCanonicalSymbol(yahooSym) {
    if (yahooSym === 'BTC-USD') return 'BTCUSDT';
    if (yahooSym === 'ETH-USD') return 'ETHUSDT';
    if (REVERSE_MAP[yahooSym]) return REVERSE_MAP[yahooSym];
    if (yahooSym.endsWith('-USD')) return `${yahooSym.slice(0, -4)}USDT`;
    return yahooSym.replace('-', '.');
  }

  capabilities() {
    return {
      id: this.id,
      assetClasses: ['EQUITY', 'ETF', 'FOREX', 'COMMODITY_METALS'],
      timeframes: ['1m', '3m', '5m', '15m', '30m', '1H', '4H', '1D', '1W'],
      realtime: false,
      delayMinutes: 0,
      volumeType: 'real',
      hasBidAsk: false,
      hasTrades: false,
      streaming: 'poll',
      maxHistoryBars: 2000,
      rateLimit: { requests: 120, perMs: 60000 },
      symbolMap: SYMBOL_MAP
    };
  }

  async _fetchJson(path) {
    if (Date.now() < this.backoffUntil) {
      throw new Error('Yahoo rate-limit cooldown active');
    }

    let lastErr = null;
    for (const host of HOSTS) {
      try {
        const res = await fetch(`${host}${path}`, {
          headers: { 'User-Agent': UA, Accept: 'application/json' },
          signal: AbortSignal.timeout(6000)
        });
        if (res.status === 429) {
          this.backoffMs = Math.min(60000, this.backoffMs * 2);
          this.backoffUntil = Date.now() + this.backoffMs;
          lastErr = new Error('HTTP 429 rate limited');
          continue;
        }
        if (!res.ok) {
          lastErr = new Error(`HTTP ${res.status}`);
          continue;
        }
        this.backoffMs = 8000; // reset backoff on clean success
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

  async getHistoricalCandles({ symbol, timeframe = '1m', limit = 200, customRange = null }) {
    const canon = String(symbol || '').toUpperCase().replace(/[/_-]/g, '');
    const ySym = this.toYahooSymbol(canon);
    const params = TIMEFRAME_PARAMS[timeframe] || TIMEFRAME_PARAMS['5m'];
    const range = customRange || params.range;
    // Do not break 4H aggregation by downgrading customRange=60d to 5m without handling
    const interval = (customRange === '60d' && timeframe !== '4H') ? '5m' : params.interval;
    const cacheKey = `${canon}:${ySym}:${timeframe}:${range}:${interval}`;

    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < 15000) {
      return cached.bars.slice(-limit).map(b => ({ ...b, symbol: canon }));
    }

    try {
      const isEquityLike = !ySym.endsWith('-USD') && !ySym.includes('=X') && !ySym.includes('=F') && !ySym.startsWith('^');
      const includePrePost = !isEquityLike;
      const path = `/v8/finance/chart/${encodeURIComponent(ySym)}?range=${range}&interval=${interval}&includePrePost=${includePrePost}`;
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
      const now = Date.now();

      const delayMinutes = Number(meta.exchangeDataDelayedBy || 0);
      const rawStepMs = interval === '60m'
        ? 3600000
        : (timeframe === '3m' ? 60000 : (TIMEFRAME_MS[timeframe] || params.stepMs));

      const rawMap = new Map();
      for (let i = 0; i < timestamps.length; i++) {
        const tsSec = timestamps[i];
        const o = opens[i];
        const h = highs[i];
        const l = lows[i];
        const c = closes[i];
        if (tsSec == null || o == null || h == null || l == null || c == null) continue;

        const rawTsMs = tsSec * 1000;
        const tsMs = rawStepMs >= 86400000 ? rawTsMs : (Math.floor(rawTsMs / rawStepMs) * rawStepMs);
        const closeTime = tsMs + rawStepMs;
        const vol = Number(volumes[i] || 0);
        // Drop flat zero-volume phantom bars on equities to prevent after-hours dots
        if (isEquityLike && vol === 0 && o === h && h === l && l === c && rawMap.size > 0) {
          continue;
        }
        const existing = rawMap.get(tsMs);
        if (existing) {
          existing.high = Math.max(existing.high, Number(h));
          existing.low = Math.min(existing.low, Number(l));
          existing.close = Number(c);
          existing.volume = Math.max(existing.volume, vol);
          existing.state = closeTime > now ? 'FORMING' : 'CLOSED';
        } else {
          rawMap.set(tsMs, {
            symbol: canon,
            yahooSymbol: ySym,
            timeframe: timeframe === '4H' ? '1H' : (timeframe === '3m' ? '1m' : timeframe),
            timestamp: tsMs,
            closeTime,
            open: Number(o),
            high: Number(h),
            low: Number(l),
            close: Number(c),
            volume: vol,
            tickCount: 0,
            feed: this.id,
            priceSide: 'last',
            volumeType: ySym.includes('=X') ? 'TICK' : 'REAL',
            exchangeDelayMinutes: delayMinutes,
            dataMode: closeTime > now ? (delayMinutes > 0 ? 'DELAYED' : 'LIVE') : 'HISTORICAL',
            state: closeTime > now ? 'FORMING' : 'CLOSED',
            isSynthetic: false
          });
        }
      }
      const rawBars = Array.from(rawMap.values()).sort((a, b) => a.timestamp - b.timestamp);

      const gmtOffsetMs = Number.isFinite(Number(meta.gmtoffset)) ? Number(meta.gmtoffset) * 1000 : 0;
      const isContinuous24h = ySym.endsWith('-USD') || ySym.includes('=X') || ySym.includes('=F');
      const aggregateBucketMs = timeframe === '4H' ? 14400000 : (timeframe === '3m' ? 180000 : 0);
      const finalBars = aggregateBucketMs > 0
        ? this._aggregateBars(rawBars, canon, timeframe, aggregateBucketMs, now, isContinuous24h ? 0 : gmtOffsetMs)
        : rawBars;

      if (this.cache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = this.cache.keys().next().value;
        this.cache.delete(oldestKey);
      }
      this.cache.set(cacheKey, { fetchedAt: Date.now(), bars: finalBars });
      return finalBars.slice(-limit);
    } catch (err) {
      console.warn(`[YahooProvider] Chart fetch failed for ${symbol} (${ySym}):`, err.message);
      return [];
    }
  }

  _aggregateBars(bars, symbol, targetTimeframe, bucketMs, now = Date.now(), sessionOffsetMs = 0) {
    const out = [];
    let bucket = null;
    for (const b of bars) {
      const bucketTs = Math.floor((b.timestamp + sessionOffsetMs) / bucketMs) * bucketMs - sessionOffsetMs;
      if (!bucket || bucket.timestamp !== bucketTs) {
        if (bucket) {
          bucket.state = bucket.closeTime > now ? 'FORMING' : 'CLOSED';
          out.push(bucket);
        }
        bucket = {
          ...b,
          symbol,
          timeframe: targetTimeframe,
          timestamp: bucketTs,
          closeTime: bucketTs + bucketMs
        };
      } else {
        bucket.high = Math.max(bucket.high, b.high);
        bucket.low = Math.min(bucket.low, b.low);
        bucket.close = b.close;
        bucket.volume += b.volume;
      }
    }
    if (bucket) {
      bucket.state = bucket.closeTime > now ? 'FORMING' : 'CLOSED';
      out.push(bucket);
    }
    return out;
  }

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

          const regularPrice = Number(meta.regularMarketPrice);
          const prePrice = Number(meta.preMarketPrice);
          const postPrice = Number(meta.postMarketPrice);
          const mState = String(meta.marketState || '').toUpperCase();
          const extendedPrice = mState === 'PRE' && Number.isFinite(prePrice) && prePrice > 0
            ? prePrice
            : (mState.startsWith('POST') && Number.isFinite(postPrice) && postPrice > 0 ? postPrice : null);
          const price = extendedPrice || regularPrice;
          const prevClose = Number(meta.chartPreviousClose || meta.previousClose);
          const canon = batch.find(b => this.toYahooSymbol(b) === item.symbol) || this.toCanonicalSymbol(item.symbol);
          const changePct = prevClose > 0 ? Number((((price - prevClose) / prevClose) * 100).toFixed(2)) : 0;

          const extTs = mState === 'PRE' ? Number(meta.preMarketTime) : (mState.startsWith('POST') ? Number(meta.postMarketTime) : 0);
          const marketTs = extTs > 0
            ? extTs * 1000
            : (Number(meta.regularMarketTime) > 0 ? Number(meta.regularMarketTime) * 1000 : Date.now());

          out[canon] = {
            symbol: canon,
            yahooSymbol: item.symbol,
            price,
            regularPrice,
            extendedPrice,
            prevClose,
            changePct,
            volume: Number(meta.regularMarketVolume || 0),
            delayMinutes: Number(meta.exchangeDataDelayedBy || 0),
            marketState: meta.marketState || null,
            timestamp: marketTs,
            closes: res?.indicators?.quote?.[0]?.close || [],
            timestamps: res?.timestamp || [],
            shortName: meta.shortName || meta.symbol
          };
        }
      } catch (err) {
        console.warn('[YahooProvider] Spark batch notice:', err.message);
      }
    }
    return out;
  }

  subscribeSymbols(symbols = []) {
    for (const s of symbols) {
      const clean = String(s || '').toUpperCase().replace(/[/_-]/g, '');
      if (clean) this.subscribedSymbols.add(clean);
    }
  }

  unsubscribeSymbols(symbols = []) {
    for (const s of symbols) {
      const clean = String(s || '').toUpperCase().replace(/[/_-]/g, '');
      this.subscribedSymbols.delete(clean);
      this.lastQuoteBySym.delete(clean);
    }
  }

  subscribe({ symbols = ['XAUUSD', 'EURUSD', 'TSLA', 'NVDA', 'AAPL', 'SPY'], onData, pollIntervalMs = 8000 }) {
    this.subscribers.add(onData);
    this.subscribeSymbols(symbols);

    const pollOnce = async () => {
      if (this.isPolling || this.subscribedSymbols.size === 0 || Date.now() < this.backoffUntil) return;
      this.isPolling = true;
      try {
        const list = Array.from(this.subscribedSymbols);
        const quotes = await this.getSparkQuotes(list);
        for (const [sym, q] of Object.entries(quotes)) {
          if (!Number.isFinite(q.price) || q.price <= 0) continue;

          // Do NOT fabricate flat weekend/closed-market ticks: emit only when quote timestamp, price, or volume changed
          const prev = this.lastQuoteBySym.get(sym);
          if (prev && prev.ts === q.timestamp && prev.price === q.price && prev.cumVol === q.volume) {
            continue;
          }
          const deltaVol = prev && Number.isFinite(prev.cumVol) && q.volume >= prev.cumVol
            ? q.volume - prev.cumVol
            : 0;
          this.lastQuoteBySym.set(sym, { ts: q.timestamp, price: q.price, cumVol: q.volume });

          const nowPoll = Date.now();
          const rawState = String(q.marketState || '').toUpperCase();
          const quoteAgeMs = Math.max(0, nowPoll - (q.timestamp || nowPoll));
          const derivedMode = rawState === 'CLOSED'
            ? 'CLOSED'
            : (quoteAgeMs > 120000
                ? 'STALE'
                : (q.delayMinutes > 0 ? 'DELAYED' : 'LIVE'));

          const event = {
            type: 'tick',
            symbol: sym,
            price: q.price,
            extendedPrice: q.extendedPrice || null,
            marketState: q.marketState || null,
            bid: undefined,
            ask: undefined,
            prevClose: q.prevClose,
            changePct: q.changePct,
            size: deltaVol,
            volume: deltaVol,
            cumulativeVolume: q.volume,
            timestamp: q.timestamp, // True exchange regular/extended market time
            ingestedAt: nowPoll,
            feed: this.id,
            priceSide: 'last',
            dataMode: derivedMode,
            isSynthetic: false
          };
          for (const sub of this.subscribers) {
            try { sub(event); } catch (e) { console.warn('[YahooProvider] subscriber error:', e.message); }
          }
        }
      } finally {
        this.isPolling = false;
      }
    };

    pollOnce().catch(() => {});

    if (!this.pollTimer) {
      this.pollTimer = setInterval(() => {
        pollOnce().catch(() => {});
      }, pollIntervalMs);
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
