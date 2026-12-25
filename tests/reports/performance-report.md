# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=67.84ms, p95=176.88ms, p99=197.67ms, Throughput=174.3 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=2.85ms, p95=21.2ms, p99=580.04ms, Throughput=35.8 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 149.8ms
- **Ingestion Throughput (1,000 Ticks):** 100.96ms (9905 ticks/s, Heap delta: 0.86 MB)
- **Backtest Engine (480 Bars):** 94.68ms
