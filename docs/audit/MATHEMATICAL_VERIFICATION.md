# MATHEMATICAL & QUANTITATIVE VERIFICATION REPORT

**Scope:** Independent reference verification of technical indicators, statistical estimators, point-in-time isolation, multi-asset position sizing, and portfolio drawdown/return metrics in `packages/engine/`.

## 1. Verified Mathematical Formulations

| Module | File | Verified Formula & Edge-Case Behavior | Reference Test Result |
| :--- | :--- | :--- | :--- |
| **SMA** | `packages/engine/src/indicators/SMA.js` | Rolling arithmetic mean over exact `period` window. | Verified in `independent_reference_math.test.js` (`< 1e-9` delta). |
| **EMA** | `packages/engine/src/indicators/EMA.js` | Seeded at index `period - 1` using exact `SMA(period)` with multiplier `k = 2 / (period + 1)`. | Verified in `independent_reference_math.test.js` (`< 1e-9` delta). |
| **Wilder RMA / RSI / ATR / ADX** | `RMA.js`, `RSI.js`, `ATR.js`, `ADX.js` | True Wilder smoothing `(prev * (n - 1) + val) / n`, seeded with simple arithmetic average of first `n` elements; RSI bounds `[0, 100]`, zero-loss = `100`. | Verified in `independent_reference_math.test.js` (`< 1e-8` delta) + `indicators.test.js`. |
| **Bollinger Bands** | `Bollinger.js` | Sample standard deviation with Bessel correction (`N - 1` degrees of freedom) around `SMA(20)`. | Verified in `independent_reference_math.test.js` (`< 1e-9` delta). |
| **VWAP** | `VWAP.js` | Typical price `(H + L + C) / 3`, volume-weighted cumulative variance bands; resets cleanly on full ISO date key `YYYY-MM-DD` (eliminating multi-month day collision). | Verified in `independent_reference_math.test.js` (`< 1e-9` delta). |
| **OBV & MFI** | `ExtendedIndicators.js` | Signed volume accumulation on close delta (`OBV`) and typical-price money flow ratio (`MFI`, rounded 2dp). | Verified in `independent_reference_math.test.js`. |
| **Position Sizing & Quote Normalization** | `packages/engine/src/risk/RiskEngine.js`, `packages/shared/src/symbolSpecs.js` | Risk budget `balance * (riskPercent / 100)` converted via `getQuoteToUsdRate()` (`USDJPY` -> `1 / entryPrice`, `XAUUSD` `contractSize=100`, `BTCUSDT` `contractSize=1`, `AAPL` `contractSize=1`). Downward lot-step rounding (`+ 1e-9` float guard), rejects if `lots < minLot` or `stopDistance <= 0`. | Verified in `independent_reference_math.test.js`. |
| **Performance & Drawdown Metrics** | `packages/engine/src/backtest/Metrics.js` | Net profit, Profit Factor (`grossProfit / grossLoss`), absolute & percentage peak-to-trough equity drawdown, expectancy (`R`), Sharpe/Sortino/Calmar. | Verified in `independent_reference_math.test.js`. |

## 2. Point-in-Time (No-Lookahead) & Structural Fixes Audited

- **EQH/EQL Liquidity Pools (`Liquidity.js`):** Replaced final-bar ATR (`atrSeries[atrSeries.length - 1]`) with historical `pitAtr(knownAt)` so appending future high-volatility candles never changes earlier liquidity pool detections.
- **Liquidity Sweeps (`Sweeps.js`):** Added `sweptHighIds` / `sweptLowIds` tracking so each resting pool fires at most one genuine initial liquidity sweep instead of repeated follow-through triggers.
- **Order Blocks (`OrderBlocks.js`):** Added `seenIds` deduplication across BOS sweeps so identical institutional origin candles are never duplicated.
- **Power of Three (`PowerOfThree.js`):** Replaced `getUTCDate()` bucketing with full ISO UTC date (`toISOString().slice(0, 10)`) to avoid cross-month session collisions.
