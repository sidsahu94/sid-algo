# SID ALGO — THE INSTITUTIONAL EDGE (DESIGN.md)

## 1. Visual Identity & Architectural Philosophy
SID ALGO Quant Workstation is designed around an **Architectural Quantitative Terminal** aesthetic: Swiss typographic precision layered over deep obsidian steel, petrol slate, emerald depth, and brushed champagne gold. Every surface serves an analytical purpose—information hierarchy, live telemetry clarity, and zero ornamental clutter.

- **Architectural Surfaces (No Glass Blurs / No Heavy Drop Shadows)**:
  - Surface depth comes from disciplined 1px structural hairlines (`#263340` / `#344352`), recessed recessed-to-elevated slate steps (`#070A0F` -> `#0D131B` -> `#141D26` -> `#1B2632`), and top specular hairlines (`rgba(241, 244, 246, 0.04)`).
  - Strictly `0px` to `4px` crisp corner radii (`--radius-xs: 2px`, `--radius-sm: 4px`) matching architectural hardware terminals.

## 2. Color Token System (Dark + Archival Parchment Light)

### Dark Workstation ("Obsidian & Champagne Gold")
- **Canvas**: `--bg-canvas: #070A0F` (Obsidian void)
- **Primary Workspace**: `--bg-primary: #0D131B` (Midnight graphite)
- **Secondary Chrome / Rail**: `--bg-secondary: #121A24` (Deep petrol slate)
- **Elevated Surface**: `--bg-card: #17212C` (Steel slate)
- **Hover / Selected Row**: `--bg-hover: #1E2B39`
- **Structural Borders**: `--border-color: #243240`, `--border-strong: #334352`
- **Text Ramp**: `--text-main: #EDF2F6`, `--text-silver: #A9B6C2`, `--text-muted: #8A97A5`
- **Semantic Accents**:
  - Primary Interactive Accent (Electric Teal): `--accent-cyan: #21C6A5`, hover `--accent-cyan-hover: #2AD6B3`, `--on-accent: #070A0F`
  - Metallic Champagne Gold (Premium / 200 EMA / Focus): `--accent-gold: #C9A45C`
  - Analytical Sky Cyan (Selected charts & metrics): `--accent-sky: #38BDF8`
  - Subtle Quantitative Steel-Violet (AI / Kronos): `--accent-violet: #6D7EB8`
  - Market Direction: `--accent-green: #20C997` (Bullish), `--accent-red: #E56B72` (Bearish), `--accent-amber: #E8B45A` (Warning/Sideways)

### Light Workstation ("Archival Ivory & Graphite")
- **Canvas**: `--bg-canvas: #ECEAE3` (Tinted mineral stone; never pure `#fff`)
- **Primary Workspace**: `--bg-primary: #F4F2EC`
- **Secondary Chrome / Rail**: `--bg-secondary: #E4E0D6`
- **Elevated Surface**: `--bg-card: #FAF8F2`
- **Hover Surface**: `--bg-hover: #DAD5CA`
- **Borders**: `--border-color: rgba(16, 20, 26, 0.12)`, `--border-strong: rgba(16, 20, 26, 0.24)`
- **Text**: `--text-main: #10151B`, `--text-muted: #4B5764`
- **Accents**: `--accent-cyan: #0D7A63`, `--accent-gold: #8A651C`, `--accent-green: #0E7858`, `--accent-red: #B83535`, `--accent-violet: #465B8C`

## 3. Typography & Tabular Precision
- **UI Sans**: `'IBM Plex Sans', 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`
- **Numerical / Financial / Code Mono**: `'IBM Plex Mono', ui-monospace, SFMono-Regular, Consolas, monospace` with `font-variant-numeric: tabular-nums` enforced on all prices, percentages, P&L, timestamps, and metrics.
- **Fluid Scale**: Adaptive headings using `clamp(...)`, crisp tight tracking (`-0.02em`) on primary figures, minimum readable 11px labels on mobile.

## 4. Bespoke Composition Rules (Anti-Template)
1. **Home Command Center**: Asymmetrical editorial tape + lead instrument desk (`1.45fr / 1fr` on desktop). Zero generic 3-up feature cards. Every live asset row across Crypto, Metals, Forex, and Equities is 100% clickable and opens `/charts?symbol=<SYMBOL>`.
2. **Charting Workstation (`/charts` & `/workspace`)**: Uninterrupted canvas chart flanked by collapsible watchlist & analytical dock; synchronized `?symbol=` and `?tf=` URL state so reload and browser history preserve exact context.
3. **Domain Differentiation Across Modules**:
   - **Strategies**: Filter rail + split ledger cards with explicit verified sample-size badges (`NO SYNTHETIC TELEMETRY`).
   - **News & Economic Intelligence**: Broadsheet split (Breaking News & Source Filter left, SEC EDGAR / Economic Release Reaction Matrix right).
   - **Shubham 10/200 EMA Observer**: Dedicated regime strip, multi-timeframe observation matrix, live 10/200 chart, and filterable alerts log.
   - **Risk Desk, Scanner, AI & Kronos, Backtesting, Replay, Journal, Macro, Health, Settings, Help**: Tailored operational layouts rather than duplicated generic box stacks.

## 5. Responsive Breakpoint Architecture (`360px` to `2560px`)
- Mobile (`<= 768px`, tested at `360`, `375`, `390`, `414`, `430`): Compact 48px command header, thumb-accessible 5-slot bottom navigation + full module drawer, single-column stacked workspace, horizontally scrollable timeframe pills, 44x44px touch targets, `0px` horizontal page overflow.
- Tablet (`769px` to `1023px`, tested at `768`, `820`): Collapsible rail + adaptive 2-column command grid.
- Laptop / Desktop / Ultrawide (`1024px` to `2560px`, tested at `1024`, `1280`, `1440`, `1600`, `1920`, `2560`): Persistent collapsible architectural rail, multi-pane workstation, constrained editorial max-widths on prose views while full-bleed fluid widths on chart/terminal panes.
