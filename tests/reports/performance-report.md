# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=56.24ms, p95=138.36ms, p99=151.98ms, Throughput=208.7 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=3.74ms, p95=13.7ms, p99=616.65ms, Throughput=34.7 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 139.83ms
- **Ingestion Throughput (1,000 Ticks):** 80.14ms (12478 ticks/s, Heap delta: 1.37 MB)
- **Backtest Engine (480 Bars):** 80.78ms
