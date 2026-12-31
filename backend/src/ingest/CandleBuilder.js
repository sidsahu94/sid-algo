/**
 * Stage 5: Multi-Timeframe Candle Builder
 * Aggregates live ticks deterministically into 1m + HTF candles (5m, 15m, 30m, 1H, 4H, 1D),
 * and rolls up closed exchange 1m bars into higher timeframes without corrupting exchange volumes.
 * Tracks candle state: FORMING | CLOSED | REVISED.
 */

import { TIMEFRAME_MS } from '@trading-platform/shared';

const ROLLUP_TIMEFRAMES = ['1m', '3m', '5m', '15m', '30m', '1H', '4H', '1D', '1W'];
const HTF_ONLY = ['3m', '5m', '15m', '30m', '1H', '4H', '1D', '1W'];

export class CandleBuilder {
  constructor(onCandleClosed, onCandleForming, onCandleRevised = null) {
    this.formingCandles = new Map(); // key: `${symbol}:${timeframe}` -> candle
    this.closedCache = new Map();    // key: `${symbol}:${timeframe}:${ts}` -> closed candle
    this.seededBars = new Map();     // key: `${symbol}:${timeframe}:${ts}` -> partial historical forming bar
    this.onCandleClosed = onCandleClosed || (() => {});
    this.onCandleForming = onCandleForming || (() => {});
    this.onCandleRevised = onCandleRevised || (() => {});
  }

  /**
   * Preserves an in-progress bar fetched from REST history so incoming ticks mid-bar
   * extend its true open/high/low instead of resetting it to a single-tick flat dash.
   */
  seedFormingBar(bar) {
    if (!bar || !bar.symbol || !bar.timeframe || !Number.isFinite(bar.timestamp)) return;
    if (!Number.isFinite(bar.open) || !Number.isFinite(bar.high) || !Number.isFinite(bar.low)) return;
    const key = `${bar.symbol}:${bar.timeframe}:${bar.timestamp}`;
    this.seededBars.set(key, { ...bar });
    if (this.seededBars.size > 400) {
      const oldest = this.seededBars.keys().next().value;
      this.seededBars.delete(oldest);
    }
  }

  /**
   * Processes a live tick into 1m and all higher timeframe buckets.
   * For feeds that provide authoritative exchange kline.1 (e.g. 'bybit-spot'), pass skip1mFromTicks = true
   * so ticks don't overwrite real exchange volume while still keeping HTF forming candles crisp.
   */
  processTick(tick, options = {}) {
    const tfs = options.skip1mFromTicks ? HTF_ONLY : ROLLUP_TIMEFRAMES;
    const volumeFromTicks = options.volumeFromTicks !== false;
    const tickVol = volumeFromTicks && Number.isFinite(Number(tick.size)) && Number(tick.size) > 0
      ? Number(tick.size)
      : 0;

    for (const tf of tfs) {
      this._applyBarInput(tf, {
        symbol: tick.symbol,
        feed: tick.feed,
        timestamp: tick.timestamp,
        open: tick.price,
        high: tick.price,
        low: tick.price,
        close: tick.price,
        volume: tickVol,
        tickIncrement: volumeFromTicks ? 1 : 0,
        isSynthetic: Boolean(tick.isSynthetic),
        volumeType: tickVol > 0 ? 'REAL' : 'TICK'
      }, tf === '1m');
    }
  }

  /**
   * Rolls up an authoritative closed/forming 1m exchange candle into HTF bars (5m, 15m, 30m, 1H, 4H, 1D).
   */
  rollupFrom1mCandle(candle1m) {
    if (!candle1m || candle1m.timeframe !== '1m') return;
    for (const tf of HTF_ONLY) {
      this._applyCandle1mToHTF(tf, candle1m);
    }
  }

  _applyBarInput(timeframe, input, isPrimary1m) {
    const stepMs = TIMEFRAME_MS[timeframe] || 60000;
    const key = `${input.symbol}:${timeframe}`;
    const barTimestamp = Math.floor(input.timestamp / stepMs) * stepMs;
    const current = this.formingCandles.get(key);

    if (!current) {
      const seedKey = `${input.symbol}:${timeframe}:${barTimestamp}`;
      const seed = this.seededBars.get(seedKey);
      const canUseSeed = seed
        && Number.isFinite(seed.close)
        && seed.close > 0
        && Math.abs(seed.close - input.open) / seed.close < 0.01;
      const newCandle = {
        symbol: input.symbol,
        timeframe,
        feed: input.feed,
        timestamp: barTimestamp,
        closeTime: barTimestamp + stepMs,
        open: canUseSeed ? seed.open : input.open,
        high: canUseSeed ? Math.max(seed.high, input.high) : input.high,
        low: canUseSeed ? Math.min(seed.low, input.low) : input.low,
        close: input.close,
        volume: canUseSeed ? Math.max(Number(seed.volume) || 0, input.volume) : input.volume,
        tickCount: input.tickIncrement,
        state: 'FORMING',
        volumeType: input.volumeType,
        dataMode: input.isSynthetic ? 'SYNTHETIC' : 'LIVE',
        isSynthetic: Boolean(input.isSynthetic)
      };
      this.formingCandles.set(key, newCandle);
      if (isPrimary1m || timeframe === '5m' || timeframe === '15m' || timeframe === '1H') {
        this.onCandleForming(newCandle);
      }
      return;
    }

    // Ignore / mark REVISED when a tick arrives for an already-closed earlier bucket
    if (barTimestamp < current.timestamp) {
      const closedKey = `${key}:${barTimestamp}`;
      const prevClosed = this.closedCache.get(closedKey);
      if (prevClosed) {
        const revised = {
          ...prevClosed,
          high: Math.max(prevClosed.high, input.high),
          low: Math.min(prevClosed.low, input.low),
          close: input.close,
          volume: prevClosed.volume + input.volume,
          tickCount: prevClosed.tickCount + input.tickIncrement,
          state: 'REVISED'
        };
        this.closedCache.set(closedKey, revised);
        this.onCandleRevised(revised);
      }
      return;
    }

    if (barTimestamp > current.timestamp) {
      const closedCandle = {
        ...current,
        state: 'CLOSED'
      };
      this._cacheClosed(`${key}:${closedCandle.timestamp}`, closedCandle);
      this.onCandleClosed(closedCandle);

      const nextCandle = {
        symbol: input.symbol,
        timeframe,
        feed: input.feed,
        timestamp: barTimestamp,
        closeTime: barTimestamp + stepMs,
        open: input.open,
        high: input.high,
        low: input.low,
        close: input.close,
        volume: input.volume,
        tickCount: input.tickIncrement,
        state: 'FORMING',
        volumeType: input.volumeType,
        dataMode: input.isSynthetic ? 'SYNTHETIC' : 'LIVE',
        isSynthetic: Boolean(input.isSynthetic)
      };
      this.formingCandles.set(key, nextCandle);
      this.onCandleForming(nextCandle);
      return;
    }

    // Same bucket update (supports seamless feed failover)
    current.feed = input.feed;
    current.high = Math.max(current.high, input.high);
    current.low = Math.min(current.low, input.low);
    current.close = input.close;
    current.volume += input.volume;
    current.tickCount += input.tickIncrement;
    this.onCandleForming(current);
  }

