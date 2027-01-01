import React, { useState, useRef, useEffect } from 'react';
import { getSymbolSpec } from '@trading-platform/shared';
import { Chart } from './Chart.jsx';
import { AssetEmblem } from '../Shell/Icons.jsx';
import { useKronosForecast } from '../../hooks/useKronosForecast.js';
import { useFootprint } from '../../hooks/useFootprint.js';

const TIMEFRAMES = ['1m', '3m', '5m', '15m', '30m', '1H', '4H', '1D', '1W'];
const POPULAR_SYMBOLS = ['XAUUSD', 'BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'EURUSD', 'GBPUSD', 'SPX500', 'NAS100', 'TSLA', 'NVDA', 'AAPL'];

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
  const [sidePanelOpen, setSidePanelOpen] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 1180 : false));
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
      const menuWidth = Math.min(236, vw - 24);
      if (rect.right - menuWidth >= 12) {
        setMenuStyle({ right: 0, left: 'auto', width: `${menuWidth}px` });
      } else {
        const clampedLeft = Math.max(12 - rect.left, Math.min(0, vw - 12 - rect.left - menuWidth));
        setMenuStyle({ left: `${clampedLeft}px`, right: 'auto', width: `${menuWidth}px` });
      }
    }
    setToolsExpanded((v) => !v);
  };

  const symbolOptions = Array.from(new Set([selectedSymbol, ...POPULAR_SYMBOLS, ...watchlist.map((w) => w.symbol)])).filter(Boolean);
  const wlMatch = watchlist.find((w) => w.symbol === selectedSymbol);
  const liveQuote = activeTick?.symbol === selectedSymbol ? { ...wlMatch, ...activeTick } : wlMatch;
  const quotePrec = analysis?.precision ?? getSymbolSpec(selectedSymbol)?.pricePrecision ?? 2;
  const pct = wlMatch?.changePct ?? null;

  return (
    <div className="sid-chart-shell">
      {/* Tier 1: Instrument Selector, Live Quote & Overlay Controls */}
      <div className="sid-chart-bar">
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', minWidth: 0 }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <AssetEmblem symbol={selectedSymbol} size={22} />
            <select
              aria-label="Chart instrument"
              value={selectedSymbol}
              onChange={(e) => setSelectedSymbol(e.target.value)}
              style={{ padding: '5px 10px', fontSize: '13px', fontWeight: 600, background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '3px' }}
            >
              {symbolOptions.map((sym) => (
                <option key={sym} value={sym}>{sym}</option>
              ))}
            </select>
          </div>

          {Number.isFinite(liveQuote?.price) && (
            <div className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '4px 10px', background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '3px', fontSize: '12px', fontFamily: 'var(--font-mono)' }}>
              <strong style={{ color: 'var(--text-main)' }}>{Number(liveQuote.price).toFixed(quotePrec)}</strong>
              {pct != null && (
                <span style={{ color: pct >= 0 ? 'var(--accent-green)' : 'var(--accent-red)', fontSize: '11px', fontWeight: 600 }}>
                  {pct >= 0 ? `▲ +${pct}%` : `▼ ${pct}%`}
                </span>
              )}
              <span className="hide-on-mobile" style={{ color: 'var(--text-muted)', fontSize: '10px' }}>
                {wlMatch?.feed || analysis?.dataSource || 'sync'} · {(wlMatch?.timestamp || analysis?.timestamp) ? new Date(wlMatch?.timestamp || analysis?.timestamp).toLocaleTimeString() : '--'}
              </span>
            </div>
          )}

          {/* Horizontally Scrollable Timeframe Strip (Safe at 360px Mobile) */}
          <div className="sid-tab-strip" role="tablist" aria-label="Chart timeframe">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                role="tab"
                aria-selected={selectedTimeframe === tf}
                onClick={() => setSelectedTimeframe(tf)}
                style={{
                  minHeight: '30px',
                  padding: '4px 9px',
                  borderRadius: '3px',
                  border: '1px solid var(--border-color)',
                  fontSize: '11px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  touchAction: 'manipulation',
                  flexShrink: 0,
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
              minHeight: '30px',
              padding: '4px 10px',
              fontSize: '11px',
              borderColor: overlays.kronos ? 'var(--accent-violet)' : undefined,
              color: overlays.kronos ? 'var(--accent-violet)' : undefined
            }}
            title="Run Kronos foundation-model K-line continuation overlay (AI/model-derived)"
          >
            {kronosLoading ? 'Kronos Running…' : 'Kronos Model'}
          </button>

          <div ref={menuWrapRef} style={{ position: 'relative', display: 'flex', gap: '6px', alignItems: 'center' }}>
            <button
              type="button"
              onClick={() => setSidePanelOpen((v) => !v)}
              aria-expanded={sidePanelOpen}
              className="btn hide-on-mobile"
              style={{ minHeight: '30px', padding: '4px 10px', fontSize: '11px', borderColor: sidePanelOpen ? 'var(--accent-sky)' : undefined, color: sidePanelOpen ? 'var(--accent-sky)' : undefined }}
            >
              Watchlist Panel
            </button>
            <button
              type="button"
              onClick={handleToggleTools}
              aria-expanded={toolsExpanded}
              className="btn"
              style={{ minHeight: '30px', padding: '4px 10px', fontSize: '11px', borderColor: toolsExpanded ? 'var(--accent-cyan)' : undefined }}
            >
              Indicators ({Object.values(overlays).filter(Boolean).length}) ▾
            </button>

            {toolsExpanded && (
              <div style={{ position: 'absolute', ...menuStyle, top: '34px', boxSizing: 'border-box', padding: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-strong)', borderRadius: '3px', zIndex: 2200, display: 'flex', flexDirection: 'column', gap: '7px' }}>
                {[
                  { key: 'ema', label: 'EMAs (10 / 20 / 50 / 200)' },
                  { key: 'sr', label: 'Support & Resistance' },
                  { key: 'bollinger', label: 'Bollinger Bands' },
                  { key: 'keltner', label: 'Keltner Channels' },
                  { key: 'rsi', label: 'RSI(14) Sub-Pane' },
                  { key: 'smc', label: 'Structure / BOS / CHoCH / OB / FVG' },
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

      {/* Tier 2: Quick Asset Jump Strip (Instant Cross-Instrument Switch synced with URL) */}
      <div style={{ padding: '4px 14px', background: 'var(--bg-primary)', borderBottom: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', gap: '6px' }}>
        <span style={{ fontSize: '10px', color: 'var(--text-muted)', fontWeight: 600, flexShrink: 0 }}>QUICK</span>
        <div className="sid-tab-strip">
          {['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XAUUSD', 'XAGUSD', 'EURUSD', 'GBPUSD', 'SPX500', 'NVDA'].map((qSym) => {
            const act = selectedSymbol === qSym;
            return (
              <button
                key={qSym}
                type="button"
                onClick={() => setSelectedSymbol(qSym)}
                style={{
                  minHeight: '24px',
                  padding: '2px 8px',
                  fontSize: '11px',
                  fontFamily: 'var(--font-mono)',
                  borderRadius: '2px',
                  border: `1px solid ${act ? 'var(--accent-sky)' : 'var(--border-color)'}`,
                  background: act ? 'rgba(56, 189, 248, 0.12)' : 'transparent',
                  color: act ? 'var(--accent-sky)' : 'var(--text-muted)',
                  cursor: 'pointer',
                  flexShrink: 0,
                  touchAction: 'manipulation'
                }}
              >
                {qSym}
              </button>
            );
          })}
        </div>
      </div>

      {(kronosError || (overlays.kronos && kronosForecast) || overlays.footprint) && (
        <div style={{ padding: '6px 14px', background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)', fontSize: '11px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          {kronosError && (
            <span style={{ color: 'var(--accent-red)' }}>Kronos Forecast: {kronosError}</span>
          )}
          {!kronosError && overlays.kronos && kronosForecast && (
            <span style={{ color: 'var(--text-muted)' }}>
              <span className="badge badge-ai-derived" style={{ fontSize: '9px', marginRight: '6px', padding: '1px 6px' }}>MODEL-DERIVED</span>
              <strong style={{ color: 'var(--accent-violet)' }}>{kronosForecast.modelName}</strong> ({kronosForecast.device}) · Horizon: <strong>{kronosForecast.predLen} bars</strong> · End Close: <strong className="mono">{kronosForecast.forecastCloseEnd?.toFixed(2)}</strong> ({kronosForecast.expectedReturnPct >= 0 ? `▲ +${kronosForecast.expectedReturnPct}%` : `▼ ${kronosForecast.expectedReturnPct}%`}) · {kronosForecast.latencyMs}ms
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

      {/* Full-Height Dedicated Chart Area + Contextual Watchlist / Telemetry Drawer */}
      <div style={{ flex: 1, minHeight: 0, width: '100%', display: 'flex', overflow: 'hidden' }}>
        <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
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
        {sidePanelOpen && (
          <aside className="hide-on-mobile" aria-label="Chart watchlist and structure" style={{ width: '256px', flexShrink: 0, borderLeft: '1px solid var(--border-color)', background: 'var(--bg-secondary)', display: 'flex', flexDirection: 'column', overflowY: 'auto' }}>
            <div style={{ padding: '10px 12px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.04em', color: 'var(--accent-sky)' }}>WATCHLIST TAPE</span>
              <span className="mono" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{watchlist.length} pairs</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {watchlist.slice(0, 12).map((item) => {
                const act = item.symbol === selectedSymbol;
                const prec = item.pricePrecision ?? getSymbolSpec(item.symbol)?.pricePrecision ?? 2;
                const chg = item.changePct;
                return (
                  <button
                    key={item.symbol}
                    type="button"
                    onClick={() => setSelectedSymbol(item.symbol)}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '8px 12px',
                      background: act ? 'rgba(56, 189, 248, 0.08)' : 'transparent',
                      border: 'none',
                      borderBottom: '1px solid var(--border-color)',
                      borderLeft: act ? '2px solid var(--accent-sky)' : '2px solid transparent',
                      color: 'var(--text-main)',
                      cursor: 'pointer',
                      textAlign: 'left',
                      gap: '8px'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '7px', minWidth: 0 }}>
                      <AssetEmblem symbol={item.symbol} size={18} />
                      <span style={{ fontSize: '12px', fontWeight: act ? 700 : 500, color: act ? 'var(--accent-sky)' : 'var(--text-main)' }}>{item.symbol}</span>
                    </div>
                    <div className="mono" style={{ textAlign: 'right', fontSize: '11px', fontFamily: 'var(--font-mono)' }}>
                      <div>{Number.isFinite(item.price) ? Number(item.price).toFixed(prec) : '--'}</div>
                      {chg != null && (
                        <div style={{ fontSize: '10px', color: chg >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                          {chg >= 0 ? `▲ +${chg}%` : `▼ ${chg}%`}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
            {analysis?.decisionSummary?.marketAnalysis && (
              <div style={{ padding: '12px', borderTop: '1px solid var(--border-strong)', marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: '6px', background: 'var(--bg-primary)' }}>
                <div style={{ fontSize: '10px', fontWeight: 700, color: 'var(--accent-cyan)' }}>STRUCTURE TELEMETRY</div>
                <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Trend</span>
                  <strong>{analysis.decisionSummary.marketAnalysis.trend || '--'}</strong>
                </div>
                <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>RSI(14)</span>
                  <strong style={{ color: 'var(--accent-sky)' }}>{analysis.decisionSummary.marketAnalysis.rsi ?? '--'}</strong>
                </div>
                <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Support</span>
                  <strong style={{ color: 'var(--accent-green)' }}>{analysis.decisionSummary.marketAnalysis.keySupport ?? '--'}</strong>
                </div>
                <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Resistance</span>
                  <strong style={{ color: 'var(--accent-red)' }}>{analysis.decisionSummary.marketAnalysis.keyResistance ?? '--'}</strong>
                </div>
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
