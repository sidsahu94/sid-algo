# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=44.78ms, p95=162.8ms, p99=180.62ms, Throughput=235.5 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=3.28ms, p95=19.87ms, p99=955.87ms, Throughput=23.4 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 393.05ms
- **Ingestion Throughput (1,000 Ticks):** 395.6ms (2528 ticks/s, Heap delta: 0.83 MB)
- **Backtest Engine (480 Bars):** 717.84ms
