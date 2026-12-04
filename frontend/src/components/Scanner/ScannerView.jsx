import React, { useState, useEffect } from 'react';

export function ScannerView({ onSelectSymbol, onOpenTimeMachine }) {
  const [assetClass, setAssetClass] = useState('ALL');
  const [timeframe, setTimeframe] = useState('5m');
  const [scanData, setScanData] = useState(null);
  const [loading, setLoading] = useState(false);

  const runScan = async (ac = assetClass, tf = timeframe) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/scanner/scan?assetClass=${ac}&timeframe=${tf}`);
      const json = await res.json();
      if (json.data) setScanData(json.data);
    } catch (err) {
      console.warn('Scan failed:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runScan(assetClass, timeframe);
  }, [assetClass, timeframe]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '18px 22px', gap: '16px', background: 'var(--bg-primary)', overflowY: 'auto' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 style={{ fontSize: '17px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
            Live Multi-Market Algo Scanner & ORB Screener
          </h2>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Scans Crypto, US Equities, FX & Gold in parallel for Opening Range Breakouts, 20d Breakouts, Bull Flags, RSI extremes, and SMC Confluence.
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <select
            value={assetClass}
            onChange={(e) => setAssetClass(e.target.value)}
            style={{ padding: '7px 10px', background: 'var(--bg-card)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '12px' }}
          >
            <option value="ALL">All Markets</option>
            <option value="CRYPTO">Crypto Spot</option>
            <option value="EQUITY">US Equities & ETFs</option>
            <option value="FX_METALS">FX & Gold</option>
          </select>

          <select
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

      {/* Summary Banner */}
      {scanData && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '12px' }}>
          <div style={{ display: 'flex', gap: '18px' }}>
            <span>Scanned: <strong>{scanData.totalScanned} symbols</strong></span>
            <span>Active Triggers / Signals: <strong style={{ color: 'var(--accent-cyan)' }}>{scanData.hitsCount}</strong></span>
            <span>Timeframe: <strong>{scanData.timeframe}</strong></span>
          </div>
          <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>{scanData.disclaimer}</span>
        </div>
      )}

      {/* Results Table */}
      <div className="card" style={{ flex: 1, padding: 0, overflow: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', textAlign: 'left' }}>
          <thead style={{ background: 'var(--bg-secondary)', position: 'sticky', top: 0 }}>
            <tr style={{ borderBottom: '1px solid var(--border-color)', color: 'var(--text-muted)' }}>
              <th style={{ padding: '10px 12px' }}>Symbol</th>
              <th style={{ padding: '10px 12px' }}>Price</th>
              <th style={{ padding: '10px 12px' }}>Change %</th>
              <th style={{ padding: '10px 12px' }}>Trend</th>
              <th style={{ padding: '10px 12px' }}>Signal State</th>
              <th style={{ padding: '10px 12px' }}>Confluence</th>
              <th style={{ padding: '10px 12px' }}>RSI / RVOL</th>
              <th style={{ padding: '10px 12px' }}>Detected Setups (ORB / SMC / Classical)</th>
              <th style={{ padding: '10px 12px', textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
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
                  <td style={{ padding: '10px 12px', fontFamily: 'var(--font-mono)', color: (row.changePct || 0) >= 0 ? '#10b981' : '#ef4444' }}>
                    {row.changePct != null ? `${row.changePct >= 0 ? '+' : ''}${row.changePct}%` : '--'}
                  </td>
                  <td style={{ padding: '10px 12px', fontWeight: 600 }}>{row.trend}</td>
                  <td style={{ padding: '10px 12px' }}>
                    <span className="badge" style={{ background: 'rgba(255,255,255,0.05)', color: stateColor, border: `1px solid ${stateColor}40` }}>
                      {row.signalState}
                    </span>
                  </td>
                  <td style={{ padding: '10px 12px', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                    {row.confluenceScore} / 100
                  </td>
                  <td style={{ padding: '10px 12px', fontFamily: 'var(--font-mono)', fontSize: '11px' }}>
                    RSI {row.rsi14 ?? '--'} • {row.rvol}x
                  </td>
                  <td style={{ padding: '10px 12px' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                      {row.setups && row.setups.length > 0 ? row.setups.map((s, idx) => (
                        <span key={idx} className="badge" style={{
                          fontSize: '10px',
                          background: s.direction === 'bull' ? 'rgba(16,185,129,0.14)' : 'rgba(239,68,68,0.14)',
                          color: s.direction === 'bull' ? '#34d399' : '#f87171'
                        }}>
                          {s.label}
                        </span>
                      )) : (
                        <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>No rule trigger yet</span>
                      )}
                    </div>
                  </td>
                  <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                    <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                      <button
                        className="btn"
                        style={{ padding: '4px 9px', fontSize: '11px' }}
                        onClick={() => onSelectSymbol(row.symbol, timeframe)}
                      >
                        Chart
                      </button>
                      {row.tradePlan && onOpenTimeMachine && (
                        <button
                          className="btn btn-primary"
                          style={{ padding: '4px 9px', fontSize: '11px' }}
                          onClick={() => onOpenTimeMachine(row.symbol, row.tradePlan)}
                        >
                          Time Machine
                        </button>
                      )}
                    </div>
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
