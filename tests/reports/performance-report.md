# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=51.63ms, p95=145.67ms, p99=158.33ms, Throughput=224.7 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=3.51ms, p95=10.14ms, p99=633.65ms, Throughput=34.3 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 141.83ms
- **Ingestion Throughput (1,000 Ticks):** 54.71ms (18278 ticks/s, Heap delta: 8.58 MB)
- **Backtest Engine (480 Bars):** 77.48ms
