import React, { useMemo, useRef, useEffect, useState } from 'react';
import { Icon } from './Icons.jsx';

const QUICK_WORKSPACES = [
  { path: '/dashboard', label: 'Control Centre (Home)', desc: 'Market watch, verified decisions, alerts & quick navigation' },
  { path: '/workspace', label: 'Trading Workspace', desc: '3-panel resizable chart, indicators & setup reasoning' },
  { path: '/ai', label: 'AI Intelligence Officer', desc: 'Structure verification, adversarial challenger & Q&A' },
  { path: '/scanner', label: 'Multi-Asset Scanner', desc: 'Screen watchlist assets by score & HTF alignment' },
  { path: '/paper', label: 'Strategy Risk Desk', desc: '13-Gate Risk Firewall, position sizing & Strategy Registry' },
  { path: '/backtesting', label: 'Backtesting & Time Machine', desc: 'PIT historical backtests, 70/30 OOS & CUSUM drift' },
  { path: '/replay', label: 'Market Replay Studio', desc: 'Step-by-step historical PIT bar replay' },
  { path: '/journal', label: 'Trade Journal & Analytics', desc: 'R-multiple log, CSV import/export & post-mortems' },
  { path: '/news', label: 'News & Economic Events', desc: 'Breaking headlines, surprise impact & SEC filings' },
  { path: '/macro', label: 'Macro Dashboard', desc: 'FRED real yields, DXY, CFTC gold COT & sentiment' },
  { path: '/alerts', label: 'Health, Alerts & Ledger', desc: 'Provider status, webhook rules & SHA-256 ledger' },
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
  const inputRef = useRef(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const q = query.trim().toUpperCase();

  useEffect(() => {
    if (open) {
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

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

  const visibleInstruments = matchedInstruments.slice(0, 8);
  const flatItems = useMemo(() => [
    ...matchedWorkspaces.map((w) => ({ kind: 'WORKSPACE', data: w })),
    ...visibleInstruments.map((inst) => ({ kind: 'INSTRUMENT', data: inst }))
  ], [matchedWorkspaces, visibleInstruments]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cmd-palette-title"
        className="modal-panel"
        style={{ maxWidth: '620px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span className="keycap">Ctrl+K</span>
            <h2 id="cmd-palette-title" style={{ fontSize: '15px', fontWeight: 600 }}>Command Centre &amp; Search</h2>
          </div>
          <button type="button" onClick={onClose} className="btn" aria-label="Close command palette" style={{ minHeight: '28px', padding: '4px 8px', fontSize: '11px' }}>
            Esc
          </button>
        </div>

        {favoriteSymbols.length > 0 && (
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' }}>
            {favoriteSymbols.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => {
                  onSelectSymbol(f);
                  onNavigate('/charts', { symbol: f });
                  onClose();
                }}
                className="btn"
                style={{ minHeight: '28px', fontSize: '11px', padding: '4px 8px', color: 'var(--accent-gold)' }}
              >
                <Icon name="star" size={12} /> {f}
              </button>
            ))}
          </div>
        )}

        <label htmlFor="cmd-palette-input" style={{ position: 'absolute', left: '-9999px' }}>
          Search symbols or workspaces
        </label>
        <input
          id="cmd-palette-input"
          ref={inputRef}
          name="command-search"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={async (e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              if (flatItems.length > 0) setActiveIdx((prev) => (prev + 1) % flatItems.length);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              if (flatItems.length > 0) setActiveIdx((prev) => (prev - 1 + flatItems.length) % flatItems.length);
            } else if (e.key === 'Enter') {
              const selected = flatItems[activeIdx];
              if (selected?.kind === 'WORKSPACE') {
                onNavigate(selected.data.path);
                onQueryChange('');
                onClose();
                return;
              }
              if (selected?.kind === 'INSTRUMENT') {
                onSelectSymbol(selected.data.symbol);
                onNavigate('/charts', { symbol: selected.data.symbol });
                onQueryChange('');
                onClose();
                return;
              }
              if (query.trim()) {
                const clean = query.trim().toUpperCase();
                if (/^[A-Z0-9.=^_-]{2,14}$/.test(clean) && !watchlist.some((w) => w.symbol === clean)) {
                  await onAddSymbol?.(clean);
                  onSelectSymbol(clean);
                  onNavigate('/charts', { symbol: clean });
                  onQueryChange('');
                  onClose();
                }
              }
            }
          }}
          placeholder="Search symbol (BTCUSDT, XAUUSD) or workspace…"
          style={{ width: '100%', padding: '10px 12px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--accent-cyan)', borderRadius: '4px', marginBottom: '12px', fontSize: '13px' }}
        />

        <div className="responsive-2col" style={{ gap: '12px', maxHeight: '340px', overflowY: 'auto' }}>
          <div>
            <div style={{ fontSize: '11px', fontWeight: 500, color: 'var(--text-muted)', marginBottom: '6px' }}>
              Workspaces &amp; quick actions
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {matchedWorkspaces.map((w, idx) => (
                <button
                  key={w.path}
                  type="button"
                  onClick={() => {
                    onNavigate(w.path);
                    onQueryChange('');
                    onClose();
                  }}
                  style={{ padding: '8px 12px', background: activeIdx === idx ? 'var(--bg-hover)' : 'var(--bg-card)', color: 'var(--text-main)', border: `1px solid ${activeIdx === idx ? 'var(--accent-cyan)' : 'var(--border-color)'}`, borderRadius: '3px', cursor: 'pointer', textAlign: 'left', touchAction: 'manipulation' }}
                >
                  <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--accent-cyan)' }}>{w.label}</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>{w.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div style={{ fontSize: '11px', fontWeight: 500, color: 'var(--text-muted)', marginBottom: '6px' }}>
              Instruments ({matchedInstruments.length})
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {visibleInstruments.map((w, idx) => {
                const flatPos = matchedWorkspaces.length + idx;
                return (
                <button
                  key={w.symbol}
                  type="button"
                  onClick={() => {
                    onSelectSymbol(w.symbol);
                    onNavigate('/charts', { symbol: w.symbol });
                    onQueryChange('');
                    onClose();
                  }}
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', background: activeIdx === flatPos ? 'var(--bg-hover)' : 'var(--bg-card)', color: 'var(--text-main)', border: `1px solid ${activeIdx === flatPos ? 'var(--accent-cyan)' : 'var(--border-color)'}`, borderRadius: '3px', cursor: 'pointer', fontSize: '12px', touchAction: 'manipulation' }}
                >
                  <span><strong style={{ fontWeight: 600 }}>{w.symbol}</strong> <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>({w.assetClass})</span></span>
                  <span className="mono" style={{ fontFamily: 'var(--font-mono)' }}>{w.price ?? '--'}</span>
                </button>
                );
              })}
              {q && matchedInstruments.length === 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    await onAddSymbol?.(q);
                    onSelectSymbol(q);
                    onNavigate('/charts', { symbol: q });
                    onQueryChange('');
                    onClose();
                  }}
                  className="btn btn-primary"
                  style={{ justifyContent: 'flex-start', fontSize: '12px' }}
                >
                  Add &amp; open {q}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
