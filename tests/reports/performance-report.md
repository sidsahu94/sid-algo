# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=65.15ms, p95=180.34ms, p99=190.47ms, Throughput=154.7 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=3.35ms, p95=10.71ms, p99=616.43ms, Throughput=34.9 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 148.16ms
- **Ingestion Throughput (1,000 Ticks):** 71.81ms (13925 ticks/s, Heap delta: 1.5 MB)
- **Backtest Engine (480 Bars):** 81.11ms
