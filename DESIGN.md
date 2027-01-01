# SID ALGO — DESIGN SYSTEM & EXPERIENCE SPECIFICATION
**Version:** 1.0 · **Product:** SID ALGO — The Institutional Edge  
**Design category:** Quantitative trading and market-intelligence workstation · **Primary experience:** Precision market analysis

> SID ALGO has a dark technical identity, but it must not become a wall of identical black cards. Its hierarchy comes from chart space, data density, typography, market state and clear workspace composition.

## 1. Product design thesis

A professional analytical workstation for observing markets, interpreting structure, understanding risk and reviewing strategies. The interface must be precise, information-dense, calm and fast.

**Emotional targets:** control, clarity, confidence, focus and analytical depth.

Not a gamified trading app, not a generic crypto exchange clone, and not a dashboard filled with decorative metrics.

## 2. Art direction — “Graphite Observatory”

| Token | Value | Use |
|---|---:|---|
| `obsidian-950` | `#090C12` | Main workspace |
| `graphite-900` | `#0D131D` | Navigation / deep surfaces |
| `graphite-800` | `#141A23` | Secondary work surfaces |
| `graphite-700` | `#202B38` | Hover / raised surface |
| `text-100` | `#E8EDF3` | Primary text |
| `text-400` | `#9AA8B8` | Secondary text |
| `teal-500` | `#00C987` | Primary active / positive emphasis |
| `cyan-400` | `#38BDF8` | Data focus / selected instrument |
| `gold-400` | `#D6B36A` | Important context / macro |
| `bull-500` | `#20C997` | Bullish |
| `bear-500` | `#E56B72` | Bearish |
| `neutral-500` | `#8793A2` | Neutral / unavailable |
| `violet-400` | `#8F8AE8` | Model/AI-derived context only |

Bullish and bearish colours must be semantically consistent. Never use red/green alone; add labels, shapes or symbols. Gold must not be used for every selected element.

### Typography
- Interface: **IBM Plex Sans**.
- Technical/data: **IBM Plex Mono**.
- Use tabular numerals for prices, quantities and timestamps.
- Chart labels must remain legible at dense zoom levels.
- Use a clear distinction between live value, reference value and derived estimate.

## 3. Shape language and framing

Use a workstation grammar:
- Edge-to-edge chart canvases.
- Thin structural separators where they improve scanning.
- Dense but clearly grouped data rows.
- Floating chart toolbars.
- Contextual inspector panels.
- Compact status rails.
- Expandable analysis regions.
- Distinct chart overlays and annotations.

Avoid:
- Identical rounded metric cards.
- Decorative glass panels.
- Excessive borders around every value.
- Unnecessary gradients.
- Large dashboard tiles that waste chart space.
- Fake terminal aesthetics.

## 4. Workspace composition

- **Home / market overview:** instrument strip, market context and a dominant chart/market canvas; secondary intelligence is contextual.
- **Instrument workspace:** chart is the visual anchor; order/analysis tools occupy compact contextual rails.
- **Strategy marketplace:** strategy comparison and evidence-led detail, not decorative product cards.
- **Market scanner:** sortable dense table with clear filters and expandable instrument context.
- **News:** time-ordered market intelligence with source, timestamp and affected instruments.
- **Risk desk:** exposure, drawdown and risk limits prioritised over decorative P&L tiles.
- **Kronos:** time/session-oriented market context with clear event timing.
- **Replay:** timeline and playback controls integrated with chart history.
- **Journal:** searchable trading observations and review workflow.
- **Health:** system/data connection status and diagnostics.
- **Pro workspace:** configurable analytical workspaces without sacrificing consistency.

## 5. Charting and data visualisation

