# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=55.71ms, p95=146.2ms, p99=156.42ms, Throughput=202.2 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=3.02ms, p95=10.89ms, p99=377.26ms, Throughput=53.5 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 129ms
- **Ingestion Throughput (1,000 Ticks):** 53.15ms (18816 ticks/s, Heap delta: 1.53 MB)
- **Backtest Engine (480 Bars):** 77.34ms
