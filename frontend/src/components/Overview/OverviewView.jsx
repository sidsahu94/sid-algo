import React, { useState, useMemo, useEffect, useRef } from 'react';
import { getSymbolSpec } from '@trading-platform/shared';
import { Chart } from '../Chart/Chart.jsx';
import { AssetEmblem, Icon } from '../Shell/Icons.jsx';

const CORE_INSTRUMENTS = ['XAUUSD', 'BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XAGUSD', 'EURUSD', 'GBPUSD'];
const HOME_TIMEFRAMES = ['1m', '5m', '15m', '1H', '4H', '1D'];
const HOME_CATEGORIES = [
  { id: 'ALL_CORE', label: 'Core (7)' },
  { id: 'CRYPTO', label: 'Crypto' },
  { id: 'COMMODITIES', label: 'Metals & Oil' },
  { id: 'FOREX', label: 'Forex' },
  { id: 'EQUITIES', label: 'Equities & Indices' }
];

function normalizeFeedSym(displaySym) {
  if (displaySym === 'BTCUSD') return 'BTCUSDT';
  if (displaySym === 'ETHUSD') return 'ETHUSDT';
  if (displaySym === 'SOLUSD') return 'SOLUSDT';
  return displaySym;
}

const sparkMemoryCache = new Map();

function MiniCardSparkline({ closes = [], up = true }) {
  if (!Array.isArray(closes) || closes.length < 2) {
    return <div style={{ height: '24px', borderBottom: '1px dashed var(--border-color)' }} />;
  }
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const span = max - min || 1;
  const w = 128;
  const h = 24;
  const pts = closes
    .map((v, i) => `${((i / (closes.length - 1)) * w).toFixed(1)},${(h - 2 - ((v - min) / span) * (h - 4)).toFixed(1)}`)
    .join(' ');
  const stroke = up ? 'var(--accent-green)' : 'var(--accent-red)';
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" height="24" preserveAspectRatio="none" aria-hidden="true">
      <polyline fill="none" stroke={stroke} strokeWidth="1.4" points={pts} />
    </svg>
  );
}

