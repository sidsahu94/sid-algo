import React from 'react';
import { AssetEmblem } from './Icons.jsx';

/**
 * Live Hardware-Accelerated Scrolling Market Marquee Strip
 * Displays live instrument ticks and redirects straight to that object's chart on click.
 */
export function TickerMarquee({ watchlist = [], selectedSymbol, onSelectSymbol }) {
  const items = Array.isArray(watchlist) ? watchlist.slice(0, 14) : [];
  if (items.length === 0) return null;

  const trackItems = [...items, ...items];

  return (
    <div className="sid-ticker-marquee" role="region" aria-label="Live market price ticker">
      <div className="sid-marquee-track">
        {trackItems.map((w, idx) => {
          const prec = w.pricePrecision ?? 2;
          const up = (w.changePct ?? 0) >= 0;
          const active = w.symbol === selectedSymbol;
          return (
            <button
              key={`${w.symbol}-${idx}`}
              type="button"
              onClick={() => onSelectSymbol?.(w.symbol)}
              className={`sid-marquee-item ${active ? 'active' : ''}`}
              title={`Open ${w.symbol} live chart`}
            >
              <AssetEmblem symbol={w.symbol} size={16} />
              <strong className="mono">{w.symbol}</strong>
              <span className="mono">{w.price != null ? Number(w.price).toFixed(prec) : '--'}</span>
              {w.changePct != null && (
                <span className="mono" style={{ color: up ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                  {up ? '+' : ''}{w.changePct}%
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
