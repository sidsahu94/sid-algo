---
version: "3.0.0"
name: "SID ALGO — Institutional Quantitative Trading Workstation"
---

# DESIGN.md — SID ALGO

## 1. Visual Identity & Art Direction (Canonical Dark Quant Terminal)

SID ALGO is the **only** product in this suite whose primary identity is a **dark institutional quantitative trading workstation**.

- **Reconciled Single Source of Truth** (eliminating the previous 4-hex drift across `index.html`, `terminal.css`, `DESIGN.md`, and `.agents/rules/design-standards.md`):
  - Canvas: `--bg-canvas: #090C12` (obsidian)
  - Primary Workspace: `--bg-primary: #0D131D` (graphite)
  - Chrome / Rail: `--bg-secondary: #141A23` (deep petrol slate)
  - Elevated Pane: `--bg-card: #161F2C`
  - Hover / Active Row: `--bg-hover: #1E2939`
  - Hairlines: `--border-color: #253344`, `--border-strong: #35475E`
  - Text: `--text-main: #EAE5DA` (soft ivory), `--accent-silver: #C5CBD4` (muted silver), `--text-muted: #8E9AA8`
  - Accents: Electric Teal `--accent-cyan: #00C987` (primary action/bullish), Champagne Gold `--accent-gold: #D6B36A` (200 EMA/focus), Restrained Violet `--accent-violet: #6F82BA` (AI/Kronos), Bearish `--accent-red: #FF5D68`
  - Light mode (`data-theme="light"`): Archival Ivory `#ECEAE3` / `#FAF8F2` remains supported.
- **Depth & Surfaces**: Use crisp docking splits and thin rules for dense chart panes; allow subtle frosted glass (`backdrop-filter`) on floating command palettes, tooltips, and overlays where readability benefits.
- **Typography (Canonical Owner)**:
  - UI Sans: `'IBM Plex Sans'`
  - Numerical / Financial / Code: `'IBM Plex Mono'` (`tabular-nums` enforced across all prices, deltas, P&L, timestamps)

## 2. Workstation Composition

- Full-bleed multi-pane charting & market-depth layouts with URL-synchronized `?symbol=` and `?tf=`.
- Dedicated layouts for Strategies, News/Economic Broadsheet, 10/200 EMA Observer, Risk Desk, Scanner, AI & Kronos, Backtesting, Replay, and Journal.
- Restrained motion communicating live market ticks and user interaction — never distracting loops.

## 3. Preserved Engineering Integrity

- Preserve all look-ahead-bias-free engine packages (`packages/engine`), WebSocket feeds, Kronos sidecar, auth, rate-limiting, DB indexing, and test suites.
- Feed connectivity and `PAPER / MANUAL` indicators appear once in the top bar (no duplicate chrome).
