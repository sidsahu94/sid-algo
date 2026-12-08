# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=82.51ms, p95=210.95ms, p99=234.88ms, Throughput=153.8 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=3.39ms, p95=10.85ms, p99=550.61ms, Throughput=37.7 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 180.69ms
- **Ingestion Throughput (1,000 Ticks):** 71.86ms (13915 ticks/s, Heap delta: 1.5 MB)
- **Backtest Engine (480 Bars):** 106.46ms
