import React, { useState, useEffect } from 'react';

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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '18px 22px', gap: '16px', background: 'var(--bg-primary)', overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 style={{ fontSize: '17px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
            Live Multi-Market Algo Scanner &amp; Setup Screener
          </h2>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Scans Trend, HTF Alignment, Support/Resistance, Opening Range Breakouts, Bull Flags &amp; SMC Confluence in parallel.
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <select
            aria-label="Filter asset class"
            value={assetClass}
            onChange={(e) => setAssetClass(e.target.value)}
            style={{ padding: '7px 10px', background: 'var(--bg-card)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '12px' }}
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
            style={{ padding: '7px 10px', background: 'var(--bg-card)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '12px' }}
          >
            <option value="5m">5m Intraday (ORB)</option>
            <option value="15m">15m Structure</option>
            <option value="1H">1H Swing Bias</option>
            <option value="1D">1D Daily Setups</option>
          </select>

          <button onClick={() => runScan()} disabled={loading} className="btn btn-primary">
            {loading ? 'Scanning...' : '↻ Rescan Live'}
          </button>
        </div>
      </div>

      {scanData && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '12px', flexWrap: 'wrap', gap: '8px' }}>
          <div style={{ display: 'flex', gap: '18px', flexWrap: 'wrap' }}>
            <span>Scanned: <strong>{scanData.totalScanned} symbols</strong></span>
            <span>Actionable Triggers: <strong style={{ color: 'var(--accent-cyan)' }}>{scanData.hitsCount}</strong></span>
            <span>Timeframe: <strong>{scanData.timeframe}</strong></span>
          </div>
          <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>{scanData.disclaimer}</span>
        </div>
      )}

      <div className="card" style={{ flex: 1, padding: 0, overflow: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', textAlign: 'left' }}>
          <thead style={{ background: 'var(--bg-secondary)', position: 'sticky', top: 0 }}>
            <tr style={{ borderBottom: '1px solid var(--border-color)', color: 'var(--text-muted)' }}>
              <th style={{ padding: '10px 10px', whiteSpace: 'nowrap' }}>Symbol</th>
              <th style={{ padding: '10px 10px', whiteSpace: 'nowrap' }}>Price</th>
              <th style={{ padding: '10px 10px', whiteSpace: 'nowrap' }}>Trend / HTF</th>
              <th style={{ padding: '10px 10px', whiteSpace: 'nowrap' }}>S / R Levels</th>
              <th style={{ padding: '10px 10px', whiteSpace: 'nowrap' }}>Signal</th>
              <th style={{ padding: '10px 10px', whiteSpace: 'nowrap' }}>Score</th>
              <th style={{ padding: '10px 10px', whiteSpace: 'nowrap' }}>Setups</th>
              <th style={{ padding: '10px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading && (!scanData?.results?.length) && (
              <tr><td colSpan={8} style={{ padding: '18px' }}><div className="skeleton" style={{ height: '90px' }} /></td></tr>
            )}
            {(scanData?.results || []).map((row) => {
              const stateColor = row.signalState === 'CONFIRMED'
                ? (row.direction === 'bear' ? '#ef4444' : '#10b981')
                : row.signalState === 'POTENTIAL' ? '#06b6d4'
                : row.signalState === 'WATCH' ? '#f59e0b' : 'var(--text-muted)';

              return (
                <tr key={row.symbol} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                  <td style={{ padding: '10px 12px' }}>
                    <div style={{ fontWeight: 700 }}>{row.symbol}</div>
                    <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{row.assetClass} • {row.dataMode}</div>
                  </td>
                  <td style={{ padding: '10px 12px', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
                    {row.price != null ? row.price.toLocaleString(undefined, { maximumFractionDigits: 4 }) : '---'}
                  </td>
                  <td style={{ padding: '10px 12px', fontSize: '11px' }}>
                    <strong>{row.trend}</strong>
                    <div style={{ color: 'var(--text-muted)' }}>HTF: {row.htfBias || 'neutral'}</div>
                  </td>
                  <td style={{ padding: '10px 12px', fontFamily: 'var(--font-mono)', fontSize: '11px' }}>
                    S:{row.nearestSupport ?? '--'} / R:{row.nearestResistance ?? '--'}
                  </td>
                  <td style={{ padding: '10px 12px' }}>
                    <span className="badge" style={{ background: 'rgba(255,255,255,0.05)', color: stateColor, border: `1px solid ${stateColor}40` }}>
                      {row.signalState}
                    </span>
                  </td>
                  <td style={{ padding: '10px 12px', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                    {row.confluenceScore || 0}/100
                  </td>
                  <td style={{ padding: '10px 12px' }}>
                    <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                      {(row.setups || []).slice(0, 3).map((s, idx) => (
                        <span key={idx} className="badge" style={{ fontSize: '9px', background: 'rgba(6,182,212,0.12)', color: '#22d3ee' }}>
                          {s.label}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td style={{ padding: '10px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <button onClick={() => onSelectSymbol(row.symbol, timeframe)} className="btn" style={{ padding: '4px 8px', fontSize: '11px', marginRight: '4px' }}>
                      Chart
                    </button>
                    {row.tradePlan && (
                      <>
                        {onSendToPaperDesk && (
                          <button onClick={() => onSendToPaperDesk(row.symbol, row.tradePlan)} className="btn" style={{ padding: '4px 8px', fontSize: '11px', marginRight: '4px', borderColor: '#10b981', color: '#34d399' }}>
                            Ticket
                          </button>
                        )}
                        <button onClick={() => onOpenTimeMachine(row.symbol, row.tradePlan)} className="btn btn-primary" style={{ padding: '4px 8px', fontSize: '11px' }}>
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
