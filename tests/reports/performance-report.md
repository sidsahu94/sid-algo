# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=146.61ms, p95=327.82ms, p99=338.58ms, Throughput=107.6 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=4.4ms, p95=35.08ms, p99=838.67ms, Throughput=25.2 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 152.66ms
- **Ingestion Throughput (1,000 Ticks):** 181.55ms (5508 ticks/s, Heap delta: 1.43 MB)
- **Backtest Engine (480 Bars):** 130.26ms
