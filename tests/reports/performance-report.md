# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=31.88ms, p95=101.32ms, p99=115.32ms, Throughput=355.7 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=1.79ms, p95=3.45ms, p99=317.55ms, Throughput=68.9 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 111.95ms
- **Ingestion Throughput (1,000 Ticks):** 32.32ms (30945 ticks/s, Heap delta: 0.9 MB)
- **Backtest Engine (480 Bars):** 57.35ms
