---
version: "1.0.0"
name: "SID ALGO — High-Contrast Institutional Trading Terminal"
adaptedFrom: "VoltAgent/awesome-design-md (Linear, Palantir, Binance, Raycast)"
license: "MIT"
---

# DESIGN.md — SID ALGO Institutional Trading Terminal

## 1. Visual Theme & Atmosphere

SID ALGO is an institutional quantitative trading workstation and execution firewall. Its visual language pairs **near-black carbon surfaces** inspired by Linear (`#010102`–`#191a1b`) and Binance (`#0b0e11`–`#1e2329`), **tabular precision and tactical restraint** from Palantir, and **keyboard-first command ergonomics** from Raycast, anchored to SID ALGO's established **teal (`#20C9A6`)** and **instrument gold (`#D6B46A`)** signal tokens.

**Core Principles:**
- **High-Contrast Carbon Ladder**: Deep `#0B0E12`–`#101316` canvas with crisp `#15191F` and `#1B2028` stepped surfaces separated by quiet 1px hairlines (`rgba(243, 245, 247, 0.08)`), never drop-shadow clutter or radial background washes.
- **Quiet Chrome, Rich Data**: Navigation, sidebars, and panels stay strictly neutral. Color is rationed to carry **market state and risk meaning**: execution cyan (`#20C9A6`) for active selection and primary actions, institutional gold (`#D6B46A`) for warnings/regime metadata, emerald (`#20C997`) for bullish/fill states, and crimson (`#F06464`) for bearish/risk-block states.
- **Tabular Monospace Discipline**: Every price, spread, PnL, R-multiple, timestamp, and order quantity renders in `IBM Plex Mono` with `font-variant-numeric: tabular-nums` so numbers align vertically in live order books and watchlists without jitter.
- **Explicit Restraint**: `NO_TRADE` and `BLOCK` states are first-class citizens—rendered calmly with clear invalidation/rule explanations rather than suppressed or hidden.

---

## 2. Color Palette & Semantic Roles

### Dark Terminal Mode (Default)
| Token | Hex / Value | Role | Usage |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#0B0E12` | Primary viewport canvas | App shell, chart background, full-screen backdrop |
| `--bg-primary` | `#101316` | Main workspace stage | Pane backgrounds, primary reading wells |
| `--bg-secondary` | `#161A20` | Chrome & structural panels | Header bar, sidebar, page header, input fields |
| `--bg-card` | `#1B2028` | Elevated data cards & modals | Stat cards, risk tickets, command palette |
| `--bg-hover` | `#232A34` | Interactive hover surface | Hovered table rows, watchlist items, buttons |
| `--border-hairline` | `rgba(243, 245, 247, 0.08)` | Quiet structural divider | Card borders, grid lines, pane separators |
| `--border-strong` | `rgba(243, 245, 247, 0.16)` | Interactive control border | Inputs, selects, focused card outlines |
| `--text-primary` | `#F3F5F7` | Primary ink (16.5:1 vs canvas) | Headings, active prices, primary labels |
| `--text-secondary` | `#B9C3CC` | Secondary body ink (9.8:1) | Descriptions, table cells, secondary metadata |
| `--text-muted` | `#84909E` | Muted meta ink (5.2:1) | Timestamps, axis ticks, inactive tabs |
| `--accent-primary` | `#20C9A6` | Execution cyan (brand CTA) | Primary CTAs, active nav border, focus ring |
| `--accent-primary-hover` | `#27DFB9` | Hover state for primary CTA | Primary button hover |
| `--on-accent` | `#0B0E12` | Dark ink on cyan CTA | High-contrast text inside `.btn-primary` (>10:1) |
| `--accent-gold` | `#D6B46A` | Instrument gold | Regime badges, keycaps, HTF/warning indicators |
| `--semantic-bull` | `#20C997` | Bullish / Pass / Profit | Long orders, positive delta, `PASS` verdicts |
| `--semantic-bear` | `#F06464` | Bearish / Block / Loss | Short orders, stop lines, `BLOCK` & kill-switch |
| `--semantic-warn` | `#E5A93C` | Stale / Caution | `DELAYED`, `STALE`, `WAITING_FOR_CONFIRMATION` |

