# APPLICATION_AUDIT_MASTER.md — Repository Audit & Phased Institutional Build Tracker

**Workspace:** `C:\Users\DELL\Desktop\trading-platform`  
**Audit Date:** 2026-12-06  
**Baseline Verdict:** Functional paper research & trading monolith (`Node.js/Express/ws` + `React/Vite` + custom `packages/engine`), requiring structured upgrades to achieve the complete multi-broker, Redis/BullMQ, TimescaleDB, Python ML worker, 25-screen Zero-Mock specification.

---

## 1. Existing Architecture Inventory (Observed)

| Layer | Implemented Files / Modules | Observed Reality |
| :--- | :--- | :--- |
| **Root Monorepo** | `package.json` | npm workspaces (`packages/*`, `backend`, `frontend`), Node `>=22.0.0`, test runners (`verify.js`, `tests/scripts/test-all.js`). No Python FastAPI worker or Redis/BullMQ worker process yet. |
| **Backend Server & WS** | `backend/src/server.js`, `backend/src/routes/api.js`, `backend/src/websocket/gateway.js` | Express `4.19.2`, raw `ws` WebSocket gateway (`epoch`, `sinceSeq`, channel/symbol filtering, `HttpOnly` cookie session + `timingSafeEqual` operator auth). Not yet migrated to Socket.IO/BullMQ. |
| **Database Layer** | `database/schema.sql`, `backend/src/database/db.js` | `db.js` persists runtime state to `runtime-snapshot.json` and a single PostgreSQL JSONB table (`app_snapshots`). Existing `schema.sql` covered 16 core tables, but lacked normalized OMS (`accounts`, `brokers`, `instruments`, `order_books`, `orders`, `executions`, `positions`, `risk_profiles`, `risk_events`, `portfolios`, `system_health`) & TimescaleDB hypertables, and backend queries do not yet write row-by-row to normalized SQL tables. |
| **Market Data Feeds** | `BinanceProvider.js`, `BybitProvider.js`, `YahooProvider.js`, `OandaProvider.js`, `SyntheticProvider.js`, `ProviderRegistry.js` | Live Bybit WS/Coinbase L2 failover & Yahoo Finance polling work. **Gaps:** No Zerodha Kite Connect / DhanHQ / Angel One SmartAPI NSE/BSE/F&O connectors or Option Chain OI / India VIX; no Binance Futures forced liquidation stream; no cTrader/MT5 bridge. |
| **Ingest & Data Quality** | `Normalizer.js`, `Validator.js`, `Sequencer.js`, `GapDetector.js`, `CandleBuilder.js`, `DataHealthTracker.js` | Real validation, outlier rejection, gap detection, dedup, and health score (`0-100`). **Gaps:** Default freshness window allowed `75000ms` (poll cadence) / `30000ms` (`max_tick_age_ms`) without strict `> 3000ms` WS stale/disconnected signal-halt flag. |
| **Macro & Calendar** | `MacroService.js`, `CalendarService.js`, `NewsIntelService.js` | Live FRED CSV, CFTC COT, Fear & Greed, SEC EDGAR XBRL, RSS news, and ForexFactory calendar work when online. **Zero-Mock Findings:** `MacroService._initializeOfflineSeedData()` generated fake sinusoidal (`Math.sin`/`Math.cos`) offline `BOOTSTRAP` curves; `AlertService.testRule()` hardcoded `mockContext = { price: 65200.5 }`. |
| **Quant / SMC Engine** | `packages/engine/src/` (`indicators/*`, `structure/*`, `smc/*`, `liquidity/*`, `classical/*`, `volume/*`, `confluence/*`, `signals/*`, `backtest/*`) | Strong PIT-isolated pure engine (`SMA`, `EMA`, `RMA`, `RSI`, `ATR`, `MACD`, `Bollinger`, `ADX`, `VWAP`, `Ichimoku`, `HMA`, `Supertrend`, `OB`, `FVG`, `BOS`, `CHoCH`, `Liquidity Pools/Sweeps`, `PO3`, `BacktestEngine`, `MonteCarlo`, `DriftDetector`). **Remaining Gaps:** Missing `WMA`, `VWMA`, `Aroon`, `TSI`, `Williams %R`, `Awesome Oscillator`, `Donchian`, `Keltner`, `Volume Profile (VAH/VAL/POC)`, `CVD`, `Anchored VWAP`, `Breaker/Mitigation Blocks`, `IFVG`, `BPR`, `SMT Divergence`, Python FastAPI ML probability calibration worker. |
| **Risk, OMS & Execution** | `RiskFirewallService.js`, `PaperBrokerService.js`, `ExecutionController.js`, `AutoTraderService.js`, `VaultService.js` | Pre-trade multi-gate firewall, `ANALYSIS_ONLY` / `MANUAL` / `AUTOMATED` controller, spread/slippage/commission `PaperBroker`, idempotency `409` conflict, manual+auto SL trailing. **Remaining Gaps:** No AES-256-GCM broker credential vault (prior to Phase 1), no 5-second background broker reconciliation loop, no OCO/Bracket native child orders, no live exchange order routing adapters (`LIVE` locked `403`). |
| **Frontend UI** | `frontend/src/` (`App.jsx` + 12 views, custom `Chart.jsx`, `marketStore.js`, `terminal.css`) | 12 functional dark/light responsive screens + installable PWA (`manifest.webmanifest`, `sw.js`). **Remaining Gaps:** Custom CSS + bespoke hook + Canvas chart rather than Redux Toolkit + Tailwind CSS + Lightweight Charts + 25 dedicated screens. |

