/**
 * Data Health Score (0-100) and Latency Telemetry Manager
 * Scores honestly using tick market timestamps, data mode, outliers, gaps, and reconnects.
 */

export class DataHealthTracker {
  constructor() {
    this.symbolStats = new Map();
    this.latencies = []; // Observed ingest - tick latency in ms
  }

  _ensureStat(symbol, now = Date.now()) {
    if (!this.symbolStats.has(symbol)) {
      if (this.symbolStats.size >= 500) {
        const oldest = this.symbolStats.keys().next().value;
        this.symbolStats.delete(oldest);
      }
      this.symbolStats.set(symbol, {
        lastSeenIngest: now,
        lastTickTs: now,
        totalTicks: 0,
        gapCount: 0,
        outlierCount: 0,
        reconnects: 0,
        cleanTickStreak: 0,
        dataMode: 'UNKNOWN',
        isSynthetic: false
      });
    } else {
      const existing = this.symbolStats.get(symbol);
      this.symbolStats.delete(symbol);
      this.symbolStats.set(symbol, existing);
    }
    return this.symbolStats.get(symbol);
  }

  recordTick(symbol, tickTimestamp, ingestTimestamp = Date.now(), meta = {}) {
    if (!symbol) return;
    const rawLag = ingestTimestamp - tickTimestamp;
    const lagMs = Number.isFinite(rawLag) ? Math.max(0, rawLag) : 0;
    if (Number.isFinite(rawLag) && !meta.isSynthetic && meta.latencyEligible !== false) {
      this.latencies.push(lagMs);
      if (this.latencies.length > 1000) this.latencies.shift();
    }

    const stat = this._ensureStat(symbol, ingestTimestamp);
    stat.lastSeenIngest = ingestTimestamp;
    stat.lastTickTs = Number.isFinite(tickTimestamp) ? tickTimestamp : ingestTimestamp;
    stat.totalTicks += 1;
    stat.isSynthetic = Boolean(meta.isSynthetic);
    stat.dataMode = meta.dataMode || (meta.isSynthetic ? 'SYNTHETIC' : 'LIVE');
    stat.transport = meta.transport || stat.transport || 'UNKNOWN';
    stat.marketState = meta.marketState || null;

    // Recover gradually from transient startup/reconnect gaps after sustained healthy live ticks
    if (!meta.isSynthetic) {
      stat.cleanTickStreak += 1;
      if (stat.cleanTickStreak >= 10 && stat.gapCount > 0) {
        stat.gapCount = Math.max(0, stat.gapCount - 1);
        stat.cleanTickStreak = 0;
      }
    }
  }

  /**
   * Refreshes ingest heartbeat for polling/BBO streams when an upstream HTTP 200
   * poll returns an unchanged quote during quiet market seconds.
   */
  recordHeartbeat(symbol, ingestTimestamp = Date.now()) {
    const stat = this.symbolStats.get(symbol);
    if (!stat || stat.isSynthetic) return;
    stat.lastSeenIngest = ingestTimestamp;
  }

  recordOutlier(symbol) {
    const stat = this._ensureStat(symbol);
    stat.outlierCount += 1;
    stat.cleanTickStreak = 0;
  }

  recordGap(symbol, missingBars = 1) {
    const stat = this._ensureStat(symbol);
    stat.gapCount += Math.max(1, Number(missingBars) || 1);
  }

  recordReconnect(symbol) {
    const stat = this._ensureStat(symbol);
    stat.reconnects += 1;
  }

