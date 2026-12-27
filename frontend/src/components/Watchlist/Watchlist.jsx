import React, { useState } from 'react';

export function Watchlist({ watchlist = [], selectedSymbol, onSelectSymbol, onAddSymbol, onRemoveSymbol }) {
  const [filterClass, setFilterClass] = useState('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [newTicker, setNewTicker] = useState('');

  const filtered = watchlist.filter(item => {
    const ac = item.assetClass || '';
    if (filterClass === 'CRYPTO' && ac !== 'CRYPTO') return false;
    if (filterClass === 'EQUITY' && !['EQUITY', 'ETF', 'INDEX'].includes(ac)) return false;
    if (filterClass === 'FX' && !['FOREX', 'COMMODITY_METALS', 'COMMODITY_ENERGY'].includes(ac)) return false;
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
      <div style={{ padding: '12px', borderBottom: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
          <h3 style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>
            Markets ({filtered.length})
          </h3>
          <form onSubmit={handleAdd} style={{ display: 'flex', gap: '4px' }}>
            <input
              aria-label="Add ticker symbol"
              name="add-ticker"
              autoComplete="off"
              spellCheck={false}
              value={newTicker}
              onChange={(e) => setNewTicker(e.target.value)}
              placeholder="+ Ticker"
              style={{
                width: '80px',
                padding: '4px 8px',
                fontSize: '11px',
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-strong)',
                color: 'var(--text-main)',
                borderRadius: '4px'
              }}
            />
            <button type="submit" aria-label="Subscribe new symbol" className="btn btn-primary" style={{ minHeight: '26px', padding: '2px 8px', fontSize: '11px' }}>
              Add
            </button>
          </form>
        </div>

        {/* Search & Asset Class Tabs */}
        <input
          aria-label="Filter watchlist tickers"
          name="filter-ticker"
          autoComplete="off"
          spellCheck={false}
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Filter ticker…"
          style={{
            width: '100%',
            padding: '6px 8px',
            fontSize: '12px',
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-strong)',
            color: 'var(--text-main)',
            borderRadius: '6px'
          }}
        />

        <div role="tablist" aria-label="Asset class filter" style={{ display: 'flex', gap: '4px' }}>
          {[
            { id: 'ALL', label: 'All' },
            { id: 'CRYPTO', label: 'Crypto' },
            { id: 'EQUITY', label: 'Stocks' },
            { id: 'FX', label: 'FX/Gold' }
          ].map(tab => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filterClass === tab.id}
              onClick={() => setFilterClass(tab.id)}
              style={{
                flex: 1,
                padding: '4px 0',
                fontSize: '11px',
                fontWeight: filterClass === tab.id ? 600 : 500,
                border: '1px solid var(--border-color)',
                borderRadius: '4px',
                cursor: 'pointer',
                touchAction: 'manipulation',
                background: filterClass === tab.id ? 'var(--accent-cyan)' : 'var(--bg-card)',
                color: filterClass === tab.id ? 'var(--on-accent)' : 'var(--text-muted)'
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
          if (sigState === 'CONFIRMED') sigColor = item.direction === 'bear' ? 'var(--accent-red)' : 'var(--accent-green)';
          else if (sigState === 'POTENTIAL') sigColor = 'var(--accent-cyan)';
          else if (sigState === 'WATCH') sigColor = 'var(--accent-gold)';

          return (
            <div
              key={item.symbol}
              style={{
                display: 'flex',
                alignItems: 'stretch',
                borderBottom: '1px solid var(--border-color)',
                background: isSelected ? 'var(--bg-petrol)' : 'transparent',
                outline: isSelected ? '1px solid var(--accent-cyan)' : 'none',
                outlineOffset: '-1px',
                transition: 'background-color 140ms ease-out'
              }}
            >
              <button
                type="button"
                onClick={() => onSelectSymbol(item.symbol)}
                aria-current={isSelected ? 'true' : undefined}
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: '8px 12px',
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-main)',
                  textAlign: 'left',
                  cursor: 'pointer',
                  touchAction: 'manipulation'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px', gap: '6px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ fontWeight: 600, fontSize: '13px' }}>{item.symbol}</span>
                    <span
                      style={{
                        width: '6px',
                        height: '6px',
                        borderRadius: '50%',
                        background: isHealthyLive ? 'var(--accent-green)' : 'var(--accent-gold)'
                      }}
                      title={`${item.dataMode} (Health ${item.dataHealth})${item.isFuturesProxy ? ' • COMEX Futures Proxy' : ''}`}
                    />
                  </div>
                  <span className="mono" style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', fontWeight: 500 }}>
                    {item.price != null ? item.price.toLocaleString(undefined, { minimumFractionDigits: item.pricePrecision || 2, maximumFractionDigits: item.pricePrecision || 5 }) : '--'}
                  </span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px' }}>
                  <span style={{ color: sigColor, fontWeight: 500 }}>
                    {sigState} ({Math.round(item.confluenceScore || 0)})
                  </span>
                  {pct != null && (
                    <span className="mono" style={{ fontFamily: 'var(--font-mono)', fontWeight: 500, color: pct >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                      {pct >= 0 ? `+${pct}%` : `${pct}%`}
                    </span>
                  )}
                </div>
              </button>

              {onRemoveSymbol && (
                <button
                  type="button"
                  aria-label={`Remove ${item.symbol} from watchlist`}
                  title={`Remove ${item.symbol}`}
                  onClick={() => onRemoveSymbol(item.symbol)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                    fontSize: '14px',
                    lineHeight: 1,
                    padding: '0 8px',
                    touchAction: 'manipulation'
                  }}
                >
                  ×
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
