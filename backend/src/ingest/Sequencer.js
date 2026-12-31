/**
 * Stage 4: Sequencer
 * Orders ticks & candles, de-duplicates properly, and flags late arrivals.
 */

export class Sequencer {
  constructor(lateThresholdMs = 5000) {
    this.lateThresholdMs = lateThresholdMs;
    this.seenKeys = new Set();
    this.latestTimestampPerSymbol = new Map();
    this.latestCandleTsPerStream = new Map();
  }

  processTick(tick) {
    // Include size/side when explicit fill sizes are present so distinct same-ms fills aren't collapsed,
    // while identical repeated quote frames collapse cleanly.
    const fillSuffix = tick.size > 0 ? `:${tick.size}:${tick.side || ''}` : '';
    const dedupKey = `T:${tick.feed}:${tick.symbol}:${tick.timestamp}:${tick.price}${fillSuffix}`;
    if (this.seenKeys.has(dedupKey)) {
      return { accepted: false, reason: 'DUPLICATE' };
    }

    this._trackKey(dedupKey);

    const streamKey = `${tick.feed || 'default'}:${tick.symbol}`;
    const lastTs = this.latestTimestampPerSymbol.get(streamKey) || 0;
    if (tick.timestamp < lastTs - this.lateThresholdMs) {
      return { accepted: true, isLate: true, reason: 'LATE_TICK' };
    }

    if (tick.timestamp > lastTs) {
      if (this.latestTimestampPerSymbol.size >= 500 && !this.latestTimestampPerSymbol.has(streamKey)) {
        this.latestTimestampPerSymbol.delete(this.latestTimestampPerSymbol.keys().next().value);
      }
      this.latestTimestampPerSymbol.set(streamKey, tick.timestamp);
    }

    return { accepted: true, isLate: false };
  }

  processCandle(candle) {
    const key = `C:${candle.feed}:${candle.symbol}:${candle.timeframe}:${candle.timestamp}:${candle.state || 'CLOSED'}`;
    if (candle.state === 'CLOSED' && this.seenKeys.has(key)) {
      return { accepted: false, reason: 'DUPLICATE_CLOSED_CANDLE' };
    }
    if (candle.state === 'CLOSED') {
      this._trackKey(key);
    }

    const streamKey = `${candle.feed || 'default'}:${candle.symbol}:${candle.timeframe}`;
    const prevTs = this.latestCandleTsPerStream.get(streamKey) || null;
    if (candle.state === 'CLOSED' && candle.timestamp > (prevTs || 0)) {
      if (this.latestCandleTsPerStream.size >= 1000 && !this.latestCandleTsPerStream.has(streamKey)) {
        this.latestCandleTsPerStream.delete(this.latestCandleTsPerStream.keys().next().value);
      }
      this.latestCandleTsPerStream.set(streamKey, candle.timestamp);
    }
    return { accepted: true, prevTimestamp: candle.state === 'CLOSED' ? prevTs : null };
  }

  _trackKey(key) {
    this.seenKeys.add(key);
    if (this.seenKeys.size > 30000) {
      const iter = this.seenKeys.values();
      for (let i = 0; i < 6000; i++) {
        this.seenKeys.delete(iter.next().value);
      }
    }
  }
}

export const sequencer = new Sequencer();
