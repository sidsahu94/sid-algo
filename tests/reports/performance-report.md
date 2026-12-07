# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=69.7ms, p95=173.41ms, p99=195.18ms, Throughput=186.1 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=3.44ms, p95=9.17ms, p99=779.97ms, Throughput=28.5 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 142.19ms
- **Ingestion Throughput (1,000 Ticks):** 52.1ms (19195 ticks/s, Heap delta: 1.48 MB)
- **Backtest Engine (480 Bars):** 74.6ms
