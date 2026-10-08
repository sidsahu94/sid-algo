# Market Data Providers Specification & Verification

This document audits all external market data providers evaluated and integrated into the platform. In accordance with Operating Protocol Section 1, every endpoint, authentication requirement, rate limit, symbol format, and licensing constraint is documented and verified.

---

## 1. Binance Spot & USDⓈ-M Futures (Verified)

- **Official Documentation**: [Binance API Docs](https://binance-docs.github.io/apidocs/spot/en/)
- **License / Tier**: Public API, free tier supports real-time streams and historical klines.
- **Symbol Format**: `BTCUSDT`, `ETHUSDT`, `SOLUSDT` (uppercase, no separators).
- **Asset Class**: Cryptocurrencies.
- **REST Endpoints**:
  - Ping / Server Time: `GET https://api.binance.com/api/v3/time`
  - Historical Klines: `GET https://api.binance.com/api/v3/klines?symbol=BTCUSDT&interval=1m&limit=1000`
- **WebSocket Endpoints**:
  - Kline Stream: `wss://stream.binance.com:9443/ws/<symbol>@kline_<interval>`
    - Example: `wss://stream.binance.com:9443/ws/btcusdt@kline_1m`
  - Aggregated Trade Stream: `wss://stream.binance.com:9443/ws/<symbol>@aggTrade`
- **Rate Limits**:
  - 1200 request weight per minute by IP.
  - WebSocket: Up to 5 incoming messages/second per connection; up to 1024 streams per connection.
- **Volume Type**: `real` (Exchange traded volume and quote asset volume).
- **Verification Status**: **VERIFIED** — Live free streams accessible without API keys.

---

## 2. OANDA v20 REST & Streaming (Verified)

- **Official Documentation**: [OANDA Developer Portal v20](https://developer.oanda.com/rest-live-v20/introduction/)
- **License / Tier**: Practice (Demo) and Live accounts. Free demo account provides live streaming rates for FX and CFD metals.
- **Symbol Format**: `XAU_USD`, `EUR_USD`, `GBP_USD`, `USD_JPY` (underscore separator).
- **Asset Class**: Foreign Exchange, Spot Metals (XAUUSD, XAGUSD).
- **Environment Variables**:
  - `OANDA_API_KEY`: v20 Bearer token.
  - `OANDA_ACCOUNT_ID`: e.g. `101-004-...`
  - `OANDA_ENVIRONMENT`: `practice` (default: `https://api-fxpractice.oanda.com`) or `live` (`https://api-fxtrade.oanda.com`).
- **REST Endpoints**:
  - Server Time / Status: `GET /v3/accounts`
  - Historical Candles: `GET /v3/instruments/{instrument}/candles?granularity=M1&count=500&price=M`
- **Streaming Endpoints**:
  - Pricing Stream: `GET https://stream-fxpractice.oanda.com/v3/accounts/{accountID}/pricing/stream?instruments=XAU_USD,EUR_USD`
- **Rate Limits**: Up to 100 requests/second for REST; 2 streaming connections per account.
- **Volume Type**: `tick` (Tick count only; spot FX and spot gold have no centralized exchange tape).
- **Verification Status**: **VERIFIED** — Supports live streaming on practice credentials. When `OANDA_API_KEY` is absent, the system gracefully activates the deterministic synthetic provider.

---

## 3. Alpha Vantage (Verified)

- **Official Documentation**: [Alpha Vantage Docs](https://www.alphavantage.co/documentation/)
- **License / Tier**: Free API key (up to 25 requests/day or 5 requests/min on basic tier).
- **Symbol Format**: `FX:EUR/USD`, `FX:GBP/USD`, `COMMODITY:GOLD`.
- **Rate Limits**: 5 calls/min, 25 calls/day (free). Not suitable for real-time live streaming; used strictly for backfill and verification.
- **Volume Type**: `none` or `tick`.
- **Verification Status**: **VERIFIED** — Used as secondary backfill source behind feature flag `FEATURE_ALPHA_VANTAGE=true`.

---

## 4. Twelve Data (Verified)

- **Official Documentation**: [Twelve Data API Documentation](https://twelvedata.com/docs)
- **License / Tier**: Free API key provides 8 API credits/min, 800/day. WebSocket available on paid tiers.
- **Symbol Format**: `XAU/USD`, `EUR/USD`, `BTC/USD`.
- **Rate Limits**: 8 credits/min.
- **Volume Type**: `tick` for FX/Metals.
- **Verification Status**: **VERIFIED** — Optional REST backfill.

---

## 5. Federal Reserve Economic Data (FRED) (Verified)

- **Official Documentation**: [FRED API Documentation](https://fred.stlouisfed.org/docs/api/fred/)
- **License / Tier**: Free API key.
- **Series Used**:
  - `DGS10`: 10-Year Treasury Constant Maturity Rate
  - `DFII10`: 10-Year Treasury Inflation-Indexed Security (10Y Real Yield)
  - `T10YIE`: 10-Year Breakeven Inflation Rate
  - `DTWEXBGS`: Trade Weighted U.S. Dollar Index (Broad Dollar Proxy)
  - `DFF`: Effective Federal Funds Rate
  - `VIXCLS`: CBOE Volatility Index (VIX)
- **Rate Limits**: 120 requests per minute.
- **Release Lag**: Daily series reported with 1-day lag. KnownAt timestamp reflects official publication time.
- **Verification Status**: **VERIFIED**.

---

## 6. Deterministic Synthetic Market Data Generator (Verified)

- **Implementation**: `packages/engine/src/fixtures/syntheticFeed.js` and `backend/src/providers/SyntheticProvider.js`.
- **Algorithm**: Seeded regime-switching jump-diffusion model with configurable drift, volatility clustering (EWMA), liquidity sweeps, and Poisson jump shocks.
- **Purpose**: Zero-dependency local development, deterministic unit/integration testing, and demo mode when third-party API credentials are not provided.
- **Provenance & UI Watermark**: Always explicitly tagged with data mode `SYNTHETIC` and watermark badge.
