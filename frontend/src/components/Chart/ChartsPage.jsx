import React, { useState, useRef, useEffect } from 'react';
import { getSymbolSpec } from '@trading-platform/shared';
import { Chart } from './Chart.jsx';
import { useKronosForecast } from '../../hooks/useKronosForecast.js';
import { useFootprint } from '../../hooks/useFootprint.js';

const TIMEFRAMES = ['1m', '3m', '5m', '15m', '30m', '1H', '4H', '1D', '1W'];

export function ChartsPage({
  selectedSymbol,
  setSelectedSymbol,
  selectedTimeframe,
  setSelectedTimeframe,
  watchlist = [],
  candles = [],
  activeTick = null,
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
  const [menuStyle, setMenuStyle] = useState({ left: 0, right: 'auto' });
  const menuWrapRef = useRef(null);
  const { forecast: kronosForecast, loading: kronosLoading, error: kronosError, runForecast: runKronosForecast } = useKronosForecast({
    symbol: selectedSymbol,
    timeframe: selectedTimeframe,
    autoFetchStatus: false
  });
  const { footprint, loading: footprintLoading } = useFootprint({
    symbol: selectedSymbol,
    timeframe: selectedTimeframe,
    enabled: Boolean(overlays.footprint)
  });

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
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
      const menuWidth = Math.min(220, vw - 24);
      if (rect.right - menuWidth >= 12) {
        setMenuStyle({ right: 0, left: 'auto', width: `${menuWidth}px` });
      } else {
        const clampedLeft = Math.max(12 - rect.left, Math.min(0, vw - 12 - rect.left - menuWidth));
        setMenuStyle({ left: `${clampedLeft}px`, right: 'auto', width: `${menuWidth}px` });
      }
    }
    setToolsExpanded((v) => !v);
  };

  const popular = ['XAUUSD', 'BTCUSDT', 'ETHUSDT', 'EURUSD', 'GBPUSD', 'SPX500', 'NAS100', 'TSLA', 'NVDA', 'AAPL'];
  const symbolOptions = Array.from(new Set([selectedSymbol, ...popular, ...watchlist.map((w) => w.symbol)])).filter(Boolean);
  const liveQuote = activeTick?.symbol === selectedSymbol
    ? activeTick
    : watchlist.find((w) => w.symbol === selectedSymbol);
  const quotePrec = analysis?.precision ?? getSymbolSpec(selectedSymbol)?.pricePrecision ?? 2;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--bg-primary)' }}>
      {/* Clean Dedicated Chart Controls Strip */}
      <div style={{ padding: '8px 14px', background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          <select
            aria-label="Chart instrument"
            value={selectedSymbol}
            onChange={(e) => setSelectedSymbol(e.target.value)}
            style={{ padding: '6px 10px', fontSize: '12px', fontWeight: 600, background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '4px' }}
          >
            {symbolOptions.map((sym) => (
              <option key={sym} value={sym}>{sym}</option>
            ))}
          </select>

          {Number.isFinite(liveQuote?.price) && (
            <div className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '4px 8px', background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '11px', fontFamily: 'var(--font-mono)' }}>
              <strong style={{ color: 'var(--text-main)' }}>{Number(liveQuote.price).toFixed(quotePrec)}</strong>
              {Number.isFinite(liveQuote?.bid) && Number.isFinite(liveQuote?.ask) && (
                <span style={{ color: 'var(--text-muted)', fontSize: '10px' }}>
                  B {Number(liveQuote.bid).toFixed(quotePrec)} / A {Number(liveQuote.ask).toFixed(quotePrec)}
                </span>
              )}
            </div>
          )}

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

        <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            disabled={kronosLoading}
            onClick={async () => {
              if (!overlays.kronos) toggleOverlay?.('kronos');
              await runKronosForecast({ predLen: 16 });
            }}
            className="btn"
            style={{
              padding: '4px 10px',
              fontSize: '11px',
              borderColor: overlays.kronos ? 'var(--accent-gold)' : undefined,
              color: overlays.kronos ? 'var(--accent-gold)' : undefined
            }}
            title="Run Kronos foundation-model K-line continuation overlay"
          >
            {kronosLoading ? 'Kronos Forecasting…' : 'Kronos Forecast'}
          </button>

          <div ref={menuWrapRef} style={{ position: 'relative' }}>
            <button
              type="button"
              onClick={handleToggleTools}
              aria-expanded={toolsExpanded}
              className="btn"
              style={{ padding: '4px 10px', fontSize: '11px', borderColor: toolsExpanded ? 'var(--accent-cyan)' : undefined }}
            >
              Indicators &amp; Layers ({Object.values(overlays).filter(Boolean).length}) ▾
            </button>

            {toolsExpanded && (
              <div style={{ position: 'absolute', ...menuStyle, top: '34px', boxSizing: 'border-box', padding: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-strong)', borderRadius: '4px', zIndex: 2200, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {[
                  { key: 'ema', label: 'EMAs (10 / 20 / 50 / 200)' },
                  { key: 'sr', label: 'Support & Resistance' },
                  { key: 'bollinger', label: 'Bollinger Bands' },
                  { key: 'keltner', label: 'Keltner Channels' },
                  { key: 'rsi', label: 'RSI(14) Sub-Pane' },
                  { key: 'smc', label: 'Market Structure / OB / FVG' },
                  { key: 'plan', label: 'Trade Entry / SL / TP' },
                  { key: 'footprint', label: 'Footprint (Bid x Ask)' },
                  { key: 'kronos', label: 'Kronos K-Line Forecast' }
                ].map((ov) => (
                  <label key={ov.key} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(overlays[ov.key])}
                      onChange={() => {
                        const nextOn = !overlays[ov.key];
                        toggleOverlay?.(ov.key);
                        if (ov.key === 'kronos' && nextOn && !kronosForecast && !kronosLoading) {
                          runKronosForecast({ predLen: 16 });
                        }
                      }}
                    />
                    {ov.label}
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {(kronosError || (overlays.kronos && kronosForecast) || overlays.footprint) && (
        <div style={{ padding: '6px 14px', background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)', fontSize: '11px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          {kronosError && (
            <span style={{ color: 'var(--accent-red)' }}>Kronos Forecast: {kronosError}</span>
          )}
          {!kronosError && overlays.kronos && kronosForecast && (
            <span style={{ color: 'var(--text-muted)' }}>
              <strong style={{ color: 'var(--accent-gold)' }}>{kronosForecast.modelName}</strong> ({kronosForecast.device}) · Horizon: <strong>{kronosForecast.predLen} bars</strong> · End Close: <strong className="mono">{kronosForecast.forecastCloseEnd?.toFixed(2)}</strong> ({kronosForecast.expectedReturnPct >= 0 ? '+' : ''}{kronosForecast.expectedReturnPct}%) · {kronosForecast.latencyMs}ms
            </span>
          )}
          {overlays.footprint && (
            <span style={{ color: 'var(--text-muted)' }}>
              {footprintLoading && !footprint
                ? 'Loading live Bid x Ask footprint...'
                : footprint?.available
                ? <>Footprint (<strong style={{ color: 'var(--accent-cyan)' }}>{footprint.mode}</strong>) · {footprint.barsCount} bars · CVD: <strong className="mono" style={{ color: footprint.cvd >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>{footprint.cvd >= 0 ? `+${footprint.cvd}` : footprint.cvd}</strong></>
                : (footprint?.reason || 'Awaiting live execution trades for footprint clusters')}
            </span>
          )}
        </div>
      )}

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
          kronosForecast={kronosForecast}
          footprintData={footprint}
          compactToolbar={true}
        />
      </div>
    </div>
  );
}
