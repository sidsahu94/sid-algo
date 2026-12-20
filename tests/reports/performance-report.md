# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=46.15ms, p95=143ms, p99=172.3ms, Throughput=263.2 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=2.45ms, p95=6.84ms, p99=490.78ms, Throughput=44.6 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 182.46ms
- **Ingestion Throughput (1,000 Ticks):** 35.82ms (27918 ticks/s, Heap delta: 0.93 MB)
- **Backtest Engine (480 Bars):** 60.54ms
