import React, { useState, useMemo } from 'react';

export function OverviewView({
  watchlist = [],
  selectedSymbol,
  analysis,
  paperPortfolio,
  executionState,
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', padding: '18px 22px', overflowY: 'auto', height: '100%' }}>
      {/* Top 4 KPI Summary Cards */}
      <div className="responsive-4col">
        <div className="card">
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Active Instrument ({selectedSymbol})</div>
          <div style={{ fontSize: '20px', fontWeight: 800, fontFamily: 'var(--font-mono)', marginTop: '4px' }}>
            {analysis?.currentPrice ?? watchlist.find(w => w.symbol === selectedSymbol)?.price ?? '--'}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--accent-cyan)', marginTop: '2px' }}>
            {analysis?.structure?.trend || 'WAITING'} • {userPrefs?.tradingStyle || 'INTRADAY'}
          </div>
        </div>

        <div className="card">
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Paper Portfolio Equity</div>
          <div style={{ fontSize: '20px', fontWeight: 800, fontFamily: 'var(--font-mono)', marginTop: '4px' }}>
            ${(paperPortfolio?.equity ?? 25000).toLocaleString()}
          </div>
          <div style={{ fontSize: '11px', color: (paperPortfolio?.dailyRealizedPnl || 0) >= 0 ? '#10b981' : '#ef4444', marginTop: '2px' }}>
            Realized: ${(paperPortfolio?.dailyRealizedPnl ?? 0).toFixed(2)} • Open: {paperPortfolio?.positions?.length ?? 0}
          </div>
        </div>

        <div className="card">
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Execution Environment</div>
          <div style={{ fontSize: '16px', fontWeight: 800, marginTop: '6px', color: executionState?.environment === 'LIVE' ? '#ef4444' : '#22d3ee' }}>
            {executionState?.environment === 'LIVE' ? 'LIVE AUTHORIZED' : 'PAPER SIMULATION'}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px' }}>
            Mode: <strong>{executionState?.operatingMode || 'ANALYSIS_ONLY'}</strong> • {executionState?.environment === 'LIVE' ? 'Live Broker Authorized' : 'Live Orders Locked'}
          </div>
        </div>

        <div className="card">
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Quick Workspaces</div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' }}>
            <button onClick={() => onNavigate('TERMINAL')} className="btn btn-primary" style={{ fontSize: '11px', padding: '4px 8px' }}>Chart</button>
            <button onClick={() => onNavigate('PAPER')} className="btn" style={{ fontSize: '11px', padding: '4px 8px' }}>Paper Desk</button>
            <button onClick={() => onNavigate('NEWS')} className="btn" style={{ fontSize: '11px', padding: '4px 8px' }}>News Intel</button>
          </div>
        </div>
      </div>

      {/* Unified Reusable Opportunity Filter & Multi-Asset Grid */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-cyan)' }}>
            Multi-Asset Opportunity &amp; Coverage Radar ({filteredMarkets.length} Instruments)
          </h3>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <select aria-label="Filter asset class" value={assetFilter} onChange={(e) => setAssetFilter(e.target.value)} style={{ padding: '4px 7px', fontSize: '11px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
              <option value="ALL">All Asset Classes</option>
              <option value="CRYPTO">Crypto (BTC/ETH/SOL/XRP)</option>
              <option value="METALS_FX">Gold / Silver / FX</option>
              <option value="EQUITY">US Equities &amp; ETFs</option>
            </select>
            <select aria-label="Filter direction" value={dirFilter} onChange={(e) => setDirFilter(e.target.value)} style={{ padding: '4px 7px', fontSize: '11px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
              <option value="BOTH">Both Directions</option>
              <option value="BUY">Bullish Only</option>
              <option value="SELL">Bearish Only</option>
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
                <span style={{ color: (item.changePct || 0) >= 0 ? '#10b981' : '#ef4444' }}>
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
