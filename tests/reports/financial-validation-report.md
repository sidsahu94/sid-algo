# FINANCIAL & MULTI-ASSET VALIDATION REPORT

- **Long / Short PnL & Contract Multipliers:** Independently verified across Gold (`XAUUSD`, 100 oz), Silver (`XAGUSD`, 5,000 oz), EURUSD/GBPUSD (100,000 units), USDJPY (JPY quote-to-USD conversion `1 / rate`), Crypto (BTC/ETH/SOL/XRP), and Equities ($0.005/share commission model).
- **Position Sizing & Downward Lot-Step Rounding:** Verified downward lot quantization (`+ 1e-9` float protection), `MIN_LOT_EXCEEDS_RISK_BUDGET` rejection, and zero/inverted SL errors.
- **Paper Execution Lifecycle:** Verified MARKET fills, resting LIMIT pending triggers, SL/TP updates, 50% partial scale-outs, controlled tick SL closure, balance reconciliation, and `idempotencyKey` duplicate-order prevention.
- **Live Broker Execution Isolation:** Verified external live routing remains blocked (`403 LIVE_BROKER_UNCONFIGURED`, zero real financial orders placed).
