# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=59ms, p95=149.67ms, p99=166.31ms, Throughput=193.4 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=3.49ms, p95=11.84ms, p99=388.55ms, Throughput=51.2 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 134ms
- **Ingestion Throughput (1,000 Ticks):** 47.99ms (20838 ticks/s, Heap delta: 1.34 MB)
- **Backtest Engine (480 Bars):** 91.98ms
