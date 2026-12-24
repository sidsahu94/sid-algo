# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=24.75ms, p95=94.75ms, p99=104.63ms, Throughput=398.7 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=2.22ms, p95=32ms, p99=704.49ms, Throughput=29.8 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 186.29ms
- **Ingestion Throughput (1,000 Ticks):** 44.45ms (22498 ticks/s, Heap delta: 0.74 MB)
- **Backtest Engine (480 Bars):** 116.05ms
