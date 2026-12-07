import React, { useState } from 'react';

export function Watchlist({ watchlist = [], selectedSymbol, onSelectSymbol, onAddSymbol, onRemoveSymbol }) {
  const [filterClass, setFilterClass] = useState('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [newTicker, setNewTicker] = useState('');

  const filtered = watchlist.filter(item => {
    const ac = item.assetClass || '';
    if (filterClass === 'CRYPTO' && ac !== 'CRYPTO') return false;
    if (filterClass === 'EQUITY' && ac !== 'EQUITY' && ac !== 'ETF') return false;
    if (filterClass === 'FX' && ac !== 'FOREX' && ac !== 'COMMODITY_METALS') return false;
    if (searchTerm && !item.symbol.toLowerCase().includes(searchTerm.toLowerCase())) return false;
    return true;
  });

  const handleAdd = (e) => {
    e.preventDefault();
    if (!newTicker.trim()) return;
    if (onAddSymbol) onAddSymbol(newTicker.trim().toUpperCase());
    setNewTicker('');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', borderRight: '1px solid var(--border-color)' }}>
      {/* Title & Add Form */}
      <div style={{ padding: '10px 12px', borderBottom: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.8px' }}>
            Markets ({filtered.length})
          </h3>
          <form onSubmit={handleAdd} style={{ display: 'flex', gap: '4px' }}>
            <input
              aria-label="Add ticker symbol"
              value={newTicker}
              onChange={(e) => setNewTicker(e.target.value)}
              placeholder="+ Ticker"
              style={{
                width: '78px',
                padding: '3px 6px',
                fontSize: '11px',
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                color: '#fff',
                borderRadius: '3px'
              }}
            />
            <button type="submit" aria-label="Subscribe new symbol" className="btn btn-primary" style={{ padding: '2px 7px', fontSize: '11px' }}>
              Add
            </button>
          </form>
        </div>

        {/* Search & Asset Class Tabs */}
        <input
          aria-label="Filter watchlist tickers"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Filter ticker..."
          style={{
            width: '100%',
            padding: '5px 8px',
            fontSize: '11px',
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-color)',
            color: '#fff',
            borderRadius: '4px'
          }}
        />

        <div role="tablist" aria-label="Asset class filter" style={{ display: 'flex', gap: '3px' }}>
          {[
            { id: 'ALL', label: 'All' },
            { id: 'CRYPTO', label: 'Crypto' },
            { id: 'EQUITY', label: 'Stocks' },
            { id: 'FX', label: 'FX/Gold' }
          ].map(tab => (
            <button
              key={tab.id}
              role="tab"
              aria-selected={filterClass === tab.id}
              onClick={() => setFilterClass(tab.id)}
              style={{
                flex: 1,
                padding: '4px 0',
                fontSize: '10px',
                fontWeight: 700,
                border: 'none',
                borderRadius: '3px',
                cursor: 'pointer',
                background: filterClass === tab.id ? 'var(--accent-cyan)' : 'var(--bg-card)',
                color: filterClass === tab.id ? '#000' : 'var(--text-muted)'
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Watchlist Items */}
      <div style={{ flex: 1, overflowY: 'auto' }}>
        {filtered.map((item) => {
          const isSelected = item.symbol === selectedSymbol;
          const isHealthyLive = item.dataMode === 'LIVE' && (item.dataHealth ?? 0) >= 60;
          const pct = item.changePct;
          const sigState = item.signalState || 'NO_TRADE';

          let sigColor = 'var(--text-muted)';
          if (sigState === 'CONFIRMED') sigColor = item.direction === 'bear' ? '#ef4444' : '#10b981';
          else if (sigState === 'POTENTIAL') sigColor = '#06b6d4';
          else if (sigState === 'WATCH') sigColor = '#f59e0b';

          return (
            <div
              key={item.symbol}
              role="button"
              tabIndex={0}
              onClick={() => onSelectSymbol(item.symbol)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectSymbol(item.symbol);
                }
              }}
              style={{
                padding: '9px 12px',
                borderBottom: '1px solid rgba(255, 255, 255, 0.04)',
                cursor: 'pointer',
                background: isSelected ? 'var(--bg-hover)' : 'transparent',
                borderLeft: isSelected ? '3px solid var(--accent-cyan)' : '3px solid transparent',
                transition: 'background 0.12s ease'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontWeight: 700, fontSize: '13px' }}>{item.symbol}</span>
                  <span
                    style={{
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      background: isHealthyLive ? '#10b981' : '#f59e0b'
                    }}
                    title={`${item.dataMode} (Health ${item.dataHealth})${item.isFuturesProxy ? ' • COMEX Futures Proxy' : ''}`}
                  />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', fontWeight: 600 }}>
                    {item.price != null ? item.price.toLocaleString(undefined, { minimumFractionDigits: item.pricePrecision || 2, maximumFractionDigits: item.pricePrecision || 5 }) : '---'}
                  </span>
                  {onRemoveSymbol && (
                    <button
                      aria-label={`Remove ${item.symbol} from watchlist`}
                      title={`Remove ${item.symbol}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveSymbol(item.symbol);
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--text-muted)',
                        cursor: 'pointer',
                        fontSize: '13px',
                        lineHeight: 1,
                        padding: '0 3px'
                      }}
                    >
                      ×
                    </button>
                  )}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '10px' }}>
                <span style={{ color: sigColor, fontWeight: 700 }}>
                  {sigState} ({Math.round(item.confluenceScore || 0)})
                </span>
                {pct != null && (
                  <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 600, color: pct >= 0 ? '#10b981' : '#ef4444' }}>
                    {pct >= 0 ? `+${pct}%` : `${pct}%`}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
