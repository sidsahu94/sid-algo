import React, { useState, useEffect, Suspense, lazy } from 'react';
import { useMarketStore } from './stores/marketStore.js';
import { Watchlist } from './components/Watchlist/Watchlist.jsx';
import { Chart } from './components/Chart/Chart.jsx';
import './styles/terminal.css';

const OverviewView = lazy(() => import('./components/Overview/OverviewView.jsx').then(m => ({ default: m.OverviewView })));
const ScannerView = lazy(() => import('./components/Scanner/ScannerView.jsx').then(m => ({ default: m.ScannerView })));
const ReplayView = lazy(() => import('./components/Replay/ReplayView.jsx').then(m => ({ default: m.ReplayView })));
const ResearchView = lazy(() => import('./components/Research/ResearchView.jsx').then(m => ({ default: m.ResearchView })));
const PaperDesk = lazy(() => import('./components/PaperDesk/PaperDesk.jsx').then(m => ({ default: m.PaperDesk })));
const JournalView = lazy(() => import('./components/Journal/JournalView.jsx').then(m => ({ default: m.JournalView })));
const MacroView = lazy(() => import('./components/Macro/MacroView.jsx').then(m => ({ default: m.MacroView })));
const NewsView = lazy(() => import('./components/News/NewsView.jsx').then(m => ({ default: m.NewsView })));
const AiView = lazy(() => import('./components/Ai/AiView.jsx').then(m => ({ default: m.AiView })));
const AlertsLedgerView = lazy(() => import('./components/Alerts/AlertsLedgerView.jsx').then(m => ({ default: m.AlertsLedgerView })));
const SettingsView = lazy(() => import('./components/Settings/SettingsView.jsx').then(m => ({ default: m.SettingsView })));

const TIMEFRAMES = ['1m', '5m', '15m', '30m', '1H', '4H', '1D'];

