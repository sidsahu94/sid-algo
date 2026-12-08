# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=71.62ms, p95=208.53ms, p99=224.96ms, Throughput=165.3 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=3.46ms, p95=8.3ms, p99=482.68ms, Throughput=43.2 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 152.46ms
- **Ingestion Throughput (1,000 Ticks):** 57.03ms (17536 ticks/s, Heap delta: 1.51 MB)
- **Backtest Engine (480 Bars):** 140.08ms
