# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=41.4ms, p95=166.25ms, p99=208.46ms, Throughput=250.2 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=2.92ms, p95=5.98ms, p99=553.02ms, Throughput=39.3 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 165.2ms
- **Ingestion Throughput (1,000 Ticks):** 59.04ms (16939 ticks/s, Heap delta: 0.91 MB)
- **Backtest Engine (480 Bars):** 129.65ms
