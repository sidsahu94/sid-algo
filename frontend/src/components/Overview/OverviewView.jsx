import React, { useState, useMemo, useEffect, useRef } from 'react';
import { getSymbolSpec } from '@trading-platform/shared';
import { AmbientHorizonCanvas, AssetEmblem, Icon, SidCgiGraphic } from '../Shell/Icons.jsx';

const CORE_INSTRUMENTS = ['XAUUSD', 'BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XAGUSD', 'EURUSD', 'GBPUSD'];
const HOME_CATEGORIES = [
  { id: 'ALL_CORE', label: 'Core Desk (7)' },
  { id: 'CRYPTO', label: 'Crypto' },
  { id: 'COMMODITIES', label: 'Gold, Silver & Oil' },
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

function PriceSparkline({ candles = [], precision = 2, wsStatus = 'connected' }) {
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
    const volPct = closes[closes.length - 1] > 0 ? Number((((max - min) / closes[closes.length - 1]) * 100).toFixed(2)) : null;
    return {
      polyline: coords.join(' '),
      area: `0,${h} ${coords.join(' ')} ${w},${h}`,
      min,
      max,
      last: closes[closes.length - 1],
      first: closes[0],
      volPct
    };
  }, [candles]);

  if (!points) {
    if (wsStatus === 'connecting') {
      return <div className="skeleton" style={{ height: '132px', width: '100%' }} />;
    }
    return (
      <div style={{ height: '112px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 14px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '3px', fontSize: '12px', color: 'var(--text-muted)' }}>
        <span>Awaiting verified intraday bars for curve</span>
        <span className="mono" style={{ fontFamily: 'var(--font-mono)' }}>--</span>
      </div>
    );
  }

  const deltaUp = points.last >= points.first;
  const strokeColor = deltaUp ? 'var(--accent-green)' : 'var(--accent-red)';

  return (
    <div style={{ padding: '10px 12px', background: 'var(--bg-canvas)', border: '1px solid var(--border-color)', borderRadius: '3px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'var(--text-muted)', marginBottom: '6px', fontFamily: 'var(--font-mono)', flexWrap: 'wrap', gap: '8px' }}>
        <span>Range: {points.min.toFixed(precision)} to {points.max.toFixed(precision)}{points.volPct != null ? ` · Vol ${points.volPct}%` : ''}</span>
        <span style={{ color: strokeColor, fontWeight: 600 }}>Last {points.last.toFixed(precision)}</span>
      </div>
      <svg viewBox="0 0 560 112" width="100%" height="112" preserveAspectRatio="none" aria-label="Intraday price curve" role="img">
        <line x1="0" y1="32" x2="560" y2="32" stroke="rgba(197,203,212,0.08)" strokeDasharray="3 4" strokeWidth="1" />
        <line x1="0" y1="76" x2="560" y2="76" stroke="rgba(197,203,212,0.08)" strokeDasharray="3 4" strokeWidth="1" />
        <polygon points={points.area} fill={deltaUp ? 'rgba(0,201,135,0.11)' : 'rgba(255,93,104,0.11)'} />
        <polyline fill="none" stroke={strokeColor} strokeWidth="2" points={points.polyline} />
      </svg>
    </div>
  );
}

function MiniCardSparkline({ closes = [], up = true }) {
  if (!Array.isArray(closes) || closes.length < 2) {
    return <div style={{ height: '28px', width: '100%', borderBottom: '1px dashed var(--border-color)' }} />;
  }
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const span = max - min || 1;
  const w = 140;
  const h = 28;
  const pts = closes.map((v, idx) => {
    const x = (idx / (closes.length - 1)) * w;
    const y = h - 3 - ((v - min) / span) * (h - 6);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  const stroke = up ? 'var(--accent-green)' : 'var(--accent-red)';
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" height="28" preserveAspectRatio="none" aria-hidden="true">
      <polyline fill="none" stroke={stroke} strokeWidth="1.7" points={pts} />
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
  authenticated = false,
  userPrefs = {},
  user = null,
  onUpdatePrefs,
  onSelectInstrument,
  onNavigate
}) {
  const [editingCards, setEditingCards] = useState(false);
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

  // Subtle tick movement directional cue (non-flashing CSS color state)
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
      }, 360);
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

  const panelRows = useMemo(() => {
    return visibleSymbols.map((dispSym) => {
      const feedSym = normalizeFeedSym(dispSym);
      const item = watchlist.find((w) => w.symbol === feedSym || w.symbol === dispSym);
      const spec = getSymbolSpec(feedSym);
      const health = item?.dataHealth ?? 0;
      const mode = item?.dataMode || 'OFFLINE';
      const closes = sparkCloses[feedSym];

      let pct = item?.changePct ?? null;
      if (pct == null && Array.isArray(closes) && closes.length >= 2 && closes[0] > 0) {
        pct = Number((((closes[closes.length - 1] - closes[0]) / closes[0]) * 100).toFixed(2));
      }

      let volPct = item?.volatilityPct ?? null;
      if (volPct == null && Array.isArray(closes) && closes.length >= 2 && closes[closes.length - 1] > 0) {
        const hi = Math.max(...closes);
        const lo = Math.min(...closes);
        volPct = Number((((hi - lo) / closes[closes.length - 1]) * 100).toFixed(2));
      }

      const relevantNews = headlines.find((h) => {
        const tk = String(h.ticker || '').toUpperCase();
        const title = String(h.title || '').toUpperCase();
        if (tk === feedSym || tk === dispSym) return true;
        if (feedSym === 'XAUUSD' && /GOLD|XAU|BULLION|FED/.test(title)) return true;
        if (feedSym === 'XAGUSD' && /SILVER|XAG|METALS/.test(title)) return true;
        if (feedSym.startsWith('BTC') && /BITCOIN|BTC|CRYPTO/.test(title)) return true;
        if (feedSym.startsWith('ETH') && /ETHEREUM|ETH/.test(title)) return true;
        if (feedSym.startsWith('SOL') && /SOLANA|SOL/.test(title)) return true;
        if ((feedSym === 'EURUSD' || feedSym === 'GBPUSD') && /EURO|POUND|DOLLAR|FX|ECB|BOE/.test(title)) return true;
        return false;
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
        feedSource: item?.feed || 'Feed sync',
        mode,
        health,
        isLive: mode === 'LIVE' && health >= 60,
        relevantNews
      };
    });
  }, [visibleSymbols, watchlist, sparkCloses, headlines]);

  // Primary XAUUSD focus resolution
  const activeFocusSym = selectedSymbol || 'XAUUSD';
  const focusItem = watchlist.find((w) => w.symbol === activeFocusSym) || null;
  const focusSpec = getSymbolSpec(activeFocusSym);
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
  const sourceLabel = focusItem?.feed || analysis?.dataSource || 'Pending stream';
  const activeHealth = focusItem?.dataHealth ?? analysis?.dataHealth ?? dataHealth;

  return (
    <div className="sid-stage-scroll sid-constrained-view">
      {/* Editorial Top Command Ribbon — XAUUSD Spot Gold Anchor */}
      <section className="sid-band sid-band-petrol" style={{ position: 'relative', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '14px' }}>
        <AmbientHorizonCanvas accentColor="#00C987" />
        <div style={{ position: 'relative', zIndex: 1, display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', minWidth: 0 }}>
          <SidCgiGraphic variant="matrix" width={144} height={66} />
          <div style={{ minWidth: 0 }}>
            <div className="sid-eyebrow">SID ALGO · PRIMARY MARKET INTELLIGENCE</div>
            <h2 className="sid-editorial-title" style={{ marginTop: '2px' }}>
              {user?.name ? `${user.name} · ${activeFocusSym} Command Desk` : `${activeFocusSym} Spot & Quantitative Command`}
            </h2>
            <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '3px' }}>
              Verified source <strong className="mono" style={{ color: 'var(--accent-cyan)' }}>{sourceLabel}</strong> · Last update <span className="mono">{updatedText}</span> · Health <span className="mono">{activeHealth}/100</span>
            </p>
          </div>
        </div>

        <div style={{ position: 'relative', zIndex: 1, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => onSelectInstrument('XAUUSD', true)}
            className="btn btn-gold"
          >
            <AssetEmblem symbol="XAUUSD" size={16} />
            <span>XAUUSD Desk</span>
          </button>
          <button
            type="button"
            onClick={() => onSelectInstrument(activeFocusSym, true)}
            className="btn btn-primary"
          >
            <Icon name="chart" size={14} />
            <span>Open {activeFocusSym} Chart</span>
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

      {/* Primary Asymmetrical Split: Left Verified Telemetry vs AI Observation, Right Multi-Asset Panels */}
      <div className="sid-split-deck">
        {/* Left Column: Strictly Separated Verified Market Data + Algorithmic AI Intelligence */}
        <div className="sid-split-left" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* BLOCK A: VERIFIED EXCHANGE / FEED MARKET TELEMETRY */}
          <div style={{ padding: '14px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '3px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', borderBottom: '1px solid var(--border-color)', paddingBottom: '8px' }}>
              <span className="mono" style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.06em', color: 'var(--accent-green)' }}>
                VERIFIED MARKET TELEMETRY · {sourceLabel.toUpperCase()}
              </span>
              <span className="mono" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                Updated {updatedText} · Health {activeHealth}/100
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <AssetEmblem symbol={activeFocusSym} size={36} />
                <div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 500 }}>
                    {focusItem?.name || focusSpec?.name || activeFocusSym} ({focusItem?.assetClass || focusSpec?.assetClass || 'MARKET'})
                  </div>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', flexWrap: 'wrap' }}>
                    <span
                      className="sid-price-hero"
                      style={{
                        color: tickPulse[activeFocusSym] === 'up'
                          ? 'var(--accent-green)'
                          : tickPulse[activeFocusSym] === 'down'
                          ? 'var(--accent-red)'
                          : 'var(--text-main)',
                        transition: 'color 220ms ease-out'
                      }}
                    >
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
                <span className={focusItem?.dataMode === 'LIVE' && activeHealth >= 60 ? 'badge badge-live' : 'badge badge-synthetic'}>
                  <span className="pulse-dot" />
                  {focusItem?.dataMode || analysis?.dataMode || 'SYNC'}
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
          </div>

          {/* BLOCK B: SEPARATE AI & ALGORITHMIC MARKET OBSERVATION */}
          <div style={{ padding: '14px', background: 'var(--bg-petrol)', border: '1px solid var(--border-strong)', borderRadius: '3px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', borderBottom: '1px solid var(--border-color)', paddingBottom: '8px' }}>
              <span className="mono" style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.06em', color: 'var(--accent-sky)' }}>
                QUANTITATIVE &amp; AI OBSERVATION · NON-ADVISORY
              </span>
              <span className="mono" style={{ fontSize: '11px', color: 'var(--accent-silver)' }}>
                {decision?.riskLevel || 'MODERATE'} Risk · {execGate?.status ? execGate.status.replaceAll('_', ' ') : 'PAPER SAFE'}
              </span>
            </div>

            <div className="responsive-4col" style={{ gap: '8px', borderTop: '1px solid var(--border-color)', borderBottom: '1px solid var(--border-color)', padding: '10px 0' }}>
              {[
                { label: 'Structure Trend', value: market?.trend || analysis?.structure?.trend || '--', color: 'var(--text-main)' },
                { label: 'RSI (14)', value: market?.rsi ?? analysis?.indicators?.rsi14 ?? '--', color: 'var(--accent-sky)' },
                { label: 'Key Support', value: market?.keySupport ?? '--', color: 'var(--accent-green)' },
                { label: 'Key Resistance', value: market?.keyResistance ?? '--', color: 'var(--accent-red)' }
              ].map((cell) => (
                <div
                  key={cell.label}
                  style={{
                    padding: '4px 8px',
                    borderLeft: '2px solid var(--border-color)',
                    fontFamily: 'var(--font-mono)'
                  }}
                >
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)', fontFamily: 'var(--font-sans)' }}>{cell.label}</div>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: cell.color, marginTop: '3px' }}>{cell.value}</div>
                </div>
              ))}
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
                <div style={{ fontSize: '15px', fontWeight: 600, color: decisionAccent }}>
                  {decision?.label || (analysis ? (analysis.signal?.state || 'ANALYZING') : 'Evaluating verified market structure')}
                </div>
                {Number.isFinite(analysis?.confluenceScore) && (
                  <span className="mono" style={{ fontSize: '11px', color: decisionAccent, fontWeight: 600 }}>
                    Confluence {Math.round(analysis.confluenceScore)}/100
                  </span>
                )}
              </div>
              <div className="progress-track" style={{ marginBottom: '10px', height: '5px' }}>
                <div
                  className="progress-fill"
                  style={{
                    width: `${Math.min(100, Math.max(8, Number(analysis?.confluenceScore) || (decision?.status === 'BUY_OPPORTUNITY' || decision?.status === 'SELL_OPPORTUNITY' ? 84 : 42)))}%`,
                    background: decisionAccent
                  }}
                />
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
          </div>

          {/* BLOCK C: 10 EMA RED + 200 EMA MAGNETIC LINE OBSERVER STRIP */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', padding: '12px 14px', background: 'var(--bg-emerald)', border: '1px solid var(--border-strong)', borderRadius: '3px' }}>
            <div>
              <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--accent-cyan)' }}>
                10 EMA (Red) + 200 EMA MAGNETIC LINE (White)
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-main)', marginTop: '3px' }}>
                {lastEmaSnapshot?.symbol
                  ? `${lastEmaSnapshot.symbol} (${lastEmaSnapshot.timeframe}) · ${lastEmaSnapshot.marketRegime?.currentRegime || lastEmaSnapshot.interactionState?.ema200?.lifecycleState || 'MONITORING'}`
                  : 'Automated observation across 1m, 5m, 15m, 1H, 4H, 1D'}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span className="mono" style={{ fontSize: '12px', color: 'var(--accent-gold)' }}>
                {lastEmaSnapshot?.ema10?.value != null ? `10E ${Number(lastEmaSnapshot.ema10.value).toFixed(2)}` : 'MTF Active'}
              </span>
              <button type="button" onClick={() => onNavigate('/ema-observer')} className="btn btn-primary" style={{ minHeight: '30px', padding: '4px 10px', fontSize: '11px' }}>
                Observer
              </button>
            </div>
          </div>
        </div>

        {/* Right Rail: Distinct Multi-Asset Instrument Panels (XAUUSD, BTCUSDT, ETHUSDT, SOLUSDT, XAGUSD, EURUSD, GBPUSD) */}
        <div className="sid-split-right" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-main)' }}>Multi-Asset Market Panels</div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Live price, %, volatility, regime &amp; news — tap to chart</div>
            </div>
            <button type="button" onClick={() => onNavigate('/scanner')} className="btn" style={{ minHeight: '28px', padding: '4px 8px', fontSize: '11px' }}>
              Screener →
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

          {/* Distinct Instrument Panels */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {panelRows.map((row) => {
              const isSelected = activeFocusSym === row.feedSymbol || activeFocusSym === row.displaySymbol;
              const up = (row.changePct ?? 0) >= 0;
              const pulse = tickPulse[row.feedSymbol];
              const rimClass = row.displaySymbol === 'XAUUSD'
                ? 'rim-gold'
                : row.displaySymbol === 'ETHUSDT'
                ? 'rim-cyan'
                : (row.displaySymbol === 'BTCUSDT' || row.displaySymbol === 'SOLUSDT')
                ? 'rim-teal'
                : 'rim-silver';
              return (
                <button
                  key={row.displaySymbol}
                  type="button"
                  data-testid={`home-instrument-${row.displaySymbol}`}
                  aria-label={`Open ${row.displaySymbol} chart`}
                  aria-pressed={isSelected}
                  onClick={() => onSelectInstrument(row.feedSymbol, true)}
                  className={`card-interactive ${rimClass}`}
                  style={{
                    textAlign: 'left',
                    padding: '10px 12px',
                    background: pulse === 'up'
                      ? 'rgba(0, 201, 135, 0.14)'
                      : pulse === 'down'
                      ? 'rgba(255, 93, 104, 0.14)'
                      : isSelected
                      ? 'var(--bg-petrol)'
                      : 'var(--bg-card)',
                    border: `1px solid ${isSelected ? 'var(--accent-cyan)' : 'var(--border-color)'}`,
                    borderRadius: 'var(--radius-sm)',
                    color: 'var(--text-main)',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                    touchAction: 'manipulation',
                    transition: 'background-color 220ms ease-out, border-color 140ms ease-out, box-shadow 180ms ease-out'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                      <AssetEmblem symbol={row.displaySymbol} size={24} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ fontSize: '13px', fontWeight: 700 }}>{row.displaySymbol}</span>
                          <span style={{ fontSize: '10px', color: row.isLive ? 'var(--accent-green)' : 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                            {row.mode}
                          </span>
                        </div>
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {row.name}
                        </div>
                      </div>
                    </div>

                    <div style={{ textAlign: 'right' }}>
                      <div className="mono" style={{ fontSize: '14px', fontWeight: 600, fontFamily: 'var(--font-mono)' }}>
                        {row.price != null ? Number(row.price).toFixed(row.precision) : '--'}
                      </div>
                      <div className="mono" style={{ fontSize: '11px', fontWeight: 600, color: row.changePct == null ? 'var(--text-muted)' : (up ? 'var(--accent-green)' : 'var(--accent-red)') }}>
                        {row.changePct != null ? `${up ? '+' : ''}${row.changePct}%` : '--'}
                      </div>
                    </div>
                  </div>

                  <MiniCardSparkline closes={sparkCloses[row.feedSymbol]} up={up} />

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '10px', color: 'var(--text-muted)', gap: '6px', flexWrap: 'wrap' }}>
                    <span>Condition: <strong style={{ color: 'var(--text-main)' }}>{row.condition}</strong></span>
                    <span className="mono">Vol: <strong>{row.volatilityPct != null ? `${row.volatilityPct}%` : '--'}</strong></span>
                    <span style={{ color: 'var(--accent-cyan)', fontWeight: 600 }}>Analyze Chart →</span>
                  </div>

                  {row.relevantNews && (
                    <div style={{ fontSize: '10px', color: 'var(--accent-silver)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', borderTop: '1px solid var(--border-color)', paddingTop: '4px' }}>
                      News: {row.relevantNews.title}
                    </div>
                  )}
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
                {authenticated ? `No alert triggers recorded yet for ${activeFocusSym}.` : 'Sign in or unlock operator mode to manage custom alert rules.'}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
