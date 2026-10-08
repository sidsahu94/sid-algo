/**
 * Stage 5: Candle Builder
 * Aggregates live ticks deterministically into 1m canonical candles.
 * Tracks candle state: FORMING | CLOSED | REVISED.
 */

export class CandleBuilder {
  constructor(onCandleClosed, onCandleForming) {
    this.formingCandles = new Map(); // key: `${feed}:${symbol}` -> candle
    this.onCandleClosed = onCandleClosed || (() => {});
    this.onCandleForming = onCandleForming || (() => {});
  }

  processTick(tick) {
    const key = `${tick.feed}:${tick.symbol}`;
    const barTimestamp = Math.floor(tick.timestamp / 60000) * 60000;
    const current = this.formingCandles.get(key);

    if (!current) {
      // First tick for symbol
      const newCandle = {
        symbol: tick.symbol,
        timeframe: '1m',
        feed: tick.feed,
        timestamp: barTimestamp,
        closeTime: barTimestamp + 60000,
        open: tick.price,
        high: tick.price,
        low: tick.price,
        close: tick.price,
        volume: tick.size || 1,
        tickCount: 1,
        state: 'FORMING',
        isSynthetic: Boolean(tick.isSynthetic)
      };
      this.formingCandles.set(key, newCandle);
      this.onCandleForming(newCandle);
      return;
    }

    if (barTimestamp > current.timestamp) {
      // Minute rollover: current candle is now CLOSED
      const closedCandle = {
        ...current,
        state: 'CLOSED'
      };
      this.onCandleClosed(closedCandle);

      // Start new forming candle
      const nextCandle = {
        symbol: tick.symbol,
        timeframe: '1m',
        feed: tick.feed,
        timestamp: barTimestamp,
        closeTime: barTimestamp + 60000,
        open: tick.price,
        high: tick.price,
        low: tick.price,
        close: tick.price,
        volume: tick.size || 1,
        tickCount: 1,
        state: 'FORMING',
        isSynthetic: Boolean(tick.isSynthetic)
      };
      this.formingCandles.set(key, nextCandle);
      this.onCandleForming(nextCandle);
    } else {
      // Update forming candle
      current.high = Math.max(current.high, tick.price);
      current.low = Math.min(current.low, tick.price);
      current.close = tick.price;
      current.volume += (tick.size || 1);
      current.tickCount += 1;
      this.onCandleForming(current);
    }
  }

  getFormingCandle(feed, symbol) {
    return this.formingCandles.get(`${feed}:${symbol}`);
  }
}
