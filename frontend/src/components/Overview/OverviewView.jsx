import React, { useState, useMemo } from 'react';

export function OverviewView({
  watchlist = [],
  selectedSymbol,
  analysis,
  paperPortfolio,
  executionState,
  autoTraderStatus,
  wsStatus = 'connected',
  dataHealth = 0,
  userPrefs,
  onSelectInstrument,
  onNavigate
}) {
  const [assetFilter, setAssetFilter] = useState('ALL');
  const [minScore, setMinScore] = useState(0);
  const [dirFilter, setDirFilter] = useState(userPrefs?.signalPreference || 'BOTH');

  const filteredMarkets = useMemo(() => {
    return watchlist.filter(item => {
      if (assetFilter === 'CRYPTO' && item.assetClass !== 'CRYPTO') return false;
      if (assetFilter === 'METALS_FX' && !['COMMODITY_METALS', 'FOREX'].includes(item.assetClass)) return false;
      if (assetFilter === 'EQUITY' && !['EQUITY', 'ETF'].includes(item.assetClass)) return false;
      if ((item.confluenceScore || 0) < minScore) return false;
      if (dirFilter === 'BUY' && item.direction !== 'bull') return false;
      if (dirFilter === 'SELL' && item.direction !== 'bear') return false;
      return true;
    });
  }, [watchlist, assetFilter, minScore, dirFilter]);

  const topOpportunities = useMemo(() => {
    return [...filteredMarkets]
      .sort((a, b) => (b.confluenceScore || 0) - (a.confluenceScore || 0))
      .slice(0, 6);
  }, [filteredMarkets]);

  // Real state-driven Next Action Guidance (never manufactures fake trade prompts)
  const nextActions = useMemo(() => {
    const list = [];
    if (watchlist.length === 0) {
      list.push({ title: 'Build Your Watchlist', reason: 'No instruments are currently tracked.', cta: 'Open Scanner', path: '/scanner', tone: 'gold' });
    }
    if (wsStatus !== 'connected') {
      list.push({ title: 'WebSocket Reconnecting', reason: 'Real-time tick transport is reconnecting. Wait before placing orders.', cta: 'Check System Health', path: '/alerts', tone: 'red' });
    } else if (dataHealth < 60 || (analysis?.dataMode && analysis.dataMode !== 'LIVE')) {
      list.push({ title: `${selectedSymbol} Feed is ${analysis?.dataMode || 'DEGRADED'}`, reason: `Data quality score is ${dataHealth}/100. Inspect provider telemetry or switch to a live symbol.`, cta: 'View Workspace', path: '/workspace', tone: 'gold' });
    }
    if (!analysis) {
      list.push({ title: `Run Analysis on ${selectedSymbol}`, reason: 'Market structure and multi-timeframe telemetry are warming up.', cta: 'Open Workspace', path: '/workspace', tone: 'cyan' });
    } else if (analysis.signal?.state === 'NO_TRADE') {
      list.push({ title: `No Qualified Setup on ${selectedSymbol}`, reason: analysis.signal.risks?.[0] || 'Current structure favors restraint (NO_TRADE). Review higher timeframes or wait for cleaner alignment.', cta: 'Inspect AI Reasoning', path: '/ai', tone: 'silver' });
    } else {
      list.push({ title: `Review ${analysis.signal?.state} Setup on ${selectedSymbol}`, reason: `Score ${analysis.signal?.score}/100. Verify entry/SL/TP and run Position Sizing before action.`, cta: 'Review Risk & Size', path: '/paper', tone: 'cyan' });
    }
    if (executionState?.operatingMode === 'ANALYSIS_ONLY') {
      list.push({ title: 'Review Risk & Backtesting Before Paper Execution', reason: 'Terminal is in safe ANALYSIS_ONLY mode. Test rules or backtest strategies before enabling Manual Paper Desk.', cta: 'Open Backtesting', path: '/backtesting', tone: 'silver' });
    }
    if (paperPortfolio?.killSwitchActive) {
      list.push({ title: 'Kill Switch Active', reason: 'Emergency Kill Switch is engaged; all new order entry is halted.', cta: 'Manage Kill Switch', path: '/paper', tone: 'red' });
    }
    return list.slice(0, 4);
  }, [watchlist.length, wsStatus, dataHealth, analysis, selectedSymbol, executionState?.operatingMode, paperPortfolio?.killSwitchActive]);

  const activeTickItem = watchlist.find(w => w.symbol === selectedSymbol);
  const tsRaw = analysis?.timestamp || analysis?.generatedAt || activeTickItem?.timestamp || (watchlist[0]?.timestamp);
  const analysisTs = tsRaw ? new Date(tsRaw).toLocaleTimeString() : new Date().toLocaleTimeString();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', padding: '16px 20px', overflowY: 'auto', height: '100%' }}>
      {/* Top 4 KPI Control Summary Cards */}
      <div className="responsive-4col">
        <div className="card">
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Selected Instrument ({selectedSymbol})</div>
          <div style={{ fontSize: '20px', fontWeight: 800, fontFamily: 'var(--font-mono)', marginTop: '4px' }}>
            {analysis?.currentPrice ?? activeTickItem?.price ?? '--'}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--accent-cyan)', marginTop: '2px' }}>
            {analysis?.structure?.trend || 'WAITING'} · {userPrefs?.tradingStyle || 'INTRADAY'}
          </div>
        </div>

        <div className="card">
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Paper Portfolio Equity</div>
          <div style={{ fontSize: '20px', fontWeight: 800, fontFamily: 'var(--font-mono)', marginTop: '4px' }}>
            ${(paperPortfolio?.equity ?? 25000).toLocaleString()}
          </div>
          <div style={{ fontSize: '11px', color: (paperPortfolio?.dailyRealizedPnl || 0) >= 0 ? 'var(--accent-green)' : 'var(--accent-red)', marginTop: '2px' }}>
            Realized: ${(paperPortfolio?.dailyRealizedPnl ?? 0).toFixed(2)} · Open: {paperPortfolio?.positions?.length ?? 0}
          </div>
        </div>

        <div className="card">
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Execution &amp; Data State</div>
          <div style={{ fontSize: '15px', fontWeight: 800, marginTop: '6px', color: executionState?.environment === 'LIVE' ? 'var(--accent-red)' : 'var(--accent-cyan)' }}>
            {executionState?.environment === 'LIVE' ? 'LIVE AUTHORIZED' : 'PAPER SIMULATION'}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px' }}>
            Mode: <strong>{executionState?.operatingMode || 'ANALYSIS_ONLY'}</strong> · WS: <strong>{wsStatus.toUpperCase()}</strong>
          </div>
        </div>

        <div className="card">
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Quick Workspaces</div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '8px' }}>
            <button onClick={() => onNavigate('/workspace')} className="btn btn-primary" style={{ fontSize: '11px', padding: '4px 9px' }}>Trading Desk</button>
            <button onClick={() => onNavigate('/ai')} className="btn" style={{ fontSize: '11px', padding: '4px 9px' }}>AI Intel</button>
            <button onClick={() => onNavigate('/paper')} className="btn" style={{ fontSize: '11px', padding: '4px 9px' }}>Risk &amp; Paper</button>
            <button onClick={() => onNavigate('/help')} className="btn btn-gold" style={{ fontSize: '11px', padding: '4px 9px' }}>Guide</button>
          </div>
        </div>
      </div>

      {/* SID INTELLIGENCE CENTRE (5-Pillars with Real Timestamp & Source) + NEXT ACTION PANEL */}
      <div className="responsive-2col">
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 style={{ fontSize: '13px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.6px', color: 'var(--accent-gold)' }}>
              SID Intelligence Centre
            </h2>
            <span style={{ fontSize: '10px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
              Updated: {analysisTs} · {analysis?.dataSource || activeTickItem?.feed || 'Live Pipeline'}
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', fontSize: '12px' }}>
            <div style={{ padding: '8px 10px', background: 'var(--bg-secondary)', borderRadius: '5px', borderLeft: '3px solid var(--accent-cyan)' }}>
              <strong>1. Market Intelligence:</strong> {selectedSymbol} is <strong>{analysis?.structure?.trend || 'ANALYZING'}</strong> ({analysis?.dataMode || activeTickItem?.dataMode || 'OFFLINE'}). HTF bias: <strong>{analysis?.htfBias?.bias || 'Neutral'}</strong>.
            </div>
            <div style={{ padding: '8px 10px', background: 'var(--bg-secondary)', borderRadius: '5px', borderLeft: '3px solid var(--accent-gold)' }}>
              <strong>2. Opportunity Intelligence:</strong> Signal state is <strong>{analysis?.signal?.state || 'PENDING'}</strong> ({analysis?.signal?.score ?? 0}/100) — {analysis?.signal?.state === 'NO_TRADE' ? 'Conditions favor patience / restraint.' : 'Setup satisfies technical checklist; confirm risk before action.'}
            </div>
            <div style={{ padding: '8px 10px', background: 'var(--bg-secondary)', borderRadius: '5px', borderLeft: `3px solid ${paperPortfolio?.killSwitchActive ? 'var(--accent-red)' : 'var(--accent-green)'}` }}>
              <strong>3. Risk Intelligence:</strong> Kill Switch <strong>{paperPortfolio?.killSwitchActive ? 'ACTIVE (HALTED)' : 'Armed'}</strong> · Open Positions <strong>{paperPortfolio?.positions?.length ?? 0}</strong> · Trades Today <strong>{paperPortfolio?.tradesToday ?? 0}</strong>.
            </div>
            <div style={{ padding: '8px 10px', background: 'var(--bg-secondary)', borderRadius: '5px', borderLeft: '3px solid var(--accent-silver)' }}>
              <strong>4. Strategy Intelligence:</strong> Auto-Algo Bot is <strong>{autoTraderStatus?.config?.enabled ? 'ACTIVE (Paper)' : 'PAUSED'}</strong> · Evaluated {autoTraderStatus?.stats?.evaluatedSignals ?? 0} signals · Executed {autoTraderStatus?.stats?.executedOrders ?? 0}.
            </div>
            <div style={{ padding: '8px 10px', background: 'var(--bg-secondary)', borderRadius: '5px', borderLeft: `3px solid ${wsStatus === 'connected' ? 'var(--accent-green)' : 'var(--accent-red)'}` }}>
              <strong>5. System Intelligence:</strong> WebSocket <strong>{wsStatus.toUpperCase()}</strong> · Quote Health <strong>{dataHealth}/100</strong> · Tracked Symbols <strong>{watchlist.length}</strong>.
            </div>
          </div>
        </div>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 style={{ fontSize: '13px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.6px', color: 'var(--accent-cyan)' }}>
              Recommended Next Actions
            </h2>
            <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>State-driven guidance</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {nextActions.map((act) => (
              <div key={act.title} style={{ padding: '10px', background: 'var(--bg-secondary)', borderRadius: '5px', border: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                <div>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: act.tone === 'red' ? 'var(--accent-red)' : act.tone === 'gold' ? 'var(--accent-gold)' : 'var(--text-main)' }}>{act.title}</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>{act.reason}</div>
                </div>
                <button type="button" onClick={() => onNavigate(act.path)} className="btn" style={{ fontSize: '11px', padding: '5px 10px' }}>
                  {act.cta} →
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Multi-Asset Opportunity & Coverage Radar */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-cyan)' }}>
            Multi-Asset Coverage Radar ({filteredMarkets.length} Instruments)
          </h3>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <select aria-label="Filter asset class" value={assetFilter} onChange={(e) => setAssetFilter(e.target.value)} style={{ padding: '4px 7px', fontSize: '11px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
              <option value="ALL">All Markets</option>
              <option value="CRYPTO">Crypto</option>
              <option value="METALS_FX">Commodities &amp; Forex</option>
              <option value="EQUITY">Indices &amp; Equities</option>
            </select>
            <select aria-label="Filter direction" value={dirFilter} onChange={(e) => setDirFilter(e.target.value)} style={{ padding: '4px 7px', fontSize: '11px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
              <option value="BOTH">Both Directions</option>
              <option value="BUY">Bullish Bias</option>
              <option value="SELL">Bearish Bias</option>
            </select>
            <select aria-label="Filter minimum score" value={minScore} onChange={(e) => setMinScore(Number(e.target.value))} style={{ padding: '4px 7px', fontSize: '11px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
              <option value={0}>Score &ge; 0</option>
              <option value={40}>Score &ge; 40</option>
              <option value={65}>Score &ge; 65</option>
            </select>
          </div>
        </div>

        <div className="responsive-3col">
          {topOpportunities.map(item => (
            <div
              key={item.symbol}
              onClick={() => onSelectInstrument(item.symbol)}
              style={{ padding: '10px 12px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '6px', cursor: 'pointer' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: '14px' }}>{item.symbol}</strong>
                <span className={item.dataMode === 'LIVE' && (item.dataHealth ?? 0) >= 60 ? 'badge badge-live' : 'badge badge-synthetic'} style={{ fontSize: '9px', padding: '1px 5px' }}>
                  {item.dataHealth < 60 && item.dataMode === 'LIVE' ? 'STALE' : (item.dataMode || 'OFFLINE')}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '6px', fontFamily: 'var(--font-mono)', fontSize: '12px' }}>
                <span>{item.price != null ? item.price.toFixed(item.pricePrecision ?? 2) : '--'}</span>
                <span style={{ color: (item.changePct || 0) >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                  {item.changePct != null ? `${item.changePct >= 0 ? '+' : ''}${item.changePct}%` : '--'}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '6px', fontSize: '11px', color: 'var(--text-muted)' }}>
                <span>Signal: <strong>{item.signalState || 'NO_TRADE'}</strong></span>
                <span>Score: <strong>{item.confluenceScore || 0}/100</strong></span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
