import React, { useState, useRef, useEffect } from 'react';
import { Chart } from './Chart.jsx';

const TIMEFRAMES = ['1m', '3m', '5m', '15m', '30m', '1H', '4H', '1D', '1W'];

export function ChartsPage({
  selectedSymbol,
  setSelectedSymbol,
  selectedTimeframe,
  setSelectedTimeframe,
  watchlist = [],
  candles = [],
  analysis,
  dataMode,
  dataHealth,
  userPrefs = {},
  overlays = {},
  toggleOverlay,
  paperPortfolio,
  tradeMarkers
}) {
  const [toolsExpanded, setToolsExpanded] = useState(false);
  const [menuAlignLeft, setMenuAlignLeft] = useState(false);
  const menuWrapRef = useRef(null);

  useEffect(() => {
    if (!toolsExpanded) return undefined;
    const handleOutside = (e) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target)) {
        setToolsExpanded(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setToolsExpanded(false);
    };
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [toolsExpanded]);

  const handleToggleTools = () => {
    if (!toolsExpanded && menuWrapRef.current) {
      const rect = menuWrapRef.current.getBoundingClientRect();
      // Anchor left if right-aligning would push the 220px menu off the left screen edge
      setMenuAlignLeft(rect.right < 235 || rect.left < 180);
    }
    setToolsExpanded((v) => !v);
  };

  const popular = ['XAUUSD', 'BTCUSDT', 'ETHUSDT', 'EURUSD', 'GBPUSD', 'SPX500', 'NAS100', 'TSLA', 'NVDA', 'AAPL'];
  const symbolOptions = Array.from(new Set([selectedSymbol, ...popular, ...watchlist.map((w) => w.symbol)])).filter(Boolean);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--bg-primary)' }}>
      {/* Clean Dedicated Chart Controls Strip */}
      <div style={{ padding: '8px 14px', background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <select
            aria-label="Chart instrument"
            value={selectedSymbol}
            onChange={(e) => setSelectedSymbol(e.target.value)}
            style={{ padding: '6px 10px', fontSize: '12px', fontWeight: 600, background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px' }}
          >
            {symbolOptions.map((sym) => (
              <option key={sym} value={sym}>{sym}</option>
            ))}
          </select>

          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setSelectedTimeframe(tf)}
                style={{
                  padding: '4px 8px',
                  borderRadius: '4px',
                  border: '1px solid var(--border-color)',
                  fontSize: '11px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  touchAction: 'manipulation',
                  background: selectedTimeframe === tf ? 'var(--accent-cyan)' : 'var(--bg-card)',
                  color: selectedTimeframe === tf ? 'var(--on-accent)' : 'var(--text-muted)'
                }}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>

        <div ref={menuWrapRef} style={{ position: 'relative', display: 'flex', gap: '6px', alignItems: 'center' }}>
          <button
            type="button"
            onClick={handleToggleTools}
            className="btn"
            style={{ padding: '4px 10px', fontSize: '11px', borderColor: toolsExpanded ? 'var(--accent-cyan)' : undefined }}
          >
            Indicators &amp; Layers ({Object.values(overlays).filter(Boolean).length}) ▾
          </button>

          {toolsExpanded && (
            <div style={{ position: 'absolute', ...(menuAlignLeft ? { left: 0, right: 'auto' } : { right: 0, left: 'auto' }), top: '34px', width: '220px', maxWidth: 'calc(100vw - 24px)', boxSizing: 'border-box', padding: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '8px', zIndex: 2200, display: 'flex', flexDirection: 'column', gap: '6px', boxShadow: '0 10px 26px rgba(0,0,0,0.55)' }}>
              {[
                { key: 'ema', label: 'EMA (20 / 50)' },
                { key: 'sr', label: 'Support & Resistance' },
                { key: 'bollinger', label: 'Bollinger Bands' },
                { key: 'keltner', label: 'Keltner Channels' },
                { key: 'rsi', label: 'RSI(14) Sub-Pane' },
                { key: 'smc', label: 'Market Structure / OB / FVG' },
                { key: 'plan', label: 'Trade Entry / SL / TP' }
              ].map((ov) => (
                <label key={ov.key} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', cursor: 'pointer' }}>
                  <input type="checkbox" checked={Boolean(overlays[ov.key])} onChange={() => toggleOverlay?.(ov.key)} />
                  {ov.label}
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Full-Height Dedicated Chart Area */}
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
          tradeMarkers={tradeMarkers}
          compactToolbar={true}
        />
      </div>
    </div>
  );
}
