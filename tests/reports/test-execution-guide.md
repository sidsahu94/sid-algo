# QA TEST EXECUTION GUIDE

## Commands
- `npm run test:preflight` — Check Node runtime, fixtures, and isolated env readiness
- `npm run test:unit` — Unit & financial correctness suites
- `npm run test:paper` — Paper broker lifecycle & reconciliation
- `npm run test:integration` — API, DB, Auth, WS, AI, Backtest & ExecutionController
- `npm run test:e2e` — End-to-end REST/WS + built PWA workflows
- `npm run test:security` — Injection, SSRF, headers, auth, audit
- `npm run test:performance` — Concurrency, WS load, ingestion & backtest benchmarks
- `npm run test:reliability` — Failover, staleness, dedup & reconnect recovery
- `npm run test:regression` — Regression suite for fixed P0/P1 defects
- `npm run test:all` — Execute preflight, Vite build, all suites, V8 coverage & report generation
