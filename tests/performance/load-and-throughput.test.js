import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { BacktestEngine, calculateEMA, calculateATR } from '@trading-platform/engine';
import { IngestionPipeline } from '../../backend/src/ingest/pipeline.js';
import { startIsolatedTestServer } from '../test-config/test-server-harness.js';
import { FIXTURES_DIR, PERFORMANCE_BASELINE_TARGETS, REPORTS_DIR } from '../test-config/test-constants.js';

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(2));
}

test('Performance: Measure HTTP API, WebSocket fan-out, Ingestion throughput & Backtest CPU/Heap latencies', async () => {
  const srv = await startIsolatedTestServer();
  const perfReport = {
    timestamp: new Date().toISOString(),
    thresholds: PERFORMANCE_BASELINE_TARGETS,
    benchmarks: {}
  };

  try {
    // 1. API /healthz concurrency benchmark (100 concurrent requests across 5 batches)
    const healthLat = [];
    const t0 = performance.now();
    for (let b = 0; b < 5; b++) {
      await Promise.all(Array.from({ length: 20 }, async () => {
        const s = performance.now();
        const r = await fetch(`${srv.baseUrl}/api/healthz`);
        assert.equal(r.status, 200);
        healthLat.push(performance.now() - s);
      }));
    }
    const totalHealthMs = performance.now() - t0;
    healthLat.sort((a, b) => a - b);
    perfReport.benchmarks.apiHealthz = {
      requests: healthLat.length,
      throughputRps: Number(((healthLat.length / totalHealthMs) * 1000).toFixed(1)),
      p50Ms: percentile(healthLat, 50),
      p95Ms: percentile(healthLat, 95),
      p99Ms: percentile(healthLat, 99),
      errorRatePct: 0
    };

    // 2. Analysis API latency benchmark (25 calls)
    const anaLat = [];
    const tA0 = performance.now();
    for (let i = 0; i < 25; i++) {
      const s = performance.now();
      const r = await fetch(`${srv.baseUrl}/api/analysis/BTCUSDT?timeframe=5m`);
      assert.equal(r.status, 200);
      anaLat.push(performance.now() - s);
    }
    const totalAnaMs = performance.now() - tA0;
    anaLat.sort((a, b) => a - b);
    perfReport.benchmarks.apiAnalysis = {
      requests: anaLat.length,
      throughputRps: Number(((anaLat.length / totalAnaMs) * 1000).toFixed(1)),
      p50Ms: percentile(anaLat, 50),
      p95Ms: percentile(anaLat, 95),
      p99Ms: percentile(anaLat, 99),
      errorRatePct: 0
    };
    assert.ok(perfReport.benchmarks.apiAnalysis.p95Ms < PERFORMANCE_BASELINE_TARGETS.apiAnalysisP95Ms * 4);

    // 3. WebSocket 10-client x 50-frame broadcast load test
    const clients = await Promise.all(Array.from({ length: 10 }, () => new Promise((res, rej) => {
      const c = new WebSocket(srv.wsUrl);
      c._count = 0;
      c.on('message', () => { c._count += 1; });
      c.once('open', () => res(c));
      c.once('error', rej);
    })));

    const wsStart = performance.now();
    for (let i = 0; i < 50; i++) {
      srv.wsGateway.broadcast({ type: 'tick', channel: 'ticks', symbol: 'BTCUSDT', data: { price: 64200 + i } });
    }
    await new Promise((r) => setTimeout(r, 80));
    const wsElapsed = Number((performance.now() - wsStart).toFixed(2));
    const totalDelivered = clients.reduce((s, c) => s + c._count, 0);
    for (const c of clients) c.close();
    perfReport.benchmarks.websocketFanout = {
      clients: 10,
      framesBroadcast: 50,
      totalFramesDelivered: totalDelivered,
      elapsedMs: wsElapsed
    };
    assert.ok(totalDelivered >= 450, `Expected >=450 WS deliveries across 10 clients, got ${totalDelivered}`);

    // 4. Ingestion Pipeline 1,000-tick throughput & heap tracking
    const pipe = new IngestionPipeline(() => {});
    const heapBefore = process.memoryUsage().heapUsed;
    const ingStart = performance.now();
    const baseNow = Date.now();
    for (let i = 0; i < 1000; i++) {
      pipe.processRawTick({
        symbol: 'BTCUSDT',
        price: 64200 + (i % 20),
        timestamp: baseNow + i,
        size: 0.1,
        dataMode: 'LIVE'
      }, 'perf-feed');
    }
    const ingElapsed = performance.now() - ingStart;
    const heapDeltaMb = Number(((process.memoryUsage().heapUsed - heapBefore) / (1024 * 1024)).toFixed(2));
    clearInterval(pipe.flushTimer);
    perfReport.benchmarks.ingestion1000Ticks = {
      ticks: 1000,
      elapsedMs: Number(ingElapsed.toFixed(2)),
      ticksPerSec: Number(((1000 / ingElapsed) * 1000).toFixed(0)),
      heapDeltaMb
    };
    assert.ok(ingElapsed < PERFORMANCE_BASELINE_TARGETS.ingest1000TicksMaxMs * 3);

    // 5. BacktestEngine 480-bar benchmark
    const btcBase = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, 'historical-candles', 'BTCUSDT_5m.json'), 'utf8'));
    const bars480 = [];
    for (let k = 0; k < 3; k++) {
      for (const b of btcBase) {
        bars480.push({ ...b, timestamp: b.timestamp + k * 160 * 300000, closeTime: b.closeTime + k * 160 * 300000 });
      }
    }
    const btStart = performance.now();
    const bt = new BacktestEngine({ symbol: 'BTCUSDT', timeframe: '5m', candles: bars480 });
    bt.run((view) => {
      const bars = view.getBars();
      if (bars.length < 25) return null;
      const ema = calculateEMA(bars.map(b => b.close), 20);
      const atr = calculateATR(bars, 14);
      const i = bars.length - 1;
      if (bars[i - 1].close <= ema[i - 1] && bars[i].close > ema[i]) {
        return { signal: 'BUY', stopLoss: bars[i].close - atr[i], takeProfit: bars[i].close + 2 * atr[i], lots: 0.1 };
      }
      return null;
    });
    const btElapsed = Number((performance.now() - btStart).toFixed(2));
    perfReport.benchmarks.backtest480Bars = {
      bars: bars480.length,
      elapsedMs: btElapsed
    };

    const perfDir = path.join(REPORTS_DIR, 'performance');
    fs.mkdirSync(perfDir, { recursive: true });
    fs.writeFileSync(path.join(perfDir, 'metrics.json'), JSON.stringify(perfReport, null, 2));
  } finally {
    await srv.close();
  }
});