### High-Contrast Light Mode (`html[data-theme="light"]`)
| Token | Hex / Value | Role |
| :--- | :--- | :--- |
| `--bg-canvas` | `#F4F6F8` | Primary light canvas |
| `--bg-primary` | `#F8FAFC` | Workspace stage |
| `--bg-secondary` | `#EBF0F5` | Header, sidebar, input fills |
| `--bg-card` | `#FFFFFF` | Cards and modals |
| `--bg-hover` | `#DFE6EE` | Row and button hover |
| `--border-hairline` | `rgba(16, 19, 22, 0.10)` | Quiet borders |
| `--border-strong` | `rgba(16, 19, 22, 0.22)` | Input and control borders |
| `--text-primary` | `#101316` | Primary ink |
| `--text-secondary` | `#334155` | Secondary body copy |
| `--text-muted` | `#52606D` | Muted metadata (>= 4.5:1 contrast) |
| `--accent-primary` | `#0E8A72` | Darkened cyan for >= 4.5:1 text/button contrast |
| `--on-accent` | `#FFFFFF` | White text on light-mode primary CTA |
| `--accent-gold` | `#8F6B20` | Darkened gold for WCAG AA contrast on light surfaces |
| `--semantic-bull` | `#0D805E` | Bullish / Pass |
| `--semantic-bear` | `#C93636` | Bearish / Block |

> **Color Discipline Rule:** Never hardcode `#ffffff`, `#000000`, `#10b981`, or `#ef4444` in JSX components; always reference CSS custom properties so both dark and light themes preserve >= 4.5:1 contrast.

---

## 3. Typography Scale & Hierarchy

### Font Families
- **Interface & Display (`--font-sans`)**: `'IBM Plex Sans', 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`
- **Market Data & Execution (`--font-mono`)**: `'IBM Plex Mono', 'JetBrains Mono', ui-monospace, Consolas, monospace`

### Scale (Weights 400, 500, 600 Only)
| Role | Family | Size | Weight | Line Height | Tracking | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `display-hero` | `--font-sans` | `clamp(32px, 4vw, 48px)` | `600` | `1.10` | `-0.025em` | Landing hero headline only |
| `page-title` | `--font-sans` | `18px` | `600` | `1.25` | `-0.015em` | `PageHeader` `<h1>` |
| `section-heading` | `--font-sans` | `15px` | `600` | `1.33` | `-0.01em` | Card/panel titles (`text-wrap: balance`) |
| `body` | `--font-sans` | `14px` | `400` | `1.50` | `0` | Prose, AI rationale, help guides |
| `body-compact` | `--font-sans` | `12px` | `400` / `500` | `1.45` | `0` | Sidebar items, controls, tables |
| `meta-label` | `--font-sans` | `11px` | `500` | `1.36` | `0.01em` | Sentence case (`Market watch`, not `MARKET WATCH`) |
| `price-hero` | `--font-mono` | `20px` | `600` | `1.20` | `0` | `font-variant-numeric: tabular-nums` |
| `price-cell` | `--font-mono` | `12px`–`13px` | `500` | `1.35` | `0` | Watchlist, order book, PnL, R-multiple |
| `keycap` | `--font-mono` | `11px` | `500` | `1.00` | `0` | Shortcuts (`Ctrl+K`, `Esc`, `Alt+1`) |

**Rules:**
- Avoid weights `700`–`900`; use size, surface contrast, and alignment for hierarchy.
- Use **sentence case** for UI labels, section headers, and table columns (`Orders today`, `Risk firewall`); reserve uppercase strictly for 3–6 character ticker symbols, asset classes, and state machine enums (`BUY`, `SELL`, `CONFIRMED`, `NO_TRADE`, `PASS`, `BLOCK`).
- Never apply negative letter-spacing below `16px`.

---

## 4. Layout, Grid & Spacing Scale

### 4px Spatial Grid
All margins, paddings, gaps, and control heights align to multiples of `4px`:
- `4px` (`space-1`): Tight badge/icon gaps, inline keycaps
- `8px` (`space-2`): Control padding, list row gaps, compact card internals
- `12px` (`space-3`): Standard terminal card padding (`COMPACT` uses `8px`), form row gaps
- `16px` (`space-4`): Panel padding, grid column gaps, modal padding
- `24px` (`space-6`): Page section separation, auth card padding
- `32px`–`48px` (`space-8`–`space-12`): Landing section rhythm

### Terminal Proportions & Breakpoints
- **Desktop (`>= 1280px`, verified at `1440x900`)**:
  - Top Header: `52px` fixed height (`4px` grid), single horizontal strip with brand, command palette trigger (`Ctrl+K`), live feed health, execution environment indicator, and account actions.
  - Left Sidebar: `240px` expanded / `56px` collapsed, `32px` row height with `4px` vertical gap.
  - Trading Workspace 3-Pane Split: Watchlist (`256px`), Fluid Chart Canvas (`1fr`, min `480px`), AI & Signal Panel (`360px`), collapsible bottom Positions/Orders Drawer (`192px`).