export function OverviewView({
  watchlist = [],
  selectedSymbol = 'XAUUSD',
  selectedTimeframe = '5m',
  setSelectedTimeframe,
  candles = [],
  activeTick = null,
  analysis = null,
  overlays = {},
  dataMode = 'LIVE',
  tradeMarkers = [],
  paperPortfolio = null,
  executionState = null,
  lastEmaSnapshot = null,
  wsStatus = 'connected',
  dataHealth = 100,
  authenticated = false,
  userPrefs = {},
  onSelectInstrument,
  onNavigate
}) {
  const [assetCategory, setAssetCategory] = useState('ALL_CORE');
  const [recentAlerts, setRecentAlerts] = useState([]);
  const [headlines, setHeadlines] = useState([]);
  const [sparkCloses, setSparkCloses] = useState({});
  const prevPricesRef = useRef({});
  const [tickPulse, setTickPulse] = useState({});

  const visibleSymbols = useMemo(() => {
    if (assetCategory === 'ALL_CORE') return CORE_INSTRUMENTS;
    if (assetCategory === 'CRYPTO') return ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT', 'BNBUSDT'];
    if (assetCategory === 'COMMODITIES') return ['XAUUSD', 'XAGUSD', 'USOIL', 'BRENT'];
    if (assetCategory === 'FOREX') return ['EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD'];
    return ['TSLA', 'NVDA', 'AAPL', 'SPX500', 'NAS100'];
  }, [assetCategory]);

  // Subtle 160ms directional tick cue (Precision Instrument spec: changed ticks only, zero blink loop)
  useEffect(() => {
    const updates = {};
    for (const item of watchlist) {
      if (item?.price == null) continue;
      const prev = prevPricesRef.current[item.symbol];
      if (prev != null && prev !== item.price) {
        updates[item.symbol] = item.price > prev ? 'up' : 'down';
      }
      prevPricesRef.current[item.symbol] = item.price;
    }
    if (Object.keys(updates).length > 0) {
      setTickPulse((p) => ({ ...p, ...updates }));
      const t = setTimeout(() => {
        setTickPulse((p) => {
          const copy = { ...p };
          for (const k of Object.keys(updates)) delete copy[k];
          return copy;
        });
      }, 200);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [watchlist]);

  useEffect(() => {
    if (authenticated) {
      fetch('/api/alerts/notifications', { credentials: 'include' })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (Array.isArray(j?.data)) setRecentAlerts(j.data.slice(0, 4));
        })
        .catch(() => {});
    }
    fetch('/api/news?symbols=XAUUSD,BTCUSDT,ETHUSDT,SOLUSDT,XAGUSD,EURUSD,GBPUSD')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (Array.isArray(j?.data)) setHeadlines(j.data);
      })
      .catch(() => {});
  }, [authenticated]);

  useEffect(() => {
    let active = true;
    const now = Date.now();
    const feeds = visibleSymbols.map(normalizeFeedSym);
    const missing = feeds.filter((sym) => {
      const hit = sparkMemoryCache.get(sym);
      return !hit || (now - hit.ts > 15000);
    });
    if (missing.length === 0) {
      const cached = {};
      for (const sym of feeds) {
        const hit = sparkMemoryCache.get(sym);
        if (hit?.vals) cached[sym] = hit.vals;
      }
      setSparkCloses((prev) => ({ ...prev, ...cached }));
      return () => { active = false; };
    }
    Promise.all(
      missing.map(async (sym) => {
        try {
          const r = await fetch(`/api/candles/${encodeURIComponent(sym)}?timeframe=5m&limit=24`);
          if (!r.ok) return [sym, null];
          const j = await r.json();
          const vals = Array.isArray(j?.data)
            ? j.data.map((b) => Number(b?.close)).filter((n) => Number.isFinite(n))
            : null;
          if (vals && vals.length >= 2) {
            sparkMemoryCache.set(sym, { ts: Date.now(), vals });
            return [sym, vals];
          }
          return [sym, null];
        } catch {
          return [sym, null];
        }
      })
    ).then((pairs) => {
      if (!active) return;
      const next = {};
      for (const [sym, vals] of pairs) {
        if (vals) next[sym] = vals;
      }
      setSparkCloses((prev) => ({ ...prev, ...next }));
    });
    return () => { active = false; };
  }, [visibleSymbols]);

  const panelRows = useMemo(() => {
    return visibleSymbols.map((dispSym) => {
      const feedSym = normalizeFeedSym(dispSym);
      const item = watchlist.find((w) => w.symbol === feedSym);
      const spec = getSymbolSpec(feedSym);
      const spark = sparkCloses[feedSym];

      let pct = item?.changePct ?? null;
      if (pct == null && Array.isArray(spark) && spark.length >= 2 && spark[0] > 0) {
        pct = Number((((spark[spark.length - 1] - spark[0]) / spark[0]) * 100).toFixed(2));
      }

      let volPct = item?.volatilityPct ?? null;
      if (volPct == null && Array.isArray(spark) && spark.length >= 2) {
        const mn = Math.min(...spark);
        const mx = Math.max(...spark);
        const last = spark[spark.length - 1] || 1;
        volPct = Number((((mx - mn) / last) * 100).toFixed(2));
      }

      const health = item?.dataHealth ?? 0;
      const mode = item?.dataMode || 'SYNC';
      const relevantNews = headlines.find((h) => {
        const t = String(h?.ticker || '').toUpperCase();
        const title = String(h?.title || '').toUpperCase();
        if (feedSym === 'XAUUSD') return t === 'XAUUSD' || /GOLD|XAU|BULLION/.test(title);
        if (feedSym === 'XAGUSD') return t === 'XAGUSD' || /SILVER|XAG/.test(title);
        if (feedSym === 'BTCUSDT') return t === 'BTCUSDT' || /BTC|BITCOIN/.test(title);
        if (feedSym === 'ETHUSDT') return t === 'ETHUSDT' || /ETH|ETHEREUM/.test(title);
        if (feedSym === 'SOLUSDT') return t === 'SOLUSDT' || /SOL|SOLANA/.test(title);
        return t === feedSym;
      }) || null;

      return {
        displaySymbol: dispSym,
        feedSymbol: feedSym,
        name: item?.name || spec?.name || feedSym,
        assetClass: item?.assetClass || spec?.assetClass || 'MARKET',
        price: item?.price ?? null,
        precision: item?.pricePrecision ?? spec?.pricePrecision ?? (feedSym === 'EURUSD' || feedSym === 'GBPUSD' ? 5 : 2),
        changePct: pct,
        volatilityPct: volPct,
        condition: item?.trend || item?.signalState || 'MONITORING',
        mode,
        health,
        isLive: mode === 'LIVE' && health >= 60,
        relevantNews
      };
    });
  }, [visibleSymbols, watchlist, sparkCloses, headlines]);

  const activeFocusSym = selectedSymbol || 'XAUUSD';
  const focusItem = watchlist.find((w) => w.symbol === activeFocusSym) || null;
  const liveFocusItem = activeTick?.symbol === activeFocusSym ? { ...focusItem, ...activeTick } : focusItem;
  const focusSpec = getSymbolSpec(activeFocusSym);
  const focusPrec = analysis?.precision ?? focusItem?.pricePrecision ?? focusSpec?.pricePrecision ?? 2;
  const focusPrice = liveFocusItem?.price ?? analysis?.currentPrice ?? null;
  const focusPct = focusItem?.changePct ?? null;

  const decision = analysis?.decisionSummary?.tradeDecision;
  const market = analysis?.decisionSummary?.marketAnalysis;
  const execGate = analysis?.decisionSummary?.executionDecision;
  const decisionAccent = decision?.status === 'BUY_OPPORTUNITY'
    ? 'var(--accent-green)'
    : decision?.status === 'SELL_OPPORTUNITY' || decision?.status === 'SETUP_INVALIDATED'
    ? 'var(--accent-red)'
    : decision?.status === 'WAITING_FOR_CONFIRMATION'
    ? 'var(--accent-gold)'
    : 'var(--neutral-500)';

  const tsRaw = analysis?.asOf || analysis?.timestamp || liveFocusItem?.timestamp;
  const updatedText = tsRaw ? new Date(tsRaw).toLocaleTimeString() : '--';
  const sourceLabel = liveFocusItem?.feed || analysis?.dataSource || 'Pending stream';
  const activeHealth = focusItem?.dataHealth ?? analysis?.dataHealth ?? dataHealth;

  return (
    <div className="sid-stage-scroll">
      {/* Row 1: Compact Workstation InstrumentStrip + Timeframe & Chart Actions (DESIGN.md Section 4) */}
      <section aria-label="Primary instrument strip" style={{ borderBottom: '1px solid var(--border-color)', background: 'var(--bg-secondary)', padding: '6px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', flexShrink: 0 }}>
        <div className="sid-tab-strip" role="tablist" aria-label="Active workspace instruments">
          {CORE_INSTRUMENTS.map((sym) => {
            const row = watchlist.find((w) => w.symbol === sym);
            const prec = row?.pricePrecision ?? getSymbolSpec(sym)?.pricePrecision ?? 2;
            const isSel = activeFocusSym === sym;
            const chg = row?.changePct;
            const up = (chg ?? 0) >= 0;
            const pulse = tickPulse[sym];
            return (
              <button
                key={sym}
                type="button"
                role="tab"
                aria-selected={isSel}
                onClick={() => onSelectInstrument(sym, false)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '4px 10px',
                  background: isSel ? 'rgba(56, 189, 248, 0.12)' : 'var(--bg-primary)',
                  border: `1px solid ${isSel ? 'var(--accent-sky)' : 'var(--border-color)'}`,
                  borderRadius: 'var(--radius-xs)',
                  color: 'var(--text-main)',
                  cursor: 'pointer',
                  flexShrink: 0,
                  transition: 'border-color 140ms ease-out, background-color 140ms ease-out'
                }}
              >
                <span style={{ fontSize: '11px', fontWeight: 700, color: isSel ? 'var(--accent-sky)' : 'var(--text-main)' }}>{sym}</span>
                <span
                  className="mono"
                  style={{
                    fontSize: '11px',
                    fontFamily: 'var(--font-mono)',
                    color: pulse === 'up' ? 'var(--accent-green)' : pulse === 'down' ? 'var(--accent-red)' : 'var(--text-main)',
                    transition: 'color 160ms ease-out'
                  }}
                >
                  {row?.price != null ? Number(row.price).toFixed(prec) : '--'}
                </span>
                {chg != null && (
                  <span className="mono" style={{ fontSize: '10px', color: up ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                    {up ? `▲+${chg}%` : `▼${chg}%`}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          <div className="sid-tab-strip" role="tablist" aria-label="Home chart timeframe">
            {HOME_TIMEFRAMES.map((tf) => {
              const act = selectedTimeframe === tf;
              return (
                <button
                  key={tf}
                  type="button"
                  role="tab"
                  aria-selected={act}
                  onClick={() => setSelectedTimeframe?.(tf)}
                  style={{
                    padding: '3px 8px',
                    fontSize: '11px',
                    fontFamily: 'var(--font-mono)',
                    borderRadius: '2px',
                    border: `1px solid ${act ? 'var(--accent-cyan)' : 'var(--border-color)'}`,
                    background: act ? 'rgba(0, 201, 135, 0.14)' : 'var(--bg-primary)',
                    color: act ? 'var(--accent-cyan)' : 'var(--text-muted)',
                    cursor: 'pointer'
                  }}
                >
                  {tf}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => onSelectInstrument(activeFocusSym, true)}
            className="btn btn-primary"
            style={{ minHeight: '28px', padding: '4px 10px', fontSize: '11px' }}
          >
            <Icon name="chart" size={13} />
            <span>Open {activeFocusSym} Chart</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/workspace')}
            className="btn"
            style={{ minHeight: '28px', padding: '4px 10px', fontSize: '11px' }}
          >
            <span>Pro Workspace</span>
          </button>
        </div>
      </section>

      {/* Row 2: Dominant Chart Canvas (Left 65%) + Contextual Inspector Rail (Right 35%) */}
      <div className="home-workstation-grid">
        {/* Dominant Chart Workspace */}
        <section className="home-chart-stage" aria-label="Primary market chart canvas">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', padding: '6px 12px', background: 'var(--bg-primary)', borderBottom: '1px solid var(--border-color)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <AssetEmblem symbol={activeFocusSym} size={20} />
              <strong style={{ fontSize: '13px', color: 'var(--accent-sky)' }}>{activeFocusSym}</strong>
              <span className="mono" style={{ fontSize: '14px', fontWeight: 700, fontFamily: 'var(--font-mono)' }}>
                {focusPrice != null ? Number(focusPrice).toFixed(focusPrec) : '--'}
              </span>
              {focusPct != null && (
                <span className="mono" style={{ fontSize: '11px', color: focusPct >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                  {focusPct >= 0 ? `▲ +${focusPct}%` : `▼ ${focusPct}%`}
                </span>
              )}
              <span className={liveFocusItem?.dataMode === 'LIVE' && activeHealth >= 60 ? 'badge badge-live' : 'badge badge-synthetic'}>
                {liveFocusItem?.dataMode || dataMode || 'SYNC'}
              </span>
            </div>
            <div className="mono" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
              Source: <strong style={{ color: 'var(--text-main)' }}>{sourceLabel}</strong> · Updated {updatedText} · Health {activeHealth}/100
            </div>
          </div>

          <div style={{ flex: 1, minHeight: 0, width: '100%' }}>
            <Chart
              symbol={activeFocusSym}
              timeframe={selectedTimeframe}
              candles={candles}
              overlays={overlays}
              analysis={analysis}
              dataMode={dataMode}
              dataHealth={dataHealth}
              chartPrefs={userPrefs}
              activePositions={paperPortfolio?.positions || []}
              pendingOrders={paperPortfolio?.pendingOrders || []}
              tradeMarkers={tradeMarkers}
              compactToolbar={true}
            />
          </div>
        </section>

        {/* Contextual Market Intelligence & Instrument Panels Rail */}
        <aside className="home-inspector-rail" aria-label="Market telemetry and analytical context">
          {/* Verified Market Data vs Model-Derived Context */}
          <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <span className="mono" style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.05em', color: 'var(--accent-green)' }}>
                VERIFIED MARKET TELEMETRY
              </span>
              <span className="mono" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                {sourceLabel} · {updatedText}
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px', fontSize: '11px', fontFamily: 'var(--font-mono)' }}>
              <div style={{ borderLeft: '2px solid var(--border-strong)', paddingLeft: '8px' }}>
                <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block', fontFamily: 'var(--font-sans)' }}>Feed Health / Mode</span>
                <strong>{activeHealth}/100 · {liveFocusItem?.dataMode || dataMode}</strong>
              </div>
              <div style={{ borderLeft: '2px solid var(--border-strong)', paddingLeft: '8px' }}>
                <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block', fontFamily: 'var(--font-sans)' }}>Paper Equity ({executionState?.operatingMode || 'MANUAL'})</span>
                <strong>${(paperPortfolio?.equity ?? 25000).toLocaleString()}</strong>
              </div>
            </div>
          </div>

          {/* Model / AI-Derived Context (Strictly violet-400 #8F8AE8 per DESIGN.md Section 2) */}
          <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span className="badge badge-ai-derived" style={{ fontSize: '10px' }}>
                MODEL-DERIVED CONTEXT · NON-ADVISORY
              </span>
              <span className="mono" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                {decision?.riskLevel || 'MODERATE'} · {execGate?.status ? execGate.status.replaceAll('_', ' ') : 'PAPER SAFE'}
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '6px', padding: '6px 0', borderTop: '1px solid var(--border-color)', borderBottom: '1px solid var(--border-color)', fontFamily: 'var(--font-mono)' }}>
              <div>
                <div style={{ fontSize: '9px', color: 'var(--text-muted)', fontFamily: 'var(--font-sans)' }}>TREND</div>
                <div style={{ fontSize: '11px', fontWeight: 600 }}>{market?.trend || '--'}</div>
              </div>
              <div>
                <div style={{ fontSize: '9px', color: 'var(--text-muted)', fontFamily: 'var(--font-sans)' }}>RSI(14)</div>
                <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--accent-sky)' }}>{market?.rsi ?? '--'}</div>
              </div>
              <div>
                <div style={{ fontSize: '9px', color: 'var(--text-muted)', fontFamily: 'var(--font-sans)' }}>SUPP</div>
                <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--accent-green)' }}>{market?.keySupport ?? '--'}</div>
              </div>
              <div>
                <div style={{ fontSize: '9px', color: 'var(--text-muted)', fontFamily: 'var(--font-sans)' }}>RES</div>
                <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--accent-red)' }}>{market?.keyResistance ?? '--'}</div>
              </div>
            </div>

            <div style={{ fontSize: '12px', fontWeight: 600, color: decisionAccent }}>
              {decision?.label || 'Evaluating market structure'}
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.45 }}>
              {decision?.reason || market?.summary || 'Evaluating multi-timeframe bars…'}
            </div>
          </div>

          {/* 10 EMA + 200 EMA Magnetic Line Observer Strip */}
          <div style={{ padding: '10px 14px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', background: 'var(--bg-secondary)' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-main)' }}>
                <span style={{ color: '#EF4444' }}>10 EMA</span> + <span style={{ color: 'var(--ema200-text)' }}>200 MAGNETIC LINE</span>
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {lastEmaSnapshot?.symbol ? `${lastEmaSnapshot.symbol} (${lastEmaSnapshot.timeframe}) · ${lastEmaSnapshot.marketRegime?.currentRegime || lastEmaSnapshot.proximityStatus}` : `${activeFocusSym} real-time observer`}
              </div>
            </div>
            <button type="button" onClick={() => onNavigate('/ema-observer')} className="btn" style={{ minHeight: '28px', padding: '3px 9px', fontSize: '11px' }}>
              Observer
            </button>
          </div>

          {/* Multi-Asset Instrument Navigation Rows (Direct click-to-Chart) */}
          <div style={{ padding: '10px 14px', borderBottom: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-main)' }}>INSTRUMENT WORKSPACES</span>
              <button type="button" onClick={() => onNavigate('/scanner')} style={{ background: 'none', border: 'none', color: 'var(--accent-sky)', fontSize: '11px', cursor: 'pointer' }}>
                Scanner →
              </button>
            </div>
            <div className="sid-tab-strip" role="tablist" aria-label="Asset categories">
              {HOME_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={assetCategory === cat.id}
                  onClick={() => setAssetCategory(cat.id)}
                  className={assetCategory === cat.id ? 'btn btn-primary' : 'btn'}
                  style={{ minHeight: '26px', padding: '2px 8px', fontSize: '10px', flexShrink: 0 }}
                >
                  {cat.label}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-xs)' }}>
              {panelRows.map((row) => {
                const isSelected = activeFocusSym === row.feedSymbol || activeFocusSym === row.displaySymbol;
                const up = (row.changePct ?? 0) >= 0;
                const pulse = tickPulse[row.feedSymbol];
                return (
                  <button
                    key={row.displaySymbol}
                    type="button"
                    data-testid={`home-instrument-${row.displaySymbol}`}
                    aria-label={`Open ${row.displaySymbol} chart`}
                    aria-pressed={isSelected}
                    onClick={() => onSelectInstrument(row.feedSymbol, true)}
                    style={{
                      textAlign: 'left',
                      padding: '8px 10px',
                      background: isSelected ? 'rgba(56, 189, 248, 0.08)' : 'transparent',
                      border: 'none',
                      borderBottom: '1px solid var(--border-color)',
                      borderLeft: `2px solid ${isSelected ? 'var(--accent-sky)' : 'transparent'}`,
                      color: 'var(--text-main)',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                      touchAction: 'manipulation',
                      transition: 'background-color 140ms ease-out'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
                        <AssetEmblem symbol={row.displaySymbol} size={18} />
                        <span style={{ fontSize: '12px', fontWeight: 700, color: isSelected ? 'var(--accent-sky)' : 'var(--text-main)' }}>{row.displaySymbol}</span>
                        <span style={{ fontSize: '9px', color: row.isLive ? 'var(--accent-green)' : 'var(--neutral-500)', fontFamily: 'var(--font-mono)' }}>{row.mode}</span>
                      </div>
                      <div className="mono" style={{ display: 'flex', alignItems: 'baseline', gap: '6px', fontFamily: 'var(--font-mono)', fontSize: '11px' }}>
                        <strong style={{ color: pulse === 'up' ? 'var(--accent-green)' : pulse === 'down' ? 'var(--accent-red)' : 'var(--text-main)' }}>
                          {row.price != null ? Number(row.price).toFixed(row.precision) : '--'}
                        </strong>
                        <span style={{ fontSize: '10px', color: row.changePct == null ? 'var(--neutral-500)' : (up ? 'var(--accent-green)' : 'var(--accent-red)') }}>
                          {row.changePct != null ? `${up ? '▲ +' : '▼ '}${row.changePct}%` : '--'}
                        </span>
                      </div>
                    </div>
                    <MiniCardSparkline closes={sparkCloses[row.feedSymbol]} up={up} />
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: 'var(--text-muted)', gap: '6px' }}>
                      <span>{row.condition} · Vol {row.volatilityPct != null ? `${row.volatilityPct}%` : '--'}</span>
                      <span style={{ color: 'var(--accent-sky)' }}>Chart →</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Contextual Recent Alerts & News Headlines */}
          <div style={{ padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-main)' }}>RECENT ALERTS &amp; STREAM</span>
              <button type="button" onClick={() => onNavigate('/alerts')} style={{ background: 'none', border: 'none', color: 'var(--accent-sky)', fontSize: '11px', cursor: 'pointer' }}>
                Health &amp; Alerts →
              </button>
            </div>
            {recentAlerts.length > 0 ? recentAlerts.map((al, idx) => (
              <button
                key={al.id || idx}
                type="button"
                className={idx === 0 ? 'alert-pulse-once' : ''}
                onClick={() => (al.symbol ? onSelectInstrument(al.symbol, true) : onNavigate('/alerts'))}
                style={{ width: '100%', textAlign: 'left', padding: '6px 8px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '2px', fontSize: '11px', color: 'var(--text-main)', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', gap: '8px' }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}><strong>{al.symbol}</strong>: {al.message || al.condition}</span>
                <span className="mono" style={{ color: 'var(--accent-sky)', flexShrink: 0 }}>{al.timestamp ? new Date(al.timestamp).toLocaleTimeString() : 'Inspect'}</span>
              </button>
            )) : (
              <div style={{ fontSize: '11px', color: 'var(--neutral-500)' }}>
                {authenticated ? `No recent alert triggers for ${activeFocusSym}.` : 'Guest stream · Sign in for private rule alerts.'}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
