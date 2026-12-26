# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=58.6ms, p95=197.31ms, p99=235.62ms, Throughput=197.2 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=3.06ms, p95=9.76ms, p99=1070.15ms, Throughput=21.5 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 130.01ms
- **Ingestion Throughput (1,000 Ticks):** 39.86ms (25087 ticks/s, Heap delta: 0.92 MB)
- **Backtest Engine (480 Bars):** 64.7ms
