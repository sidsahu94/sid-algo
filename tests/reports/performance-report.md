# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=54.11ms, p95=150.67ms, p99=165.42ms, Throughput=205.2 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=5.9ms, p95=11ms, p99=412.58ms, Throughput=45.6 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 121.28ms
- **Ingestion Throughput (1,000 Ticks):** 47.24ms (21168 ticks/s, Heap delta: 1.51 MB)
- **Backtest Engine (480 Bars):** 71.44ms
