# Sid Algo Terminal — Live-Market Trading Research, Paper Desk & Journal Platform

> **Master Build Specification v2.2**  
> A transparent, measurable, explainable, and testable quantitative research and trading analysis platform built from the ground up to structurally eliminate look-ahead bias and repainting. Note: the AI Risk Officer & chat assistants use deterministic rule-based evaluators grounded in live computed metrics, not external generative LLMs.

---

## 1. Epistemic Principles & Honest Framing

- **P1 Data Truth**: Every price, candle, and metric carries provenance: feed source, observed-at timestamp, and data mode (`LIVE`, `SYNTHETIC`, `REPLAY`, `DELAYED`, `CACHED`).
- **P2 Point-In-Time (PIT)**: A calculation or decision at time $T$ can only access information knowable at $T$.
- **P3 Reproducibility**: Identical data + identical configuration version = byte-for-byte identical output signals.
- **P4 Calibration**: Probabilities and confidence scores must correspond to empirical outcomes.
- **P5 Abstention by Default**: `NO TRADE` is the default stance. The platform never forces setups.
- **P6 Falsifiability**: Every concept (Order Blocks, Fair Value Gaps, Liquidity Sweeps, Wyckoff, Killzones) is treated as an empirical hypothesis tested on stored data with sample sizes ($n$) and $p$-values.
- **P7 Real Costs**: Slippage, spread, commission, and swap are incorporated across all analytics and simulations.
- **P8 Uncertainty Displayed**: Sample sizes, confidence intervals, and distributions accompany all metrics.
- **P9 No Guarantees, Ever**: Promotional and pseudo-certain language is strictly prohibited and enforced via automated CI linter.

*Note on Smart Money Concepts (SMC) & ICT: These popular discretionary frameworks lack independent academic peer validation. This platform provides an objective research lab so traders can rigorously test these ideas on empirical data rather than taking them on faith.*

---

## 2. Architecture & Monorepo Structure

```text
trading-platform/
├── packages/
│   ├── engine/                    # Pure, I/O-free analysis library (runs in live, replay, backtest)
│   │   ├── src/
│   │   │   ├── pit/               # MarketClock, PITView
│   │   │   ├── indicators/        # SMA, EMA, RMA, RSI, ATR, MACD, Bollinger, ADX
│   │   │   ├── structure/         # Swings, HH/HL, BOS, CHoCH
│   │   │   └── index.js
│   │   └── test/                  # Invariance suites & mathematical unit tests
│   └── shared/                    # Banned wording linter, schemas, constants, symbol specifications
├── backend/                       # Node.js LTS, Express, ws WebSocket gateway, Ingestion pipeline
│   ├── src/
│   │   ├── providers/             # Binance, Deterministic Synthetic, OANDA
│   │   ├── ingest/                # Normalizer, Validator with Quarantine, Sequencer, CandleBuilder
│   │   ├── database/              # Database adapter with zero-config in-memory fallback
│   │   ├── websocket/             # WebSocket real-time fan-out gateway
│   │   ├── routes/                # Versioned REST API endpoints
│   │   └── server.js              # Server entrypoint
│   └── test/                      # Ingestion pipeline & server smoke tests
├── frontend/                      # React 18 + Vite, canvas charting, live WebSocket store
├── database/                      # Relational schema.sql and seed.sql
├── docs/                          # ADR-001, ASSUMPTIONS.md, DATA_PROVIDERS.md, METHODOLOGY.md
├── scripts/                       # verify.js master verification CI gate
└── .env.example
```

---

## 3. Quickstart & Installation

### Prerequisites
- Node.js LTS (v20+ or v22+)
- npm 8+

### Install Dependencies
```bash
npm install
```

### Run Master Verification Gate (CI Tests + Banned Wording Lint)
```bash
npm run verify
```

### Start Backend API & WebSocket Gateway
```bash
npm run dev:backend
```
Server boots on `http://localhost:5000` with WebSocket at `ws://localhost:5000/ws`.

### Start Frontend UI (Vite Dev Server)
```bash
npm run dev --workspace=@trading-platform/frontend
```
Open `http://localhost:3000` in your browser.

---

## 4. Market Data Feeds

1. **Binance Spot (Verified - Real Live Data)**:
   - Connects to public WebSocket streams (`wss://stream.binance.com:9443`) for `BTCUSDT` and `ETHUSDT`.
   - Free, requires no API credentials.
2. **Deterministic Synthetic Feed (Verified - Demo & Testing)**:
   - Seeded regime-switching jump-diffusion model for spot Gold (`XAUUSD`), `EURUSD`, `GBPUSD`, `USDJPY`.
   - Fully deterministic and watermarked with `SYNTHETIC` badge.
3. **OANDA v20 (Verified - FX & CFD Metals)**:
   - Configure `OANDA_API_KEY` and `OANDA_ACCOUNT_ID` in `.env` to stream live practice quotes.

---

## 5. Verification Gates

Every phase is locked by `node scripts/verify.js` enforcing:
1. **Banned Promotional Wording Lint**: Zero occurrences of false-certainty marketing terms across all files.
2. **Mathematical Correctness**: Indicators (RSI, EMA, Bollinger, ATR) calculated against verified implementations.
3. **Point-In-Time Invariance**:
   - Truncation invariance: Incremental evaluation equals batch evaluation at bar $k$.
   - Future perturbation: Mutating candles after $k$ has zero impact on signals at $k$.
   - Higher-Timeframe Leak prevention: Unclosed HTF bars are strictly inaccessible as closed.
4. **Ingestion Contract**: Validator quarantines malformed prices; Sequencer eliminates duplicate ticks.

---

## 6. Disclaimer

This software is designed exclusively for educational, quantitative research, and discretionary trade journaling purposes. It does not provide financial advice, make trade recommendations, or place live broker orders.