- **Tablet (`901px–1180px`)**: Sidebar auto-collapses to `56px`; multi-column grids step down from 4/6 cols to 2/3 cols.
- **Mobile (`<= 900px`, verified at `375x812`)**:
  - Zero horizontal overflow (`scrollWidth <= 375px`).
  - Left sidebar hidden behind header menu drawer; persistent 5-tab mobile bottom nav (`56px` + `env(safe-area-inset-bottom)`).
  - Workspace switches cleanly via segmented pane tabs (`Markets`, `Chart`, `Signal`, `Positions`).
  - Minimum readable font size `11px`; minimum touch target `36px` height (`44px` preferred on primary mobile controls).

---

## 5. Component Specifications & Interactive States

### Nested Corner Radii
- Panels & Modals: `12px` outer radius
- Cards & Popovers: `8px` radius
- Buttons, Inputs, Selects, Tabs: `6px` radius
- Badges, Status Tags, Keycaps: `4px` radius (never blanket `9999px` pills on rectangular controls)

### Required Interactive States
Every button, nav item, table row, and input must explicitly define:
- **Default**: Surface step + `--border-hairline`
- **Hover**: `--bg-hover` + `--border-strong` (`transition: background-color 120ms ease-out, border-color 120ms ease-out, color 120ms ease-out` — never `transition: all`)
- **Focus-Visible**: `2px solid var(--accent-primary)` with `2px` offset (never `outline: none` without replacement)
- **Active / Selected**: Surface step `rgba(32, 201, 166, 0.12)` with `1px` `--accent-primary` hairline or `2px` left accent bar
- **Disabled**: `opacity: 0.45`, `cursor: not-allowed`
- **Loading**: Static skeleton or `"Loading…"` label (using Unicode `…`); respects `@media (prefers-reduced-motion: reduce)` by disabling shimmer/pulse animations.

### Icons & Badges
- **Single Icon System**: Use crisp `16px` stroke icons (`1.5px` stroke width) aligned inside a fixed `20px` icon column so labels start on one vertical axis. Avoid mixed Unicode emojis/dingbats (`◈`, `⚖`, `🔔`, `⚙`) in navigation chrome.
- **Status Dot**: A `6px` solid status dot is reserved exclusively for real-time WebSocket / feed health (`LIVE` vs `STALE` / `OFFLINE`); remove decorative pulsing animations on static badges.

---

## 6. Risk, Execution & Accessibility Rules

1. **Pre-Trade Clarity**: Every order ticket displays exact `qty`, `entry`, `stopLoss`, `takeProfit`, `riskUsd`, `rrr`, and `RiskFirewall` verdict (`PASS` or `BLOCK` with explicit rule code and remediation).
2. **Environment Isolation**: `PAPER` vs `LIVE` environment and `ANALYSIS_ONLY` / `MANUAL` / `SHADOW` / `AUTOMATED` mode remain visible in the persistent header with high-contrast semantic distinction.
3. **Accessibility (`web-design-guidelines`)**:
   - `color-scheme: dark` on `:root` (`color-scheme: light` on `[data-theme="light"]`) so native scrollbars and `<select>` menus match the theme.
   - All icon-only buttons carry `aria-label`; all form fields associate `<label htmlFor>` or `aria-label`.
   - Clickable cards/rows use native `<button>` or `<a>` rather than `<div onClick>`.
   - Modals use `role="dialog"`, `aria-modal="true"`, `overscroll-behavior: contain`, and `Escape` dismissal.
   - Images declare explicit `width` and `height` attributes to prevent CLS.
   - Destructive actions (kill switch, flatten all, sign out, delete strategy) require explicit confirmation.

---

## 7. Do's and Don'ts

### Do
- Keep backgrounds flat `#0B0E12`–`#1B2028` steps with `1px` hairlines.
- Enforce `tabular-nums` and consistent decimal precision per instrument (`getSymbolSpec(symbol).pricePrecision`).
- Group related controls closer (`4px`–`8px`) than sibling sections (`16px`–`24px`).

### Don't
- Do not add radial color washes, glowing neon borders, gradient headings, or `transition: all`.
- Do not render greeting copy (`"Good morning"`), exclamation marks, or trailing periods on UI labels/buttons.
- Do not place equal-width 3-column generic marketing cards where a live product preview or asymmetric hierarchy belongs.
