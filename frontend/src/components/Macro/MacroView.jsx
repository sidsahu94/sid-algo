import React, { useState, useEffect } from 'react';

export function MacroView() {
  const [dashboard, setDashboard] = useState(null);

  const loadMacro = async () => {
    try {
      const res = await fetch('/api/macro/xauusd-dashboard');
      const json = await res.json();
      if (json.data) setDashboard(json.data);
    } catch (err) {
      console.warn('Macro load error:', err);
    }
  };

  useEffect(() => {
    loadMacro();
  }, []);

  if (!dashboard) {
    return (
      <div style={{ padding: '24px', color: 'var(--text-muted)' }}>
        Loading live Macro Intelligence & COT Analytics...
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '18px 22px', gap: '18px', background: 'var(--bg-primary)', overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px' }}>
        <div>
          <h2 style={{ fontSize: '17px', fontWeight: 700, textTransform: 'uppercase' }}>
            Macro Intelligence & Intermarket (XAUUSD Live Price: {dashboard.currentPrice})
          </h2>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Real yields (DFII10), broad USD (DTWEXBGS), CFTC COMEX Gold COT positioning, and rolling return correlations.
          </span>
        </div>
        <button onClick={loadMacro} className="btn btn-primary">↻ Refresh Macro</button>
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

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px' }}>
        <div className="card">
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>10Y US REAL YIELD (DFII10)</div>
          <div style={{ fontSize: '24px', fontWeight: 800, fontFamily: 'var(--font-mono)', marginTop: '4px' }}>
            {dashboard.keyDrivers.realYield10Y.current}%
          </div>
          <div style={{ fontSize: '12px', color: '#10b981', marginTop: '4px' }}>20d Δ: {dashboard.keyDrivers.realYield10Y.delta20d}%</div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '8px', borderTop: '1px solid var(--border-color)', paddingTop: '6px' }}>
            Gold r: <strong>{dashboard.keyDrivers.realYield10Y.correlationWithGold}</strong> (p={dashboard.keyDrivers.realYield10Y.pValue})
          </div>
        </div>

        <div className="card">
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>BROAD DOLLAR (DTWEXBGS)</div>
          <div style={{ fontSize: '24px', fontWeight: 800, fontFamily: 'var(--font-mono)', marginTop: '4px' }}>
            {dashboard.keyDrivers.dollarIndexDxy.current}
          </div>
          <div style={{ fontSize: '12px', color: '#10b981', marginTop: '4px' }}>20d Δ: {dashboard.keyDrivers.dollarIndexDxy.delta20d}</div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '8px', borderTop: '1px solid var(--border-color)', paddingTop: '6px' }}>
            Gold r: <strong>{dashboard.keyDrivers.dollarIndexDxy.correlationWithGold}</strong> (p={dashboard.keyDrivers.dollarIndexDxy.pValue})
          </div>
        </div>

        <div className="card">
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>GOLD / SILVER RATIO</div>
          <div style={{ fontSize: '24px', fontWeight: 800, fontFamily: 'var(--font-mono)', marginTop: '4px' }}>
            {dashboard.keyDrivers.goldSilverRatio.ratio}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
            Z-Score: <strong>{dashboard.keyDrivers.goldSilverRatio.zScore}</strong>
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '8px', borderTop: '1px solid var(--border-color)', paddingTop: '6px' }}>
            Valuation: <strong>{dashboard.keyDrivers.goldSilverRatio.valuation}</strong>
          </div>
        </div>
      </div>

      {dashboard.cotReport && (
        <div className="card">
          <h4 style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '10px' }}>
            CFTC COMEX Gold COT Report ({dashboard.cotReport.reportDate})
          </h4>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px', fontSize: '12px' }}>
            <div>
              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '10px' }}>MANAGED MONEY NET</span>
              <strong style={{ fontFamily: 'var(--font-mono)' }}>+{dashboard.cotReport.managedMoney.net.toLocaleString()}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '10px' }}>3Y PERCENTILE</span>
              <strong style={{ color: '#f59e0b' }}>{dashboard.cotReport.managedMoney.percentile3Y}%</strong>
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
        </div>
      )}
    </div>
  );
}
