# PERFORMANCE & LOAD BENCHMARK REPORT

- **API Health Concurrency (`/api/healthz`, 100 req):** p50=67.58ms, p95=191.73ms, p99=196.34ms, Throughput=178.1 req/s, Errors=0%
- **Analysis Endpoint (`/api/analysis/BTCUSDT`, 25 req):** p50=3.49ms, p95=15.15ms, p99=485.15ms, Throughput=43.2 req/s
- **WebSocket 10-Client Fan-Out:** Delivered 510 frames in 138.54ms
- **Ingestion Throughput (1,000 Ticks):** 35.53ms (28143 ticks/s, Heap delta: 1.47 MB)
- **Backtest Engine (480 Bars):** 61.34ms
