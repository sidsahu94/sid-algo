# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=248.48ms, p95=826.44ms, p99=981.72ms, Throughput=45.2 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=7.63ms, p95=22.4ms, p99=650.01ms, Throughput=29.4 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 288.4ms
- **Ingestion Throughput (1,000 Ticks):** 180.06ms (5554 ticks/s, Heap delta: 0.89 MB)
- **Backtest Engine (480 Bars):** 199.79ms