  getHealthScore(symbol) {
    const stat = this.symbolStats.get(symbol);
    if (!stat || stat.totalTicks === 0) return 0;
    if (stat.isSynthetic || stat.dataMode === 'SYNTHETIC') return 0;

    let score = 100;

    // Delayed, closed, or cached feeds cannot claim full real-time health
    if (stat.dataMode === 'DELAYED') {
      score -= 15;
    } else if (['CLOSED', 'CACHED', 'STALE', 'OFFLINE'].includes(stat.dataMode)) {
      score = Math.min(score, 50);
    }

    // Freshness against actual market quote timestamp (45s grace for WS/unknown feeds; 150s grace for REST pollers)
    const staleGraceMs = stat.transport === 'POLL' ? 150000 : 45000;
    const tickAgeMs = Math.max(0, Date.now() - stat.lastTickTs);
    if (tickAgeMs > staleGraceMs) {
      score -= Math.min(55, Math.floor((tickAgeMs - staleGraceMs) / 3000));
    }

    // Outlier rate penalty
    if (stat.totalTicks > 0) {
      const outlierRate = stat.outlierCount / stat.totalTicks;
      if (outlierRate > 0.05) score -= 25;
      else if (outlierRate > 0.01) score -= 10;
    }

    // Gap penalty (exponential decay up to 25)
    if (stat.gapCount > 0) {
      score -= Math.min(25, stat.gapCount * 3);
    }

    // Reconnect jitter penalty
    if (stat.reconnects > 0) {
      score -= Math.min(10, stat.reconnects * 2);
    }

    return Math.max(0, Math.min(100, Math.round(score)));
  }

  getSymbolDiagnostics(symbol) {
    const stat = this.symbolStats.get(symbol);
    if (!stat) {
      return {
        symbol,
        known: false,
        score: 0,
        status: 'UNKNOWN',
        dataMode: 'OFFLINE'
      };
    }
    const score = this.getHealthScore(symbol);
    const effectiveMode = stat.isSynthetic
      ? 'SYNTHETIC'
      : (score < 60 && stat.dataMode === 'LIVE' ? 'STALE' : stat.dataMode);
    return {
      symbol,
      known: true,
      score,
      status: score >= 60 ? 'HEALTHY' : (stat.dataMode === 'SYNTHETIC' ? 'SYNTHETIC' : (effectiveMode === 'CLOSED' ? 'MARKET_CLOSED' : 'DEGRADED')),
      dataMode: effectiveMode,
      rawDataMode: stat.dataMode,
      marketState: stat.marketState || null,
      lastTickTs: stat.lastTickTs,
      ageMs: Math.max(0, Date.now() - stat.lastTickTs),
      totalTicks: stat.totalTicks,
      gapCount: stat.gapCount,
      outlierCount: stat.outlierCount,
      reconnects: stat.reconnects
    };
  }

  getFeedFreshness(symbol, wsMaxAgeMs = 3000, pollMaxAgeMs = 75000) {
    const stat = this.symbolStats.get(symbol);
    if (!stat || stat.totalTicks === 0) {
      return { fresh: false, status: 'UNKNOWN', transport: 'UNKNOWN', ageMs: null };
    }
    const now = Date.now();
    const ingestAgeMs = Math.max(0, now - stat.lastSeenIngest);
    const quoteAgeMs = Math.max(0, now - (stat.lastTickTs || stat.lastSeenIngest));
    const isStreaming = stat.transport === 'WS' || stat.transport === 'STREAM';
    const ageMs = isStreaming ? ingestAgeMs : Math.max(ingestAgeMs, quoteAgeMs);
    const limitMs = stat.transport === 'WS'
      ? wsMaxAgeMs
      : (stat.transport === 'STREAM' ? Math.max(wsMaxAgeMs, 8000) : pollMaxAgeMs);
    const modeBlocked = ['CLOSED', 'STALE', 'CACHED', 'OFFLINE', 'SYNTHETIC'].includes(stat.dataMode);
    const fresh = ingestAgeMs <= limitMs && !stat.isSynthetic && !modeBlocked && (stat.transport !== 'POLL' || quoteAgeMs <= limitMs * 2);
    return {
      fresh,
      status: fresh ? 'FRESH' : (stat.dataMode === 'CLOSED' ? 'MARKET_CLOSED' : 'FEED_DISCONNECTED_OR_STALE'),
      transport: stat.transport || 'UNKNOWN',
      ageMs,
      limitMs
    };
  }

  getLatencyPercentiles() {
    if (this.latencies.length === 0) {
      return { p50: null, p95: null, p99: null, samples: 0 };
    }
    const sorted = [...this.latencies].sort((a, b) => a - b);
    const p50 = sorted[Math.floor(sorted.length * 0.50)];
    const p95 = sorted[Math.floor(sorted.length * 0.95)];
    const p99 = sorted[Math.floor(sorted.length * 0.99)];
    return { p50, p95, p99, samples: sorted.length };
  }
}

export const dataHealthTracker = new DataHealthTracker();
