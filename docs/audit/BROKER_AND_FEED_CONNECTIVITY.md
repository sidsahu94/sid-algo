# BROKER & MARKET DATA CONNECTIVITY AUDIT

## 1. Real-Time Market Data Feeds

| Provider / Source | Asset Classes | Mechanism | Status on Local | Status on Render Oregon (`us-west`) | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Bybit v5 Spot/Perp (`BybitProvider.js`)** | Crypto (`BTCUSDT`, `ETHUSDT`, `SOLUSDT`, `BNBUSDT`, `XRPUSDT`) | WebSocket + Public REST | Active (`LIVE`) | REST L2 blocked (HTTP 403 US geo-restriction) | Repaired: auto-fails over to Coinbase Exchange L2 when Bybit book is empty. |
| **Coinbase Exchange L2 (`BybitProvider.getDerivativesTelemetry`)** | Crypto L2 OrderBook + Volume | Public REST `/products/<base>-USD/book?level=2` | Active Failover | Active (`COINBASE_EXCHANGE_LIVE`) | Provides real live bids, asks, spread, imbalance %, and stats without API keys. |
| **Yahoo Finance (`YahooProvider.js`)** | FX, Gold (`XAUUSD` / `GC=F`), US Equities | REST historical & quote | Active (`LIVE`) | Active (`LIVE`) | Drives FX/Equity/Commodities historical candles and live quotes. |
| **FRED & CFTC COT (`MacroService.js`)** | `DFII10`, Treasury yields, Comex Gold COT | Public CSV/JSON endpoints | Active (`LIVE`) | Active (`FRED_PUBLIC_LIVE`, `CFTC_DISAGGREGATED_LIVE`) | Live macro regime & Fear/Greed (`fng=9`). |
| **ForexFactory Calendar (`CalendarService.js`)** | Economic embargo calendar | JSON REST | Active (`LIVE_CALENDAR`) | Mirror + Cache (`LIVE_CALENDAR` / `CACHED_WEEKLY`) | Repaired: falls back to `cdn-nfs.faireconomy.media` and retains current-week cached events if rate-limited (`429`/`403`). |
| **SEC XBRL (`NewsIntelService.js`)** | US Equity fundamental facts | SEC EDGAR JSON | Active (`LIVE`) | Active (`LIVE`) | Fetches verified SEC company facts and RSS news with deduplication. |

## 2. Live Execution Brokers (External Real-Money Venues)

| Broker | Config Requirements | Current Status | Notes |
| :--- | :--- | :--- | :--- |
| **OANDA v20 (`OandaProvider.js`)** | `OANDA_API_TOKEN`, `OANDA_ACCOUNT_ID` | `BLOCKED / UNCONFIGURED` | Connectivity readiness checked accurately by `isConfigured()`; live FX/metals execution intentionally blocked until operator configures token. |
| **Binance Spot/Futures** | `BINANCE_API_KEY`, `BINANCE_API_SECRET` | `BLOCKED / UNCONFIGURED` | No credentials configured in runtime `.env`; `LIVE` authorization rejected with HTTP `403 LIVE_BROKER_UNCONFIGURED`. |
| **Interactive Brokers / MT5 / Zerodha Kite** | Gateway/Bridge/API credentials | `BLOCKED / UNCONFIGURED` | Shown accurately as unconfigured in `/api/execution/state` (`hasVerifiedLiveBroker: false`). |

## 3. Cloud Persistence (`db.js` + PostgreSQL)

- Added `pg@^8.13.1` to `backend/package.json` and implemented `app_snapshots (id TEXT PRIMARY KEY, payload JSONB NOT NULL, updated_at TIMESTAMPTZ DEFAULT NOW())` auto-creation, boot restore, and asynchronous snapshot upsert whenever `DATABASE_URL` is configured (Render Managed PostgreSQL `sid-algo-db`), backed by local atomic temp+rename JSON snapshots.