  _applyCandle1mToHTF(timeframe, bar1m) {
    const stepMs = TIMEFRAME_MS[timeframe];
    const key = `${bar1m.symbol}:${timeframe}`;
    const barTimestamp = Math.floor(bar1m.timestamp / stepMs) * stepMs;
    const current = this.formingCandles.get(key);

    if (!current || barTimestamp > current.timestamp) {
      if (current && barTimestamp > current.timestamp) {
        const closed = { ...current, state: 'CLOSED' };
        this._cacheClosed(`${key}:${closed.timestamp}`, closed);
        this.onCandleClosed(closed);
      }
      const next = {
        symbol: bar1m.symbol,
        timeframe,
        feed: bar1m.feed,
        timestamp: barTimestamp,
        closeTime: barTimestamp + stepMs,
        open: bar1m.open,
        high: bar1m.high,
        low: bar1m.low,
        close: bar1m.close,
        volume: bar1m.volume || 0,
        tickCount: bar1m.tickCount || 1,
        state: bar1m.state === 'CLOSED' && (bar1m.timestamp + 60000 >= barTimestamp + stepMs) ? 'CLOSED' : 'FORMING',
        volumeType: bar1m.volumeType || 'REAL',
        dataMode: bar1m.dataMode || (bar1m.isSynthetic ? 'SYNTHETIC' : 'LIVE'),
        isSynthetic: Boolean(bar1m.isSynthetic),
        _1mContrib: { [bar1m.timestamp]: bar1m.volume || 0 }
      };
      if (next.state === 'CLOSED') {
        this.formingCandles.delete(key);
        this._cacheClosed(`${key}:${next.timestamp}`, next);
        this.onCandleClosed(next);
      } else {
        this.formingCandles.set(key, next);
        this.onCandleForming(next);
      }
      return;
    }

    if (barTimestamp < current.timestamp) return;

    current.feed = bar1m.feed;
    current.high = Math.max(current.high, bar1m.high);
    current.low = Math.min(current.low, bar1m.low);
    current.close = bar1m.close;
    current._1mContrib = current._1mContrib || {};
    current._1mContrib[bar1m.timestamp] = bar1m.volume || 0;
    current.volume = Object.values(current._1mContrib).reduce((s, v) => s + v, 0);

    if (bar1m.state === 'CLOSED' && bar1m.timestamp + 60000 >= current.closeTime) {
      const closed = { ...current, state: 'CLOSED' };
      delete closed._1mContrib;
      this.formingCandles.delete(key);
      this._cacheClosed(`${key}:${closed.timestamp}`, closed);
      this.onCandleClosed(closed);
    } else {
      this.onCandleForming(current);
    }
  }

  /**
   * Flushes any forming candles whose closeTime has already elapsed (e.g. quiet/weekend markets).
   */
  flushExpired(now = Date.now()) {
    const maxIdleMs = 86400000;
    for (const [key, bar] of this.formingCandles.entries()) {
      if (now >= bar.closeTime) {
        const closed = { ...bar, state: 'CLOSED' };
        delete closed._1mContrib;
        this.formingCandles.delete(key);
        this._cacheClosed(`${key}:${closed.timestamp}`, closed);
        this.onCandleClosed(closed);
      } else if (now - (bar.timestamp || 0) > maxIdleMs && bar.timeframe !== '1W') {
        this.formingCandles.delete(key);
      }
    }
  }

  _cacheClosed(key, bar) {
    this.closedCache.set(key, bar);
    if (this.closedCache.size > 4000) {
      const firstKey = this.closedCache.keys().next().value;
      this.closedCache.delete(firstKey);
    }
  }

  getFormingCandle(feed, symbol, timeframe = '1m') {
    return this.formingCandles.get(`${symbol}:${timeframe}`);
  }
}