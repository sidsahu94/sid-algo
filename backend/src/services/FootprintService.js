/**
 * Live Footprint & Orderflow Cluster Service
 * Aggregates verified exchange trade prints (Bybit/Binance/Coinbase WS + REST recent trades)
 * and real quote ticks into OHLC price-level Bid x Ask clusters, bar delta, CVD, POC, and diagonal imbalances.
 * Zero-mock invariant: returns available=false cleanly when no genuine trade/tick flow exists.
 */

import { getSymbolSpec, TIMEFRAME_MS } from '@trading-platform/shared';

const MAX_SYMBOLS = 25;
const MAX_1M_BARS = 180;
const HYDRATE_COOLDOWN_MS = 15000;

function computeBucketStep(price, range, tickSize) {
  const safeTick = Number.isFinite(tickSize) && tickSize > 0 ? tickSize : Math.max(price * 1e-5, 0.0001);
  const targetStep = Math.max(safeTick, (range > 0 ? range / 10 : price * 0.0005));
  const pow10 = Math.pow(10, Math.floor(Math.log10(targetStep)));
  const norm = targetStep / pow10;
  let nice = 1;
  if (norm >= 7.5) nice = 10;
  else if (norm >= 3.5) nice = 5;
  else if (norm >= 1.75) nice = 2.5;
  else if (norm >= 1.25) nice = 2;
  const step = Math.max(safeTick, nice * pow10);
  return Number(step.toPrecision(8));
}

function quantizePrice(price, step) {
  const q = Math.round(price / step) * step;
  return Number(q.toPrecision(9));
}

export class FootprintService {
  constructor({ fetchFn = null } = {}) {
    this.fetchFn = fetchFn || ((...args) => fetch(...args));
    this.streams = new Map(); // symbol -> { mode, source, lastPrice, lastHydrateAt, bars: Map<1mTs, { high, low, levels: Map<priceKey, {bidVol, askVol}>, lastTradeIds: Set }> }
    this._inFlightHydrate = new Map();
  }

  _getOrCreateStream(symbol) {
    if (this.streams.has(symbol)) {
      const s = this.streams.get(symbol);
      this.streams.delete(symbol);
      this.streams.set(symbol, s);
      return s;
    }
    if (this.streams.size >= MAX_SYMBOLS) {
      const oldestKey = this.streams.keys().next().value;
      if (oldestKey) this.streams.delete(oldestKey);
    }
    const created = {
      mode: null,
      source: null,
      lastPrice: null,
      lastHydrateAt: 0,
      bars: new Map()
    };
    this.streams.set(symbol, created);
    return created;
  }

  onTick(tick) {
    if (!tick || tick.isSynthetic || !Number.isFinite(tick.price) || tick.price <= 0 || !tick.symbol) return;
    const symbol = String(tick.symbol).toUpperCase();
    const ts = Number(tick.timestamp);
    if (!Number.isFinite(ts) || ts <= 0) return;

    const stream = this._getOrCreateStream(symbol);
    const barTs = Math.floor(ts / 60000) * 60000;
    const spec = getSymbolSpec(symbol);
    const rawStep = Math.max(spec?.tickSize || 0.01, tick.price * 0.00015);
    const priceKey = quantizePrice(tick.price, rawStep);

    let side = null;
    let qty = 0;
    let tickMode = 'TICK_DELTA';

    if (tick.priceSide === 'last' && (tick.side === 'BUY' || tick.side === 'SELL') && Number.isFinite(tick.size) && tick.size > 0) {
      side = tick.side;
      qty = Number(tick.size);
      tickMode = 'REAL_VOLUME';
    } else {
      if (stream.lastPrice !== null) {
        side = tick.price >= stream.lastPrice ? 'BUY' : 'SELL';
      } else {
        side = 'BUY';
      }
      qty = (Number.isFinite(tick.size) && tick.size > 0) ? Number(tick.size) : 1;
      tickMode = (Number.isFinite(tick.size) && tick.size > 0 && tick.priceSide === 'last') ? 'REAL_VOLUME' : 'TICK_DELTA';
    }
    stream.lastPrice = tick.price;
    if (!stream.mode || tickMode === 'REAL_VOLUME') {
      stream.mode = tickMode;
    }
    if (tick.feed) stream.source = tick.feed;

    let bar = stream.bars.get(barTs);
    if (!bar) {
      if (stream.bars.size >= MAX_1M_BARS) {
        const oldestBarTs = stream.bars.keys().next().value;
        if (oldestBarTs !== undefined) stream.bars.delete(oldestBarTs);
      }
      bar = {
        timestamp: barTs,
        high: tick.price,
        low: tick.price,
        levels: new Map(),
        seenIds: new Set()
      };
      stream.bars.set(barTs, bar);
    } else {
      if (tick.price > bar.high) bar.high = tick.price;
      if (tick.price < bar.low) bar.low = tick.price;
    }

    if (tick.tradeId !== undefined && tick.tradeId !== null) {
      const idStr = String(tick.tradeId);
      if (bar.seenIds.has(idStr)) return;
      if (bar.seenIds.size > 1500) bar.seenIds.clear();
      bar.seenIds.add(idStr);
    }

    let lvl = bar.levels.get(priceKey);
    if (!lvl) {
      lvl = { price: priceKey, bidVol: 0, askVol: 0 };
      bar.levels.set(priceKey, lvl);
    }
    if (side === 'BUY') lvl.askVol += qty;
    else lvl.bidVol += qty;
  }

