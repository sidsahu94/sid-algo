# TWO-MODE EXECUTION & ENVIRONMENT ISOLATION ARCHITECTURE

## 1. Orthogonal Axes (`ExecutionController.js`)

The platform strictly separates **Operating Mode** (what intelligence vs order actions are permitted) from **Environment** (Paper simulation vs Real-Money Live Broker):

### Axis A — Operating Modes (`ANALYSIS_ONLY` | `MANUAL` | `AUTOMATED`)
- **`ANALYSIS_ONLY`**: Market ingestion, indicator analysis, scanners, AI Risk Officer, and Replay remain active; **all manual order submissions (`403 MODE_ANALYSIS_ONLY`) and automated new entries (`SKIPPED_MODE`) are blocked**.
- **`MANUAL`**: Manual risk-checked operator order tickets in `PaperDesk` (`confirmed: true`) are allowed; autonomous signal entries from `AutoTraderService` are skipped (`SKIPPED_MODE`) while protective `+1R` breakeven monitoring continues on open positions.
- **`AUTOMATED`**: Closed-bar multi-timeframe setups meeting confluence score (`>= 68`), RRR (`>= 1.5`), health (`>= 70`), live-data verification, calendar blackout clearance, and 13-gate `RiskFirewall` approval auto-execute safely in `PAPER`.

### Axis B — Environments (`PAPER` | `LIVE [LOCKED]`)
- **`PAPER` (Default & Isolated)**: Routes exclusively through `PaperBrokerService`. Every order, pending order, open position, partial close, and saved trade carries `environment: 'PAPER'`. Passing `environment: 'LIVE'` to `PaperBrokerService.submitOrder()` throws `403 ENVIRONMENT_ISOLATION_VIOLATION`.
- **`LIVE` (Explicitly Gated)**: Cannot activate automatically or persist across restarts (`restoreFromDb()` resets environment to `PAPER`). Requires BOTH:
  1. `confirmLiveAuthorization === true` explicitly from the operator (`403 LIVE_CONFIRMATION_REQUIRED` otherwise), AND
  2. At least one connected external broker with verified credentials (`OANDA` or `BINANCE`, otherwise `403 LIVE_BROKER_UNCONFIGURED`).
  Automated `LIVE` trading additionally requires `allowAutomated: true` during live authorization.

## 2. Duplicate Order Protection (`idempotencyKey`)

- Both `PaperDesk.jsx` manual tickets (`desk_<ts>_<rand>`) and `AutoTraderService` (`auto_<signal.eventHash>`) supply a deterministic or unique `idempotencyKey`.
- `PaperBrokerService` caches finalized results in `this.idempotencyMap` (bounded to 1,000 keys) and returns `{ ..., idempotentReplay: true }` without re-charging margin or opening duplicate positions on retry/double-click.

## 3. REST & WebSocket Controls

- `GET /api/execution/state` — returns `operatingMode`, `environment`, `liveAuthorized`, and real broker readiness.
- `PUT /api/execution/mode` — switches between `ANALYSIS_ONLY`, `MANUAL`, `AUTOMATED` (audits every change + broadcasts WS `execution.state`).
- `POST /api/execution/environment` — switches to `PAPER`, or enforces strict broker/confirmation verification before permitting `LIVE`.
