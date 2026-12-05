# SECURITY, AUTHENTICATION & DEPENDENCY AUDIT

## 1. Execution & Authentication Controls

- **Operator Auth Gate (`requireOperatorAuth` in `backend/src/routes/api.js`):** Enforces constant token match on `Authorization: Bearer <token>` or `X-API-Key` across mutating endpoints (`/api/paper/*`, `/api/autotrader/*`, `/api/execution/*`, `/api/risk/*`, `/api/strategies/*`, `/api/trades/*`) whenever `API_AUTH_TOKEN` is set in environment configuration.
- **Production Codebase Export Lock:** `GET /api/codebase.md` returns `403 FORBIDDEN_IN_PROD` when `NODE_ENV === 'production'` unless `ENABLE_CODEBASE_EXPORT=true`.
- **Two-Mode Environment Lock (`backend/src/services/ExecutionController.js`):**
  - Default runtime environment is strictly `PAPER`.
  - Transitioning to `LIVE` requires `confirmLiveAuthorization: true` AND at least one verified broker credential set (`OANDA_API_TOKEN`+`OANDA_ACCOUNT_ID` or `BINANCE_API_KEY`+`BINANCE_API_SECRET`).
  - Without real broker credentials, switching to `LIVE` throws HTTP `403 LIVE_BROKER_UNCONFIGURED` and records a `LIVE_AUTHORIZATION_BLOCKED` entry in `db.auditLog`.
  - Automatic restarts NEVER resume `LIVE` mode implicitly (`restoreFromDb()` locks environment back to `PAPER`).
- **Paper Order Security & Idempotency (`backend/src/services/PaperBrokerService.js`):**
  - Requires `confirmed: true`.
  - Rejects `environment !== 'PAPER'` (`403 ENVIRONMENT_ISOLATION_VIOLATION`).
  - Validates `MARKET` order deviation against server-side live mark (`> 2%` client price spoofing clamped to server live tick).
  - Ignores client-forged `exitPrice` on manual closes (`closePosition` closes strictly at server live tick unless internal SL/TP trigger).
  - Enforces `idempotencyKey` replay protection (bounded LRU map of 1,000 keys) so retried requests return the original order instead of double-entering positions.
- **HTTP Hardening (`backend/src/server.js`):**
  - Disables `x-powered-by`, sets `trust proxy: 1`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`.
  - JSON body limit `128kb` and sliding-window rate limiter (`120 req/min` on mutating & expensive research/AI endpoints).
  - Strict symbol regex (`/^[A-Z0-9.=^_-]{1,20}$/`) & timeframe allowlist validation across all routes.

## 2. Production Dependency Audit (`npm audit --omit=dev --json`)

Observed prior to `pg` addition (`express@4.19.2` transitive tree):
- `ws` (high), `body-parser` (high), `qs` (moderate) — total `5` advisories (`0 critical, 3 high, 2 moderate`) tied to Express 4.19 compatibility.
- Deliberately avoided `npm audit fix --force` because it performs a breaking major bump to Express 5. Tracked as `ISS-10` for scheduled Express 5 upgrade validation.
