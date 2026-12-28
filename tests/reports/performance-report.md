# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=66.45ms, p95=251.42ms, p99=269.09ms, Throughput=173.2 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=2.97ms, p95=10.61ms, p99=559.54ms, Throughput=39.2 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 128.51ms
- **Ingestion Throughput (1,000 Ticks):** 48.64ms (20561 ticks/s, Heap delta: 0.86 MB)
- **Backtest Engine (480 Bars):** 69.24ms
