# Design Spec: Pure Execution Rules Engine (`packages/engine`)

**Date:** 2026-12-08
**Status:** Approved (Autonomous Execution)
**ADR Reference:** [ADR-001 Pure Engine Architecture](file:///c:/Users/DELL/Desktop/trading-platform/docs/adr/001-pure-engine-architecture.md)
**Domain Baseline:** `.agents/skills/trader-risk/SKILL.md` & `check.py`

## 1. Intent & Why

Currently, `packages/engine/src/risk/RiskEngine.js` only handles single-trade position sizing (`calculatePositionSize()`), while pre-trade rule enforcement lives solely in `backend/src/services/RiskFirewallService.js` using `Date.now()` and lacks `trader-risk`'s NYSE holiday/early-close calendar, exit-exemption semantics, conservative worst-case fresh-quote entry pricing, and sequential batch evaluation. Moving deterministic execution rules into `packages/engine` guarantees 100% parity across live `RiskFirewallService`, `AutoTraderService`, and `BacktestEngine`.

## 2. Goals, Non-Goals & Anti-Goals

- **Goals:**
  - Pure, I/O-free, `asOf`-driven execution rule evaluator (`ExecutionRules.js`) with zero `Date.now()` calls.
  - Full DST-aware New York (`America/New_York`) NYSE session, 2026–2027 holiday, and 1:00 p.m. ET early-close (3-hour window shift) enforcement for US equities/ETFs.
  - Strict Entry vs. Exit classification where protective exits never get blocked by daily loss, trade-count, or entry-window gates.
  - Worst-case fresh-quote entry reference (`max(planEntry, freshPrice)` for `BUY`, `min(planEntry, freshPrice)` for `SELL`) with configurable freshness threshold (default 15 minutes).
  - Sequential batch evaluation (`evaluateBatchExecutionRules`) simulating cumulative risk, cash, positions, and duplicate symbols across multi-order batches.
  - Optional `executionRules` enforcement inside `BacktestEngine.run()` and shared delegation from `RiskFirewallService`.
- **Non-Goals:**
  - Broker order submission, Alpaca JSON formatting, or network quote fetching (remains in `backend/`).
- **Anti-Goals:**
  - Never mutate caller-supplied `account` or `order` objects during evaluation.
  - Never silently loosen a risk limit or block a protective exit on a daily limit.

## 3. Approaches Considered

1. **Extend `RiskEngine.js` monotonically with one large method** — couples sizing math to calendar/batch state. Rejected for poor modularity.
2. **Dedicated `packages/engine/src/risk/ExecutionRules.js` module + `BacktestEngine` hook + `RiskFirewallService` delegation (Recommended)** — isolates calendar, intent classification, single-order evaluation, and batch simulation in small testable functions while preserving full backwards compatibility with `RiskEngine`.

## 4. Architecture & Interfaces

- `getNyseSessionState(asOfMs, windowConfig)` → `{ nyDate, nyHHMM, weekday, isHoliday, holidayName, isEarlyClose, earlyCloseReason, marketOpen, effectiveBefore, effectiveAfter, effectiveFlatBy, inTradingWindow }`
- `classifyOrderIntent(order, positions)` → `'EXIT' | 'ENTRY'`
- `evaluateExecutionRules({ order, account, config, spec, asOf, freshQuote, quoteToUsdRate })` → `{ verdict: 'PASS' | 'BLOCK', passed, intent, reasons, warnings, effectiveEntry, riskUsd, rrr, session }`
- `evaluateBatchExecutionRules(orders, context)` → `{ allPassed, results, finalAccountSummary }`
- `BacktestEngine` accepts optional `executionRules` config and skips/blocks new entries that fail `evaluateExecutionRules()` at the decision bar's `asOf`.