- Preserve existing chart engine and data pipeline unless a documented technical limitation requires change.
- Chart background should be quiet and low contrast.
- Use distinct line styles and widths for EMA 10, EMA 200, S/R and structure annotations.
- EMA 10 is red only if this is the established project convention; EMA 200 remains white as the Magnetic Line convention.
- Clearly distinguish BOS, CHoCH, FVG and OB annotations.
- Use legible crosshair, tooltip and axis states.
- Show instrument, timeframe, source and update time.
- Distinguish live, delayed, replayed and unavailable data.
- Never fabricate candles, volume, indicators or news.

## 6. Motion system — “Precision Instrument”

| Interaction | Duration | Behaviour | Use |
|---|---:|---|---|
| Price digit roll | 120–220ms | changed digits only | Price update |
| Chart timeframe switch | 180–300ms | controlled data transition | Timeframe |
| Crosshair feedback | immediate | low-latency tracking | Chart |
| Panel reveal | 180–260ms | slide/fade | Inspector |
| Alert pulse | 500–800ms once | one restrained pulse | New alert |
| Risk threshold | 220–350ms | bar/marker movement | Risk state |
| Replay scrub | tied to input | deterministic | Historical replay |
| Connection state | 160–240ms | icon + text transition | Feed health |

No perpetual glow, blinking values, dramatic camera motion or animations that delay trading-related information. Animation must not imply certainty or profitability.

## 7. React component architecture

```text
SidAlgoApp
├── WorkstationShell
│   ├── InstrumentStrip
│   ├── WorkspaceNavigation
│   ├── ConnectionStatus
│   └── CommandPalette
├── MarketWorkspace
│   ├── ChartCanvas
│   ├── ChartToolbar
│   ├── IndicatorLayer
│   ├── StructureOverlay
│   └── InstrumentInspector
├── MarketScanner
├── StrategyLibrary
├── NewsIntelligence
├── RiskDesk
├── KronosTimeline
├── ReplayWorkbench
├── TradingJournal
└── SystemHealth
```

Component rules:
- `ChartCanvas` must remain responsive and preserve chart interactions.
- `ConnectionStatus` reflects actual WebSocket/provider state.
- `IndicatorLayer` renders real calculated values.
- `RiskDesk` displays source and freshness of risk data.
- `ReplayWorkbench` must not mix historical replay with live state.
- Keep market data, analytics, risk and visual layers separated.

## 8. Data integrity and safety
- Never show mock data as live.
- Label delayed data.
- Display timestamps and data source.
- Handle disconnect/reconnect without stale values appearing current.
- Do not imply a strategy guarantees returns.
- Clearly distinguish observation, alert, backtest and execution.
- Preserve paper/live mode distinction.
- Prevent accidental execution through clear confirmation.
- Keep credentials server-side.
- Validate inputs and protect APIs.
- Do not weaken risk checks for UI convenience.

## 9. Responsive behaviour
- **360–430px:** focused instrument view; chart-first; compact bottom tools; avoid desktop multi-panel compression.
- **768px:** chart plus one contextual panel.
- **1024px:** adjustable chart and inspector.
- **1440–1920px:** multi-zone workstation with chart priority and optional dockable panels.
- Ensure tables, chart controls and tooltips remain usable with touch.

## 10. Engineering guardrails
Preserve existing Express/WebSocket/Postgres/pgvector architecture, market data integrations, analysis modules, RAG, authentication, risk logic, backtesting and APIs.

Do not:
- replace real feeds with fixtures in production.
- change indicator semantics without approval.
- fabricate backtest performance.
- silently alter risk thresholds.
- mix paper and live execution state.
- break existing WebSocket contracts.
- introduce heavy charting libraries without review.

## 11. Acceptance checklist
- [ ] Chart remains the primary workspace.
- [ ] Market data freshness and source are visible.
- [ ] Analytical overlays are distinguishable.
- [ ] Risk information is clear and truthful.
- [ ] Motion is restrained and low-latency.
- [ ] Mobile is usable without shrinking desktop panels.
- [ ] Live/replay/paper states are unmistakable.
- [ ] Existing backend and analytics pass regression tests.
