import React, { useState, useMemo, useEffect } from 'react';
import { getSymbolSpec } from '@trading-platform/shared';
import { AssetEmblem, SidCgiGraphic } from '../Shell/Icons.jsx';

const DEFAULT_HOME_SYMBOLS = ['BTCUSD', 'ETHUSD', 'XAUUSD', 'EURUSD'];
const HOME_CATEGORIES = [
  { id: 'PINNED', label: 'Overview Cards' },
  { id: 'CRYPTO', label: 'Crypto' },
  { id: 'COMMODITIES', label: 'Commodities' },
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
    const slice = Array.isArray(candles) ? candles.slice(-48) : [];
    const closes = slice.map((c) => Number(c?.close ?? c?.c)).filter((n) => Number.isFinite(n));
    if (closes.length < 2) return null;
    const min = Math.min(...closes);
    const max = Math.max(...closes);
    const span = max - min || 1;
    const w = 520;
    const h = 84;
    const coords = closes.map((val, idx) => {
      const x = (idx / (closes.length - 1)) * w;
      const y = h - 8 - ((val - min) / span) * (h - 16);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    return {
      polyline: coords.join(' '),
      area: `0,${h} ${coords.join(' ')} ${w},${h}`,
      min,
      max,
      last: closes[closes.length - 1],
      first: closes[0],
    };
  }, [candles]);

  if (!points) {
    if (wsStatus === 'connecting') {
      return <div className="skeleton" style={{ height: '108px', width: '100%' }} />;
    }
    return (
      <div style={{ height: '84px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 12px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '3px', fontSize: '12px', color: 'var(--text-muted)' }}>
        <span>Awaiting intraday bar stream for sparkline</span>
        <span className="mono" style={{ fontFamily: 'var(--font-mono)' }}>--</span>
      </div>
    );
  }

  const deltaUp = points.last >= points.first;
  const strokeColor = deltaUp ? 'var(--accent-green)' : 'var(--accent-red)';

  return (
    <div style={{ padding: '8px 10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '3px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'var(--text-muted)', marginBottom: '4px', fontFamily: 'var(--font-mono)' }}>
        <span>Range: {points.min.toFixed(precision)} - {points.max.toFixed(precision)}</span>
        <span style={{ color: strokeColor }}>Last: {points.last.toFixed(precision)}</span>
      </div>
      <svg viewBox="0 0 520 84" width="100%" height="84" preserveAspectRatio="none" aria-label="Intraday price curve" role="img">
        <line x1="0" y1="42" x2="520" y2="42" stroke="rgba(243,245,247,0.08)" strokeDasharray="4 4" strokeWidth="1" />
        <polygon points={points.area} fill={deltaUp ? 'rgba(34,168,126,0.10)' : 'rgba(217,91,91,0.10)'} />
        <polyline fill="none" stroke={strokeColor || accent} strokeWidth="2" points={points.polyline} />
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
  const w = 160;
  const h = 28;
  const pts = closes.map((v, idx) => {
    const x = (idx / (closes.length - 1)) * w;
    const y = h - 3 - ((v - min) / span) * (h - 6);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  const stroke = up ? 'var(--accent-green)' : 'var(--accent-red)';
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" height="28" preserveAspectRatio="none" aria-hidden="true">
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

  const homeSymbols = Array.isArray(userPrefs?.homeInstruments) && userPrefs.homeInstruments.length > 0
    ? userPrefs.homeInstruments.slice(0, 4)
    : DEFAULT_HOME_SYMBOLS;

  const visibleSymbols = useMemo(() => {
    if (assetCategory === 'PINNED') return homeSymbols;
    if (assetCategory === 'CRYPTO') return ['BTCUSD', 'ETHUSD', 'SOLUSD', 'XRPUSDT'];
    if (assetCategory === 'COMMODITIES') return ['XAUUSD', 'XAGUSD', 'USOIL', 'BRENT'];
    if (assetCategory === 'FOREX') return ['EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD'];
    return ['TSLA', 'NVDA', 'AAPL', 'SPX500'];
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
    const feeds = visibleSymbols.map(normalizeFeedSym);
    Promise.all(
      feeds.map(async (sym) => {
        try {
          const r = await fetch(`/api/candles/${encodeURIComponent(sym)}?timeframe=5m&limit=24`);
          if (!r.ok) return [sym, null];
          const j = await r.json();
          const vals = Array.isArray(j?.data)
            ? j.data.map((b) => Number(b?.close)).filter((n) => Number.isFinite(n))
            : null;
          return [sym, vals && vals.length >= 2 ? vals : null];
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
  }, [visibleSymbols.join(',')]);

  const cardsData = useMemo(() => {
    return visibleSymbols.map((dispSym) => {
      const feedSym = normalizeFeedSym(dispSym);
      const item = watchlist.find((w) => w.symbol === feedSym || w.symbol === dispSym);
      const spec = getSymbolSpec(feedSym);
      const health = item?.dataHealth ?? 0;
      const mode = item?.dataMode || 'OFFLINE';
      return {
        displaySymbol: dispSym,
        feedSymbol: feedSym,
        name: item?.name || spec?.name || (dispSym === 'XAUUSD' ? 'Spot Gold / US Dollar' : dispSym === 'BTCUSD' ? 'Bitcoin / Tether USD' : dispSym === 'ETHUSD' ? 'Ethereum / Tether USD' : dispSym),
        price: item?.price ?? null,
        precision: item?.pricePrecision ?? spec?.pricePrecision ?? (dispSym === 'EURUSD' ? 5 : 2),
        changePct: item?.changePct ?? null,
        mode,
        health,
        isLive: mode === 'LIVE' && health >= 60
      };
    });
  }, [visibleSymbols, watchlist]);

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

  const tsRaw = analysis?.asOf || analysis?.timestamp;
  const updatedText = tsRaw ? new Date(tsRaw).toLocaleTimeString() : '--';
  const selectablePool = ['XAUUSD', 'BTCUSD', 'ETHUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'SPX500', 'NAS100', 'TSLA', 'NVDA', 'AAPL', 'BRENT'];

  const handleToggleHomeCard = (sym) => {
    const exists = homeSymbols.includes(sym);
    let next;
    if (exists && homeSymbols.length > 3) {
      next = homeSymbols.filter((s) => s !== sym);
    } else if (!exists) {
      next = [...homeSymbols.slice(0, 3), sym];
    } else {
      return;
    }
    onUpdatePrefs?.({ homeInstruments: next });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '14px 18px', overflowY: 'auto', height: '100%' }}>
      {/* Institutional Command Centre Header with Vector CGI Market Lattice */}
      <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', padding: '12px 16px', background: 'var(--bg-secondary)', borderColor: 'var(--border-strong)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
          <SidCgiGraphic variant="matrix" width={132} height={62} />
          <div>
            <div style={{ fontSize: '11px', color: 'var(--accent-gold)', fontWeight: 600, letterSpacing: '0.03em' }}>
              SID ALGO QUANT WORKSTATION
            </div>
            <h2 style={{ fontSize: '18px', fontWeight: 600, letterSpacing: '-0.015em', margin: '2px 0' }}>
              {user?.name ? `${user.name} · Execution Desk` : 'Execution Desk'}
            </h2>
            <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: 0 }}>
              Focus instrument <span className="mono" style={{ color: 'var(--accent-cyan)', fontWeight: 600 }}>{selectedSymbol}</span> · Updated <span className="mono">{updatedText}</span> · Feed health <span className="mono">{analysis?.dataHealth ?? dataHealth}/100</span>
            </p>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" onClick={() => setEditingCards((v) => !v)} className="btn" style={{ minHeight: '32px', padding: '4px 10px', fontSize: '11px' }}>
            {editingCards ? 'Done Editing' : 'Watchlist Slots'}
          </button>
          <button type="button" onClick={() => onNavigate('/workspace')} className="btn btn-primary" style={{ minHeight: '32px', padding: '4px 12px', fontSize: '11px' }}>
            Pro Workspace
          </button>
        </div>
      </div>

      {/* Asset Class Browser (Click any Crypto, Commodity, Forex, or Equity card to open its live chart) */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }} role="tablist" aria-label="Asset categories">
          {HOME_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={assetCategory === cat.id}
              onClick={() => setAssetCategory(cat.id)}
              className={assetCategory === cat.id ? 'btn btn-primary' : 'btn'}
              style={{ minHeight: '28px', padding: '3px 10px', fontSize: '11px' }}
            >
              {cat.label}
            </button>
          ))}
        </div>
        <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Select any instrument card to open live chart</span>
      </div>

      {editingCards && (
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', padding: '8px 10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '3px' }}>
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
                {active ? `Pinned: ${sym}` : `Add ${sym}`}
              </button>
            );
          })}
        </div>
      )}

      {/* High-Density 4-Instrument Strip (Click redirects directly to that object's live Chart) */}
      <div className="responsive-4col" style={{ gap: '8px' }}>
        {cardsData.map((card) => {
          const isSelected = selectedSymbol === card.feedSymbol || selectedSymbol === card.displaySymbol;
          const up = (card.changePct ?? 0) >= 0;
          return (
            <button
              key={card.displaySymbol}
              type="button"
              aria-pressed={isSelected}
              title={`Open ${card.displaySymbol} live candlestick chart`}
              onClick={() => onSelectInstrument(card.feedSymbol, true)}
              style={{
                textAlign: 'left',
                padding: '10px 12px',
                background: isSelected ? 'var(--bg-hover)' : 'var(--bg-secondary)',
                border: `1px solid ${isSelected ? 'var(--accent-cyan)' : 'var(--border-color)'}`,
                borderTop: `2px solid ${isSelected ? 'var(--accent-cyan)' : (card.displaySymbol.startsWith('XAU') ? 'var(--accent-gold)' : 'var(--border-strong)')}`,
                borderRadius: '4px',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                color: 'var(--text-main)',
                touchAction: 'manipulation'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                  <AssetEmblem symbol={card.displaySymbol} size={24} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '13px', fontWeight: 700, lineHeight: 1.15 }}>{card.displaySymbol}</div>
                    <div style={{ fontSize: '10px', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{card.name}</div>
                  </div>
                </div>
                <span style={{ fontSize: '10px', fontFamily: 'var(--font-mono)', color: card.isLive ? 'var(--accent-green)' : 'var(--text-muted)', flexShrink: 0 }}>
                  {card.mode}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', width: '100%' }}>
                <span className="mono" style={{ fontSize: '17px', fontWeight: 600, fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' }}>
                  {card.price != null ? card.price.toFixed(card.precision) : '--'}
                </span>
                <span className="mono" style={{ fontSize: '11px', fontWeight: 600, fontFamily: 'var(--font-mono)', color: card.changePct == null ? 'var(--text-muted)' : (up ? 'var(--accent-green)' : 'var(--accent-red)') }}>
                  {card.changePct != null ? `${up ? '+' : ''}${card.changePct}%` : '--'}
                </span>
              </div>
              <MiniCardSparkline closes={sparkCloses[card.feedSymbol]} up={up} />
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: 'var(--accent-cyan)' }}>
                <span>Open Chart</span>
                <span className="mono" style={{ color: 'var(--text-muted)' }}>H:{card.health}</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Institutional 2-Pane Split: Left Signal + Chart, Right Risk/Alerts/Modules */}
      <div className="desk-grid">
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '14px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 500 }}>
                Verified signal verdict · {selectedSymbol}
              </span>
              <h3 style={{ fontSize: '18px', fontWeight: 600, color: decisionAccent, marginTop: '2px' }}>
                {decision?.label || (analysis ? (analysis.signal?.state || 'ANALYZING') : 'Evaluating verified market structure')}
              </h3>
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <button type="button" onClick={() => onNavigate('/charts')} className="btn btn-primary" style={{ fontSize: '12px' }}>
                Full Chart
              </button>
              <button type="button" onClick={() => onNavigate('/paper')} className="btn" style={{ fontSize: '12px' }}>
                Risk Ticket
              </button>
            </div>
          </div>

          <PriceSparkline
            candles={candles}
            precision={analysis?.precision ?? getSymbolSpec(selectedSymbol)?.pricePrecision ?? 2}
            wsStatus={wsStatus}
          />

          {/* Always-visible Institutional Key Levels */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: '8px', padding: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '3px', fontFamily: 'var(--font-mono)', fontSize: '12px' }}>
            <div>
              <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Trend</div>
              <div style={{ fontWeight: 600, marginTop: '2px' }}>{market?.trend || analysis?.structure?.trend || '--'}</div>
            </div>
            <div>
              <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>RSI (14)</div>
              <div style={{ fontWeight: 600, marginTop: '2px' }}>{market?.rsi ?? analysis?.indicators?.rsi14 ?? '--'}</div>
            </div>
            <div>
              <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Support</div>
              <div style={{ fontWeight: 600, color: 'var(--accent-green)', marginTop: '2px' }}>{market?.keySupport ?? '--'}</div>
            </div>
            <div>
              <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Resistance</div>
              <div style={{ fontWeight: 600, color: 'var(--accent-red)', marginTop: '2px' }}>{market?.keyResistance ?? '--'}</div>
            </div>
          </div>

          <div className="responsive-2col" style={{ fontSize: '12px' }}>
            <div style={{ padding: '10px', background: 'var(--bg-secondary)', borderRadius: '3px' }}>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Model Rationale</span>
              <span style={{ color: 'var(--text-main)', lineHeight: 1.45 }}>{decision?.reason || market?.summary || 'Evaluating multi-timeframe bars…'}</span>
            </div>
            <div style={{ padding: '10px', background: 'var(--bg-secondary)', borderRadius: '3px' }}>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Risk &amp; Execution Gate</span>
              <strong style={{ fontWeight: 600 }}>{decision?.riskLevel || 'MODERATE'} Risk · {execGate?.status ? execGate.status.replaceAll('_', ' ') : 'Safe Paper Practice'}</strong>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px' }}>
                {decision?.invalidation || 'Invalidation level publishes when a setup qualifies.'}
              </div>
            </div>
          </div>
        </div>

        {/* Right Desk Column: Portfolio Summary, Active Alerts & Fast Module Navigation */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div className="card" style={{ padding: '12px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Paper Equity ({executionState?.operatingMode || 'MANUAL'})</div>
              <div className="mono" style={{ fontSize: '20px', fontWeight: 600, fontFamily: 'var(--font-mono)', marginTop: '2px' }}>
                ${(paperPortfolio?.equity ?? 25000).toLocaleString()}
              </div>
            </div>
            <span className={wsStatus === 'connected' ? 'badge badge-live' : 'badge badge-synthetic'}>
              {wsStatus === 'connected' ? 'LIVE STREAM' : 'RECONNECTING'}
            </span>
          </div>

          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px 14px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--accent-gold)' }}>Active alerts</span>
              <button type="button" onClick={() => onNavigate('/alerts')} style={{ background: 'none', border: 'none', color: 'var(--accent-cyan)', fontSize: '11px', cursor: 'pointer' }}>Manage</button>
            </div>
            {recentAlerts.length > 0 ? (
              recentAlerts.map((al, idx) => (
                <div key={al.id || idx} style={{ padding: '7px 10px', background: 'var(--bg-secondary)', borderRadius: '3px', fontSize: '12px', display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                  <span><strong style={{ fontWeight: 600 }}>{al.symbol}</strong>: {al.message || al.condition}</span>
                  <span className="mono" style={{ color: 'var(--text-muted)' }}>{al.timestamp ? new Date(al.timestamp).toLocaleTimeString() : ''}</span>
                </div>
              ))
            ) : (
              <div style={{ padding: '10px', background: 'var(--bg-secondary)', borderRadius: '3px', fontSize: '12px', color: 'var(--text-muted)' }}>
                No alert triggers recorded yet for {selectedSymbol}.
              </div>
            )}
          </div>

          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px 14px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--accent-cyan)' }}>10 / 200 EMA Observer</span>
              <button type="button" onClick={() => onNavigate('/ema-observer')} style={{ background: 'none', border: 'none', color: 'var(--accent-cyan)', fontSize: '11px', cursor: 'pointer' }}>Open Observer</button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', padding: '8px 10px', background: 'var(--bg-secondary)', borderRadius: '3px', fontSize: '12px' }}>
              <span>
                {lastEmaSnapshot?.symbol
                  ? `${lastEmaSnapshot.symbol} (${lastEmaSnapshot.timeframe}) · ${lastEmaSnapshot.marketRegime?.currentRegime || lastEmaSnapshot.interactionState || 'MONITORING'}`
                  : '10 EMA Rejection + 200 EMA Magnetic Line active'}
              </span>
              <span className="mono" style={{ fontSize: '11px', color: 'var(--accent-gold)' }}>
                {lastEmaSnapshot?.ema10?.value != null ? `10E ${Number(lastEmaSnapshot.ema10.value).toFixed(2)}` : 'MTF Ready'}
              </span>
            </div>
          </div>

          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px 14px' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--accent-cyan)' }}>Desk Modules</span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '6px' }}>
              {[
                { path: '/ema-observer', label: '10/200 EMA' },
                { path: '/scanner', label: 'Market Scanner' },
                { path: '/strategies', label: 'Strategies' },
                { path: '/backtesting', label: 'Backtesting' },
                { path: '/news', label: 'News Feed' },
                { path: '/journal', label: 'Trade Journal' }
              ].map((nav) => (
                <button
                  key={nav.path}
                  type="button"
                  onClick={() => onNavigate(nav.path)}
                  className="btn"
                  style={{ minHeight: '34px', padding: '6px 10px', fontSize: '12px', textAlign: 'left', justifyContent: 'flex-start' }}
                >
                  {nav.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
