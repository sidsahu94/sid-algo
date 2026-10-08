/**
 * Stage 4: Sequencer
 * Orders ticks, de-duplicates on (series, timestamp), and applies late-tick policy.
 */

export class Sequencer {
  constructor() {
    this.seenKeys = new Set();
    this.latestTimestampPerSymbol = new Map();
  }

  processTick(tick) {
    const dedupKey = `${tick.feed}:${tick.symbol}:${tick.timestamp}:${tick.price}`;
    if (this.seenKeys.has(dedupKey)) {
      return { accepted: false, reason: 'DUPLICATE' };
    }

    this.seenKeys.add(dedupKey);
    // Keep deduplication set bounded
    if (this.seenKeys.size > 20000) {
      const iter = this.seenKeys.values();
      for (let i = 0; i < 5000; i++) {
        this.seenKeys.delete(iter.next().value);
      }
    }

    const lastTs = this.latestTimestampPerSymbol.get(tick.symbol) || 0;
    if (tick.timestamp < lastTs - 5000) {
      // Late tick older than 5s
      return { accepted: true, isLate: true };
    }

    if (tick.timestamp > lastTs) {
      this.latestTimestampPerSymbol.set(tick.symbol, tick.timestamp);
    }

    return { accepted: true, isLate: false };
  }
}

export const sequencer = new Sequencer();
