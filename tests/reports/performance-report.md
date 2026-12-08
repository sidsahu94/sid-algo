# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=48.42ms, p95=141.1ms, p99=158.83ms, Throughput=227.1 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=3.99ms, p95=15.53ms, p99=399.69ms, Throughput=48.5 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 148.32ms
- **Ingestion Throughput (1,000 Ticks):** 71.4ms (14006 ticks/s, Heap delta: 1.5 MB)
- **Backtest Engine (480 Bars):** 69.63ms
