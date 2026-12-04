import React, { useState, useEffect } from 'react';
import { useMarketStore } from './stores/marketStore.js';
import { Watchlist } from './components/Watchlist/Watchlist.jsx';
import { Chart } from './components/Chart/Chart.jsx';
import { ScannerView } from './components/Scanner/ScannerView.jsx';
import { ReplayView } from './components/Replay/ReplayView.jsx';
import { ResearchView } from './components/Research/ResearchView.jsx';
import { PaperDesk } from './components/PaperDesk/PaperDesk.jsx';
import { JournalView } from './components/Journal/JournalView.jsx';
import { MacroView } from './components/Macro/MacroView.jsx';
import { NewsView } from './components/News/NewsView.jsx';
import { AiView } from './components/Ai/AiView.jsx';
import { AlertsLedgerView } from './components/Alerts/AlertsLedgerView.jsx';
import './styles/terminal.css';

const TIMEFRAMES = ['1m', '5m', '15m', '30m', '1H', '4H', '1D'];

export function App() {
  const [activeTab, setActiveTab] = useState('TERMINAL');
  const [mobilePane, setMobilePane] = useState('CHART');
  const [splitChartMode, setSplitChartMode] = useState(false);
  const [secondarySymbol, setSecondarySymbol] = useState('XAUUSD');
  const [secondaryCandles, setSecondaryCandles] = useState([]);
  const [tmPrefill, setTmPrefill] = useState(null);
  const [copiedBrief, setCopiedBrief] = useState(false);

  const {
    selectedSymbol,
    setSelectedSymbol,
    selectedTimeframe,
    setSelectedTimeframe,
    watchlist,
    addSymbol,
    removeSymbol,
    candles,
    activeTick,
    analysis,
    loadAnalysis,
    paperPortfolio,
    refreshPortfolio,
    autoTraderStatus,
    toggleAutoTrader,
    unreadAlerts,
    setUnreadAlerts,
    dataHealth,
    wsStatus,
    overlays,
    toggleOverlay,
    toasts,
    pushToast,
    dismissToast
  } = useMarketStore();

  // Fetch secondary split-pane candles when comparison mode is enabled
  useEffect(() => {
    if (!splitChartMode) return;
    fetch(`/api/candles/${encodeURIComponent(secondarySymbol)}?timeframe=${selectedTimeframe}&limit=150`)
      .then(r => r.json())
      .then(j => { if (j.data) setSecondaryCandles(j.data); })
      .catch(() => {});
  }, [splitChartMode, secondarySymbol, selectedTimeframe]);

  // Global keyboard shortcuts (1-7 switch timeframes on Terminal)
  useEffect(() => {
    const onKeyDown = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      if (activeTab === 'TERMINAL' && e.key >= '1' && e.key <= '7') {
        const idx = Number(e.key) - 1;
        if (TIMEFRAMES[idx]) setSelectedTimeframe(TIMEFRAMES[idx]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, setSelectedTimeframe]);

  const handleCopyAiBrief = async () => {
    try {
      const res = await fetch(`/api/analysis/${encodeURIComponent(selectedSymbol)}/ai-brief?timeframe=${selectedTimeframe}`);
      const json = await res.json();
      if (json.data?.markdown) {
        await navigator.clipboard.writeText(json.data.markdown);
        setCopiedBrief(true);
        pushToast('Copied AI Brief to clipboard', 'success');
        setTimeout(() => setCopiedBrief(false), 2500);
      }
    } catch (err) {
      pushToast(`Clipboard copy unavailable: ${err.message}`, 'error');
    }
  };

  const activeItem = watchlist.find(w => w.symbol === selectedSymbol);
  const dataMode = analysis?.dataMode || activeItem?.dataMode || 'OFFLINE';
  const sig = analysis?.signal;
  const plan = sig?.tradePlan;
  const ind = analysis?.indicators;
  const smc = analysis?.smc;
  const orb = analysis?.dayTrader?.orb;
  const prec = analysis?.precision || 2;
  const botEnabled = Boolean(autoTraderStatus?.config?.enabled);

  const sigStateColor = sig?.state === 'CONFIRMED'
    ? (sig.direction === 'bear' ? '#ef4444' : '#10b981')
    : sig?.state === 'POTENTIAL' ? '#06b6d4'
    : sig?.state === 'WATCH' ? '#f59e0b' : 'var(--accent-amber)';

  const openTimeMachineWithPlan = (sym, planObj) => {
    setSelectedSymbol(sym);
    setTmPrefill(planObj);
    setActiveTab('RESEARCH');
  };

  const tabs = [
    { id: 'TERMINAL', label: 'Live Chart' },
    { id: 'SCANNER', label: 'Scanner' },
    { id: 'RESEARCH', label: 'Time Machine' },
    { id: 'PAPER', label: 'Paper & Auto-Algo' },
    { id: 'REPLAY', label: 'Replay' },
    { id: 'JOURNAL', label: 'Journal' },
    { id: 'MACRO', label: 'Macro' },
    { id: 'NEWS', label: 'News & SEC' },
    { id: 'ALERTS', label: unreadAlerts > 0 ? `Alerts (${unreadAlerts})` : 'Alerts & Ledger' },
    { id: 'AI_OFFICER', label: 'AI Officer' }
  ];

  return (
    <div className="app-shell">
      {/* Top Bar */}
      <header className="terminal-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div style={{ width: '10px', height: '10px', background: 'var(--accent-cyan)', borderRadius: '2px', boxShadow: '0 0 8px var(--accent-cyan)' }} />
            <h1 style={{ fontSize: '14px', fontWeight: 800, letterSpacing: '0.8px', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>
              Apex Algo
            </h1>
          </div>
          <a
            href="/api/codebase.md"
            download="CODEBASE_FULL.md"
            className="btn"
            style={{ fontSize: '10px', padding: '3px 7px', textDecoration: 'none', color: '#22d3ee', borderColor: 'rgba(6,182,212,0.4)' }}
            title="Download complete repository Markdown for AI analysis"
          >
            ⬇ Codebase .md
          </a>
        </div>

        {/* Workspace Navigation Tabs */}
        <nav role="tablist" aria-label="Workspace navigation" className="nav-scroll">
          {tabs.map(tab => (
            <button
              key={tab.id}
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => {
                setActiveTab(tab.id);
                if (tab.id === 'ALERTS') setUnreadAlerts(0);
              }}
              style={{
                padding: '6px 10px',
                borderRadius: '4px',
                border: 'none',
                fontSize: '11px',
                fontWeight: 700,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                background: activeTab === tab.id ? 'var(--accent-cyan)' : 'transparent',
                color: activeTab === tab.id ? '#030712' : 'var(--text-muted)'
              }}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {/* System Telemetry, Auto-Algo Status & Portfolio Pill */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            onClick={toggleAutoTrader}
            className="btn"
            style={{ fontSize: '10px', padding: '3px 7px', borderColor: botEnabled ? 'rgba(16,185,129,0.5)' : 'rgba(245,158,11,0.5)', color: botEnabled ? '#34d399' : '#fbbf24' }}
            title="Toggle Autonomous Closed-Bar Auto-Algo Execution"
          >
            🤖 {botEnabled ? 'BOT LIVE' : 'BOT PAUSED'}
          </button>

          {paperPortfolio && (
            <button
              onClick={() => setActiveTab('PAPER')}
              style={{ fontSize: '11px', padding: '4px 8px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', cursor: 'pointer', fontFamily: 'var(--font-mono)' }}
            >
              EQ: <strong>${paperPortfolio.equity.toLocaleString()}</strong>
              {paperPortfolio.positions?.length > 0 && (
                <span style={{ marginLeft: '6px', color: paperPortfolio.unrealizedPnl >= 0 ? '#10b981' : '#ef4444' }}>
                  ({paperPortfolio.unrealizedPnl >= 0 ? `+$${paperPortfolio.unrealizedPnl}` : `-$${Math.abs(paperPortfolio.unrealizedPnl)}`})
                </span>
              )}
            </button>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '11px', color: 'var(--text-muted)' }}>
            <span className="pulse-dot" style={{ color: wsStatus === 'connected' ? '#10b981' : '#f59e0b' }} />
            <span>WS</span>
          </div>

          <div className={dataHealth >= 60 ? 'badge badge-health-high' : 'badge badge-health-warn'}>
            H:{dataHealth}
          </div>

          <div className={dataMode === 'LIVE' ? 'badge badge-live' : 'badge badge-synthetic'}>
            <span className="pulse-dot" />
            <span>{dataMode}</span>
          </div>
        </div>
      </header>

      {/* Non-LIVE / Synthetic Banner Warning */}
      {dataMode !== 'LIVE' && (
        <div style={{ padding: '4px 14px', background: 'rgba(245,158,11,0.14)', borderBottom: '1px solid rgba(245,158,11,0.3)', fontSize: '11px', color: '#fbbf24', display: 'flex', justifyContent: 'space-between' }}>
          <span><strong>Feed Status Notice:</strong> {selectedSymbol} currently reporting mode <code>{dataMode}</code> (Health: {dataHealth}/100). Live auto-execution is gated until LIVE market health &ge; 70.</span>
        </div>
      )}

      {/* Mobile Sub-Navigation inside Live Terminal */}
      {activeTab === 'TERMINAL' && (
        <div className="mobile-pane-tabs" role="tablist" aria-label="Mobile pane switcher">
          {[
            { id: 'MARKETS', label: `Markets (${selectedSymbol})` },
            { id: 'CHART', label: `Chart (${selectedTimeframe})` },
            { id: 'SIGNAL', label: `Algo Signal (${sig?.score ?? 0})` }
          ].map(p => (
            <button
              key={p.id}
              role="tab"
              aria-selected={mobilePane === p.id}
              onClick={() => setMobilePane(p.id)}
              style={{
                flex: 1,
                padding: '6px 4px',
                borderRadius: '4px',
                border: 'none',
                fontSize: '11px',
                fontWeight: 700,
                cursor: 'pointer',
                background: mobilePane === p.id ? 'var(--accent-cyan)' : 'var(--bg-card)',
                color: mobilePane === p.id ? '#030712' : 'var(--text-muted)'
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
      )}

      {/* Main Content */}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {activeTab === 'TERMINAL' && (
          <div className="terminal-layout">
            {/* Left Pane: Multi-Asset Filterable Watchlist */}
            <section className={`pane ${mobilePane !== 'MARKETS' ? 'pane-mobile-hidden' : ''}`}>
              <Watchlist
                watchlist={watchlist}
                selectedSymbol={selectedSymbol}
                onSelectSymbol={(sym) => {
                  setSelectedSymbol(sym);
                  setMobilePane('CHART');
                }}
                onAddSymbol={addSymbol}
                onRemoveSymbol={removeSymbol}
              />
            </section>

            {/* Center Pane: Chart + Split Comparison */}
            <section className={`pane ${mobilePane !== 'CHART' ? 'pane-mobile-hidden' : ''}`} style={{ display: 'flex', flexDirection: 'column' }}>
              <div style={{ padding: '7px 14px', background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', gap: '3px' }}>
                  {TIMEFRAMES.map((tf) => (
                    <button
                      key={tf}
                      aria-pressed={selectedTimeframe === tf}
                      onClick={() => setSelectedTimeframe(tf)}
                      style={{
                        padding: '4px 9px',
                        borderRadius: '3px',
                        border: 'none',
                        fontSize: '11px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        background: selectedTimeframe === tf ? 'var(--accent-cyan)' : 'transparent',
                        color: selectedTimeframe === tf ? '#000' : 'var(--text-muted)'
                      }}
                    >
                      {tf}
                    </button>
                  ))}
                </div>

                {/* Overlay & Split View Toggles */}
                <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', alignItems: 'center' }}>
                  {[
                    { key: 'ema', label: 'EMA' },
                    { key: 'sr', label: 'S/R' },
                    { key: 'bollinger', label: 'BB' },
                    { key: 'rsi', label: 'RSI' },
                    { key: 'smc', label: 'SMC' },
                    { key: 'orb', label: 'ORB' },
                    { key: 'plan', label: 'SL/TP' }
                  ].map(ov => (
                    <button
                      key={ov.key}
                      aria-pressed={Boolean(overlays[ov.key])}
                      onClick={() => toggleOverlay(ov.key)}
                      style={{
                        padding: '3px 7px',
                        borderRadius: '3px',
                        border: '1px solid var(--border-color)',
                        fontSize: '10px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        background: overlays[ov.key] ? 'rgba(6, 182, 212, 0.18)' : 'transparent',
                        color: overlays[ov.key] ? 'var(--accent-cyan)' : 'var(--text-muted)'
                      }}
                    >
                      {ov.label}
                    </button>
                  ))}
                  <button
                    onClick={() => setSplitChartMode(!splitChartMode)}
                    className="btn"
                    style={{ padding: '3px 7px', fontSize: '10px', borderColor: splitChartMode ? 'var(--accent-cyan)' : undefined }}
                  >
                    {splitChartMode ? '1x1 Single' : '1x2 Split'}
                  </button>
                </div>
              </div>

              <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: splitChartMode ? 'column' : 'row' }}>
                <div style={{ flex: 1, minHeight: 0, width: '100%' }}>
                  <Chart
                    symbol={selectedSymbol}
                    timeframe={selectedTimeframe}
                    candles={candles}
                    overlays={overlays}
                    analysis={analysis}
                    dataMode={dataMode}
                  />
                </div>
                {splitChartMode && (
                  <div style={{ flex: 1, minHeight: 0, width: '100%', borderTop: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column' }}>
                    <div style={{ padding: '4px 10px', background: 'var(--bg-secondary)', fontSize: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span>Compare Asset:</span>
                      <select aria-label="Compare secondary symbol" value={secondarySymbol} onChange={e => setSecondarySymbol(e.target.value)} style={{ background: 'var(--bg-card)', color: '#fff', border: '1px solid var(--border-color)', fontSize: '11px' }}>
                        {watchlist.map(w => <option key={w.symbol} value={w.symbol}>{w.symbol}</option>)}
                      </select>
                    </div>
                    <div style={{ flex: 1, minHeight: 0 }}>
                      <Chart
                        symbol={secondarySymbol}
                        timeframe={selectedTimeframe}
                        candles={secondaryCandles}
                        overlays={{ ema: true, rsi: false }}
                        dataMode={watchlist.find(w => w.symbol === secondarySymbol)?.dataMode || 'LIVE'}
                      />
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Right Pane: Live Algorithmic Signal, S/R Levels & Trade Plan */}
            <section className={`pane ${mobilePane !== 'SIGNAL' ? 'pane-mobile-hidden' : ''}`} style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                    Live Algo Signal ({selectedTimeframe})
                  </span>
                  <div style={{ display: 'flex', gap: '4px' }}>
                    <button
                      aria-label="Copy AI Brief"
                      onClick={handleCopyAiBrief}
                      className="btn"
                      style={{ padding: '2px 7px', fontSize: '10px', borderColor: copiedBrief ? '#10b981' : undefined, color: copiedBrief ? '#10b981' : undefined }}
                    >
                      {copiedBrief ? '✓ Copied Brief' : 'Copy AI Brief'}
                    </button>
                    <button
                      aria-label="Recalculate analysis"
                      onClick={() => loadAnalysis(selectedSymbol, selectedTimeframe, true)}
                      className="btn"
                      style={{ padding: '2px 7px', fontSize: '10px' }}
                    >
                      ↻ Recalc
                    </button>
                  </div>
                </div>

                <div style={{ padding: '10px', background: 'rgba(0,0,0,0.35)', borderRadius: '6px', borderLeft: `4px solid ${sigStateColor}`, marginBottom: '10px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <div style={{ fontSize: '18px', fontWeight: 800, color: sigStateColor }}>
                      {sig ? `${sig.state} ${sig.direction !== 'neutral' ? `• ${sig.direction.toUpperCase()}` : ''}` : 'ANALYZING...'}
                    </div>
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', fontWeight: 700 }}>
                      Score: {sig?.score ?? 0}/100
                    </div>
                  </div>
                  <div style={{ height: '5px', background: '#1e293b', borderRadius: '3px', marginTop: '7px', overflow: 'hidden' }}>
                    <div style={{ width: `${sig?.score || 0}%`, height: '100%', background: sigStateColor, transition: 'width 0.3s ease' }} />
                  </div>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '5px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px' }}>
                    <span>Trend: <strong style={{ color: '#fff' }}>{analysis?.structure?.trend || '--'}</strong></span>
                    <span>HTF: <strong style={{ color: '#22d3ee' }}>{analysis?.htfBias?.bias?.toUpperCase() || 'N/A'}</strong></span>
                    <span>Conf: <strong>{sig?.confidence ?? 0}%</strong></span>
                    <span>Live: <strong>{activeTick?.price ?? analysis?.currentPrice ?? '--'}</strong></span>
                  </div>
                </div>

                {sig?.risks?.length > 0 && (
                  <div style={{ padding: '7px 9px', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.4)', borderRadius: '4px', fontSize: '11px', color: '#fca5a5', marginBottom: '8px' }}>
                    <strong>Risks / Vetoes:</strong>
                    {sig.risks.slice(0, 2).map((r, i) => <div key={i}>• {r}</div>)}
                  </div>
                )}

                {ind && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px', fontSize: '11px' }}>
                    <div style={{ background: 'var(--bg-secondary)', padding: '6px', borderRadius: '4px' }}>
                      <span style={{ color: 'var(--text-muted)', fontSize: '9px', display: 'block' }}>RSI (14)</span>
                      <strong style={{ fontFamily: 'var(--font-mono)', color: ind.rsi14 > 70 ? '#ef4444' : ind.rsi14 < 30 ? '#10b981' : '#fff' }}>{ind.rsi14 ?? '--'}</strong>
                    </div>
                    <div style={{ background: 'var(--bg-secondary)', padding: '6px', borderRadius: '4px' }}>
                      <span style={{ color: 'var(--text-muted)', fontSize: '9px', display: 'block' }}>SUPPORT / RES</span>
                      <strong style={{ fontFamily: 'var(--font-mono)', fontSize: '10px' }}>
                        {analysis?.structure?.nearestSupport?.level?.toFixed(prec) ?? '--'} / {analysis?.structure?.nearestResistance?.level?.toFixed(prec) ?? '--'}
                      </strong>
                    </div>
                    <div style={{ background: 'var(--bg-secondary)', padding: '6px', borderRadius: '4px' }}>
                      <span style={{ color: 'var(--text-muted)', fontSize: '9px', display: 'block' }}>RVOL / ADX</span>
                      <strong style={{ fontFamily: 'var(--font-mono)' }}>{ind.rvol}x / {ind.adx14 ?? '--'}</strong>
                    </div>
                    <div style={{ background: 'var(--bg-secondary)', padding: '6px', borderRadius: '4px' }}>
                      <span style={{ color: 'var(--text-muted)', fontSize: '9px', display: 'block' }}>EMA 20</span>
                      <strong style={{ fontFamily: 'var(--font-mono)' }}>{ind.ema20?.toFixed(prec) ?? '--'}</strong>
                    </div>
                    <div style={{ background: 'var(--bg-secondary)', padding: '6px', borderRadius: '4px' }}>
                      <span style={{ color: 'var(--text-muted)', fontSize: '9px', display: 'block' }}>VWAP</span>
                      <strong style={{ fontFamily: 'var(--font-mono)' }}>{ind.vwap?.toFixed(prec) ?? '--'}</strong>
                    </div>
                    <div style={{ background: 'var(--bg-secondary)', padding: '6px', borderRadius: '4px' }}>
                      <span style={{ color: 'var(--text-muted)', fontSize: '9px', display: 'block' }}>KILLZONE</span>
                      <strong style={{ fontSize: '10px', color: smc?.killzone ? '#10b981' : 'var(--text-muted)' }}>
                        {smc?.killzone?.name || 'OFF SESSION'}
                      </strong>
                    </div>
                  </div>
                )}
              </div>

              {plan && (
                <div className="card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <h4 style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-cyan)' }}>
                      Calculated Exit &amp; Sizing Plan ({plan.side})
                    </h4>
                    <span className="badge" style={{ background: 'rgba(16,185,129,0.14)', color: '#34d399', fontSize: '10px' }}>{plan.targetR}R</span>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px', fontSize: '11px', fontFamily: 'var(--font-mono)', marginBottom: '8px' }}>
                    <div style={{ padding: '6px', background: 'rgba(6,182,212,0.1)', borderRadius: '4px' }}>
                      <span style={{ fontSize: '9px', color: 'var(--text-muted)', display: 'block' }}>ENTRY</span>
                      <strong style={{ color: '#22d3ee' }}>{plan.entry}</strong>
                    </div>
                    <div style={{ padding: '6px', background: 'rgba(239,68,68,0.1)', borderRadius: '4px' }}>
                      <span style={{ fontSize: '9px', color: 'var(--text-muted)', display: 'block' }}>STOP ({plan.stopSource})</span>
                      <strong style={{ color: '#f87171' }}>{plan.stopLoss}</strong>
                    </div>
                    <div style={{ padding: '6px', background: 'rgba(16,185,129,0.1)', borderRadius: '4px' }}>
                      <span style={{ fontSize: '9px', color: 'var(--text-muted)', display: 'block' }}>TARGET</span>
                      <strong style={{ color: '#34d399' }}>{plan.takeProfit}</strong>
                    </div>
                  </div>

                  {plan.sizing && !plan.sizing.rejected && (
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '8px' }}>
                      1% Risk Size: <strong style={{ color: '#fff' }}>{plan.sizing.lots} units</strong> • Risk: <strong style={{ color: '#ef4444' }}>${plan.sizing.actualRisk}</strong> • Target: <strong style={{ color: '#10b981' }}>${plan.sizing.potentialReward}</strong>
                    </div>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                    <button onClick={() => openTimeMachineWithPlan(selectedSymbol, plan)} className="btn" style={{ fontSize: '11px', padding: '7px' }}>
                      Time Machine 10k
                    </button>
                    <button onClick={() => setActiveTab('PAPER')} className="btn btn-primary" style={{ fontSize: '11px', padding: '7px' }}>
                      Open Order Ticket →
                    </button>
                  </div>
                </div>
              )}

              <div className="card">
                <h4 style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '6px' }}>
                  Technical Evidence ({sig?.reasons?.length || 0} Support / {sig?.contradictions?.length || 0} Opposing)
                </h4>

                {orb && orb.orHigh != null && (
                  <div style={{ padding: '6px 8px', background: 'rgba(245,158,11,0.08)', borderRadius: '4px', fontSize: '11px', marginBottom: '8px', display: 'flex', justifyContent: 'space-between' }}>
                    <span>ORB: <strong style={{ color: orb.triggered ? '#10b981' : '#f59e0b' }}>{orb.status}</strong></span>
                    <span style={{ fontFamily: 'var(--font-mono)' }}>{orb.orLow.toFixed(prec)} – {orb.orHigh.toFixed(prec)}</span>
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', fontSize: '11px', maxHeight: '220px', overflowY: 'auto' }}>
                  {(sig?.reasons || []).map((r, i) => (
                    <div key={`b-${i}`} style={{ padding: '5px 7px', background: 'rgba(16,185,129,0.08)', borderLeft: '2px solid #10b981', borderRadius: '2px' }}>
                      <strong style={{ color: '#34d399', fontSize: '9px' }}>[{r.group}] </strong>{r.text}
                    </div>
                  ))}
                  {(sig?.contradictions || []).map((c, i) => (
                    <div key={`s-${i}`} style={{ padding: '5px 7px', background: 'rgba(239,68,68,0.08)', borderLeft: '2px solid #ef4444', borderRadius: '2px' }}>
                      <strong style={{ color: '#f87171', fontSize: '9px' }}>[{c.group}] </strong>{c.text}
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>
        )}

        {activeTab === 'SCANNER' && (
          <ScannerView
            onSelectSymbol={(sym, tf) => {
              setSelectedSymbol(sym);
              if (tf) setSelectedTimeframe(tf);
              setActiveTab('TERMINAL');
            }}
            onOpenTimeMachine={openTimeMachineWithPlan}
            onNotice={pushToast}
          />
        )}

        {activeTab === 'RESEARCH' && (
          <ResearchView
            candles={candles}
            symbol={selectedSymbol}
            analysis={analysis}
            prefillPlan={tmPrefill}
            onNotice={pushToast}
          />
        )}

        {activeTab === 'PAPER' && (
          <PaperDesk
            selectedSymbol={selectedSymbol}
            analysis={analysis}
            portfolio={paperPortfolio}
            autoTraderStatus={autoTraderStatus}
            onToggleAutoTrader={toggleAutoTrader}
            onRefreshPortfolio={refreshPortfolio}
            onNotice={pushToast}
          />
        )}

        {activeTab === 'REPLAY' && (
          <ReplayView candles={candles} symbol={selectedSymbol} timeframe={selectedTimeframe} onNotice={pushToast} />
        )}

        {activeTab === 'JOURNAL' && <JournalView onNotice={pushToast} />}

        {activeTab === 'MACRO' && <MacroView onNotice={pushToast} />}

        {activeTab === 'NEWS' && <NewsView selectedSymbol={selectedSymbol} onNotice={pushToast} />}

        {activeTab === 'ALERTS' && <AlertsLedgerView onNotice={pushToast} />}

        {activeTab === 'AI_OFFICER' && (
          <AiView selectedSymbol={selectedSymbol} analysis={analysis} />
        )}
      </div>

      {/* Global Toast Notification Stack */}
      {toasts.length > 0 && (
        <div className="toast-stack" role="status" aria-live="polite">
          {toasts.map(t => (
            <div
              key={t.id}
              className="toast"
              style={{
                borderColor: t.type === 'error' ? '#ef4444' : t.type === 'success' ? '#10b981' : 'var(--accent-cyan)'
              }}
            >
              <span>{t.text}</span>
              <button onClick={() => dismissToast(t.id)} aria-label="Dismiss notification" style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '14px' }}>×</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default App;
