# Execution Rules Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement deterministic, `trader-risk`-aligned pre-trade execution rules in `packages/engine` (`ExecutionRules.js`), integrate them into `BacktestEngine` and `RiskFirewallService`, and verify with TDD unit tests.

**Architecture:** Extract pure NY-session calendar/early-close logic, entry-vs-exit classification, worst-case fresh-quote risk math, and sequential batch evaluation into `packages/engine/src/risk/ExecutionRules.js` (zero `Date.now()`). Export from `packages/engine/src/index.js` and wire optional enforcement into `BacktestEngine` and `RiskFirewallService`.

**Tech Stack:** Node.js >=22 ESM, `node:test`, `node:assert/strict`, `@trading-platform/shared`.

**Spec:** [2026-12-08-execution-rules-engine-design.md](file:///c:/Users/DELL/Desktop/trading-platform/docs/superpowers/specs/2026-12-08-execution-rules-engine-design.md)

## Global Constraints

- Engine code in `packages/engine` MUST NEVER call `Date.now()`, `fs`, `http`, or `net` (ADR-001).
- All timestamps MUST be passed explicitly via `asOf` (epoch ms UTC).
- Exits (orders reducing an existing position without flipping) MUST NEVER be blocked by daily loss, max trades/day, or entry window gates.
- Existing `npm test` suite (88 tests) MUST remain 100% green.

## Review Focus

- DST transitions (second Sunday in March, first Sunday in November) and NY midnight boundary formatting (`24:xx` vs `00:xx` in `Intl.DateTimeFormat`).
- 1:00 p.m. ET early-close days shifting `no_entries_after` and `flat_by` by 3 hours without turning `HH:MM` negative or breaking string comparison.
- Stale `freshQuote` (>15 min old) ignored for raising risk while emitting a warning rather than silently trusting outdated prices.
- Opposite-side order whose `qty` exceeds the open position (a net flip) classified as `ENTRY`, not `EXIT`.
- Non-USD quote pairs (e.g., `USDJPY`) missing `quoteToUsdRate` blocked cleanly without `NaN` propagation.

---

### Task 1: Implement `ExecutionRules.js` (Calendar, Intent, Single & Batch Rule Evaluation)

**Files:**
- Create: `packages/engine/src/risk/ExecutionRules.js`
- Modify: `packages/engine/src/index.js`
- Test: `packages/engine/test/executionRules.test.js`

**Interfaces:**
- Produces: `getNyseSessionState(asOfMs, config)`, `classifyOrderIntent(order, positions)`, `evaluateExecutionRules(params)`, `evaluateBatchExecutionRules(orders, context)`

- [x] **Step 1: Write the failing test suite** in `packages/engine/test/executionRules.test.js` covering:
  - NYSE 2026 holidays (Christmas, Thanksgiving) and early closes (2026-11-27, 2026-12-24 shifting `15:30` -> `12:30` ET)
  - Entry before `09:45` ET blocked, inside `09:45`–`15:30` ET passed, exit at `15:55` ET passed even after cutoff
  - Conservative worst-case fresh-quote entry raising risk (`BUY` plan 364.18 vs fresh 366.48 -> blocks on `max_loss_per_trade_usd` and `min_reward_risk`)
  - Stale quote (>15m) emits warning without distorting limit/plan risk
  - Sequential batch evaluation (`evaluateBatchExecutionRules`) catches cumulative daily loss breach and duplicate symbol+side within the same batch
  - Net flip order (`qty > openPosition.qty`) classified as `ENTRY`
- [ ] **Step 2: Run test to verify it fails** (`node --test packages/engine/test/executionRules.test.js`)
- [ ] **Step 3: Implement `ExecutionRules.js` and export from `packages/engine/src/index.js`**
- [ ] **Step 4: Run test to verify it passes**

---

### Task 2: Integrate `ExecutionRules` into `BacktestEngine` & `RiskFirewallService`

**Files:**
- Modify: `packages/engine/src/backtest/BacktestEngine.js`
- Modify: `backend/src/services/RiskFirewallService.js`
- Test: `packages/engine/test/executionRules.test.js`

**Interfaces:**
- Consumes: `evaluateExecutionRules`, `getNyseSessionState` from `../risk/ExecutionRules.js`

- [ ] **Step 1: Add failing test for `BacktestEngine` with `executionRules`** (verifying daily loss lock & entry window block new entries in backtest while allowing exits)
- [ ] **Step 2: Run test to verify it fails**
- [ ] **Step 3: Wire `executionRules` option into `BacktestEngine` and use `getNyseSessionState(Date.now(), cfg)` in `RiskFirewallService.checkOrder` for NYSE holiday/early-close parity**
- [ ] **Step 4: Run `npm test` across the full monorepo and verify 100% pass**
