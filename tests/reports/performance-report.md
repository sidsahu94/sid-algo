# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=76.22ms, p95=182.16ms, p99=191.23ms, Throughput=166.3 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=4.27ms, p95=14.92ms, p99=515.21ms, Throughput=38.3 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 175.06ms
- **Ingestion Throughput (1,000 Ticks):** 64.1ms (15600 ticks/s, Heap delta: 1.42 MB)
- **Backtest Engine (480 Bars):** 88.58ms
