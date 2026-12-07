import React, { useState, useEffect, useRef } from 'react';

export function MacroView({ onNotice }) {
  const [dashboard, setDashboard] = useState(null);
  const [selectedSeriesId, setSelectedSeriesId] = useState('DFII10');
  const [seriesData, setSeriesData] = useState(null);
  const [correlations, setCorrelations] = useState(null);
  const chartRef = useRef(null);

  const loadMacro = async () => {
    try {
      const [dRes, cRes, sRes] = await Promise.all([
        fetch('/api/macro/xauusd-dashboard'),
        fetch('/api/macro/correlations'),
        fetch(`/api/macro/${selectedSeriesId}`)
      ]);
      const [dJson, cJson, sJson] = await Promise.all([dRes.json(), cRes.json(), sRes.json()]);
      if (dJson.data) setDashboard(dJson.data);
      if (cJson.data) setCorrelations(cJson.data);
      if (sJson.data) setSeriesData(sJson.data);
    } catch (err) {
      onNotice?.(`Macro load error: ${err.message}`, 'error');
    }
  };

  useEffect(() => {
    loadMacro();
  }, [selectedSeriesId]);

  useEffect(() => {
    const canvas = chartRef.current;
    const pts = seriesData?.data?.slice(-90);
    if (!canvas || !pts || pts.length < 2) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w <= 0 || h <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#070a10';
    ctx.fillRect(0, 0, w, h);

    const vals = pts.map(p => p.value);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = max - min || 1;

    ctx.strokeStyle = '#06b6d4';
    ctx.lineWidth = 2;
    ctx.beginPath();
    pts.forEach((p, idx) => {
      const x = 10 + (idx / (pts.length - 1)) * (w - 20);
      const y = h - 18 - ((p.value - min) / span) * (h - 32);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px JetBrains Mono, monospace';
    ctx.fillText(`${selectedSeriesId} (${seriesData.source}) • Min: ${min} Max: ${max} Latest: ${vals[vals.length - 1]}`, 12, 14);
  }, [seriesData, selectedSeriesId]);

  if (!dashboard) {
    return (
      <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div className="skeleton" style={{ height: '80px' }} />
        <div className="skeleton" style={{ height: '140px' }} />
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '18px 22px', gap: '18px', background: 'var(--bg-primary)', overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
        <div>
          <h2 style={{ fontSize: '17px', fontWeight: 700, textTransform: 'uppercase' }}>
            Live Macro Intelligence &amp; CFTC Positioning (XAUUSD: {dashboard.currentPrice})
          </h2>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Real FRED Public CSV ({dashboard.dataSources?.yieldsAndDollar}), COMEX Metals ({dashboard.dataSources?.metals}), &amp; CFTC Disaggregated COT
          </span>
        </div>
        <button onClick={loadMacro} className="btn btn-primary">↻ Refresh Live Macro</button>
      </div>

      {dashboard.embargo?.active && (
        <div style={{ padding: '12px 16px', background: 'rgba(239, 68, 68, 0.15)', border: '1px solid #ef4444', borderRadius: '6px' }}>
          <strong style={{ color: '#ef4444' }}>EMBARGO ACTIVE: </strong>{dashboard.embargo.banner}
        </div>
      )}

      <div className="card" style={{ background: 'linear-gradient(135deg, rgba(6, 182, 212, 0.08) 0%, rgba(0, 0, 0, 0.4) 100%)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
          <span style={{ fontSize: '11px', color: 'var(--accent-cyan)', fontWeight: 700 }}>GOLD MACRO REGIME</span>
          <span className="badge badge-health-high">TAILWIND SCORE: {dashboard.macroRegime.goldTailwindScore}/100</span>
        </div>
        <h3 style={{ fontSize: '16px', fontWeight: 800, marginBottom: '4px' }}>
          {dashboard.macroRegime.regime} ({dashboard.macroRegime.bias})
        </h3>
        <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{dashboard.macroRegime.description}</p>
      </div>

      <div className="responsive-3col">
        <div className="card">
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>10Y US REAL YIELD (DFII10)</div>
          <div style={{ fontSize: '24px', fontWeight: 800, fontFamily: 'var(--font-mono)', marginTop: '4px' }}>
            {dashboard.keyDrivers.realYield10Y.current ?? '--'}%
          </div>
          <div style={{ fontSize: '12px', color: '#10b981', marginTop: '4px' }}>20d Δ: {dashboard.keyDrivers.realYield10Y.delta20d}%</div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '8px', borderTop: '1px solid var(--border-color)', paddingTop: '6px' }}>
            Real XAU Corr r: <strong>{correlations?.xauusd_vs_real_yields?.correlation ?? dashboard.keyDrivers.realYield10Y.correlationWithGold}</strong> (p={dashboard.keyDrivers.realYield10Y.pValue})
          </div>
        </div>

        <div className="card">
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>BROAD DOLLAR (DTWEXBGS)</div>
          <div style={{ fontSize: '24px', fontWeight: 800, fontFamily: 'var(--font-mono)', marginTop: '4px' }}>
            {dashboard.keyDrivers.dollarIndexDxy.current ?? '--'}
          </div>
          <div style={{ fontSize: '12px', color: '#10b981', marginTop: '4px' }}>20d Δ: {dashboard.keyDrivers.dollarIndexDxy.delta20d}</div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '8px', borderTop: '1px solid var(--border-color)', paddingTop: '6px' }}>
            Real XAU Corr r: <strong>{correlations?.xauusd_vs_dxy?.correlation ?? dashboard.keyDrivers.dollarIndexDxy.correlationWithGold}</strong> (p={dashboard.keyDrivers.dollarIndexDxy.pValue})
          </div>
        </div>

        <div className="card">
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>GOLD / SILVER RATIO ({dashboard.silverPrice != null ? dashboard.silverPrice.toFixed(2) : '--'})</div>
          <div style={{ fontSize: '24px', fontWeight: 800, fontFamily: 'var(--font-mono)', marginTop: '4px' }}>
            {dashboard.keyDrivers.goldSilverRatio.ratio}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
            Z-Score: <strong>{dashboard.keyDrivers.goldSilverRatio.zScore}</strong> (n={dashboard.keyDrivers.goldSilverRatio.sampleSize || 0})
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '8px', borderTop: '1px solid var(--border-color)', paddingTop: '6px' }}>
            Valuation: <strong>{dashboard.keyDrivers.goldSilverRatio.valuation}</strong>
          </div>
        </div>
      </div>

      {/* Live FRED Macro Time-Series Chart */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <h4 style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase' }}>Live FRED Macroeconomic Time Series</h4>
          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
            {['DFII10', 'DGS10', 'T10YIE', 'DTWEXBGS', 'DFF', 'WALCL'].map(id => (
              <button
                key={id}
                onClick={() => setSelectedSeriesId(id)}
                className="btn"
                style={{
                  padding: '4px 8px',
                  fontSize: '10px',
                  background: selectedSeriesId === id ? 'var(--accent-cyan)' : undefined,
                  color: selectedSeriesId === id ? '#000' : undefined
                }}
              >
                {id}
              </button>
            ))}
          </div>
        </div>
        <div style={{ height: '160px', border: '1px solid var(--border-color)', borderRadius: '6px', overflow: 'hidden' }}>
          <canvas ref={chartRef} style={{ width: '100%', height: '100%', display: 'block' }} />
        </div>
      </div>

      {dashboard.cotReport && (
        <div className="card">
          <h4 style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '10px' }}>
            CFTC COMEX Gold COT Report ({dashboard.cotReport.isLive ? `${dashboard.cotReport.reportDate} • ${dashboard.cotReport.source}` : 'UNSYNCED / AWAITING CFTC'})
          </h4>
          {dashboard.cotReport.isLive ? (
            <div className="responsive-4col" style={{ fontSize: '12px' }}>
              <div>
                <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '10px' }}>MANAGED MONEY NET (WOW)</span>
                <strong style={{ fontFamily: 'var(--font-mono)' }}>
                  {dashboard.cotReport.managedMoney.net.toLocaleString()} ({dashboard.cotReport.managedMoney.netChangeWow >= 0 ? `+${dashboard.cotReport.managedMoney.netChangeWow}` : dashboard.cotReport.managedMoney.netChangeWow})
                </strong>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '10px' }}>52W PERCENTILE</span>
                <strong style={{ color: '#f59e0b' }}>{dashboard.cotReport.managedMoney.percentile52W ?? '--'}%</strong>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '10px' }}>COMMERCIAL NET</span>
                <strong style={{ fontFamily: 'var(--font-mono)' }}>{dashboard.cotReport.commercial.net.toLocaleString()}</strong>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '10px' }}>POSTURE</span>
                <span className="badge badge-synthetic">{dashboard.cotReport.sentimentLabel}</span>
              </div>
            </div>
          ) : (
            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
              CFTC live Commitments of Traders report unavailable ({dashboard.cotReport.source || 'OFFLINE'}). Placeholder metrics suppressed.
            </div>
          )}
        </div>
      )}

      {dashboard.fearAndGreed && (
        <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <span style={{ fontSize: '10px', color: 'var(--accent-cyan)', fontWeight: 700, display: 'block' }}>
              MARKET SENTIMENT • {dashboard.fearAndGreed.source}
            </span>
            <strong style={{ fontSize: '15px' }}>
              Crypto Fear &amp; Greed Index: {dashboard.fearAndGreed.value}/100 ({dashboard.fearAndGreed.classification})
            </strong>
          </div>
          <div style={{ display: 'flex', gap: '6px' }}>
            {(dashboard.fearAndGreed.history || []).slice(0, 5).map((h, i) => (
              <span key={i} className="badge" style={{ background: h.value >= 60 ? 'rgba(16,185,129,0.14)' : h.value <= 30 ? 'rgba(239,68,68,0.14)' : 'rgba(245,158,11,0.14)' }}>
                D-{i}: {h.value}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