  async hydrateCryptoTrades(symbol) {
    const clean = String(symbol || '').toUpperCase().replace(/[/_-]/g, '');
    if (!clean.endsWith('USDT') && !clean.endsWith('USDC')) return false;

    const stream = this._getOrCreateStream(clean);
    const now = Date.now();
    if (now - stream.lastHydrateAt < HYDRATE_COOLDOWN_MS) return false;
    if (this._inFlightHydrate.has(clean)) return this._inFlightHydrate.get(clean);

    const task = (async () => {
      stream.lastHydrateAt = Date.now();
      let hydrated = 0;

      // Primary: Bybit V5 recent public execution prints
      try {
        const res = await this.fetchFn(
          `https://api.bybit.com/v5/market/recent-trade?category=spot&symbol=${encodeURIComponent(clean)}&limit=1000`,
          { signal: AbortSignal.timeout(4500) }
        );
        if (res.ok) {
          const json = await res.json();
          const list = json?.result?.list || [];
          if (Array.isArray(list) && list.length > 0) {
            const ordered = [...list].sort((a, b) => Number(a.time) - Number(b.time));
            for (const tr of ordered) {
              const price = Number(tr.price);
              const size = Number(tr.size);
              const ts = Number(tr.time);
              const side = String(tr.side || '').toUpperCase();
              if (Number.isFinite(price) && price > 0 && Number.isFinite(size) && size > 0 && Number.isFinite(ts)) {
                this.onTick({
                  symbol: clean,
                  price,
                  size,
                  side: side === 'SELL' ? 'SELL' : 'BUY',
                  tradeId: tr.execId || `${ts}-${price}-${size}`,
                  timestamp: ts,
                  feed: 'bybit-spot',
                  priceSide: 'last',
                  isSynthetic: false
                });
                hydrated += 1;
              }
            }
          }
        }
      } catch {}

      // Failover: Binance Spot aggTrades if Bybit returned empty
      if (hydrated === 0) {
        try {
          const res = await this.fetchFn(
            `https://api.binance.com/api/v3/aggTrades?symbol=${encodeURIComponent(clean)}&limit=1000`,
            { signal: AbortSignal.timeout(4500) }
          );
          if (res.ok) {
            const list = await res.json();
            if (Array.isArray(list)) {
              for (const tr of list) {
                const price = Number(tr.p);
                const size = Number(tr.q);
                const ts = Number(tr.T);
                if (Number.isFinite(price) && price > 0 && Number.isFinite(size) && size > 0 && Number.isFinite(ts)) {
                  this.onTick({
                    symbol: clean,
                    price,
                    size,
                    side: tr.m ? 'SELL' : 'BUY',
                    tradeId: tr.a,
                    timestamp: ts,
                    feed: 'binance-spot',
                    priceSide: 'last',
                    isSynthetic: false
                  });
                  hydrated += 1;
                }
              }
            }
          }
        } catch {}
      }

      return hydrated > 0;
    })().finally(() => {
      this._inFlightHydrate.delete(clean);
    });

    this._inFlightHydrate.set(clean, task);
    return task;
  }

