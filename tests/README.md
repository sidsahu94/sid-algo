# SID ALGO TERMINAL — AUTOMATED QA & TESTING FRAMEWORK

Executable multi-layer test suite built cleanly around `node:test`, Node V8 native code coverage (`--experimental-test-coverage`), live ephemeral HTTP/WebSocket instances, deterministic seeded fixtures, and automated HTML/JSON/Markdown report generation.

## Test Suites

- `npm run test:preflight` — Validates Node >= 20, workspace packages, test environment isolation, and fixture integrity.
- `npm run test:unit` — Financial math, indicators, SMC/structure, signal scoring, position sizing, order specs, risk rules, normalizer/dates.
- `npm run test:paper` — Full paper order lifecycle, netting, partial scale-out, SL/TP triggers, +1R breakeven trailing, reconciliation, idempotency.
- `npm run test:integration` — REST endpoints, ingestion pipeline, WebSocket seq replay, AI grounding, Backtest/Walk-Forward, ExecutionController, DB persistence (marks live PostgreSQL `BLOCKED` cleanly when `TEST_DATABASE_URL` is absent).
- `npm run test:e2e` — Complete end-to-end trading workflows across live Express + WebSocket + built `frontend/dist` PWA + paper execution + refresh recovery.
- `npm run test:security` — Operator token enforcement, WS auth/origin gating, SSRF webhook blocking, input validation, path traversal, live-order isolation, `npm audit --omit=dev`.
- `npm run test:performance` — API latency percentiles (p50/p95/p99), WebSocket fan-out load, ingestion pipeline throughput, and backtest CPU/heap metrics.
- `npm run test:reliability` — Provider failover (`COINBASE_EXCHANGE_LIVE`, `cdn-nfs.faireconomy.media`), stale data penalties, duplicate/out-of-order events, atomic snapshot recovery, graceful server shutdown.
- `npm run test:regression` — Regression tests proving previously fixed bugs stay fixed (`Liquidity` PIT ATR, `Sweeps` dedup, `OrderBlocks` dedup, `PO3` ISO UTC key, `OandaProvider.isConfigured` property check, `GapDetector` weekend logic, `AI` inverted SL rejection).
- `npm run test:all` — Runs preflight + all suites with V8 coverage, generates JUnit XML, `test-summary.json`, `test-summary.html`, and markdown QA reports, and exits non-zero if any required test fails.

## Safety Guarantees

- **Zero live financial orders:** `LIVE` broker routing is strictly locked behind `LIVE_BROKER_UNCONFIGURED` / `LIVE_CONFIRMATION_REQUIRED` and never enabled in tests.
- **Zero production DB mutation:** Tests run against isolated ephemeral snapshot paths inside OS temp directories.
