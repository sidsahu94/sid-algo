# ADR-001: Pure, I/O-Free Analysis Engine Package

## Status
Accepted

## Date
2026-10-08

## Context
A major failure mode in algorithmic and discretionary technical analysis platforms is behavioural drift between live streaming, historical replay, and batch backtesting. These discrepancies typically originate from:
1. Implicit dependencies on real-world wall-clock time (`Date.now()`, `new Date()`) inside indicator and signal modules.
2. Nondeterministic execution, including unseeded random number generators or hash-map iteration orders.
3. Higher-timeframe leakage where an unfinished bar (e.g. current 4-hour bar while evaluating a 15-minute bar) is accessed as if already closed.
4. Divergent codebases where live event handlers use one logic while the backtester uses another.

## Options Considered

### Option 1: Monolithic Backend Service
Embed all calculations inside Node.js Express controllers and services directly connected to database query results.
- **Pros**: Fast initial prototyping.
- **Cons**: Severe architectural coupling. Replay cannot run client-side in a WebWorker without duplicating logic in JavaScript/TypeScript; impossible to prove point-in-time correctness with mathematical invariance tests; tight coupling to I/O makes backtesting slow.

### Option 2: Pure Engine Library (`packages/engine`)
Extract all technical indicators, swings, market structure, SMC models, classical patterns, confluence scoring, and signal state machines into an independent, pure package with zero I/O.
- **Rules**:
  1. No `fs`, `http`, `net`, `ws`, or database imports.
  2. No `Date.now()` or implicit system time calls. Explicit `asOf` timestamp passed via `MarketClock`.
  3. No unseeded randomness.
  4. Reads candles exclusively via immutable, frozen `PITView` instances.
  5. Runs identically in Node.js backend processes, client-side browser WebWorkers (for chart replay), automated backtesters, and CI unit tests.

## Decision
Adopt **Option 2**. All quantitative, technical, and structural analysis logic resides strictly in `packages/engine`.

## Consequences
- **Positive**: Live, replay, backtesting, and unit tests execute the exact same codebase, ensuring 100% computational parity.
- **Positive**: Enables automated CI invariance tests (truncation invariance, future perturbation, replay equivalence) to structurally prove absence of look-ahead bias and repainting.
- **Positive**: High throughput: backtester runs in-memory without database or event-loop overhead.
- **Negative / Constraints**: Ingestion, normalisation, and database storage must remain in `backend/src/ingest`, and data must be pre-transformed before being fed into `packages/engine`.
