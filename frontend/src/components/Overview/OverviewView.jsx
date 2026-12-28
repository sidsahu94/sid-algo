import React, { useState, useMemo, useEffect } from 'react';
import { getSymbolSpec } from '@trading-platform/shared';
import { AssetEmblem, Icon, SidCgiGraphic } from '../Shell/Icons.jsx';

const DEFAULT_HOME_SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'XAUUSD', 'EURUSD'];
const sparkMemoryCache = new Map();
const HOME_CATEGORIES = [
  { id: 'PINNED', label: 'Core Watchlist' },
  { id: 'CRYPTO', label: 'Crypto' },
  { id: 'COMMODITIES', label: 'Metals & Energy' },
  { id: 'FOREX', label: 'Forex' },
  { id: 'EQUITIES', label: 'Equities & Indices' }
];

function normalizeFeedSym(displaySym) {
  if (displaySym === 'BTCUSD') return 'BTCUSDT';
  if (displaySym === 'ETHUSD') return 'ETHUSDT';
  if (displaySym === 'SOLUSD') return 'SOLUSDT';
  return displaySym;
}

function PriceSparkline({ candles = [], precision = 2, accent = 'var(--accent-cyan)', wsStatus = 'connected' }) {
  const points = useMemo(() => {
    const slice = Array.isArray(candles) ? candles.slice(-56) : [];
    const closes = slice.map((c) => Number(c?.close ?? c?.c)).filter((n) => Number.isFinite(n));
    if (closes.length < 2) return null;
    const min = Math.min(...closes);
    const max = Math.max(...closes);
    const span = max - min || 1;
    const w = 560;
    const h = 112;
    const coords = closes.map((val, idx) => {
      const x = (idx / (closes.length - 1)) * w;
      const y = h - 10 - ((val - min) / span) * (h - 20);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    return {
      polyline: coords.join(' '),
      area: `0,${h} ${coords.join(' ')} ${w},${h}`,
      min,
      max,
      last: closes[closes.length - 1],
      first: closes[0]
    };
  }, [candles]);

  if (!points) {
    if (wsStatus === 'connecting') {
      return <div className="skeleton" style={{ height: '132px', width: '100%' }} />;
    }
    return (
      <div style={{ height: '112px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 14px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '3px', fontSize: '12px', color: 'var(--text-muted)' }}>
        <span>Awaiting intraday bar stream for telemetry curve</span>
        <span className="mono" style={{ fontFamily: 'var(--font-mono)' }}>--</span>
      </div>
    );
  }

  const deltaUp = points.last >= points.first;
  const strokeColor = deltaUp ? 'var(--accent-green)' : 'var(--accent-red)';

  return (
    <div style={{ padding: '10px 12px', background: 'var(--bg-canvas)', border: '1px solid var(--border-color)', borderRadius: '3px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'var(--text-muted)', marginBottom: '6px', fontFamily: 'var(--font-mono)' }}>
        <span>Session Range: {points.min.toFixed(precision)} to {points.max.toFixed(precision)}</span>
        <span style={{ color: strokeColor, fontWeight: 600 }}>Last {points.last.toFixed(precision)}</span>
      </div>
      <svg viewBox="0 0 560 112" width="100%" height="112" preserveAspectRatio="none" aria-label="Intraday price curve" role="img">
        <line x1="0" y1="32" x2="560" y2="32" stroke="rgba(169,182,194,0.08)" strokeDasharray="3 4" strokeWidth="1" />
        <line x1="0" y1="76" x2="560" y2="76" stroke="rgba(169,182,194,0.08)" strokeDasharray="3 4" strokeWidth="1" />
        <polygon points={points.area} fill={deltaUp ? 'rgba(32,201,151,0.11)' : 'rgba(229,107,114,0.11)'} />
        <polyline fill="none" stroke={strokeColor || accent} strokeWidth="2" points={points.polyline} />
      </svg>
    </div>
  );
}

function MiniCardSparkline({ closes = [], up = true }) {
  if (!Array.isArray(closes) || closes.length < 2) {
    return <div style={{ height: '24px', width: '100%', borderBottom: '1px dashed var(--border-color)' }} />;
  }
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const span = max - min || 1;
  const w = 120;
  const h = 24;
  const pts = closes.map((v, idx) => {
    const x = (idx / (closes.length - 1)) * w;
    const y = h - 3 - ((v - min) / span) * (h - 6);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  const stroke = up ? 'var(--accent-green)' : 'var(--accent-red)';
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" height="24" preserveAspectRatio="none" aria-hidden="true">
      <polyline fill="none" stroke={stroke} strokeWidth="1.6" points={pts} />
    </svg>
  );
}

export function OverviewView({
  watchlist = [],
  selectedSymbol,
  candles = [],
  analysis,
  paperPortfolio,
  executionState,
  lastEmaSnapshot = null,
  wsStatus = 'connected',
  dataHealth = 0,
  userPrefs = {},
  user = null,
  onUpdatePrefs,
  onSelectInstrument,
  onNavigate
}) {
  const [editingCards, setEditingCards] = useState(false);
  const [assetCategory, setAssetCategory] = useState('PINNED');
  const [recentAlerts, setRecentAlerts] = useState([]);
  const [sparkCloses, setSparkCloses] = useState({});

  const homeSymbols = useMemo(() => {
    if (Array.isArray(userPrefs?.homeInstruments) && userPrefs.homeInstruments.length > 0) {
      return userPrefs.homeInstruments.slice(0, 4).map(normalizeFeedSym);
    }
    return DEFAULT_HOME_SYMBOLS;
  }, [userPrefs?.homeInstruments]);

  const visibleSymbols = useMemo(() => {
    if (assetCategory === 'PINNED') return homeSymbols;
    if (assetCategory === 'CRYPTO') return ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT', 'BNBUSDT'];
    if (assetCategory === 'COMMODITIES') return ['XAUUSD', 'XAGUSD', 'USOIL', 'BRENT'];
    if (assetCategory === 'FOREX') return ['EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD'];
    return ['TSLA', 'NVDA', 'AAPL', 'SPX500', 'NAS100'];
  }, [assetCategory, homeSymbols]);

  useEffect(() => {
    fetch('/api/alerts/notifications', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (Array.isArray(j?.data)) setRecentAlerts(j.data.slice(0, 4));
      })
      .catch(() => {});
  }, []);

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
      for (const sym of feeds) {
        const hit = sparkMemoryCache.get(sym);
        if (hit?.vals) next[sym] = hit.vals;
      }
      for (const [sym, vals] of pairs) {
        if (vals) next[sym] = vals;
      }
      setSparkCloses((prev) => ({ ...prev, ...next }));
    });
    return () => { active = false; };
  }, [visibleSymbols.join(',')]);

  const tapeRows = useMemo(() => {
    return visibleSymbols.map((dispSym) => {
      const feedSym = normalizeFeedSym(dispSym);
      const item = watchlist.find((w) => w.symbol === feedSym || w.symbol === dispSym);
      const spec = getSymbolSpec(feedSym);
      const health = item?.dataHealth ?? 0;
      const mode = item?.dataMode || 'OFFLINE';
      return {
        displaySymbol: dispSym,
        feedSymbol: feedSym,
        name: item?.name || spec?.name || feedSym,
        assetClass: item?.assetClass || spec?.assetClass || 'MARKET',
        price: item?.price ?? null,
        precision: item?.pricePrecision ?? spec?.pricePrecision ?? (feedSym === 'EURUSD' ? 5 : 2),
        changePct: item?.changePct ?? null,
        mode,
        health,
        isLive: mode === 'LIVE' && health >= 60
      };
    });
  }, [visibleSymbols, watchlist]);

  const focusItem = watchlist.find((w) => w.symbol === selectedSymbol) || null;
  const focusSpec = getSymbolSpec(selectedSymbol);
  const focusPrec = analysis?.precision ?? focusItem?.pricePrecision ?? focusSpec?.pricePrecision ?? 2;
  const focusPrice = focusItem?.price ?? analysis?.currentPrice ?? null;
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
    : 'var(--accent-silver)';

  const tsRaw = analysis?.asOf || analysis?.timestamp || focusItem?.timestamp;
  const updatedText = tsRaw ? new Date(tsRaw).toLocaleTimeString() : '--';
  const selectablePool = ['BTCUSDT', 'ETHUSDT', 'XAUUSD', 'EURUSD', 'GBPUSD', 'SOLUSDT', 'XAGUSD', 'SPX500', 'NAS100', 'TSLA', 'NVDA', 'BRENT'];

  const handleToggleHomeCard = (sym) => {
    const clean = normalizeFeedSym(sym);
    const exists = homeSymbols.includes(clean);
    let next;
    if (exists && homeSymbols.length > 3) {
      next = homeSymbols.filter((s) => s !== clean);
    } else if (!exists) {
      next = [...homeSymbols.slice(0, 3), clean];
    } else {
      return;
    }
    onUpdatePrefs?.({ homeInstruments: next });
  };

  return (
    <div className="sid-stage-scroll sid-constrained-view">
      {/* Editorial Top Command Ribbon */}
      <section className="sid-band sid-band-petrol" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', minWidth: 0 }}>
          <SidCgiGraphic variant="matrix" width={120} height={54} />
          <div style={{ minWidth: 0 }}>
            <div className="sid-eyebrow">SID ALGO · THE INSTITUTIONAL EDGE</div>
            <h2 className="sid-editorial-title" style={{ marginTop: '2px' }}>
              {user?.name ? `${user.name} · Command Desk` : 'Market Intelligence Command'}
            </h2>
            <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '3px' }}>
              Active focus <strong className="mono" style={{ color: 'var(--accent-cyan)' }}>{selectedSymbol}</strong> · Last sync <span className="mono">{updatedText}</span> · Health <span className="mono">{analysis?.dataHealth ?? dataHealth}/100</span>
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => onSelectInstrument(selectedSymbol, true)}
            className="btn btn-primary"
          >
            <Icon name="chart" size={14} />
            <span>Open {selectedSymbol} Chart</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/workspace')}
            className="btn"
          >
            <Icon name="layout" size={14} />
            <span>Pro Workspace</span>
          </button>
        </div>
      </section>

      {/* Primary Asymmetrical Workstation Split */}
      <div className="sid-split-deck">
        {/* Left Column: Lead Instrument Price Telemetry, Key Levels & Model Verdict */}
        <div className="sid-split-left" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <AssetEmblem symbol={selectedSymbol} size={36} />
              <div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 500 }}>
                  {focusItem?.name || focusSpec?.name || selectedSymbol} ({focusItem?.assetClass || focusSpec?.assetClass || 'MARKET'})
                </div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', flexWrap: 'wrap' }}>
                  <span className="sid-price-hero">
                    {focusPrice != null ? Number(focusPrice).toFixed(focusPrec) : '--'}
                  </span>
                  {focusPct != null && (
                    <span className="mono" style={{ fontSize: '14px', fontWeight: 600, fontFamily: 'var(--font-mono)', color: focusPct >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                      {focusPct >= 0 ? `+${focusPct}%` : `${focusPct}%`}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <span className={focusItem?.dataMode === 'LIVE' && (focusItem?.dataHealth ?? 0) >= 60 ? 'badge badge-live' : 'badge badge-synthetic'}>
                <span className="pulse-dot" />
                {focusItem?.dataMode || analysis?.dataMode || 'LIVE'}
              </span>
              <button type="button" onClick={() => onNavigate('/paper')} className="btn btn-gold" style={{ minHeight: '28px', padding: '4px 10px', fontSize: '11px' }}>
                Risk Ticket
              </button>
            </div>
          </div>

          <PriceSparkline
            candles={candles}
            precision={focusPrec}
            wsStatus={wsStatus}
          />

          {/* 4 Hairline Analytical Levels Strip */}
          <div className="responsive-4col" style={{ gap: 0, border: '1px solid var(--border-color)', borderRadius: '3px', background: 'var(--bg-secondary)' }}>
            {[
              { label: 'Structure Trend', value: market?.trend || analysis?.structure?.trend || '--', color: 'var(--text-main)' },
              { label: 'RSI (14)', value: market?.rsi ?? analysis?.indicators?.rsi14 ?? '--', color: 'var(--accent-sky)' },
              { label: 'Key Support', value: market?.keySupport ?? '--', color: 'var(--accent-green)' },
              { label: 'Key Resistance', value: market?.keyResistance ?? '--', color: 'var(--accent-red)' }
            ].map((cell, idx) => (
              <div
                key={cell.label}
                style={{
                  padding: '10px 12px',
                  borderRight: idx < 3 ? '1px solid var(--border-color)' : 'none',
                  borderBottom: '1px solid var(--border-color)',
                  fontFamily: 'var(--font-mono)'
                }}
              >
                <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontFamily: 'var(--font-sans)' }}>{cell.label}</div>
                <div style={{ fontSize: '14px', fontWeight: 600, color: cell.color, marginTop: '3px' }}>{cell.value}</div>
              </div>
            ))}
          </div>

          {/* Verified Signal Verdict Strip */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '12px 14px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '3px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', borderBottom: '1px solid var(--border-color)', paddingBottom: '8px' }}>
              <div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Verified Algorithmic Verdict</div>
                <div style={{ fontSize: '16px', fontWeight: 600, color: decisionAccent }}>
                  {decision?.label || (analysis ? (analysis.signal?.state || 'ANALYZING') : 'Evaluating verified market structure')}
                </div>
              </div>
              <span className="mono" style={{ fontSize: '12px', color: 'var(--accent-silver)' }}>
                {decision?.riskLevel || 'MODERATE'} Risk · {execGate?.status ? execGate.status.replaceAll('_', ' ') : 'PAPER SAFE'}
              </span>
            </div>
            <div className="responsive-2col" style={{ gap: '12px', fontSize: '12px' }}>
              <div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '3px' }}>Model Observation</div>
                <div style={{ color: 'var(--text-main)', lineHeight: 1.45 }}>{decision?.reason || market?.summary || 'Evaluating multi-timeframe bars…'}</div>
              </div>
              <div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '3px' }}>Invalidation Boundary</div>
                <div style={{ color: 'var(--text-muted)', lineHeight: 1.45 }}>{decision?.invalidation || 'Invalidation threshold publishes when setup criteria align.'}</div>
              </div>
            </div>
          </div>

          {/* Shubham Gadekar 10/200 EMA Observer Telemetry Band */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', padding: '12px 14px', background: 'var(--bg-emerald)', border: '1px solid var(--border-strong)', borderRadius: '3px' }}>
            <div>
              <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--accent-cyan)' }}>
                10 EMA Rejection + 200 EMA Magnetic Line
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-main)', marginTop: '3px' }}>
                {lastEmaSnapshot?.symbol
                  ? `${lastEmaSnapshot.symbol} (${lastEmaSnapshot.timeframe}) · ${lastEmaSnapshot.marketRegime?.currentRegime || lastEmaSnapshot.interactionState || 'MONITORING'}`
                  : 'Real-time 10/200 EMA observation engine across 1m to 1D'}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span className="mono" style={{ fontSize: '12px', color: 'var(--accent-gold)' }}>
                {lastEmaSnapshot?.ema10?.value != null ? `10E ${Number(lastEmaSnapshot.ema10.value).toFixed(2)}` : 'MTF Ready'}
              </span>
              <button type="button" onClick={() => onNavigate('/ema-observer')} className="btn btn-primary" style={{ minHeight: '30px', padding: '4px 10px', fontSize: '11px' }}>
                Observer
              </button>
            </div>
          </div>
        </div>

        {/* Right Rail: Clickable Live Instrument Tape + Equity + Alerts + Quick Links */}
        <div className="sid-split-right" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-main)' }}>Live Market Tape</div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Tap any instrument to open its live chart</div>
            </div>
            <button type="button" onClick={() => setEditingCards((v) => !v)} className="btn" style={{ minHeight: '28px', padding: '4px 8px', fontSize: '11px' }}>
              {editingCards ? 'Done' : 'Edit Pins'}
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
                style={{ minHeight: '30px', padding: '4px 10px', fontSize: '11px', flexShrink: 0 }}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {editingCards && (
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', padding: '8px', background: 'var(--bg-canvas)', border: '1px solid var(--border-color)', borderRadius: '3px' }}>
              {selectablePool.map((sym) => {
                const active = homeSymbols.includes(sym);
                return (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => handleToggleHomeCard(sym)}
                    className={active ? 'btn btn-primary' : 'btn'}
                    style={{ minHeight: '26px', padding: '3px 8px', fontSize: '11px' }}
                  >
                    {active ? `Pinned: ${sym}` : `+ ${sym}`}
                  </button>
                );
              })}
            </div>
          )}

          {/* Flush Interactive Instrument Rows (Full-row click redirects to /charts?symbol=<SYM>) */}
          <div style={{ border: '1px solid var(--border-color)', borderRadius: '3px', background: 'var(--bg-primary)', overflow: 'hidden' }}>
            {tapeRows.map((row) => {
              const isSelected = selectedSymbol === row.feedSymbol || selectedSymbol === row.displaySymbol;
              const up = (row.changePct ?? 0) >= 0;
              return (
                <button
                  key={row.displaySymbol}
                  type="button"
                  data-testid={`home-instrument-${row.displaySymbol}`}
                  aria-label={`Open ${row.displaySymbol} chart`}
                  aria-pressed={isSelected}
                  onClick={() => onSelectInstrument(row.feedSymbol, true)}
                  className={`sid-tape-row ${isSelected ? 'active' : ''}`}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                    <AssetEmblem symbol={row.displaySymbol} size={22} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-main)' }}>{row.displaySymbol}</div>
                      <div style={{ fontSize: '10px', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {row.name}
                      </div>
                    </div>
                  </div>

                  <div style={{ textAlign: 'right' }}>
                    <div className="mono" style={{ fontSize: '13px', fontWeight: 600, fontFamily: 'var(--font-mono)' }}>
                      {row.price != null ? Number(row.price).toFixed(row.precision) : '--'}
                    </div>
                    <div className="mono" style={{ fontSize: '10px', color: row.isLive ? 'var(--accent-green)' : 'var(--text-muted)' }}>
                      {row.mode}
                    </div>
                  </div>

                  <div className="mono" style={{ textAlign: 'right', fontSize: '12px', fontWeight: 600, fontFamily: 'var(--font-mono)', color: row.changePct == null ? 'var(--text-muted)' : (up ? 'var(--accent-green)' : 'var(--accent-red)') }}>
                    {row.changePct != null ? `${up ? '+' : ''}${row.changePct}%` : '--'}
                  </div>

                  <div className="sid-tape-spark">
                    <MiniCardSparkline closes={sparkCloses[row.feedSymbol]} up={up} />
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', color: 'var(--accent-cyan)', fontSize: '11px', fontWeight: 600 }}>
                    Chart →
                  </div>
                </button>
              );
            })}
          </div>

          {/* Paper Portfolio & Feed Connectivity Bar */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '3px' }}>
            <div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Paper Equity ({executionState?.operatingMode || 'MANUAL'})</div>
              <div className="mono" style={{ fontSize: '18px', fontWeight: 600, fontFamily: 'var(--font-mono)', marginTop: '2px' }}>
                ${(paperPortfolio?.equity ?? 25000).toLocaleString()}
              </div>
            </div>
            <span className={wsStatus === 'connected' ? 'badge badge-live' : 'badge badge-synthetic'}>
              {wsStatus === 'connected' ? 'STREAM ACTIVE' : 'RECONNECTING'}
            </span>
          </div>

          {/* Alerts Ledger Summary */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--accent-gold)' }}>Recent Alerts</span>
              <button type="button" onClick={() => onNavigate('/alerts')} style={{ background: 'none', border: 'none', color: 'var(--accent-cyan)', fontSize: '11px', cursor: 'pointer' }}>
                All Alerts
              </button>
            </div>
            {recentAlerts.length > 0 ? recentAlerts.map((al, idx) => (
              <button
                key={al.id || idx}
                type="button"
                onClick={() => (al.symbol ? onSelectInstrument(al.symbol, true) : onNavigate('/alerts'))}
                style={{ width: '100%', textAlign: 'left', padding: '7px 10px', background: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '3px', fontSize: '12px', color: 'var(--text-main)', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', gap: '8px', touchAction: 'manipulation' }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  <strong>{al.symbol}</strong>: {al.message || al.condition}
                </span>
                <span className="mono" style={{ color: 'var(--accent-cyan)', flexShrink: 0 }}>
                  {al.timestamp ? new Date(al.timestamp).toLocaleTimeString() : 'Inspect'}
                </span>
              </button>
            )) : (
              <div style={{ padding: '8px 10px', background: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '3px', fontSize: '12px', color: 'var(--text-muted)' }}>
                No alert triggers recorded yet for {selectedSymbol}.
              </div>
            )}
          </div>

          {/* Direct Module Index */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '6px' }}>
            {[
              { path: '/scanner', label: 'Market Scanner' },
              { path: '/strategies', label: 'Strategy Marketplace' },
              { path: '/news', label: 'News & Macro' },
              { path: '/ai', label: 'AI & Kronos' },
              { path: '/backtesting', label: 'AI Backtesting' },
              { path: '/journal', label: 'Trade Journal' }
            ].map((nav) => (
              <button
                key={nav.path}
                type="button"
                onClick={() => onNavigate(nav.path)}
                className="btn"
                style={{ justifyContent: 'flex-start', fontSize: '11px' }}
              >
                {nav.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