  async getFootprint(symbol, timeframe = '5m', limit = 24) {
    const clean = String(symbol || '').toUpperCase().replace(/[/_-]/g, '');
    const spec = getSymbolSpec(clean);
    const tfMs = TIMEFRAME_MS[timeframe] || TIMEFRAME_MS['5m'];
    const safeLimit = Math.max(1, Math.min(60, Number(limit) || 24));

    const existing = this.streams.get(clean);
    if (!existing || existing.bars.size < 3) {
      await this.hydrateCryptoTrades(clean);
    }

    const stream = this.streams.get(clean);
    if (!stream || stream.bars.size === 0) {
      return {
        available: false,
        symbol: clean,
        timeframe,
        mode: 'UNAVAILABLE',
        reason: 'Awaiting live trade or tick flow to build genuine footprint clusters.',
        bars: []
      };
    }

    // Group stored 1m bars into target timeframe buckets
    const grouped = new Map();
    const sorted1m = Array.from(stream.bars.values()).sort((a, b) => a.timestamp - b.timestamp);
    for (const b1 of sorted1m) {
      const bucketTs = Math.floor(b1.timestamp / tfMs) * tfMs;
      let target = grouped.get(bucketTs);
      if (!target) {
        target = {
          timestamp: bucketTs,
          high: b1.high,
          low: b1.low,
          rawLevels: []
        };
        grouped.set(bucketTs, target);
      } else {
        if (b1.high > target.high) target.high = b1.high;
        if (b1.low < target.low) target.low = b1.low;
      }
      for (const lvl of b1.levels.values()) {
        target.rawLevels.push(lvl);
      }
    }

    const slice = Array.from(grouped.values()).slice(-safeLimit);
    let cumulativeDelta = 0;
    const prec = spec?.pricePrecision ?? 2;

    const bars = slice.map((b) => {
      const step = computeBucketStep(b.high, b.high - b.low, spec?.tickSize);
      const levelMap = new Map();
      let totalBidVol = 0;
      let totalAskVol = 0;

      for (const raw of b.rawLevels) {
        const p = quantizePrice(raw.price, step);
        let acc = levelMap.get(p);
        if (!acc) {
          acc = { price: p, bidVol: 0, askVol: 0 };
          levelMap.set(p, acc);
        }
        acc.bidVol += raw.bidVol;
        acc.askVol += raw.askVol;
        totalBidVol += raw.bidVol;
        totalAskVol += raw.askVol;
      }

      const levels = Array.from(levelMap.values())
        .sort((x, y) => y.price - x.price)
        .map((l) => {
          const bidVol = Number(l.bidVol.toFixed(4));
          const askVol = Number(l.askVol.toFixed(4));
          const totalVol = Number((bidVol + askVol).toFixed(4));
          return {
            price: Number(l.price.toFixed(prec)),
            bidVol,
            askVol,
            totalVol,
            delta: Number((askVol - bidVol).toFixed(4)),
            buyImbalance: false,
            sellImbalance: false
          };
        });

      const minImbVol = (totalBidVol + totalAskVol) * 0.04;
      for (let i = 0; i < levels.length; i++) {
        const cur = levels[i];
        const below = levels[i + 1]; // levels sorted descending
        const above = levels[i - 1];
        if (below && cur.askVol > minImbVol && cur.askVol >= Math.max(below.bidVol * 3, 0.0001)) {
          cur.buyImbalance = true;
        }
        if (above && cur.bidVol > minImbVol && cur.bidVol >= Math.max(above.askVol * 3, 0.0001)) {
          cur.sellImbalance = true;
        }
      }

      let pocPrice = b.high;
      let pocVol = 0;
      let maxLevelVol = 0;
      for (const l of levels) {
        if (l.totalVol > maxLevelVol) maxLevelVol = l.totalVol;
        if (l.totalVol >= pocVol) {
          pocVol = l.totalVol;
          pocPrice = l.price;
        }
      }

      const delta = Number((totalAskVol - totalBidVol).toFixed(4));
      cumulativeDelta = Number((cumulativeDelta + delta).toFixed(4));

      return {
        timestamp: b.timestamp,
        bucketStep: step,
        totalBidVol: Number(totalBidVol.toFixed(4)),
        totalAskVol: Number(totalAskVol.toFixed(4)),
        totalVol: Number((totalBidVol + totalAskVol).toFixed(4)),
        delta,
        cvd: cumulativeDelta,
        pocPrice,
        pocVol,
        maxLevelVol,
        levels
      };
    });

    return {
      available: bars.length > 0,
      symbol: clean,
      timeframe,
      mode: stream.mode || 'TICK_DELTA',
      source: stream.source || 'LIVE_FEED',
      cvd: cumulativeDelta,
      barsCount: bars.length,
      bars
    };
  }
}
