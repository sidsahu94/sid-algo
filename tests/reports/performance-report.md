# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=69.43ms, p95=211.09ms, p99=223.08ms, Throughput=148.4 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=3.94ms, p95=13.26ms, p99=456.7ms, Throughput=42.3 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 138.05ms
- **Ingestion Throughput (1,000 Ticks):** 74.67ms (13393 ticks/s, Heap delta: 8.24 MB)
- **Backtest Engine (480 Bars):** 102.86ms
