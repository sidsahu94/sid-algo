# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=64.61ms, p95=212.74ms, p99=287.27ms, Throughput=171.5 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=11.68ms, p95=291.69ms, p99=4659.07ms, Throughput=4.4 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 553.3ms
- **Ingestion Throughput (1,000 Ticks):** 192.5ms (5195 ticks/s, Heap delta: 0.95 MB)
- **Backtest Engine (480 Bars):** 518.58ms
