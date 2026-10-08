import React, { useState } from 'react';
import { useMarketStore } from './stores/marketStore.js';
import { Watchlist } from './components/Watchlist/Watchlist.jsx';
import { Chart } from './components/Chart/Chart.jsx';
import { ReplayView } from './components/Replay/ReplayView.jsx';
import { ResearchView } from './components/Research/ResearchView.jsx';
import { JournalView } from './components/Journal/JournalView.jsx';
import { MacroView } from './components/Macro/MacroView.jsx';
import { AiView } from './components/Ai/AiView.jsx';
import './styles/terminal.css';

export function App() {
  const [activeTab, setActiveTab] = useState('TERMINAL');
  const {
    selectedSymbol,
    setSelectedSymbol,
    selectedTimeframe,
    setSelectedTimeframe,
    watchlist,
    candles,
    activeTick,
    dataHealth,
    wsStatus,
    overlays,
    toggleOverlay
  } = useMarketStore();

  const activeItem = watchlist.find(w => w.symbol === selectedSymbol);
  const dataMode = activeItem ? activeItem.dataMode : 'SYNTHETIC';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: 'var(--bg-primary)' }}>
      {/* Header */}
      <header className="terminal-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div style={{ width: '12px', height: '12px', background: 'var(--accent-cyan)', borderRadius: '2px' }} />
            <h1 style={{ fontSize: '15px', fontWeight: 700, letterSpacing: '0.8px', textTransform: 'uppercase' }}>
              Antigravity Terminal
            </h1>
          </div>
          <span style={{ fontSize: '11px', color: 'var(--text-muted)', borderLeft: '1px solid var(--border-color)', paddingLeft: '12px' }}>
            Research-Grade Analysis v2.0
          </span>
        </div>

        {/* Navigation Tabs */}
        <div style={{ display: 'flex', gap: '4px' }}>
          {[
            { id: 'TERMINAL', label: 'Terminal (Live)' },
            { id: 'REPLAY', label: 'Replay Studio' },
            { id: 'RESEARCH', label: 'Research Lab' },
            { id: 'JOURNAL', label: 'Trade Journal' },
            { id: 'MACRO', label: 'Macro Intelligence' },
            { id: 'AI_OFFICER', label: 'Grounded AI' }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              style={{
                padding: '6px 12px',
                borderRadius: '4px',
                border: 'none',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                background: activeTab === tab.id ? 'var(--accent-cyan)' : 'transparent',
                color: activeTab === tab.id ? '#000' : 'var(--text-muted)'
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* System & Telemetry Badges */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          {/* WebSocket Status */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-muted)' }}>
            <span
              className="pulse-dot"
              style={{ color: wsStatus === 'connected' ? '#10b981' : wsStatus === 'connecting' ? '#f59e0b' : '#ef4444' }}
            />
            <span style={{ textTransform: 'capitalize' }}>WS: {wsStatus}</span>
          </div>

          {/* Data Health Badge */}
          <div className={dataHealth >= 60 ? 'badge badge-health-high' : 'badge badge-health-warn'}>
            <span>HEALTH:</span>
            <strong>{dataHealth}/100</strong>
          </div>

          {/* Data Mode Provenance Badge */}
          <div className={dataMode === 'LIVE' ? 'badge badge-live' : 'badge badge-synthetic'}>
            <span className="pulse-dot" />
            <span>{dataMode}</span>
          </div>
        </div>
      </header>

      {/* Main Content Workspace by Active Tab */}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {activeTab === 'TERMINAL' && (
          <div className="terminal-layout" style={{ flex: 1, minHeight: 0 }}>
            {/* Left Pane: Watchlist */}
            <section className="pane">
              <Watchlist
                watchlist={watchlist}
                selectedSymbol={selectedSymbol}
                onSelectSymbol={setSelectedSymbol}
              />
            </section>

            {/* Center Pane: Chart & Tools */}
            <section className="pane" style={{ display: 'flex', flexDirection: 'column' }}>
              {/* Timeframe & Overlay Toolbar */}
              <div style={{ padding: '8px 16px', background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', gap: '4px' }}>
                  {['1m', '5m', '15m', '1H', '4H', '1D'].map((tf) => (
                    <button
                      key={tf}
                      onClick={() => setSelectedTimeframe(tf)}
                      style={{
                        padding: '4px 10px',
                        borderRadius: '4px',
                        border: 'none',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        background: selectedTimeframe === tf ? 'var(--accent-cyan)' : 'transparent',
                        color: selectedTimeframe === tf ? '#000' : 'var(--text-muted)'
                      }}
                    >
                      {tf}
                    </button>
                  ))}
                </div>

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    onClick={() => toggleOverlay('ema')}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '4px',
                      border: '1px solid var(--border-color)',
                      fontSize: '11px',
                      cursor: 'pointer',
                      background: overlays.ema ? 'rgba(6, 182, 212, 0.2)' : 'transparent',
                      color: overlays.ema ? 'var(--accent-cyan)' : 'var(--text-muted)'
                    }}
                  >
                    EMA (20)
                  </button>
                  <button
                    onClick={() => toggleOverlay('bollinger')}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '4px',
                      border: '1px solid var(--border-color)',
                      fontSize: '11px',
                      cursor: 'pointer',
                      background: overlays.bollinger ? 'rgba(139, 92, 246, 0.2)' : 'transparent',
                      color: overlays.bollinger ? 'var(--accent-purple)' : 'var(--text-muted)'
                    }}
                  >
                    Bollinger
                  </button>
                </div>
              </div>

              <div style={{ flex: 1, minHeight: 0 }}>
                <Chart
                  symbol={selectedSymbol}
                  timeframe={selectedTimeframe}
                  candles={candles}
                  overlays={overlays}
                  dataMode={dataMode}
                />
              </div>
            </section>

            {/* Right Pane: Advisory & Decision Card */}
            <section className="pane" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', letterSpacing: '0.8px' }}>
                    Trade Advisory Card
                  </h3>
                  <span className="badge" style={{ background: 'rgba(255,255,255,0.06)', color: '#fff' }}>
                    {selectedSymbol}
                  </span>
                </div>

                <div style={{ padding: '12px', background: 'rgba(0,0,0,0.3)', borderRadius: '6px', marginBottom: '12px' }}>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '2px' }}>DEFAULT STANCE</div>
                  <div style={{ fontSize: '18px', fontWeight: 800, color: 'var(--accent-amber)', letterSpacing: '0.5px' }}>
                    NO TRADE (EVALUATING)
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                    Principle P5: Abstention is default. Rigorous confluence required.
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '12px' }}>
                  <div style={{ background: 'var(--bg-secondary)', padding: '8px', borderRadius: '4px' }}>
                    <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '10px' }}>DATA HEALTH</span>
                    <strong style={{ color: dataHealth >= 60 ? '#10b981' : '#ef4444' }}>{dataHealth} / 100</strong>
                  </div>
                  <div style={{ background: 'var(--bg-secondary)', padding: '8px', borderRadius: '4px' }}>
                    <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '10px' }}>PROVENANCE</span>
                    <strong>{dataMode}</strong>
                  </div>
                  <div style={{ background: 'var(--bg-secondary)', padding: '8px', borderRadius: '4px' }}>
                    <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '10px' }}>LATEST TICK</span>
                    <strong style={{ fontFamily: 'var(--font-mono)' }}>
                      {activeTick ? activeTick.price : 'Waiting...'}
                    </strong>
                  </div>
                  <div style={{ background: 'var(--bg-secondary)', padding: '8px', borderRadius: '4px' }}>
                    <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '10px' }}>BARS LOADED</span>
                    <strong style={{ fontFamily: 'var(--font-mono)' }}>{candles.length}</strong>
                  </div>
                </div>
              </div>

              <div className="card">
                <h4 style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '8px', textTransform: 'uppercase' }}>
                  Epistemic Foundations
                </h4>
                <p style={{ fontSize: '11px', lineHeight: '1.5', color: '#cbd5e1' }}>
                  Smart Money Concepts (SMC/ICT) are discretionary frameworks with limited independent academic validation.
                  This platform measures statistical edges empirically and structural point-in-time views prevent repainting.
                </p>
              </div>
            </section>
          </div>
        )}

        {activeTab === 'REPLAY' && (
          <ReplayView candles={candles} symbol={selectedSymbol} timeframe={selectedTimeframe} />
        )}

        {activeTab === 'RESEARCH' && (
          <ResearchView candles={candles} symbol={selectedSymbol} />
        )}

        {activeTab === 'JOURNAL' && (
          <JournalView />
        )}

        {activeTab === 'MACRO' && (
          <MacroView />
        )}

        {activeTab === 'AI_OFFICER' && (
          <AiView />
        )}
      </div>
    </div>
  );
}

export default App;