export function App() {
  const [activeTab, setActiveTab] = useState('TERMINAL');
  const [mobilePane, setMobilePane] = useState('CHART');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [indicatorMenuOpen, setIndicatorMenuOpen] = useState(false);
  const [indicatorFilter, setIndicatorFilter] = useState('');
  const [splitChartMode, setSplitChartMode] = useState(false);
  const [secondarySymbol, setSecondarySymbol] = useState('XAUUSD');
  const [secondaryCandles, setSecondaryCandles] = useState([]);
  const [tmPrefill, setTmPrefill] = useState(null);
  const [paperPrefill, setPaperPrefill] = useState(null);
  const [copiedBrief, setCopiedBrief] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [microstructure, setMicrostructure] = useState(null);
  const [mtfMatrix, setMtfMatrix] = useState(null);
  const [liquidityWalls, setLiquidityWalls] = useState(null);
  const [tradeMarkers, setTradeMarkers] = useState(null);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [isInstalledPwa, setIsInstalledPwa] = useState(() =>
    typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)')?.matches || window.navigator?.standalone === true)
  );
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [authError, setAuthError] = useState('');

  const {
    selectedSymbol,
    setSelectedSymbol,
    selectedTimeframe,
    setSelectedTimeframe,
    userPrefs,
    updateUserPrefs,
    toggleFavoriteSymbol,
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
    executionState,
    refreshExecutionState,
    setOperatingMode,
    authState,
    loginOperator,
    logoutOperator,
    unreadAlerts,
    setUnreadAlerts,
    dataHealth,
    wsStatus,
    lastMessageTs,
    overlays,
    toggleOverlay,
    toasts,
    pushToast,
    dismissToast,
    theme,
    toggleTheme,
    chatMessages,
    setChatMessages
  } = useMarketStore();

  useEffect(() => {
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const onAppInstalled = () => {
      setIsInstalledPwa(true);
      setInstallPrompt(null);
      setInstallModalOpen(false);
      pushToast('Sid Algo Terminal installed on your device!', 'success');
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, [pushToast]);

  const handleInstallAppClick = async () => {
    if (installPrompt) {
      installPrompt.prompt();
      const choice = await installPrompt.userChoice.catch(() => null);
      if (choice?.outcome === 'accepted') {
        setInstallPrompt(null);
      }
      return;
    }
    setInstallModalOpen(true);
  };

  useEffect(() => {
    if (!splitChartMode) return;
    fetch(`/api/candles/${encodeURIComponent(secondarySymbol)}?timeframe=${selectedTimeframe}&limit=150`)
      .then(r => r.json())
      .then(j => { if (j.data) setSecondaryCandles(j.data); })
      .catch(() => {});
  }, [splitChartMode, secondarySymbol, selectedTimeframe]);

  // Global keyboard shortcuts: Ctrl+K (Symbol Search) + Alt+1..6 (Timeframe Switch)
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(prev => !prev);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setStatusMenuOpen(false);
        setMobileNavOpen(false);
        setIndicatorMenuOpen(false);
        setAuthModalOpen(false);
        setInstallModalOpen(false);
      } else if (e.altKey && activeTab === 'TERMINAL') {
        const idx = Number(e.key) - 1;
        if (idx >= 0 && idx < TIMEFRAMES.length) {
          e.preventDefault();
          setSelectedTimeframe(TIMEFRAMES[idx]);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeTab, setSelectedTimeframe]);

  // Poll L2 OrderBook, Liquidity Walls, MTF Matrix & Trade Markers only on TERMINAL
  useEffect(() => {
    if (activeTab !== 'TERMINAL') return;
    let active = true;
    const item = watchlist.find(w => w.symbol === selectedSymbol);
    const isCrypto = item?.assetClass === 'CRYPTO' || /USDT$|BTC|ETH|SOL|XRP|BNB|DOGE|AVAX|ADA|LINK|SUI/i.test(selectedSymbol);

    const fetchLiveDetails = () => {
      if (isCrypto) {
        fetch(`/api/market/${encodeURIComponent(selectedSymbol)}/microstructure`)
          .then(r => r.json())
          .then(j => { if (active) setMicrostructure(j.data || null); })
          .catch(() => {});
        fetch(`/api/market/${encodeURIComponent(selectedSymbol)}/liquidity-walls`)
          .then(r => r.json())
          .then(j => { if (active) setLiquidityWalls(j.data || null); })
          .catch(() => {});
      } else {
        setMicrostructure(null);
        setLiquidityWalls(null);
      }
      fetch(`/api/analysis/${encodeURIComponent(selectedSymbol)}/mtf-matrix`)
        .then(r => r.json())
        .then(j => { if (active) setMtfMatrix(j.data || null); })
        .catch(() => {});
      fetch(`/api/trades/chart-markers/${encodeURIComponent(selectedSymbol)}`, { credentials: 'include' })
        .then(r => (r.ok ? r.json() : null))
        .then(j => { if (active) setTradeMarkers(j?.data || null); })
        .catch(() => {});
    };

    fetchLiveDetails();
    const timer = setInterval(fetchLiveDetails, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [selectedSymbol, activeTab, watchlist]);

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

  // Clarified Execution Status Label (strictly separated from Market Data feed status)
  const opMode = executionState?.operatingMode || 'ANALYSIS_ONLY';
  const envMode = executionState?.environment || 'PAPER';
  const executionStatusLabel = envMode === 'LIVE'
    ? 'LIVE AUTHORIZED'
    : opMode === 'ANALYSIS_ONLY'
      ? 'ANALYSIS ONLY'
      : opMode === 'MANUAL'
        ? 'PAPER · MANUAL'
        : 'PAPER · AUTO';

  const marketFeedLabel = wsStatus !== 'connected'
    ? 'WS RECONNECTING'
    : dataMode === 'LIVE' && dataHealth >= 60
      ? `DATA LIVE · H:${dataHealth}`
      : dataHealth < 60 && dataMode === 'LIVE'
        ? `STALE · H:${dataHealth}`
        : `DATA ${dataMode}`;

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
    { id: 'OVERVIEW', label: 'Overview' },
    { id: 'TERMINAL', label: 'Terminal' },
    { id: 'SCANNER', label: 'Scanner' },
    { id: 'NEWS', label: 'News & Cal' },
    { id: 'PAPER', label: 'Paper Desk' },
    { id: 'RESEARCH', label: 'Time Machine' },
    { id: 'REPLAY', label: 'Replay' },
    { id: 'JOURNAL', label: 'Journal' },
    { id: 'MACRO', label: 'Macro' },
    { id: 'ALERTS', label: unreadAlerts > 0 ? `Alerts (${unreadAlerts})` : 'Alerts' },
    { id: 'AI_OFFICER', label: 'AI Officer' },
    { id: 'SETTINGS', label: 'Settings' }
  ];

  const indicatorRows = ind ? [
    { key: 'RSI (14)', val: ind.rsi14 ?? '--', color: ind.rsi14 > 70 ? '#ef4444' : ind.rsi14 < 30 ? '#10b981' : '#fff' },
    { key: 'Support / Res', val: `${analysis?.structure?.nearestSupport?.level?.toFixed(prec) ?? '--'} / ${analysis?.structure?.nearestResistance?.level?.toFixed(prec) ?? '--'}` },
    { key: 'RVOL / ADX', val: `${ind.rvol ?? '--'}x / ${ind.adx14 ?? '--'}` },
    { key: 'EMA (20)', val: ind.ema20?.toFixed(prec) ?? '--' },
    { key: 'VWAP', val: ind.vwap?.toFixed(prec) ?? '--' },
    { key: 'Supertrend', val: ind.supertrendDir ? `${ind.supertrendDir.toUpperCase()} (${ind.supertrendLevel ?? '--'})` : '--', color: ind.supertrendDir === 'bull' ? '#10b981' : '#ef4444' },
    { key: 'MFI / CCI', val: `${ind.mfi14 ?? '--'} / ${ind.cci20 ?? '--'}` },
    { key: 'HMA (16) / CMF', val: `${ind.hma16 ?? '--'} / ${ind.cmf20 ?? '--'}` },
    { key: 'SAR / Pivot PP', val: `${ind.parabolicSarDir?.toUpperCase() || '--'} / ${analysis?.structure?.pivots?.pp ?? '--'}` },
    { key: 'PDH / PDL', val: `${analysis?.structure?.sessionLevels?.pdh?.toFixed(prec) ?? '--'} / ${analysis?.structure?.sessionLevels?.pdl?.toFixed(prec) ?? '--'}` }
  ].filter(r => !indicatorFilter.trim() || r.key.toLowerCase().includes(indicatorFilter.toLowerCase())) : [];

  return (
    <div className="app-shell">
      {/* Clean Responsive Top Header */}
      <header className="terminal-header" style={{ position: 'relative' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            className="btn mobile-menu-btn"
            aria-label="Toggle workspace menu"
            onClick={() => setMobileNavOpen(!mobileNavOpen)}
            style={{ padding: '4px 8px', fontSize: '13px' }}
          >
            ☰
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
            <div style={{ width: '9px', height: '9px', background: 'var(--accent-cyan)', borderRadius: '2px', boxShadow: '0 0 8px var(--accent-cyan)' }} />
            <h1 style={{ fontSize: '13px', fontWeight: 800, letterSpacing: '0.8px', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>
              Sid Algo
            </h1>
          </div>
          <button
            onClick={() => setSearchOpen(true)}
            className="btn"
            style={{ fontSize: '11px', padding: '3px 8px', fontFamily: 'var(--font-mono)' }}
            title="Switch or Search Instrument (Ctrl+K)"
          >
            {selectedSymbol} ▾
          </button>
        </div>

        {/* Desktop Workspace Navigation Tabs */}
        <nav role="tablist" aria-label="Workspace navigation" className="nav-scroll nav-scroll-desktop">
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
                padding: '5px 9px',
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

        {/* Clarified Execution + Market Feed Pills, App Install & Operator Unlock */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          {!isInstalledPwa && (
            <button
              onClick={handleInstallAppClick}
              className="btn"
              style={{ fontSize: '10px', padding: '3px 8px', borderColor: 'rgba(16,185,129,0.5)', color: '#34d399' }}
              title="Install Sid Algo Terminal as a standalone app on Windows, macOS, Linux, Android or iOS"
            >
              ⬇ Install App
            </button>
          )}
          {authState?.authRequired && (
            <button
              onClick={() => (authState.authenticated ? logoutOperator() : setAuthModalOpen(true))}
              className="btn"
              style={{
                fontSize: '10px',
                padding: '3px 8px',
                borderColor: authState.authenticated ? '#10b981' : '#f59e0b',
                color: authState.authenticated ? '#34d399' : '#fbbf24'
              }}
              title={authState.authenticated ? 'Operator session unlocked (click to lock)' : 'Operator login required for mutating/execution controls'}
            >
              {authState.authenticated ? '🔓 Unlocked' : '🔒 Unlock'}
            </button>
          )}
          <span
            className={dataMode === 'LIVE' && dataHealth >= 60 ? 'badge badge-live' : 'badge badge-synthetic'}
            style={{ fontSize: '10px', padding: '3px 7px' }}
            title="Market data connection & health score (distinct from order execution)"
          >
            <span className="pulse-dot" />
            <span>{marketFeedLabel}</span>
          </span>

          <button
            onClick={() => setStatusMenuOpen(!statusMenuOpen)}
            className="btn"
            style={{
              fontSize: '10px',
              padding: '3px 8px',
              borderColor: envMode === 'LIVE' ? '#ef4444' : opMode === 'ANALYSIS_ONLY' ? '#fbbf24' : 'rgba(6,182,212,0.5)',
              color: envMode === 'LIVE' ? '#f87171' : opMode === 'ANALYSIS_ONLY' ? '#fbbf24' : '#22d3ee'
            }}
            title="Execution status, equity & quick system controls"
          >
            {executionStatusLabel} ▾
          </button>
        </div>

        {/* Account, Mode & System Popover */}
        {statusMenuOpen && (
          <div style={{ position: 'absolute', right: '14px', top: '100%', width: '280px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '8px', padding: '12px', zIndex: 5000, boxShadow: '0 14px 30px rgba(0,0,0,0.6)', display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '11px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>Execution Environment</strong>
              <span style={{ color: '#22d3ee', fontWeight: 700 }}>{envMode} (LIVE LOCKED)</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Operating Mode</span>
              <select
                aria-label="Execution Operating Mode"
                value={opMode}
                onChange={(e) => setOperatingMode(e.target.value)}
                style={{ padding: '3px 5px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '11px' }}
              >
                <option value="ANALYSIS_ONLY">ANALYSIS ONLY</option>
                <option value="MANUAL">MANUAL DESK</option>
                <option value="AUTOMATED">AUTOMATED PAPER</option>
              </select>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Paper Equity</span>
              <strong style={{ fontFamily: 'var(--font-mono)' }}>${(paperPortfolio?.equity ?? 25000).toLocaleString()}</strong>
            </div>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button onClick={toggleAutoTrader} className="btn" style={{ flex: 1, fontSize: '10px', color: botEnabled ? '#34d399' : '#fbbf24' }}>
                Bot: {botEnabled ? 'ACTIVE' : 'PAUSED'}
              </button>
              <button onClick={toggleTheme} className="btn" style={{ flex: 1, fontSize: '10px' }}>
                Theme: {theme.toUpperCase()}
              </button>
            </div>
            <button onClick={() => { setActiveTab('SETTINGS'); setStatusMenuOpen(false); }} className="btn btn-primary" style={{ fontSize: '11px' }}>
              Open Customization &amp; Risk Settings
            </button>
          </div>
        )}
      </header>

      {/* Responsive Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div style={{ background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)', padding: '10px', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
          {tabs.map(tab => (
            <button
              key={tab.id}
              onClick={() => {
                setActiveTab(tab.id);
                setMobileNavOpen(false);
                if (tab.id === 'ALERTS') setUnreadAlerts(0);
              }}
              className="btn"
              style={{
                fontSize: '11px',
                padding: '7px 4px',
                background: activeTab === tab.id ? 'var(--accent-cyan)' : 'var(--bg-card)',
                color: activeTab === tab.id ? '#030712' : 'var(--text-main)'
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {/* Non-LIVE / Degraded / Offline Data Banner */}
      {(dataMode !== 'LIVE' || dataHealth < 60) && (
        <div style={{ padding: '4px 14px', background: 'rgba(245,158,11,0.14)', borderBottom: '1px solid rgba(245,158,11,0.3)', fontSize: '11px', color: '#fbbf24' }}>
          <strong>Data Notice:</strong> {selectedSymbol} feed is <code>{dataMode === 'LIVE' && dataHealth < 60 ? 'STALE' : dataMode}</code> (Health {dataHealth}/100). Live auto-execution remains gated.
        </div>
      )}

      {/* Mobile Sub-Navigation inside Live Terminal */}
      {activeTab === 'TERMINAL' && (
        <div className="mobile-pane-tabs" role="tablist" aria-label="Mobile pane switcher">
          {[
            { id: 'MARKETS', label: `Markets (${selectedSymbol})` },
            { id: 'CHART', label: `Chart (${selectedTimeframe})` },
            { id: 'SIGNAL', label: `Decision (${sig?.score ?? 0})` }
          ].map(p => (
            <button
              key={p.id}
              role="tab"
              aria-selected={mobilePane === p.id}
              onClick={() => setMobilePane(p.id)}
              className={`mobile-pane-btn ${mobilePane === p.id ? 'active' : ''}`}
            >
              {p.label}
            </button>
          ))}
        </div>
      )}

      {/* Workspace Body */}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <Suspense fallback={<div style={{ padding: '24px', color: 'var(--text-muted)', fontSize: '12px' }}>Loading workspace module...</div>}>
          {activeTab === 'OVERVIEW' && (
            <OverviewView
              watchlist={watchlist}
              selectedSymbol={selectedSymbol}
              analysis={analysis}
              paperPortfolio={paperPortfolio}
              executionState={executionState}
              userPrefs={userPrefs}
              onSelectInstrument={(sym) => { setSelectedSymbol(sym); setActiveTab('TERMINAL'); }}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'TERMINAL' && (
            <div className="terminal-layout">
              <section className={`pane ${mobilePane !== 'MARKETS' ? 'pane-mobile-hidden' : ''}`}>
                <Watchlist
                  watchlist={watchlist}
                  selectedSymbol={selectedSymbol}
                  onSelectSymbol={(sym) => { setSelectedSymbol(sym); setMobilePane('CHART'); }}
                  onAddSymbol={addSymbol}
                  onRemoveSymbol={removeSymbol}
                />
              </section>

              <section className={`pane ${mobilePane !== 'CHART' ? 'pane-mobile-hidden' : ''}`} style={{ display: 'flex', flexDirection: 'column', position: 'relative' }}>
                <div style={{ padding: '6px 12px', background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                  <div style={{ display: 'flex', gap: '3px', flexWrap: 'wrap', alignItems: 'center' }}>
                    {TIMEFRAMES.map((tf) => (
                      <button
                        key={tf}
                        aria-pressed={selectedTimeframe === tf}
                        onClick={() => setSelectedTimeframe(tf)}
                        style={{
                          padding: '4px 8px', borderRadius: '3px', border: 'none', fontSize: '11px', fontWeight: 700, cursor: 'pointer',
                          background: selectedTimeframe === tf ? 'var(--accent-cyan)' : 'transparent',
                          color: selectedTimeframe === tf ? '#000' : 'var(--text-muted)'
                        }}
                      >
                        {tf}
                      </button>
                    ))}
                  </div>

                  <div style={{ display: 'flex', gap: '5px', alignItems: 'center', position: 'relative' }}>
                    <select
                      aria-label="Trading style"
                      value={userPrefs.tradingStyle}
                      onChange={(e) => updateUserPrefs({ tradingStyle: e.target.value })}
                      style={{ padding: '3px 6px', fontSize: '10px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}
                    >
                      <option value="SCALPING">Scalping</option>
                      <option value="INTRADAY">Intraday</option>
                      <option value="SWING">Swing</option>
                      <option value="POSITION">Position</option>
                    </select>
                    <button onClick={() => setIndicatorMenuOpen(!indicatorMenuOpen)} className="btn" style={{ padding: '3px 8px', fontSize: '10px' }}>
                      Indicators ({Object.values(overlays).filter(Boolean).length}) ▾
                    </button>
                    <button
                      onClick={() => setSplitChartMode(!splitChartMode)}
                      className="btn"
                      style={{ padding: '3px 7px', fontSize: '10px', borderColor: splitChartMode ? 'var(--accent-cyan)' : undefined }}
                    >
                      {splitChartMode ? '1x1' : '1x2 Split'}
                    </button>
                    {indicatorMenuOpen && (
                      <div style={{ position: 'absolute', right: 0, top: '30px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '10px', zIndex: 2000, width: '190px', display: 'flex', flexDirection: 'column', gap: '6px', boxShadow: '0 8px 20px rgba(0,0,0,0.5)' }}>
                        {[
                          { key: 'ema', label: 'EMA (20/50)' },
                          { key: 'sr', label: 'Support / Resistance' },
                          { key: 'bollinger', label: 'Bollinger Bands' },
                          { key: 'rsi', label: 'RSI Pane' },
                          { key: 'smc', label: 'SMC / OrderBlocks' },
                          { key: 'orb', label: 'Opening Range (ORB)' },
                          { key: 'plan', label: 'Entry / SL / TP Plan' }
                        ].map(ov => (
                          <label key={ov.key} style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '11px', cursor: 'pointer' }}>
                            <input type="checkbox" checked={Boolean(overlays[ov.key])} onChange={() => toggleOverlay(ov.key)} />
                            {ov.label}
                          </label>
                        ))}
                      </div>
                    )}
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
                      dataHealth={dataHealth}
                      chartPrefs={userPrefs}
                      activePositions={paperPortfolio?.positions || []}
                      pendingOrders={paperPortfolio?.pendingOrders || []}
                      tradeMarkers={tradeMarkers?.closed || []}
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
                          chartPrefs={userPrefs}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </section>

              {/* Right Pane: Hierarchical Decision First + Expandable Technical Details */}
              <section className={`pane ${mobilePane !== 'SIGNAL' ? 'pane-mobile-hidden' : ''}`} style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div className="card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                      Algo Decision ({selectedSymbol} · {selectedTimeframe})
                    </span>
                    <div style={{ display: 'flex', gap: '4px' }}>
                      <button onClick={() => toggleFavoriteSymbol(selectedSymbol)} className="btn" style={{ padding: '2px 7px', fontSize: '10px' }} title="Toggle favorite">
                        {userPrefs.favoriteSymbols?.includes(selectedSymbol) ? '★' : '☆'}
                      </button>
                      <button aria-label="Copy AI Brief" onClick={handleCopyAiBrief} className="btn" style={{ padding: '2px 7px', fontSize: '10px' }}>
                        {copiedBrief ? '✓' : 'Brief'}
                      </button>
                      <button aria-label="Recalculate analysis" onClick={() => loadAnalysis(selectedSymbol, selectedTimeframe, true)} className="btn" style={{ padding: '2px 7px', fontSize: '10px' }}>
                        ↻
                      </button>
                    </div>
                  </div>

                  {/* Headline Decision Card */}
                  <div style={{ padding: '12px', background: 'rgba(0,0,0,0.35)', borderRadius: '6px', borderLeft: `4px solid ${sigStateColor}`, marginBottom: '10px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                      <div style={{ fontSize: '18px', fontWeight: 800, color: sigStateColor }}>
                        {sig ? `${sig.state}${sig.direction !== 'neutral' ? ` · ${sig.direction.toUpperCase()}` : ''}` : 'ANALYZING...'}
                      </div>
                      <div style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', fontWeight: 700 }}>
                        {sig?.score ?? 0}/100
                      </div>
                    </div>
                    <div style={{ height: '5px', background: '#1e293b', borderRadius: '3px', marginTop: '7px', overflow: 'hidden' }}>
                      <div style={{ width: `${sig?.score || 0}%`, height: '100%', background: sigStateColor, transition: 'width 0.3s ease' }} />
                    </div>
                    <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '6px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px' }}>
                      <span title="Weighted factor confluence capped against correlated indicator inflation">Trend: <strong style={{ color: '#fff' }}>{analysis?.structure?.trend || '--'}</strong></span>
                      <span>HTF: <strong style={{ color: '#22d3ee' }}>{analysis?.htfBias?.bias?.toUpperCase() || 'N/A'}</strong></span>
                      <span title="Heuristic agreement index (not a calibrated empirical win probability)">Est. Confidence: <strong>{sig?.confidence ?? 0}%</strong></span>
                    </div>
                  </div>

                  {/* Primary Explanation: Why this decision? */}
                  {(sig?.risks?.length > 0 || sig?.contradictions?.length > 0) && (
                    <div style={{ padding: '8px 10px', background: 'rgba(245,158,11,0.09)', border: '1px solid rgba(245,158,11,0.3)', borderRadius: '5px', fontSize: '11px', marginBottom: '8px' }}>
                      <strong style={{ color: '#fbbf24' }}>{sig?.state === 'NO_TRADE' ? 'Why No Trade:' : 'Key Risks / Contradictions:'}</strong>
                      {(sig?.risks || []).slice(0, 2).map((r, i) => <div key={`rk-${i}`}>• {r}</div>)}
                      {(sig?.contradictions || []).slice(0, 2).map((c, i) => <div key={`ct-${i}`}>• [{c.group}] {c.text}</div>)}
                    </div>
                  )}

                  {plan && (
                    <div style={{ padding: '10px', background: 'var(--bg-secondary)', borderRadius: '5px', marginBottom: '8px', border: '1px solid var(--border-color)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '6px' }}>
                        <strong>Plan: {plan.side}</strong>
                        <span style={{ color: 'var(--accent-cyan)' }}>RRR {plan.targetR}R ({userPrefs.riskProfile})</span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px', fontSize: '11px', fontFamily: 'var(--font-mono)', marginBottom: '8px' }}>
                        <div><span style={{ fontSize: '9px', color: 'var(--text-muted)', display: 'block' }}>ENTRY</span>{plan.entry}</div>
                        <div><span style={{ fontSize: '9px', color: '#f87171', display: 'block' }}>STOP LOSS</span>{plan.stopLoss}</div>
                        <div><span style={{ fontSize: '9px', color: '#34d399', display: 'block' }}>TARGET</span>{plan.takeProfit}</div>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                        <button onClick={() => openTimeMachineWithPlan(selectedSymbol, plan)} className="btn" style={{ fontSize: '11px', padding: '5px' }}>Time Machine</button>
                        <button onClick={() => setActiveTab('PAPER')} className="btn btn-primary" style={{ fontSize: '11px', padding: '5px' }}>Paper Ticket →</button>
                      </div>
                    </div>
                  )}

                  {/* Expandable Technical Indicators (Searchable) */}
                  <details style={{ marginTop: '6px' }}>
                    <summary style={{ cursor: 'pointer', fontSize: '11px', fontWeight: 700, color: 'var(--accent-cyan)', padding: '5px 0' }}>
                      Technical Indicators ({indicatorRows.length})
                    </summary>
                    <input
                      aria-label="Search indicators"
                      value={indicatorFilter}
                      onChange={(e) => setIndicatorFilter(e.target.value)}
                      placeholder="Filter indicator..."
                      style={{ width: '100%', padding: '4px 7px', fontSize: '11px', marginBottom: '6px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}
                    />
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px', fontSize: '11px' }}>
                      {indicatorRows.map(row => (
                        <div key={row.key} style={{ background: 'var(--bg-secondary)', padding: '5px 7px', borderRadius: '4px' }}>
                          <span style={{ color: 'var(--text-muted)', fontSize: '9px', display: 'block' }}>{row.key}</span>
                          <strong style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: row.color || 'var(--text-main)' }}>{row.val}</strong>
                        </div>
                      ))}
                    </div>
                  </details>

                  {/* Expandable Structure, SMC & Reasoning Evidence */}
                  <details style={{ marginTop: '6px' }}>
                    <summary style={{ cursor: 'pointer', fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', padding: '5px 0' }}>
                      Supporting Reasons &amp; SMC Evidence ({sig?.reasons?.length || 0})
                    </summary>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', marginTop: '4px' }}>
                      {orb && orb.orHigh != null && (
                        <div style={{ padding: '4px 7px', background: 'rgba(245,158,11,0.08)', borderRadius: '4px' }}>
                          ORB: <strong>{orb.status}</strong> ({orb.orLow.toFixed(prec)}–{orb.orHigh.toFixed(prec)})
                        </div>
                      )}
                      {(sig?.reasons || []).map((r, i) => (
                        <div key={`rs-${i}`} style={{ padding: '4px 7px', background: 'rgba(16,185,129,0.08)', borderLeft: '2px solid #10b981' }}>
                          <strong style={{ color: '#34d399', fontSize: '9px' }}>[{r.group}] </strong>{r.text}
                        </div>
                      ))}
                    </div>
                  </details>
                </div>

                {microstructure?.available && (
                  <div className="card" style={{ padding: '10px 12px', fontSize: '11px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--accent-cyan)' }}>L2 Depth ({microstructure.source})</span>
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: microstructure.imbalancePct >= 0 ? '#10b981' : '#ef4444' }}>
                        Imbal: {microstructure.imbalancePct}%
                      </span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px', fontFamily: 'var(--font-mono)' }}>
                      <div><span style={{ fontSize: '9px', color: 'var(--text-muted)', display: 'block' }}>BID/ASK</span>{microstructure.bestBid} / {microstructure.bestAsk}</div>
                      <div><span style={{ fontSize: '9px', color: 'var(--text-muted)', display: 'block' }}>SPREAD</span>{microstructure.spread}</div>
                      <div><span style={{ fontSize: '9px', color: 'var(--text-muted)', display: 'block' }}>OI / VOL</span>{microstructure.openInterest != null ? Math.round(microstructure.openInterest).toLocaleString() : (microstructure.spotVolume24h != null ? Math.round(microstructure.spotVolume24h).toLocaleString() : '--')}</div>
                    </div>
                  </div>
                )}

                {Array.isArray(mtfMatrix?.matrix) && mtfMatrix.matrix.length > 0 && (
                  <div className="card" style={{ padding: '10px 12px', fontSize: '11px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '5px' }}>
                      <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--accent-cyan)', textTransform: 'uppercase' }}>MTF Alignment</span>
                      <span style={{ fontSize: '10px', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                        {mtfMatrix.consensus || 'MIXED'} ({Math.round((mtfMatrix.matrix.filter(m => m.direction === 'bull' || m.direction === 'bear').length / mtfMatrix.matrix.length) * 100)}% directional)
                      </span>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '4px', fontFamily: 'var(--font-mono)', fontSize: '10px' }}>
                      {mtfMatrix.matrix.slice(0, 5).map((info) => {
                        const isBull = info.direction === 'bull' || info.trend === 'UPTREND';
                        const isBear = info.direction === 'bear' || info.trend === 'DOWNTREND';
                        return (
                          <div key={info.timeframe} style={{ padding: '4px', background: 'var(--bg-secondary)', borderRadius: '3px', textAlign: 'center' }} title={`${info.timeframe}: ${info.trend} (${info.signalState})`}>
                            <div style={{ color: 'var(--text-muted)', fontSize: '9px' }}>{info.timeframe}</div>
                            <div style={{ fontWeight: 700, color: isBull ? '#10b981' : isBear ? '#ef4444' : '#f59e0b' }}>
                              {info.score ?? '--'}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {liquidityWalls?.available && ((liquidityWalls.bidWalls?.length || 0) > 0 || (liquidityWalls.askWalls?.length || 0) > 0) && (
                  <div className="card" style={{ padding: '10px 12px', fontSize: '11px' }}>
                    <div style={{ fontSize: '10px', fontWeight: 700, color: 'var(--accent-amber)', textTransform: 'uppercase', marginBottom: '4px' }}>
                      Liquidity Walls ({liquidityWalls.source})
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', fontFamily: 'var(--font-mono)', fontSize: '10px' }}>
                      <div>
                        <span style={{ color: '#10b981', fontSize: '9px', display: 'block' }}>TOP BID WALL</span>
                        {liquidityWalls.bidWalls?.[0] ? `${liquidityWalls.bidWalls[0].price} (${Number(liquidityWalls.bidWalls[0].notionalUsd).toLocaleString()})` : '--'}
                      </div>
                      <div>
                        <span style={{ color: '#ef4444', fontSize: '9px', display: 'block' }}>TOP ASK WALL</span>
                        {liquidityWalls.askWalls?.[0] ? `${liquidityWalls.askWalls[0].price} (${Number(liquidityWalls.askWalls[0].notionalUsd).toLocaleString()})` : '--'}
                      </div>
                    </div>
                  </div>
                )}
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
              onSendToPaperDesk={(sym, planObj) => {
                setSelectedSymbol(sym);
                setPaperPrefill({ symbol: sym, ...planObj, _nonce: Date.now() });
                setActiveTab('PAPER');
              }}
              onNotice={pushToast}
            />
          )}

          {activeTab === 'RESEARCH' && <ResearchView candles={candles} symbol={selectedSymbol} analysis={analysis} prefillPlan={tmPrefill} onNotice={pushToast} />}
          {activeTab === 'PAPER' && <PaperDesk selectedSymbol={selectedSymbol} analysis={analysis} portfolio={paperPortfolio} autoTraderStatus={autoTraderStatus} executionState={executionState} wsStatus={wsStatus} lastMessageTs={lastMessageTs} prefillTicket={paperPrefill} onSetOperatingMode={setOperatingMode} onToggleAutoTrader={toggleAutoTrader} onRefreshPortfolio={refreshPortfolio} onNotice={pushToast} />}
          {activeTab === 'REPLAY' && <ReplayView candles={candles} symbol={selectedSymbol} timeframe={selectedTimeframe} onNotice={pushToast} />}
          {activeTab === 'JOURNAL' && <JournalView onNotice={pushToast} />}
          {activeTab === 'MACRO' && <MacroView onNotice={pushToast} />}
          {activeTab === 'NEWS' && <NewsView selectedSymbol={selectedSymbol} candles={candles} onNotice={pushToast} />}
          {activeTab === 'ALERTS' && <AlertsLedgerView onNotice={pushToast} />}
          {activeTab === 'AI_OFFICER' && <AiView selectedSymbol={selectedSymbol} analysis={analysis} chatMessages={chatMessages} setChatMessages={setChatMessages} />}
          {activeTab === 'SETTINGS' && (
            <SettingsView
              theme={theme}
              onToggleTheme={toggleTheme}
              userPrefs={userPrefs}
              onUpdatePrefs={updateUserPrefs}
              executionState={executionState}
              onSetOperatingMode={setOperatingMode}
              onSwitchEnvironment={async (environment, broker) => {
                const res = await fetch('/api/execution/environment', {
                  method: 'POST',
                  credentials: 'include',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ environment, broker, confirmLiveUnlock: environment === 'LIVE' })
                });
                if (res.status === 401) {
                  window.dispatchEvent(new CustomEvent('sid:auth-required'));
                  return { message: 'Operator authentication required' };
                }
                const json = await res.json();
                await refreshExecutionState();
                if (!res.ok) {
                  pushToast(json.error?.message || 'Environment update blocked', 'error');
                  return { message: json.error?.message || 'Blocked' };
                }
                pushToast(`Execution environment set to ${json.data?.environment}`, 'info');
                return { message: `Environment: ${json.data?.environment}` };
              }}
              onResetDefaults={() => updateUserPrefs({
                tradingStyle: 'INTRADAY',
                riskProfile: 'MODERATE',
                signalPreference: 'BOTH',
                accentColor: '#06b6d4',
                density: 'COMFORTABLE',
                bullColor: '#10b981',
                bearColor: '#ef4444',
                showGrid: true,
                showVolume: true
              })}
            />
          )}
        </Suspense>
      </div>

      {/* Global Ctrl+K Search Modal with Favorites & Recents */}
      {searchOpen && (
        <div className="modal-backdrop" onClick={() => setSearchOpen(false)}>
          <div className="modal-panel" style={{ maxWidth: '480px' }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <h3 style={{ fontSize: '14px', fontWeight: 700 }}>Instrument Selector &amp; Search</h3>
              <button onClick={() => setSearchOpen(false)} className="btn" style={{ padding: '2px 8px' }}>Esc</button>
            </div>
            {(userPrefs.favoriteSymbols?.length > 0) && (
              <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginBottom: '8px' }}>
                {userPrefs.favoriteSymbols.map(f => (
                  <button key={f} onClick={() => { setSelectedSymbol(f); setSearchOpen(false); }} className="btn" style={{ fontSize: '10px', padding: '2px 7px' }}>★ {f}</button>
                ))}
              </div>
            )}
            <input
              autoFocus
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value.toUpperCase())}
              onKeyDown={async (e) => {
                if (e.key === 'Enter' && searchQuery.trim()) {
                  const target = searchQuery.trim();
                  if (!watchlist.some(w => w.symbol === target)) await addSymbol(target);
                  setSelectedSymbol(target);
                  setSearchQuery('');
                  setSearchOpen(false);
                }
              }}
              placeholder="Search BTCUSDT, XAUUSD, XAGUSD, EURUSD, SOLUSDT + Enter"
              style={{ width: '100%', padding: '9px 11px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--accent-cyan)', borderRadius: '4px', marginBottom: '10px', fontSize: '12px' }}
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '240px', overflowY: 'auto' }}>
              {watchlist.filter(w => !searchQuery || w.symbol.includes(searchQuery) || (w.name || '').toUpperCase().includes(searchQuery)).map(w => (
                <button
                  key={w.symbol}
                  onClick={() => {
                    setSelectedSymbol(w.symbol);
                    setActiveTab('TERMINAL');
                    setSearchQuery('');
                    setSearchOpen(false);
                  }}
                  style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 10px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', cursor: 'pointer', textAlign: 'left', fontSize: '12px' }}
                >
                  <span><strong>{w.symbol}</strong> <span style={{ color: 'var(--text-muted)', fontSize: '10px' }}>({w.assetClass})</span></span>
                  <span style={{ fontFamily: 'var(--font-mono)' }}>{w.price ?? '--'}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Operator Login Modal (HttpOnly Cookie Auth) */}
      {authModalOpen && (
        <div className="modal-backdrop" onClick={() => setAuthModalOpen(false)}>
          <div className="modal-panel" style={{ maxWidth: '400px' }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <h3 style={{ fontSize: '14px', fontWeight: 700 }}>Operator Session Unlock</h3>
              <button onClick={() => setAuthModalOpen(false)} className="btn" style={{ padding: '2px 8px' }}>Esc</button>
            </div>
            <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '10px' }}>
              Enter your operator token (`API_AUTH_TOKEN`). Stored securely in an `HttpOnly` session cookie.
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setAuthError('');
                try {
                  await loginOperator(tokenInput);
                  setTokenInput('');
                  setAuthModalOpen(false);
                } catch (err) {
                  setAuthError(err.message);
                }
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
            >
              <input
                type="password"
                autoFocus
                value={tokenInput}
                onChange={e => setTokenInput(e.target.value)}
                placeholder="Operator API token..."
                style={{ padding: '9px 11px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--accent-cyan)', borderRadius: '4px', fontSize: '12px' }}
              />
              {authError && <div style={{ color: '#f87171', fontSize: '12px' }}>{authError}</div>}
              <button type="submit" className="btn btn-primary" style={{ padding: '9px' }}>Unlock Operator Session</button>
            </form>
          </div>
        </div>
      )}

      {/* Cross-Device Standalone App Install Guide Modal */}
      {installModalOpen && (
        <div className="modal-backdrop" onClick={() => setInstallModalOpen(false)}>
          <div className="modal-panel" style={{ maxWidth: '500px' }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <h3 style={{ fontSize: '14px', fontWeight: 700 }}>Download &amp; Install Sid Algo Terminal</h3>
              <button onClick={() => setInstallModalOpen(false)} className="btn" style={{ padding: '2px 8px' }}>Close</button>
            </div>
            <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '12px' }}>
              Sid Algo Terminal is an installable standalone Progressive Web App (PWA) supporting native desktop windows and mobile home screens with offline app shell caching.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px' }}>
              <div style={{ padding: '10px', background: 'var(--bg-card)', borderRadius: '6px', border: '1px solid var(--border-color)' }}>
                <strong>Windows / macOS / Linux (Chrome or Edge)</strong>
                <div style={{ color: 'var(--text-muted)', marginTop: '3px' }}>
                  Click the <strong>Install icon</strong> in the browser address bar or Browser Menu → <em>Apps / Cast, save, and share → Install Sid Algo Terminal</em>.
                </div>
              </div>
              <div style={{ padding: '10px', background: 'var(--bg-card)', borderRadius: '6px', border: '1px solid var(--border-color)' }}>
                <strong>Android (Chrome / Samsung Internet)</strong>
                <div style={{ color: 'var(--text-muted)', marginTop: '3px' }}>
                  Tap <strong>Menu (⋮) → Install app / Add to Home screen</strong> for a full-screen native launcher icon.
                </div>
              </div>
              <div style={{ padding: '10px', background: 'var(--bg-card)', borderRadius: '6px', border: '1px solid var(--border-color)' }}>
                <strong>iPhone / iPad (Safari)</strong>
                <div style={{ color: 'var(--text-muted)', marginTop: '3px' }}>
                  Tap the <strong>Share button (↑)</strong> at the bottom/top toolbar, then select <strong>Add to Home Screen</strong>.
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div className="toast-stack" role="status" aria-live="polite">
          {toasts.map(t => (
            <div key={t.id} className="toast" style={{ borderColor: t.type === 'error' ? '#ef4444' : t.type === 'success' ? '#10b981' : 'var(--accent-cyan)' }}>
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
