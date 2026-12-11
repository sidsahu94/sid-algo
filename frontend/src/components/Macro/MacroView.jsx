import React, { useState, useEffect, useRef } from 'react';
import { Icon } from '../Shell/Icons.jsx';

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

    const styles = getComputedStyle(document.documentElement);
    const bgCanvas = styles.getPropertyValue('--bg-canvas').trim() || '#0B0E12';
    const textMuted = styles.getPropertyValue('--text-muted').trim() || '#84909E';
    const gridColor = styles.getPropertyValue('--border-color').trim() || 'rgba(243,245,247,0.08)';
    const lineAccent = styles.getPropertyValue('--accent-cyan').trim() || '#20C9A6';

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = bgCanvas;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    for (let r = 1; r <= 3; r++) {
      const gy = (h / 4) * r;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }

    const vals = pts.map(p => p.value);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = max - min || 1;

    ctx.strokeStyle = lineAccent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    pts.forEach((p, idx) => {
      const x = 12 + (idx / (pts.length - 1)) * (w - 24);
      const y = h - 18 - ((p.value - min) / span) * (h - 36);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    ctx.fillStyle = textMuted;
    ctx.font = '11px IBM Plex Mono, monospace';
    ctx.fillText(`${selectedSeriesId} (${seriesData.source}) · Min ${min} · Max ${max} · Latest ${vals[vals.length - 1]}`, 12, 16);
  }, [seriesData, selectedSeriesId]);

  if (!dashboard) {
    return (
      <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div className="skeleton" style={{ height: '80px' }} />
        <div className="skeleton" style={{ height: '140px' }} />
      </div>
    );
  }

  const tailwindScore = Math.max(0, Math.min(100, Number(dashboard.macroRegime?.goldTailwindScore || 0)));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '16px 20px', gap: '16px', background: 'var(--bg-primary)', overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 className="mono" style={{ fontSize: '17px', fontWeight: 600 }}>
            Macro Intelligence &amp; CFTC Positioning · XAUUSD {dashboard.currentPrice}
          </h2>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            FRED Public CSV ({dashboard.dataSources?.yieldsAndDollar}), COMEX Metals ({dashboard.dataSources?.metals}), &amp; CFTC COT
          </span>
        </div>
        <button type="button" onClick={loadMacro} className="btn btn-primary">
          <Icon name="refresh" size={14} />
          <span>Refresh Macro</span>
        </button>
      </div>

      {dashboard.embargo?.active && (
        <div role="alert" style={{ padding: '12px 16px', background: 'rgba(240, 100, 100, 0.14)', border: '1px solid var(--accent-red)', borderRadius: '8px' }}>
          <strong style={{ color: 'var(--accent-red)' }}>Embargo active: </strong>{dashboard.embargo.banner}
        </div>
      )}

      <div className="card" style={{ borderLeft: '3px solid var(--accent-gold)', display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <span style={{ fontSize: '12px', color: 'var(--accent-gold)', fontWeight: 600 }}>Gold macro regime</span>
          <span className="badge badge-health-high">Tailwind {tailwindScore}/100</span>
        </div>
        <h3 style={{ fontSize: '16px', fontWeight: 600 }}>
          {dashboard.macroRegime.regime} ({dashboard.macroRegime.bias})
        </h3>
        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${tailwindScore}%`, background: tailwindScore >= 60 ? 'var(--accent-green)' : tailwindScore >= 40 ? 'var(--accent-gold)' : 'var(--accent-red)' }} />
        </div>
        <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{dashboard.macroRegime.description}</p>
      </div>

      <div className="responsive-3col">
        <div className="card" style={{ borderTop: '2px solid var(--accent-cyan)' }}>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>10Y US real yield (DFII10)</div>
          <div className="mono" style={{ fontSize: '24px', fontWeight: 600, fontFamily: 'var(--font-mono)', marginTop: '4px' }}>
            {dashboard.keyDrivers.realYield10Y.current ?? '--'}%
          </div>
          <div className="mono" style={{ fontSize: '12px', color: (dashboard.keyDrivers.realYield10Y.delta20d ?? 0) <= 0 ? 'var(--accent-green)' : 'var(--accent-red)', marginTop: '4px' }}>
            20d Δ: {dashboard.keyDrivers.realYield10Y.delta20d}%
          </div>
          <div className="mono" style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '8px', borderTop: '1px solid var(--border-color)', paddingTop: '8px' }}>
            XAU corr r: <strong style={{ color: 'var(--text-main)' }}>{correlations?.xauusd_vs_real_yields?.correlation ?? dashboard.keyDrivers.realYield10Y.correlationWithGold}</strong> (p={dashboard.keyDrivers.realYield10Y.pValue})
          </div>
        </div>

        <div className="card" style={{ borderTop: '2px solid var(--accent-violet)' }}>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Broad dollar (DTWEXBGS)</div>
          <div className="mono" style={{ fontSize: '24px', fontWeight: 600, fontFamily: 'var(--font-mono)', marginTop: '4px' }}>
            {dashboard.keyDrivers.dollarIndexDxy.current ?? '--'}
          </div>
          <div className="mono" style={{ fontSize: '12px', color: (dashboard.keyDrivers.dollarIndexDxy.delta20d ?? 0) <= 0 ? 'var(--accent-green)' : 'var(--accent-red)', marginTop: '4px' }}>
            20d Δ: {dashboard.keyDrivers.dollarIndexDxy.delta20d}
          </div>
          <div className="mono" style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '8px', borderTop: '1px solid var(--border-color)', paddingTop: '8px' }}>
            XAU corr r: <strong style={{ color: 'var(--text-main)' }}>{correlations?.xauusd_vs_dxy?.correlation ?? dashboard.keyDrivers.dollarIndexDxy.correlationWithGold}</strong> (p={dashboard.keyDrivers.dollarIndexDxy.pValue})
          </div>
        </div>

        <div className="card" style={{ borderTop: '2px solid var(--accent-gold)' }}>
          <div className="mono" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Gold / silver ratio ({dashboard.silverPrice != null ? dashboard.silverPrice.toFixed(2) : '--'})</div>
          <div className="mono" style={{ fontSize: '24px', fontWeight: 600, fontFamily: 'var(--font-mono)', marginTop: '4px' }}>
            {dashboard.keyDrivers.goldSilverRatio.ratio}
          </div>
          <div className="mono" style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
            Z-score: <strong style={{ color: 'var(--text-main)' }}>{dashboard.keyDrivers.goldSilverRatio.zScore}</strong> (n={dashboard.keyDrivers.goldSilverRatio.sampleSize || 0})
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '8px', borderTop: '1px solid var(--border-color)', paddingTop: '8px' }}>
            Valuation: <strong style={{ color: 'var(--accent-gold)' }}>{dashboard.keyDrivers.goldSilverRatio.valuation}</strong>
          </div>
        </div>
      </div>

      {/* Live FRED Macro Time-Series Chart */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <h4 style={{ fontSize: '13px', fontWeight: 600 }}>FRED Macroeconomic Time Series</h4>
          <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
            {['DFII10', 'DGS10', 'T10YIE', 'DTWEXBGS', 'DFF', 'WALCL'].map(id => (
              <button
                key={id}
                type="button"
                onClick={() => setSelectedSeriesId(id)}
                className={selectedSeriesId === id ? 'btn btn-primary' : 'btn'}
                style={{ minHeight: '28px', padding: '4px 8px', fontSize: '11px' }}
              >
                {id}
              </button>
            ))}
          </div>
        </div>
        <div style={{ height: '168px', border: '1px solid var(--border-color)', borderRadius: '6px', overflow: 'hidden' }}>
          <canvas ref={chartRef} style={{ width: '100%', height: '100%', display: 'block' }} />
        </div>
      </div>

      {dashboard.cotReport && (
        <div className="card">
          <h4 style={{ fontSize: '13px', fontWeight: 600, marginBottom: '12px' }}>
            CFTC COMEX Gold COT ({dashboard.cotReport.isLive ? `${dashboard.cotReport.reportDate} · ${dashboard.cotReport.source}` : 'Awaiting CFTC Sync'})
          </h4>
          {dashboard.cotReport.isLive ? (
            <div className="responsive-4col" style={{ fontSize: '12px' }}>
              <div>
                <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '11px' }}>Managed money net (WoW)</span>
                <strong className="mono" style={{ fontFamily: 'var(--font-mono)' }}>
                  {dashboard.cotReport.managedMoney.net.toLocaleString()} ({dashboard.cotReport.managedMoney.netChangeWow >= 0 ? `+${dashboard.cotReport.managedMoney.netChangeWow}` : dashboard.cotReport.managedMoney.netChangeWow})
                </strong>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '11px' }}>52w percentile</span>
                <strong className="mono" style={{ color: 'var(--accent-gold)' }}>{dashboard.cotReport.managedMoney.percentile52W ?? '--'}%</strong>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '11px' }}>Commercial net</span>
                <strong className="mono" style={{ fontFamily: 'var(--font-mono)' }}>{dashboard.cotReport.commercial.net.toLocaleString()}</strong>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '11px' }}>Posture</span>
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
        <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <span style={{ fontSize: '11px', color: 'var(--accent-cyan)', fontWeight: 500, display: 'block' }}>
              Market sentiment · {dashboard.fearAndGreed.source}
            </span>
            <strong className="mono" style={{ fontSize: '15px', fontWeight: 600 }}>
              Crypto Fear &amp; Greed Index: {dashboard.fearAndGreed.value}/100 ({dashboard.fearAndGreed.classification})
            </strong>
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {(dashboard.fearAndGreed.history || []).slice(0, 5).map((h, i) => (
              <span key={i} className="badge" style={{ background: h.value >= 60 ? 'rgba(32,201,151,0.14)' : h.value <= 30 ? 'rgba(240,100,100,0.14)' : 'rgba(214,180,106,0.14)', color: h.value >= 60 ? 'var(--accent-green)' : h.value <= 30 ? 'var(--accent-red)' : 'var(--accent-gold)' }}>
                D-{i}: {h.value}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
