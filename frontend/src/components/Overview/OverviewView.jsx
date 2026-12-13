import React, { useState, useMemo, useEffect } from 'react';

const DEFAULT_HOME_SYMBOLS = ['XAUUSD', 'BTCUSD', 'ETHUSD', 'EURUSD'];

function normalizeFeedSym(displaySym) {
  if (displaySym === 'BTCUSD') return 'BTCUSDT';
  if (displaySym === 'ETHUSD') return 'ETHUSDT';
  if (displaySym === 'SOLUSD') return 'SOLUSDT';
  return displaySym;
}

export function OverviewView({
  watchlist = [],
  selectedSymbol,
  analysis,
  paperPortfolio,
  executionState,
  wsStatus = 'connected',
  dataHealth = 0,
  userPrefs = {},
  user = null,
  onUpdatePrefs,
  onSelectInstrument,
  onNavigate
}) {
  const [editingCards, setEditingCards] = useState(false);
  const [recentAlerts, setRecentAlerts] = useState([]);

  const homeSymbols = Array.isArray(userPrefs?.homeInstruments) && userPrefs.homeInstruments.length > 0
    ? userPrefs.homeInstruments.slice(0, 4)
    : DEFAULT_HOME_SYMBOLS;

  useEffect(() => {
    fetch('/api/alerts/notifications', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (Array.isArray(j?.data)) setRecentAlerts(j.data.slice(0, 3));
      })
      .catch(() => {});
  }, []);

  const cardsData = useMemo(() => {
    return homeSymbols.map((dispSym) => {
      const feedSym = normalizeFeedSym(dispSym);
      const item = watchlist.find((w) => w.symbol === feedSym || w.symbol === dispSym);
      const health = item?.dataHealth ?? 0;
      const mode = item?.dataMode || 'OFFLINE';
      return {
        displaySymbol: dispSym,
        feedSymbol: feedSym,
        name: item?.name || (dispSym === 'XAUUSD' ? 'Gold' : dispSym === 'BTCUSD' ? 'Bitcoin' : dispSym === 'ETHUSD' ? 'Ethereum' : dispSym),
        price: item?.price ?? null,
        precision: item?.pricePrecision ?? (dispSym === 'EURUSD' ? 5 : 2),
        changePct: item?.changePct ?? null,
        mode,
        health,
        isLive: mode === 'LIVE' && health >= 60
      };
    });
  }, [homeSymbols, watchlist]);

  const decision = analysis?.decisionSummary?.tradeDecision;
  const market = analysis?.decisionSummary?.marketAnalysis;
  const execGate = analysis?.decisionSummary?.executionDecision;
  const decisionBadgeColor = decision?.status === 'BUY_OPPORTUNITY'
    ? 'var(--accent-green)'
    : decision?.status === 'SELL_OPPORTUNITY'
    ? 'var(--accent-red)'
    : decision?.status === 'SETUP_INVALIDATED'
    ? 'var(--accent-red)'
    : decision?.status === 'WAITING_FOR_CONFIRMATION'
    ? 'var(--accent-gold)'
    : 'var(--accent-silver)';

  const tsRaw = analysis?.asOf || analysis?.timestamp;
  const updatedText = tsRaw ? new Date(tsRaw).toLocaleTimeString() : '--';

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

  const selectablePool = ['XAUUSD', 'BTCUSD', 'ETHUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'SPX500', 'NAS100', 'TSLA', 'NVDA', 'AAPL', 'BRENT'];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', padding: '16px 20px', overflowY: 'auto', height: '100%' }}>
      {/* Context Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <div style={{ fontSize: '12px', fontWeight: 500, color: 'var(--accent-cyan)' }}>
            {user?.name ? `${user.name} · Active desk` : 'Market overview'}
          </div>
          <h2 style={{ fontSize: '20px', fontWeight: 600, letterSpacing: '-0.015em', marginTop: '2px' }}>Watchlist &amp; Verified Decision</h2>
          <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
            Live feed telemetry, structure verdict, and active risk posture for {selectedSymbol}
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span className={wsStatus === 'connected' ? 'badge badge-live' : 'badge badge-synthetic'}>
            <span className="pulse-dot" />
            Feed {wsStatus === 'connected' ? 'Connected' : 'Reconnecting'}
          </span>
          <span className="badge" style={{ background: 'var(--bg-card)', color: 'var(--text-muted)', border: '1px solid var(--border-color)' }}>
            {executionState?.operatingMode || 'MANUAL'} · {executionState?.environment || 'PAPER'}
          </span>
        </div>
      </div>

      {/* Top 4 Configurable Market Watch Cards */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--text-muted)' }}>
            Market watch
          </span>
          <button type="button" onClick={() => setEditingCards((v) => !v)} className="btn" style={{ minHeight: '28px', padding: '4px 10px', fontSize: '11px' }}>
            {editingCards ? 'Done' : 'Customize Cards'}
          </button>
        </div>

        {editingCards && (
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', padding: '8px', background: 'var(--bg-secondary)', borderRadius: '6px' }}>
            {selectablePool.map((sym) => {
              const active = homeSymbols.includes(sym);
              return (
                <button
                  key={sym}
                  type="button"
                  onClick={() => handleToggleHomeCard(sym)}
                  className={active ? 'btn btn-primary' : 'btn'}
                  style={{ minHeight: '28px', padding: '4px 8px', fontSize: '11px' }}
                >
                  {active ? `✓ ${sym}` : `+ ${sym}`}
                </button>
              );
            })}
          </div>
        )}

        <div className="responsive-4col">
          {cardsData.map((card) => {
            const isSelected = selectedSymbol === card.feedSymbol || selectedSymbol === card.displaySymbol;
            const up = (card.changePct ?? 0) >= 0;
            return (
              <button
                key={card.displaySymbol}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectInstrument(card.feedSymbol, false)}
                style={{
                  textAlign: 'left',
                  padding: '12px',
                  background: isSelected ? 'rgba(32, 201, 166, 0.08)' : 'var(--bg-secondary)',
                  border: `1px solid ${isSelected ? 'var(--accent-cyan)' : 'var(--border-color)'}`,
                  borderRadius: '8px',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  color: 'var(--text-main)',
                  touchAction: 'manipulation'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                  <div>
                    <div style={{ fontSize: '14px', fontWeight: 600 }}>{card.displaySymbol}</div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{card.name}</div>
                  </div>
                  <span className={card.isLive ? 'badge badge-live' : 'badge badge-synthetic'} style={{ fontSize: '10px', padding: '2px 6px' }}>
                    {card.mode}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', width: '100%', marginTop: '4px' }}>
                  <span className="mono" style={{ fontSize: '18px', fontWeight: 600, fontFamily: 'var(--font-mono)' }}>
                    {card.price != null ? card.price.toFixed(card.precision) : '--'}
                  </span>
                  <span className="mono" style={{ fontSize: '12px', fontWeight: 500, fontFamily: 'var(--font-mono)', color: card.changePct == null ? 'var(--text-muted)' : (up ? 'var(--accent-green)' : 'var(--accent-red)') }}>
                    {card.changePct != null ? `${up ? '+' : ''}${card.changePct}%` : '--'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Primary Today's Market Decision Card */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px', borderColor: decisionBadgeColor }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <div>
            <span style={{ fontSize: '12px', fontWeight: 500, color: 'var(--text-muted)' }}>
              Active setup verdict · {selectedSymbol}
            </span>
            <h3 style={{ fontSize: '18px', fontWeight: 600, color: decisionBadgeColor, marginTop: '2px' }}>
              {decision?.label || (analysis ? (analysis.signal?.state || 'ANALYZING') : 'Loading verified analysis…')}
            </h3>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <button type="button" onClick={() => onNavigate('/charts')} className="btn btn-primary" style={{ fontSize: '12px' }}>
              Open Chart →
            </button>
            <button type="button" onClick={() => onNavigate('/paper')} className="btn" style={{ fontSize: '12px' }}>
              Configure Risk
            </button>
          </div>
        </div>

        <div className="responsive-3col" style={{ fontSize: '12px' }}>
          <div style={{ padding: '12px', background: 'var(--bg-secondary)', borderRadius: '6px' }}>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Rationale</span>
            <strong style={{ fontWeight: 500 }}>{decision?.reason || market?.summary || 'Evaluating multi-timeframe bars…'}</strong>
          </div>
          <div style={{ padding: '12px', background: 'var(--bg-secondary)', borderRadius: '6px' }}>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Risk &amp; invalidation</span>
            <strong style={{ fontWeight: 600 }}>{decision?.riskLevel || 'MODERATE'} Risk</strong>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
              {decision?.invalidation || 'No active setup — price invalidation level appears when setup qualifies'}
            </div>
          </div>
          <div style={{ padding: '12px', background: 'var(--bg-secondary)', borderRadius: '6px' }}>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Execution status</span>
            <strong style={{ fontWeight: 600 }}>{execGate?.status ? execGate.status.replaceAll('_', ' ') : 'Safe Paper Practice'}</strong>
            <div className="mono" style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
              Updated {updatedText} · Feed Quality {analysis?.dataHealth ?? dataHealth}/100
            </div>
          </div>
        </div>

        {analysis && (
          <details style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            <summary style={{ cursor: 'pointer', fontWeight: 500, color: 'var(--accent-silver)' }}>
              Market structure &amp; key levels
            </summary>
            <div className="mono" style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', marginTop: '8px', padding: '8px 12px', background: 'var(--bg-secondary)', borderRadius: '6px', fontFamily: 'var(--font-mono)' }}>
              <span>Trend: <strong style={{ color: 'var(--text-main)', fontWeight: 600 }}>{market?.trend || analysis.structure?.trend || '--'}</strong></span>
              <span>RSI(14): <strong style={{ color: 'var(--text-main)', fontWeight: 600 }}>{market?.rsi ?? analysis.indicators?.rsi14 ?? '--'}</strong></span>
              <span>Support: <strong style={{ color: 'var(--accent-green)', fontWeight: 600 }}>{market?.keySupport ?? '--'}</strong></span>
              <span>Resistance: <strong style={{ color: 'var(--accent-red)', fontWeight: 600 }}>{market?.keyResistance ?? '--'}</strong></span>
            </div>
          </details>
        )}
      </div>

      {/* Bottom Row: Active Alerts + Quick Access */}
      <div className="responsive-2col">
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--accent-gold)' }}>Active alerts</span>
            <button type="button" onClick={() => onNavigate('/alerts')} style={{ background: 'none', border: 'none', color: 'var(--accent-cyan)', fontSize: '12px', cursor: 'pointer' }}>Manage Alerts →</button>
          </div>
          {recentAlerts.length > 0 ? (
            recentAlerts.map((al, idx) => (
              <div key={al.id || idx} style={{ padding: '8px 12px', background: 'var(--bg-secondary)', borderRadius: '6px', fontSize: '12px', display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                <span><strong style={{ fontWeight: 600 }}>{al.symbol}</strong> — {al.message || al.condition}</span>
                <span className="mono" style={{ color: 'var(--text-muted)' }}>{al.timestamp ? new Date(al.timestamp).toLocaleTimeString() : ''}</span>
              </div>
            ))
          ) : (
            <div style={{ padding: '12px', background: 'var(--bg-secondary)', borderRadius: '6px', fontSize: '12px', color: 'var(--text-muted)' }}>
              No alert triggers yet · Paper equity: <strong className="mono" style={{ color: 'var(--text-main)', fontWeight: 600 }}>${(paperPortfolio?.equity ?? 25000).toLocaleString()}</strong>
            </div>
          )}
        </div>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--accent-cyan)' }}>Quick access</span>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '8px' }}>
            {[
              { path: '/ema-observer', label: '10/200 EMA Observer' },
              { path: '/charts', label: 'Charts' },
              { path: '/strategies', label: 'Strategies' },
              { path: '/backtesting', label: 'Backtesting' },
              { path: '/news', label: 'News' },
              { path: '/journal', label: 'Trade Journal' }
            ].map((nav) => (
              <button
                key={nav.path}
                type="button"
                onClick={() => onNavigate(nav.path)}
                className="btn"
                style={{ minHeight: '36px', padding: '8px 12px', fontSize: '12px', whiteSpace: 'normal', textAlign: 'center' }}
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
