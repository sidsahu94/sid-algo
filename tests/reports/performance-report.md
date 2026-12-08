# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=61.74ms, p95=146.63ms, p99=160.31ms, Throughput=200.4 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=3.44ms, p95=12.01ms, p99=521.33ms, Throughput=39.8 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 149.96ms
- **Ingestion Throughput (1,000 Ticks):** 75.04ms (13327 ticks/s, Heap delta: 1.49 MB)
- **Backtest Engine (480 Bars):** 71.37ms