---

## 2. Exact Zero-Mock & Security Findings Requiring Action

1. **`backend/src/services/MacroService.js` (`lines 36-74`):** Offline initializer generated deterministic sinusoidal fake yields/dollar index (`Math.sin`/`Math.cos` anchored to `1775606400000`). Must return honest `UNSYNCED` / unavailable state when `ZERO_MOCK_MODE` / production cannot reach live FRED/CFTC.
2. **`backend/src/services/AlertService.js` (`lines 350-377`):** `testRule()` fabricated `mockContext` with hardcoded `price: 65200.5`. Must read real live DB tick (`db.getLatestTick`) or explicit caller context and fail cleanly when no live market quote is present.
3. **`backend/src/providers/SyntheticProvider.js` & `ProviderRegistry.js`:** `Mulberry32` random price generator exists as `synthetic-demo`. Must remain strictly disabled (`ENABLE_SYNTHETIC_FALLBACK=false`) in live trading and test/audit builds, never masquerading as `LIVE`.
4. **`backend/src/ingest/DataHealthTracker.js` & `LiveAnalystService.js`:** Enforce `> 3000ms` WS tick staleness detection (`FEED_DISCONNECTED / STALE_DATA`) to halt live WS signal generation and automated entries immediately upon feed stall/disconnect.
5. **`.env.example`:** Update legacy `AUTOTRADER_ENABLED=true` to `false` and remove `ApexAlgoTerminal` branding.
6. **`packages/shared/src/symbolSpecs.js`:** Missing Indian NSE/BSE/F&O index & option specs (`NIFTY50`, `BANKNIFTY`, `SENSEX`, `INDIAVIX`), `USOIL`, exchange session windows, and commission schedule metadata.
7. **`database/schema.sql` & `VaultService.js`:** Upgrade schema to full 28+ table PostgreSQL/TimescaleDB DDL and introduce AES-256-GCM encrypted broker credentials (`brokers` vault).

---

## 3. Staged Execution Roadmap

- **Phase 1 (Foundation & Live Data — Implementing Now):**
  - Expanded PostgreSQL/TimescaleDB relational DDL (`database/schema.sql`) covering all required entities (`accounts`, `brokers`, `instruments`, `order_books`, `indicators`, `strategies`, `strategy_runs`, `signals`, `signal_evidence`, `orders`, `executions`, `positions`, `trades`, `risk_profiles`, `risk_events`, `backtests`, `backtest_trades`, `portfolios`, `economic_events`, `alerts`, `trading_journal`, `audit_logs`, `system_health`).
  - AES-256-GCM Broker Credential Vault (`backend/src/services/VaultService.js`) + `/api/vault/brokers` routes.
  - Complete multi-asset `SymbolSpecs` with NSE F&O (`NIFTY50`, `BANKNIFTY`, `SENSEX`, `INDIAVIX`), `USOIL`, session boundaries, and commission schedules.
  - Zero-mock enforcement in `AlertService`, `MacroService`, `.env.example`, and `> 3000ms` WS freshness/disconnection guards in `DataHealthTracker` & `AutoTraderService`.
- **Phase 2 (Quant, SMC, MTF & Python FastAPI ML Worker):**
  - Complete missing technical indicators (`WMA`, `VWMA`, `Aroon`, `TSI`, `Williams %R`, `AO`, `Donchian`, `Keltner`, `Volume Profile VAH/VAL/POC`, `Anchored VWAP`, `CVD`), SMC extensions (`Breaker`, `Mitigation`, `IFVG`, `BPR`, `SMT Divergence`), NSE Option Chain / Zerodha Kite / DhanHQ connectors, and Python FastAPI Quant/ML sidecar.
- **Phase 3 (Risk Engine Extensions, Bracket/OCO OMS, 5s Reconciler & Live Adapters):**
  - Background 5-second reconciliation loop, OCO/Bracket order state machine, SEBI/NSE algo audit order tags, Strategy/Instrument Kill Switches, Redis/BullMQ job queue integration, and Live Broker execution adapters.
- **Phase 4 (Backtester Extensions & 25-Screen Redux/Tailwind/Lightweight-Charts UI):**
  - Frontend migration/expansion to Redux Toolkit, Tailwind CSS, Lightweight Charts overlays (`OB`, `FVG`, `BOS`, `VWAP`, `Volume Profile`), and full 25-screen modular workspace with end-to-end Socket.IO/WS recovery & Playwright DOM verification.
