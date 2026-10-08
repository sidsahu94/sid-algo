import React from 'react';

export function Watchlist({ watchlist, selectedSymbol, onSelectSymbol }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', borderRight: '1px solid var(--border-color)' }}>
      <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.8px' }}>
          Market Watchlist
        </h3>
        <span style={{ fontSize: '11px', background: 'var(--bg-card)', padding: '2px 6px', borderRadius: '4px', color: 'var(--text-muted)' }}>
          {watchlist.length} symbols
        </span>
      </div>

      <div style={{ flex: 1, overflowY: 'auto' }}>
        {watchlist.map((item) => {
          const isSelected = item.symbol === selectedSymbol;
          const isLive = item.dataMode === 'LIVE';

          return (
            <div
              key={item.symbol}
              onClick={() => onSelectSymbol(item.symbol)}
              style={{
                padding: '12px 16px',
                borderBottom: '1px solid rgba(255, 255, 255, 0.03)',
                cursor: 'pointer',
                background: isSelected ? 'var(--bg-hover)' : 'transparent',
                borderLeft: isSelected ? '3px solid var(--accent-cyan)' : '3px solid transparent',
                transition: 'background 0.15s ease'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <span style={{ fontWeight: 600, fontSize: '14px', letterSpacing: '0.3px' }}>
                  {item.symbol}
                </span>
                <span
                  className={isLive ? 'badge badge-live' : 'badge badge-synthetic'}
                  style={{ fontSize: '9px', padding: '1px 5px' }}
                >
                  {item.dataMode || 'SYNTHETIC'}
                </span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  {item.name || item.assetClass}
                </span>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', fontWeight: 500 }}>
                  {item.price ? item.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 5 }) : '---'}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
