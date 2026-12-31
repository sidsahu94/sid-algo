import React, { useState, useEffect, useMemo } from 'react';
import { AssetEmblem, Icon, SidCgiGraphic } from '../Shell/Icons.jsx';

function assetTagStyle(assetClass) {
  if (assetClass === 'CRYPTO') return { bg: 'rgba(111, 130, 186, 0.14)', color: 'var(--accent-violet)', border: 'rgba(111, 130, 186, 0.30)' };
  if (assetClass === 'FOREX') return { bg: 'rgba(66, 200, 232, 0.14)', color: 'var(--accent-sky)', border: 'rgba(66, 200, 232, 0.30)' };
  if (assetClass === 'COMMODITY_METALS' || assetClass === 'COMMODITY_ENERGY') return { bg: 'rgba(214, 179, 106, 0.14)', color: 'var(--accent-gold)', border: 'rgba(214, 179, 106, 0.30)' };
  return { bg: 'rgba(0, 201, 135, 0.14)', color: 'var(--accent-cyan)', border: 'rgba(0, 201, 135, 0.30)' };
}

export function ScannerView({ onSelectSymbol, onOpenChart, onOpenTimeMachine, onSendToPaperDesk, onNotice }) {
  const [assetClass, setAssetClass] = useState('ALL');
  const [timeframe, setTimeframe] = useState('5m');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState('SPLIT'); // SPLIT | HEATMAP | TABLE
  const [scanData, setScanData] = useState(null);
  const [loading, setLoading] = useState(false);

  const runScan = async (ac = assetClass, tf = timeframe) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/scanner/scan?assetClass=${ac}&timeframe=${tf}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Scanner failed');
      if (json.data) setScanData(json.data);
    } catch (err) {
      onNotice?.(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runScan(assetClass, timeframe);
  }, [assetClass, timeframe]);

  const filteredRows = useMemo(() => {
    const rows = scanData?.results || [];
    const q = searchQuery.trim().toUpperCase();
    if (!q) return rows;
    return rows.filter((r) => r.symbol.includes(q) || (r.assetClass || '').toUpperCase().includes(q) || (r.trend || '').toUpperCase().includes(q));
  }, [scanData, searchQuery]);

  const counts = useMemo(() => {
    const rows = filteredRows;
    const total = Math.max(1, rows.length);
    const bull = rows.filter((r) => r.direction === 'bull' || String(r.trend || '').includes('UP')).length;
    const bear = rows.filter((r) => r.direction === 'bear' || String(r.trend || '').includes('DOWN')).length;
    const neutral = Math.max(0, rows.length - bull - bear);
    return {
      confirmed: rows.filter((r) => r.signalState === 'CONFIRMED').length,
      potential: rows.filter((r) => r.signalState === 'POTENTIAL').length,
      watch: rows.filter((r) => r.signalState === 'WATCH').length,
      bull,
      bear,
      neutral,
      bullPct: Math.round((bull / total) * 100),
      bearPct: Math.round((bear / total) * 100),
      neutralPct: Math.max(0, 100 - Math.round((bull / total) * 100) - Math.round((bear / total) * 100))
    };
  }, [filteredRows]);

  const openInstrumentChart = (sym) => {
    if (onOpenChart) onOpenChart(sym, timeframe);
    else onSelectSymbol?.(sym, timeframe);
  };

  return (
    <div className="sid-stage-scroll sid-constrained-view">
      {/* Exchange Market Discovery Toolbar */}
      <section className="sid-band sid-band-petrol" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', minWidth: 0 }}>
          <SidCgiGraphic variant="regime" width={132} height={62} />
          <div style={{ minWidth: 0 }}>
            <div className="sid-eyebrow">Exchange Screener &amp; Heatmap</div>
            <h2 className="sid-editorial-title" style={{ marginTop: '2px' }}>
              Markets Discovery &amp; Confluence Matrix
            </h2>
            <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '3px' }}>
              Live breadth, sector heatmaps, ORB breakouts, and click-to-chart instrument lookup
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <input
            aria-label="Search markets screener"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search symbol or trend…"
            style={{ padding: '6px 10px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '3px', fontSize: '12px', width: '165px' }}
          />
          <select
            aria-label="Filter asset class"
            value={assetClass}
            onChange={(e) => setAssetClass(e.target.value)}
            style={{ padding: '6px 10px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '3px', fontSize: '12px' }}
          >
            <option value="ALL">All Asset Classes</option>
            <option value="CRYPTO">Crypto Spot</option>
            <option value="EQUITY">US Equities &amp; Indices</option>
            <option value="FX_METALS">Forex, Gold &amp; Energy</option>
          </select>

          <select
            aria-label="Scanner timeframe"
            value={timeframe}
            onChange={(e) => setTimeframe(e.target.value)}
            style={{ padding: '6px 10px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '3px', fontSize: '12px' }}
          >
            <option value="5m">5m Intraday</option>
            <option value="15m">15m Structure</option>
            <option value="1H">1H Swing</option>
            <option value="1D">1D Daily</option>
          </select>

          <button type="button" onClick={() => runScan()} disabled={loading} className="btn btn-primary">
            <Icon name="refresh" size={14} />
            <span>{loading ? 'Scanning…' : 'Rescan'}</span>
          </button>
        </div>
      </section>

      {/* Market Breadth & View Switcher Strip */}
      <section className="sid-band" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', background: 'var(--bg-secondary)', padding: '12px 20px' }}>
        <div style={{ flex: '1 1 280px', minWidth: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '5px', fontFamily: 'var(--font-mono)' }}>
            <span style={{ color: 'var(--accent-green)' }}>Bullish {counts.bull} ({counts.bullPct}%)</span>
            <span style={{ color: 'var(--text-muted)' }}>Neutral {counts.neutral} ({counts.neutralPct}%)</span>
            <span style={{ color: 'var(--accent-red)' }}>Bearish {counts.bear} ({counts.bearPct}%)</span>
          </div>
          <div style={{ display: 'flex', height: '6px', borderRadius: '2px', overflow: 'hidden', background: 'var(--bg-canvas)' }}>
            <div style={{ width: `${counts.bullPct}%`, background: 'var(--accent-green)' }} />
            <div style={{ width: `${counts.neutralPct}%`, background: 'var(--border-strong)' }} />
            <div style={{ width: `${counts.bearPct}%`, background: 'var(--accent-red)' }} />
          </div>
        </div>

        <div style={{ display: 'flex', gap: '14px', fontSize: '12px', fontFamily: 'var(--font-mono)' }}>
          <span>Confirmed: <strong style={{ color: 'var(--accent-green)' }}>{counts.confirmed}</strong></span>
          <span>Potential: <strong style={{ color: 'var(--accent-sky)' }}>{counts.potential}</strong></span>
          <span>Watch: <strong style={{ color: 'var(--accent-gold)' }}>{counts.watch}</strong></span>
          <span>Total: <strong>{filteredRows.length}</strong></span>
        </div>

        <div className="sid-tab-strip" role="tablist" aria-label="Scanner layout">
          {[
            { id: 'SPLIT', label: 'Heatmap + Table' },
            { id: 'HEATMAP', label: 'Heatmap Only' },
            { id: 'TABLE', label: 'Table Only' }
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={viewMode === m.id}
              onClick={() => setViewMode(m.id)}
              className={viewMode === m.id ? 'btn btn-primary' : 'btn'}
              style={{ minHeight: '28px', padding: '4px 10px', fontSize: '11px' }}
            >
              {m.label}
            </button>
          ))}
        </div>
      </section>

      {/* Interactive Sector / Instrument Heatmap */}
      {(viewMode === 'SPLIT' || viewMode === 'HEATMAP') && (
        <section className="sid-band" style={{ background: 'var(--bg-primary)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-main)' }}>
              Confluence Heatmap (Click any tile to open Chart)
            </span>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Score 0–100 · Real directional state</span>
          </div>
          {loading && filteredRows.length === 0 ? (
            <div className="skeleton" style={{ height: '120px', width: '100%' }} />
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(156px, 1fr))', gap: '8px' }}>
              {filteredRows.map((row) => {
                const score = Math.max(0, Math.min(100, Math.round(row.confluenceScore || 0)));
                const isBull = row.direction === 'bull' || String(row.trend || '').includes('UP');
                const isBear = row.direction === 'bear' || String(row.trend || '').includes('DOWN');
                const bg = isBull
                  ? 'rgba(0, 201, 135, 0.10)'
                  : isBear
                  ? 'rgba(255, 93, 104, 0.10)'
                  : 'var(--bg-secondary)';
                const borderCol = isBull
                  ? 'rgba(0, 201, 135, 0.36)'
                  : isBear
                  ? 'rgba(255, 93, 104, 0.36)'
                  : 'var(--border-color)';
                return (
                  <button
                    key={row.symbol}
                    type="button"
                    onClick={() => openInstrumentChart(row.symbol)}
                    className="card-interactive"
                    style={{
                      textAlign: 'left',
                      padding: '10px 12px',
                      background: bg,
                      border: `1px solid ${borderCol}`,
                      borderRadius: '3px',
                      color: 'var(--text-main)',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '5px',
                      touchAction: 'manipulation'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 700, fontSize: '13px' }}>
                        <AssetEmblem symbol={row.symbol} size={18} />
                        {row.symbol}
                      </span>
                      <span className="mono" style={{ fontSize: '12px', fontWeight: 700, color: isBull ? 'var(--accent-green)' : isBear ? 'var(--accent-red)' : 'var(--text-muted)' }}>
                        {score}
                      </span>
                    </div>
                    <div className="mono" style={{ fontSize: '13px', fontWeight: 600, fontFamily: 'var(--font-mono)' }}>
                      {row.price != null ? row.price.toLocaleString(undefined, { maximumFractionDigits: 4 }) : '--'}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: 'var(--text-muted)' }}>
                      <span>{row.trend || '--'}</span>
                      <span style={{ color: 'var(--accent-sky)' }}>{row.signalState}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Detailed Screener Table */}
      {(viewMode === 'SPLIT' || viewMode === 'TABLE') && (
        <section style={{ flex: 1, minHeight: '260px', overflow: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', textAlign: 'left' }}>
            <thead style={{ background: 'var(--bg-secondary)', position: 'sticky', top: 0, zIndex: 5 }}>
              <tr style={{ borderBottom: '1px solid var(--border-color)', color: 'var(--text-muted)' }}>
                <th style={{ padding: '10px 14px', fontWeight: 500, whiteSpace: 'nowrap' }}>Symbol</th>
                <th style={{ padding: '10px 12px', fontWeight: 500, whiteSpace: 'nowrap' }}>Price</th>
                <th style={{ padding: '10px 12px', fontWeight: 500, whiteSpace: 'nowrap' }}>Trend / HTF</th>
                <th style={{ padding: '10px 12px', fontWeight: 500, whiteSpace: 'nowrap' }}>S / R levels</th>
                <th style={{ padding: '10px 12px', fontWeight: 500, whiteSpace: 'nowrap' }}>Signal</th>
                <th style={{ padding: '10px 12px', fontWeight: 500, whiteSpace: 'nowrap', minWidth: '120px' }}>Confluence</th>
                <th style={{ padding: '10px 12px', fontWeight: 500, whiteSpace: 'nowrap' }}>Setups</th>
                <th style={{ padding: '10px 14px', fontWeight: 500, textAlign: 'right', whiteSpace: 'nowrap' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && filteredRows.length === 0 && (
                <tr><td colSpan={8} style={{ padding: '16px' }}><div className="skeleton" style={{ height: '96px' }} /></td></tr>
              )}
              {filteredRows.map((row) => {
                const stateColor = row.signalState === 'CONFIRMED'
                  ? (row.direction === 'bear' ? 'var(--accent-red)' : 'var(--accent-green)')
                  : row.signalState === 'POTENTIAL' ? 'var(--accent-sky)'
                  : row.signalState === 'WATCH' ? 'var(--accent-gold)' : 'var(--text-muted)';
                const acStyle = assetTagStyle(row.assetClass);
                const score = Math.max(0, Math.min(100, Math.round(row.confluenceScore || 0)));

                return (
                  <tr key={row.symbol} style={{ borderBottom: '1px solid var(--border-color)' }}>
                    <td style={{ padding: '10px 14px' }}>
                      <button
                        type="button"
                        onClick={() => openInstrumentChart(row.symbol)}
                        style={{ background: 'none', border: 'none', color: 'var(--text-main)', cursor: 'pointer', textAlign: 'left', padding: 0, display: 'flex', alignItems: 'center', gap: '8px' }}
                      >
                        <AssetEmblem symbol={row.symbol} size={20} />
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <strong style={{ fontWeight: 600 }}>{row.symbol}</strong>
                            <span style={{ fontSize: '10px', padding: '1px 5px', borderRadius: '3px', background: acStyle.bg, color: acStyle.color, border: `1px solid ${acStyle.border}` }}>
                              {row.assetClass === 'COMMODITY_METALS' ? 'METALS' : row.assetClass}
                            </span>
                          </div>
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{row.dataMode}</div>
                        </div>
                      </button>
                    </td>
                    <td className="mono" style={{ padding: '10px 12px', fontFamily: 'var(--font-mono)', fontWeight: 500 }}>
                      {row.price != null ? row.price.toLocaleString(undefined, { maximumFractionDigits: 4 }) : '--'}
                    </td>
                    <td style={{ padding: '10px 12px', fontSize: '11px' }}>
                      <strong style={{ fontWeight: 600 }}>{row.trend}</strong>
                      <div style={{ color: 'var(--text-muted)' }}>HTF: {row.htfBias || 'neutral'}</div>
                    </td>
                    <td className="mono" style={{ padding: '10px 12px', fontFamily: 'var(--font-mono)', fontSize: '11px' }}>
                      S:{row.nearestSupport ?? '--'} / R:{row.nearestResistance ?? '--'}
                    </td>
                    <td style={{ padding: '10px 12px' }}>
                      <span className="badge" style={{ background: 'var(--bg-secondary)', color: stateColor, border: `1px solid ${stateColor}` }}>
                        {row.signalState}
                      </span>
                    </td>
                    <td style={{ padding: '10px 12px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div className="progress-track" style={{ flex: 1 }}>
                          <div className="progress-fill" style={{ width: `${score}%`, background: stateColor }} />
                        </div>
                        <span className="mono" style={{ fontFamily: 'var(--font-mono)', fontWeight: 600, fontSize: '11px', minWidth: '28px' }}>{score}</span>
                      </div>
                    </td>
                    <td style={{ padding: '10px 12px' }}>
                      <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                        {(row.setups || []).slice(0, 3).map((s, idx) => (
                          <span key={idx} className="badge" style={{ fontSize: '10px', background: 'rgba(111, 130, 186, 0.14)', color: 'var(--accent-violet)', border: '1px solid rgba(111, 130, 186, 0.28)' }}>
                            {s.label}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td style={{ padding: '10px 14px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button type="button" onClick={() => openInstrumentChart(row.symbol)} className="btn btn-primary" style={{ minHeight: '28px', padding: '4px 8px', fontSize: '11px', marginRight: '4px' }}>
                        Chart
                      </button>
                      <button type="button" onClick={() => onSelectSymbol?.(row.symbol, timeframe)} className="btn" style={{ minHeight: '28px', padding: '4px 8px', fontSize: '11px', marginRight: '4px' }}>
                        Workspace
                      </button>
                      {row.tradePlan && (
                        <>
                          {onSendToPaperDesk && (
                            <button type="button" onClick={() => onSendToPaperDesk(row.symbol, row.tradePlan)} className="btn" style={{ minHeight: '28px', padding: '4px 8px', fontSize: '11px', marginRight: '4px', borderColor: 'var(--accent-green)', color: 'var(--accent-green)' }}>
                              Ticket
                            </button>
                          )}
                          <button type="button" onClick={() => onOpenTimeMachine(row.symbol, row.tradePlan)} className="btn" style={{ minHeight: '28px', padding: '4px 8px', fontSize: '11px' }}>
                            10k Sim
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
