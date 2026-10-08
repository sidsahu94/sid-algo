# Quantitative Methodology & Invariance Protocol

This document outlines the mathematical, architectural, and statistical principles governing the analysis platform.

---

## 1. Structural Prevention of Look-Ahead Bias & Repainting

Look-ahead bias and repainting are prevented structurally by construction:

1. **MarketClock & Point-in-Time Views (`PITView`)**:
   - The analysis engine never queries `Date.now()`. All calculations receive an explicit `asOf` timestamp.
   - `PITView` isolates candles such that $closeTime \le asOf$. No bar beyond this boundary exists in the view.
   - Higher-timeframe access rule: Evaluating a lower timeframe bar (e.g. 15m) at time $T$ accesses only the last **closed** higher timeframe bar (e.g. 4H) where $closeTime \le T$. Unclosed HTF bars are strictly inaccessible as closed.

2. **Dual-Timestamp Architecture**:
   - Every detected structural event carries two distinct timestamps:
     - `eventTime`: The bar index/time where the physical price event occurred.
     - `knownAt`: The earliest bar index/time where the pattern or feature could have been identified without future knowledge.
     - `confirmedLater`: Boolean flag indicating $knownAt > eventTime$.
   - Live and replay user interfaces reveal features strictly at $knownAt$, even though charting overlays may visually anchor them to $eventTime$.

3. **Invariance Suite Gates (Mandatory CI Tests)**:
   - **Truncation Invariance**: For any random index $k$, $\text{analyze}(candles[0..k])$ evaluated at $k$ must be byte-for-byte identical to the state produced incrementally bar-by-bar at $k$.
   - **Future Perturbation**: Randomly mutating or dropping any candles after $k$ must have exactly 0 effect on any output where $knownAt \le k$.
   - **Replay Equivalence**: Replaying a series incrementally through the live pipeline must produce a signal ledger cryptographically identical to batch backtesting over the same series.
   - **MTF Leak Invariance**: Forming higher-timeframe candles must yield identical outputs to those computed with the last closed higher-timeframe bar.

---

## 2. Ingestion Pipeline & Quality Governance

The ingestion pipeline enforces strict data integrity:
1. **Normalizer**: Enforces canonical symbol names, UTC millisecond epochs, price precision from symbol specs, and explicit price side (`bid`, `ask`, `mid`).
2. **Validator with Quarantine**:
   - Rejects non-numeric, negative, or inverted prices ($high < low$, open/close outside $[low, high]$).
   - Flags suspect return jumps using Median Absolute Deviation (MAD) robust z-score:
     $$z = \frac{|r - \text{median}(r)|}{1.4826 \times \text{MAD}(r)}$$
   - Invalid and unparseable records are written to the `quarantine` table with rejection reason codes; no data is silently dropped.
3. **Sequencer & Late-Tick Policy**: Orders ticks, deduplicates on $(series, timestamp)$, and handles late ticks deterministically.
4. **Candle Builder**: Aggregates ticks into $1m$ canonical bars with states `FORMING`, `CLOSED`, and `REVISED`. Signals trigger strictly on `CLOSED` bars.
5. **Data Health Score ($0-100$)**:
   $$\text{Health} = 0.25 \times \text{Freshness} + 0.25 \times \text{Completeness} + 0.20 \times \text{SpreadSanity} + 0.15 \times \text{OutlierRate} + 0.15 \times \text{ClockDrift}$$
   When health drops below 60, the advisor emits `NO TRADE` with reason `DATA_QUALITY`.

---

## 3. Cryptographic Signal Ledger

To prevent retroactive alteration of signals:
- Every signal state transition (`NO_TRADE` $\to$ `WATCH` $\to$ `POTENTIAL` $\to$ `CONFIRMED` $\to$ `INVALIDATED` / `EXPIRED`) is appended to `signal_events`.
- Each record stores:
  $$\text{Hash}_n = \text{SHA256}(\text{seq}_n \parallel \text{symbol} \parallel \text{timeframe} \parallel \text{transition} \parallel \text{barCloseTime} \parallel \text{configHash} \parallel \text{dataWindowHash} \parallel \text{Hash}_{n-1})$$
- The ledger verification script (`scripts/verify-ledger.js`) walks and audits the entire hash chain.
