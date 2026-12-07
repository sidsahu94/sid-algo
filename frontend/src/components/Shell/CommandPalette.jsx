import React, { useMemo } from 'react';

const QUICK_WORKSPACES = [
  { path: '/dashboard', label: 'Control Centre (Home)', desc: 'SID Intelligence Centre & Next Action telemetry' },
  { path: '/workspace', label: 'Trading Workspace (Chart & AI)', desc: '3-panel resizable chart, indicators & setup reasoning' },
  { path: '/ai', label: 'AI Intelligence Officer', desc: 'Structure verification, adversarial challenger & Q&A' },
  { path: '/scanner', label: 'Multi-Asset Scanner', desc: 'Screen all watchlist assets by score & HTF alignment' },
  { path: '/paper', label: 'Strategies, Risk & Paper Desk', desc: '13-Gate Risk Firewall, position sizing & Strategy Registry' },
  { path: '/backtesting', label: 'Backtesting & Time Machine', desc: 'PIT historical backtests, 70/30 OOS & CUSUM drift' },
  { path: '/replay', label: 'Market Replay Studio', desc: 'Step-by-step historical PIT bar replay' },
  { path: '/journal', label: 'Trade Journal & Analytics', desc: 'R-multiple log, CSV import/export & post-mortems' },
  { path: '/news', label: 'News & Economic Events', desc: 'Breaking headlines, surprise impact & SEC filings' },
  { path: '/macro', label: 'Macro Dashboard', desc: 'FRED real yields, DXY, CFTC gold COT & sentiment' },
  { path: '/alerts', label: 'System Health, Alerts & Ledger', desc: 'Provider status, webhook rules & cryptographic ledger' },
  { path: '/settings', label: 'Account & Preferences', desc: 'Theme, complexity tier, operating mode & broker vault' },
  { path: '/help', label: 'Help Centre & User Guide', desc: 'Visual guides, glossary & Q&A assistant' }
];

export function CommandPalette({
  open,
  onClose,
  query,
  onQueryChange,
  watchlist = [],
  favoriteSymbols = [],
  onSelectSymbol,
  onAddSymbol,
  onNavigate
}) {
  const q = query.trim().toUpperCase();

  const matchedWorkspaces = useMemo(() => {
    const low = query.trim().toLowerCase();
    return QUICK_WORKSPACES.filter((w) =>
      !low || w.label.toLowerCase().includes(low) || w.desc.toLowerCase().includes(low)
    ).slice(0, 6);
  }, [query]);

  const matchedInstruments = useMemo(() => {
    return watchlist.filter((w) =>
      !q || w.symbol.includes(q) || (w.name || '').toUpperCase().includes(q) || (w.assetClass || '').toUpperCase().includes(q)
    );
  }, [watchlist, q]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: '620px' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span className="badge" style={{ background: 'rgba(214, 180, 106, 0.14)', color: 'var(--accent-gold)' }}>Ctrl+K</span>
            <h3 style={{ fontSize: '14px', fontWeight: 800 }}>Command Centre &amp; Global Search</h3>
          </div>
          <button type="button" onClick={onClose} className="btn" style={{ padding: '2px 8px', fontSize: '11px' }}>Esc</button>
        </div>

        {favoriteSymbols.length > 0 && (
          <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', marginBottom: '8px' }}>
            {favoriteSymbols.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => {
                  onSelectSymbol(f);
                  onNavigate('/workspace');
                  onClose();
                }}
                className="btn"
                style={{ fontSize: '10px', padding: '3px 8px', color: 'var(--accent-gold)' }}
              >
                ★ {f}
              </button>
            ))}
          </div>
        )}

        <input
          autoFocus
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={async (e) => {
            if (e.key === 'Enter' && query.trim()) {
              const clean = query.trim().toUpperCase();
              if (/^[A-Z0-9.=^_-]{2,14}$/.test(clean) && !watchlist.some((w) => w.symbol === clean)) {
                await onAddSymbol?.(clean);
                onSelectSymbol(clean);
                onNavigate('/workspace');
                onQueryChange('');
                onClose();
              } else if (matchedInstruments.length > 0) {
                onSelectSymbol(matchedInstruments[0].symbol);
                onNavigate('/workspace');
                onQueryChange('');
                onClose();
              } else if (matchedWorkspaces.length > 0) {
                onNavigate(matchedWorkspaces[0].path);
                onQueryChange('');
                onClose();
              }
            }
          }}
          placeholder="Search symbols (BTCUSDT, XAUUSD, EURUSD) or jump to AI, Risk, Backtest, Help..."
          style={{ width: '100%', padding: '10px 12px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--accent-cyan)', borderRadius: '5px', marginBottom: '12px', fontSize: '13px' }}
        />

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', maxHeight: '340px', overflowY: 'auto' }}>
          <div>
            <div style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '6px' }}>
              Workspaces &amp; Quick Actions
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              {matchedWorkspaces.map((w) => (
                <button
                  key={w.path}
                  type="button"
                  onClick={() => {
                    onNavigate(w.path);
                    onQueryChange('');
                    onClose();
                  }}
                  style={{ padding: '8px 10px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '5px', cursor: 'pointer', textAlign: 'left' }}
                >
                  <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--accent-cyan)' }}>{w.label}</div>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>{w.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div style={{ fontSize: '10px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '6px' }}>
              Instruments ({matchedInstruments.length})
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              {matchedInstruments.slice(0, 8).map((w) => (
                <button
                  key={w.symbol}
                  type="button"
                  onClick={() => {
                    onSelectSymbol(w.symbol);
                    onNavigate('/workspace');
                    onQueryChange('');
                    onClose();
                  }}
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 10px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '5px', cursor: 'pointer', fontSize: '12px' }}
                >
                  <span><strong>{w.symbol}</strong> <span style={{ color: 'var(--text-muted)', fontSize: '10px' }}>({w.assetClass})</span></span>
                  <span style={{ fontFamily: 'var(--font-mono)' }}>{w.price ?? '--'}</span>
                </button>
              ))}
              {q && matchedInstruments.length === 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    await onAddSymbol?.(q);
                    onSelectSymbol(q);
                    onNavigate('/workspace');
                    onQueryChange('');
                    onClose();
                  }}
                  className="btn btn-primary"
                  style={{ textAlign: 'left', fontSize: '11px' }}
                >
                  + Add &amp; Open Symbol "{q}"
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
