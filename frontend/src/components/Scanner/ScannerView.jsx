import React, { useState, useEffect, useMemo } from 'react';
import { Icon } from '../Shell/Icons.jsx';

function assetTagStyle(assetClass) {
  if (assetClass === 'CRYPTO') return { bg: 'rgba(124, 140, 255, 0.14)', color: 'var(--accent-violet)', border: 'rgba(124, 140, 255, 0.30)' };
  if (assetClass === 'FOREX') return { bg: 'rgba(56, 189, 248, 0.14)', color: 'var(--accent-sky)', border: 'rgba(56, 189, 248, 0.30)' };
  if (assetClass === 'COMMODITY_METALS' || assetClass === 'COMMODITY_ENERGY') return { bg: 'rgba(214, 180, 106, 0.14)', color: 'var(--accent-gold)', border: 'rgba(214, 180, 106, 0.30)' };
  return { bg: 'rgba(32, 201, 166, 0.14)', color: 'var(--accent-cyan)', border: 'rgba(32, 201, 166, 0.30)' };
}

export function ScannerView({ onSelectSymbol, onOpenTimeMachine, onSendToPaperDesk, onNotice }) {
  const [assetClass, setAssetClass] = useState('ALL');
  const [timeframe, setTimeframe] = useState('5m');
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

  const counts = useMemo(() => {
    const rows = scanData?.results || [];
    return {
      confirmed: rows.filter(r => r.signalState === 'CONFIRMED').length,
      potential: rows.filter(r => r.signalState === 'POTENTIAL').length,
      watch: rows.filter(r => r.signalState === 'WATCH').length,
      noTrade: rows.filter(r => !['CONFIRMED', 'POTENTIAL', 'WATCH'].includes(r.signalState)).length
    };
  }, [scanData]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '16px 20px', gap: '16px', background: 'var(--bg-primary)', overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 style={{ fontSize: '17px', fontWeight: 600 }}>
            Multi-Market Setup Screener
          </h2>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Parallel trend, HTF bias, S/R levels, ORB breakouts, and SMC confluence scoring
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <select
            aria-label="Filter asset class"
            value={assetClass}
            onChange={(e) => setAssetClass(e.target.value)}
            style={{ padding: '7px 10px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px', fontSize: '12px' }}
          >
            <option value="ALL">All Markets</option>
            <option value="CRYPTO">Crypto Spot</option>
            <option value="EQUITY">US Equities &amp; ETFs</option>
            <option value="FX_METALS">FX &amp; Gold</option>
          </select>

          <select
            aria-label="Scanner timeframe"
            value={timeframe}
            onChange={(e) => setTimeframe(e.target.value)}
            style={{ padding: '7px 10px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px', fontSize: '12px' }}
          >
            <option value="5m">5m Intraday (ORB)</option>
            <option value="15m">15m Structure</option>
            <option value="1H">1H Swing Bias</option>
            <option value="1D">1D Daily Setups</option>
          </select>

          <button type="button" onClick={() => runScan()} disabled={loading} className="btn btn-primary">
            <Icon name="refresh" size={14} />
            <span>{loading ? 'Scanning…' : 'Rescan Live'}</span>
          </button>
        </div>
      </div>

      {scanData && (
        <div className="responsive-4col">
          <div className="card" style={{ borderLeft: '3px solid var(--accent-green)' }}>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Confirmed triggers</div>
            <div className="mono" style={{ fontSize: '20px', fontWeight: 600, color: 'var(--accent-green)', marginTop: '2px' }}>{counts.confirmed}</div>
          </div>
          <div className="card" style={{ borderLeft: '3px solid var(--accent-cyan)' }}>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Potential setups</div>
            <div className="mono" style={{ fontSize: '20px', fontWeight: 600, color: 'var(--accent-cyan)', marginTop: '2px' }}>{counts.potential}</div>
          </div>
          <div className="card" style={{ borderLeft: '3px solid var(--accent-gold)' }}>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Watchlist alerts</div>
            <div className="mono" style={{ fontSize: '20px', fontWeight: 600, color: 'var(--accent-gold)', marginTop: '2px' }}>{counts.watch}</div>
          </div>
          <div className="card">
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Scanned ({scanData.timeframe})</div>
            <div className="mono" style={{ fontSize: '20px', fontWeight: 600, marginTop: '2px' }}>{scanData.totalScanned}</div>
          </div>
        </div>
      )}

      <div className="card" style={{ flex: 1, padding: 0, overflow: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', textAlign: 'left' }}>
          <thead style={{ background: 'var(--bg-secondary)', position: 'sticky', top: 0, zIndex: 5 }}>
            <tr style={{ borderBottom: '1px solid var(--border-color)', color: 'var(--text-muted)' }}>
              <th style={{ padding: '10px 12px', fontWeight: 500, whiteSpace: 'nowrap' }}>Symbol</th>
              <th style={{ padding: '10px 12px', fontWeight: 500, whiteSpace: 'nowrap' }}>Price</th>
              <th style={{ padding: '10px 12px', fontWeight: 500, whiteSpace: 'nowrap' }}>Trend / HTF</th>
              <th style={{ padding: '10px 12px', fontWeight: 500, whiteSpace: 'nowrap' }}>S / R levels</th>
              <th style={{ padding: '10px 12px', fontWeight: 500, whiteSpace: 'nowrap' }}>Signal</th>
              <th style={{ padding: '10px 12px', fontWeight: 500, whiteSpace: 'nowrap', minWidth: '120px' }}>Confluence</th>
              <th style={{ padding: '10px 12px', fontWeight: 500, whiteSpace: 'nowrap' }}>Setups</th>
              <th style={{ padding: '10px 12px', fontWeight: 500, textAlign: 'right', whiteSpace: 'nowrap' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading && (!scanData?.results?.length) && (
              <tr><td colSpan={8} style={{ padding: '16px' }}><div className="skeleton" style={{ height: '96px' }} /></td></tr>
            )}
            {(scanData?.results || []).map((row) => {
              const stateColor = row.signalState === 'CONFIRMED'
                ? (row.direction === 'bear' ? 'var(--accent-red)' : 'var(--accent-green)')
                : row.signalState === 'POTENTIAL' ? 'var(--accent-cyan)'
                : row.signalState === 'WATCH' ? 'var(--accent-gold)' : 'var(--text-muted)';
              const acStyle = assetTagStyle(row.assetClass);
              const score = Math.max(0, Math.min(100, Math.round(row.confluenceScore || 0)));

              return (
                <tr key={row.symbol} style={{ borderBottom: '1px solid var(--border-color)' }}>
                  <td style={{ padding: '10px 12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontWeight: 600 }}>{row.symbol}</span>
                      <span style={{ fontSize: '10px', padding: '1px 5px', borderRadius: '4px', background: acStyle.bg, color: acStyle.color, border: `1px solid ${acStyle.border}` }}>
                        {row.assetClass === 'COMMODITY_METALS' ? 'METALS' : row.assetClass}
                      </span>
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{row.dataMode}</div>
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
                        <span key={idx} className="badge" style={{ fontSize: '10px', background: 'rgba(124, 140, 255, 0.12)', color: 'var(--accent-violet)', border: '1px solid rgba(124, 140, 255, 0.25)' }}>
                          {s.label}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td style={{ padding: '10px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <button type="button" onClick={() => onSelectSymbol(row.symbol, timeframe)} className="btn" style={{ minHeight: '28px', padding: '4px 8px', fontSize: '11px', marginRight: '4px' }}>
                      Chart
                    </button>
                    {row.tradePlan && (
                      <>
                        {onSendToPaperDesk && (
                          <button type="button" onClick={() => onSendToPaperDesk(row.symbol, row.tradePlan)} className="btn" style={{ minHeight: '28px', padding: '4px 8px', fontSize: '11px', marginRight: '4px', borderColor: 'var(--accent-green)', color: 'var(--accent-green)' }}>
                            Ticket
                          </button>
                        )}
                        <button type="button" onClick={() => onOpenTimeMachine(row.symbol, row.tradePlan)} className="btn btn-primary" style={{ minHeight: '28px', padding: '4px 8px', fontSize: '11px' }}>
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
      </div>
    </div>
  );
}
