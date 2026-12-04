import React, { useState } from 'react';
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
import './styles/terminal.css';

export function App() {
  const [activeTab, setActiveTab] = useState('TERMINAL');
  const [mobilePane, setMobilePane] = useState('CHART'); // CHART | MARKETS | SIGNAL
  const [tmPrefill, setTmPrefill] = useState(null);
  const [copiedBrief, setCopiedBrief] = useState(false);

  const handleCopyAiBrief = async () => {
    try {
      const res = await fetch(`/api/analysis/${encodeURIComponent(selectedSymbol)}/ai-brief?timeframe=${selectedTimeframe}`);
      const json = await res.json();
      if (json.data?.markdown) {
        await navigator.clipboard.writeText(json.data.markdown);
        setCopiedBrief(true);
        setTimeout(() => setCopiedBrief(false), 2500);
      }
    } catch {
      // ignore clipboard errors
    }
  };

  const {
    selectedSymbol,
    setSelectedSymbol,
    selectedTimeframe,
    setSelectedTimeframe,
    watchlist,
    addSymbol,
    candles,
    activeTick,
    analysis,
    loadAnalysis,
    paperPortfolio,
    refreshPortfolio,
    dataHealth,
    wsStatus,
    overlays,
    toggleOverlay
  } = useMarketStore();

  const activeItem = watchlist.find(w => w.symbol === selectedSymbol);
  const dataMode = analysis?.dataMode || activeItem?.dataMode || 'SYNTHETIC';
  const sig = analysis?.signal;
  const plan = sig?.tradePlan;
  const ind = analysis?.indicators;
  const smc = analysis?.smc;
  const orb = analysis?.dayTrader?.orb;
  const prec = analysis?.precision || 2;

  const sigStateColor = sig?.state === 'CONFIRMED'
    ? (sig.direction === 'bear' ? '#ef4444' : '#10b981')
    : sig?.state === 'POTENTIAL' ? '#06b6d4'
    : sig?.state === 'WATCH' ? '#f59e0b' : 'var(--accent-amber)';

  const openTimeMachineWithPlan = (sym, planObj) => {
    setSelectedSymbol(sym);
    setTmPrefill(planObj);
    setActiveTab('RESEARCH');
  };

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
        <div className="nav-scroll">
          {[
            { id: 'TERMINAL', label: 'Live Chart' },
            { id: 'SCANNER', label: 'Scanner' },
            { id: 'RESEARCH', label: 'Time Machine' },
            { id: 'PAPER', label: 'Paper Broker' },
            { id: 'REPLAY', label: 'Replay' },
            { id: 'JOURNAL', label: 'Journal' },
            { id: 'MACRO', label: 'Macro' },
            { id: 'NEWS', label: 'News' },
            { id: 'AI_OFFICER', label: 'AI Officer' }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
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
        </div>

        {/* System Telemetry & Portfolio Pill */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {paperPortfolio && (
            <div
              onClick={() => setActiveTab('PAPER')}
              style={{ fontSize: '11px', padding: '4px 8px', background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '4px', cursor: 'pointer', fontFamily: 'var(--font-mono)' }}
            >
              EQ: <strong>${paperPortfolio.equity.toLocaleString()}</strong>
              {paperPortfolio.positions?.length > 0 && (
                <span style={{ marginLeft: '6px', color: paperPortfolio.unrealizedPnl >= 0 ? '#10b981' : '#ef4444' }}>
                  ({paperPortfolio.unrealizedPnl >= 0 ? `+$${paperPortfolio.unrealizedPnl}` : `-$${Math.abs(paperPortfolio.unrealizedPnl)}`})
                </span>
              )}
            </div>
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

      {/* Mobile Sub-Navigation inside Live Terminal */}
      {activeTab === 'TERMINAL' && (
        <div className="mobile-pane-tabs">
          {[
            { id: 'MARKETS', label: `Markets (${selectedSymbol})` },
            { id: 'CHART', label: `Chart (${selectedTimeframe})` },
            { id: 'SIGNAL', label: `Algo Signal (${sig?.score ?? 0})` }
          ].map(p => (
            <button
              key={p.id}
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
              />
            </section>

            {/* Center Pane: High-DPI Interactive Canvas Chart */}
            <section className={`pane ${mobilePane !== 'CHART' ? 'pane-mobile-hidden' : ''}`} style={{ display: 'flex', flexDirection: 'column' }}>
              <div style={{ padding: '7px 14px', background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', gap: '3px' }}>
                  {['1m', '5m', '15m', '30m', '1H', '4H', '1D'].map((tf) => (
                    <button
                      key={tf}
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

                {/* Overlay Toggles */}
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {[
                    { key: 'ema', label: 'EMA 20/50' },
                    { key: 'bollinger', label: 'BB(20)' },
                    { key: 'rsi', label: 'RSI(14)' },
                    { key: 'smc', label: 'SMC OB/FVG' },
                    { key: 'orb', label: 'ORB Range' },
                    { key: 'plan', label: 'SL/TP Plan' }
                  ].map(ov => (
                    <button
                      key={ov.key}
                      onClick={() => toggleOverlay(ov.key)}
                      style={{
                        padding: '3px 8px',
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
                </div>
              </div>

              <div style={{ flex: 1, minHeight: 0 }}>
                <Chart
                  symbol={selectedSymbol}
                  timeframe={selectedTimeframe}
                  candles={candles}
                  overlays={overlays}
                  analysis={analysis}
                  dataMode={dataMode}
                />
              </div>
            </section>

            {/* Right Pane: Live Algorithmic Signal & Quantitative Analysis Engine */}
            <section className={`pane ${mobilePane !== 'SIGNAL' ? 'pane-mobile-hidden' : ''}`} style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {/* 1. Primary Algo Signal Verdict Card */}
              <div className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                    Live Algo Signal ({selectedTimeframe})
                  </span>
                  <div style={{ display: 'flex', gap: '4px' }}>
                    <button
                      onClick={handleCopyAiBrief}
                      className="btn"
                      style={{ padding: '2px 7px', fontSize: '10px', borderColor: copiedBrief ? '#10b981' : undefined, color: copiedBrief ? '#10b981' : undefined }}
                    >
                      {copiedBrief ? '✓ Copied Brief' : 'Copy AI Brief'}
                    </button>
                    <button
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
                  {/* Confluence progress bar */}
                  <div style={{ height: '5px', background: '#1e293b', borderRadius: '3px', marginTop: '7px', overflow: 'hidden' }}>
                    <div style={{ width: `${sig?.score || 0}%`, height: '100%', background: sigStateColor, transition: 'width 0.3s ease' }} />
                  </div>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '5px', display: 'flex', justifyContent: 'space-between' }}>
                    <span>Trend: <strong style={{ color: '#fff' }}>{analysis?.structure?.trend || '--'}</strong></span>
                    <span>Confidence: <strong>{sig?.confidence ?? 0}%</strong></span>
                    <span>Live: <strong>{activeTick?.price ?? analysis?.currentPrice ?? '--'}</strong></span>
                  </div>
                </div>

                {/* Hard Vetoes if any */}
                {sig?.risks?.length > 0 && (
                  <div style={{ padding: '7px 9px', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.4)', borderRadius: '4px', fontSize: '11px', color: '#fca5a5', marginBottom: '8px' }}>
                    <strong>Notice / Risk Factors:</strong>
                    {sig.risks.slice(0, 2).map((r, i) => <div key={i}>• {r}</div>)}
                  </div>
                )}

                {/* Indicators Telemetry Grid */}
                {ind && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px', fontSize: '11px' }}>
                    <div style={{ background: 'var(--bg-secondary)', padding: '6px', borderRadius: '4px' }}>
                      <span style={{ color: 'var(--text-muted)', fontSize: '9px', display: 'block' }}>RSI (14)</span>
                      <strong style={{ fontFamily: 'var(--font-mono)', color: ind.rsi14 > 70 ? '#ef4444' : ind.rsi14 < 30 ? '#10b981' : '#fff' }}>
                        {ind.rsi14 ?? '--'}
                      </strong>
                    </div>
                    <div style={{ background: 'var(--bg-secondary)', padding: '6px', borderRadius: '4px' }}>
                      <span style={{ color: 'var(--text-muted)', fontSize: '9px', display: 'block' }}>ADX (14)</span>
                      <strong style={{ fontFamily: 'var(--font-mono)' }}>{ind.adx14 ?? '--'}</strong>
                    </div>
                    <div style={{ background: 'var(--bg-secondary)', padding: '6px', borderRadius: '4px' }}>
                      <span style={{ color: 'var(--text-muted)', fontSize: '9px', display: 'block' }}>RVOL / ATR</span>
                      <strong style={{ fontFamily: 'var(--font-mono)' }}>{ind.rvol}x</strong>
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

              {/* 2. Precision Trade Plan & 1-Click Actions */}
              {plan && (
                <div className="card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <h4 style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-cyan)' }}>
                      Calculated Exit & Sizing Plan ({plan.side})
                    </h4>
                    <span className="badge" style={{ background: 'rgba(16,185,129,0.14)', color: '#34d399', fontSize: '10px' }}>
                      {plan.targetR}R
                    </span>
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
                      1% Risk Size: <strong style={{ color: '#fff' }}>{plan.sizing.lots} units</strong> • Risk: <strong style={{ color: '#ef4444' }}>${plan.sizing.actualRisk}</strong> • Reward: <strong style={{ color: '#10b981' }}>${plan.sizing.potentialReward}</strong>
                    </div>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                    <button
                      onClick={() => openTimeMachineWithPlan(selectedSymbol, plan)}
                      className="btn"
                      style={{ fontSize: '11px', padding: '7px' }}
                    >
                      Time Machine 10k
                    </button>
                    <button
                      onClick={() => setActiveTab('PAPER')}
                      className="btn btn-primary"
                      style={{ fontSize: '11px', padding: '7px' }}
                    >
                      Open Order Ticket →
                    </button>
                  </div>
                </div>
              )}

              {/* 3. Opening Range & SMC Evidence Breakdown */}
              <div className="card">
                <h4 style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '6px' }}>
                  Technical & SMC Evidence ({sig?.reasons?.length || 0} Bull / {sig?.contradictions?.length || 0} Bear)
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
                  {(!sig || ((sig.reasons?.length || 0) === 0 && (sig.contradictions?.length || 0) === 0)) && (
                    <div style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>
                      Evaluating incoming candles across 9 independent factor groups...
                    </div>
                  )}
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
          />
        )}

        {activeTab === 'RESEARCH' && (
          <ResearchView
            candles={candles}
            symbol={selectedSymbol}
            analysis={analysis}
            prefillPlan={tmPrefill}
          />
        )}

        {activeTab === 'PAPER' && (
          <PaperDesk
            selectedSymbol={selectedSymbol}
            analysis={analysis}
            portfolio={paperPortfolio}
            onRefreshPortfolio={refreshPortfolio}
          />
        )}

        {activeTab === 'REPLAY' && (
          <ReplayView candles={candles} symbol={selectedSymbol} timeframe={selectedTimeframe} />
        )}

        {activeTab === 'JOURNAL' && <JournalView />}

        {activeTab === 'MACRO' && <MacroView />}

        {activeTab === 'NEWS' && <NewsView selectedSymbol={selectedSymbol} />}

        {activeTab === 'AI_OFFICER' && (
          <AiView selectedSymbol={selectedSymbol} analysis={analysis} />
        )}
      </div>
    </div>
  );
}

export default App;
