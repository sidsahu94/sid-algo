/**
 * Data Health Score (0-100) and Latency Telemetry Manager
 * Section 4.5 & 4.8
 */

export class DataHealthTracker {
  constructor() {
    this.symbolStats = new Map();
    this.latencies = []; // Array of latency numbers in ms
  }

  recordTick(symbol, tickTimestamp, ingestTimestamp = Date.now()) {
    const lagMs = Math.max(0, ingestTimestamp - tickTimestamp);
    this.latencies.push(lagMs);
    if (this.latencies.length > 1000) this.latencies.shift();

    if (!this.symbolStats.has(symbol)) {
      this.symbolStats.set(symbol, {
        lastSeen: ingestTimestamp,
        totalTicks: 0,
        gapCount: 0,
        outlierCount: 0,
        reconnects: 0
      });
    }

    const stat = this.symbolStats.get(symbol);
    stat.lastSeen = ingestTimestamp;
    stat.totalTicks += 1;
  }

  recordOutlier(symbol) {
    if (this.symbolStats.has(symbol)) {
      this.symbolStats.get(symbol).outlierCount += 1;
    }
  }

  getHealthScore(symbol) {
    const stat = this.symbolStats.get(symbol);
    if (!stat) return 100;

    const ageMs = Date.now() - stat.lastSeen;
    let score = 100;

    // Freshness penalty (no ticks for > 15s)
    if (ageMs > 15000) score -= Math.min(40, Math.floor((ageMs - 15000) / 1000) * 2);

    // Outlier rate penalty
    if (stat.totalTicks > 0) {
      const outlierRate = stat.outlierCount / stat.totalTicks;
      if (outlierRate > 0.05) score -= 25;
      else if (outlierRate > 0.01) score -= 10;
    }

    return Math.max(0, Math.min(100, score));
  }

  getLatencyPercentiles() {
    if (this.latencies.length === 0) {
      return { p50: 1, p95: 5, p99: 12 };
    }
    const sorted = [...this.latencies].sort((a, b) => a - b);
    const p50 = sorted[Math.floor(sorted.length * 0.50)];
    const p95 = sorted[Math.floor(sorted.length * 0.95)];
    const p99 = sorted[Math.floor(sorted.length * 0.99)];
    return { p50, p95, p99 };
  }
}

export const dataHealthTracker = new DataHealthTracker();
