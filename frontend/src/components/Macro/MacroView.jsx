import React, { useState, useEffect } from 'react';

export function MacroView() {
  const [dashboard, setDashboard] = useState({
    symbol: 'XAUUSD',
    currentPrice: 2354.20,
    macroRegime: {
      regime: 'REAL_YIELDS_FALLING_DOLLAR_FALLING',
      bias: 'BULLISH',
      description: 'Optimal macroeconomic tailwind: negative real rate expansion and weakening dollar.',
      goldTailwindScore: 95
    },
    keyDrivers: {
      realYield10Y: { current: 1.82, delta20d: -0.12, correlationWithGold: -0.84, isSignificant: true },
      dollarIndexDxy: { current: 104.10, delta20d: -1.45, correlationWithGold: -0.76, isSignificant: true },
      goldSilverRatio: { ratio: 82.5, mean: 80.0, zScore: 0.5, valuation: 'BALANCED' }
    },
    cotReport: {
      market: 'Gold COMEX',
      reportDate: '2026-04-03',
      managedMoney: { net: 167200, netChangeWow: 12500, percentile3Y: 78.4 },
      commercial: { net: -212400 },
      sentimentLabel: 'BULLISH_EXTREME_STRETCHED'
    },
    embargo: {
      active: true,
      banner: 'Non-Farm Payrolls (USD) in 8 minutes — reduce size or trail stop.',
      restriction: 'NO_NEW_SIGNALS'
    }
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '20px', gap: '20px', background: 'var(--bg-primary)', overflowY: 'auto' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px' }}>
        <div>
          <h2 style={{ fontSize: '18px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
            Macro Intelligence & Intermarket (XAUUSD Special Module)
          </h2>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Real yields, broad dollar, COT sentiment positioning, and statistical correlation tracking
          </span>
        </div>
        <span className="badge badge-health-high">FRED + CFTC ACTIVE</span>
      </div>

      {/* Economic Blackout Banner */}
      {dashboard.embargo && dashboard.embargo.active && (
        <div style={{ padding: '12px 16px', background: 'rgba(239, 68, 68, 0.15)', border: '1px solid #ef4444', borderRadius: '6px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '16px' }}>⚠️</span>
            <div>
              <strong style={{ color: '#ef4444', fontSize: '12px' }}>ECONOMIC CALENDAR EMBARGO ACTIVE: </strong>
              <span style={{ fontSize: '12px', color: '#fca5a5' }}>{dashboard.embargo.banner}</span>
            </div>
          </div>
          <span className="badge" style={{ background: '#ef4444', color: '#fff', fontSize: '10px' }}>
            NO NEW SIGNALS
          </span>
        </div>
      )}

      {/* Macro Regime Banner */}
      <div className="card" style={{ background: 'linear-gradient(135deg, rgba(6, 182, 212, 0.08) 0%, rgba(0, 0, 0, 0.4) 100%)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
          <span style={{ fontSize: '11px', color: 'var(--accent-cyan)', fontWeight: 700 }}>
            CURRENT GOLD MACRO REGIME
          </span>
          <span className="badge badge-health-high">
            TAILWIND SCORE: {dashboard.macroRegime.goldTailwindScore}/100
          </span>
        </div>
        <h3 style={{ fontSize: '16px', fontWeight: 800, color: '#fff', marginBottom: '6px' }}>
          {dashboard.macroRegime.regime} ({dashboard.macroRegime.bias})
        </h3>
        <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
          {dashboard.macroRegime.description}
        </p>
      </div>

      {/* Grid of Key Macro Drivers */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px' }}>
        {/* Driver 1: 10Y Real Yield */}
        <div className="card">
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>10Y US REAL YIELD (DFII10)</div>
          <div style={{ fontSize: '24px', fontWeight: 800, marginTop: '4px', fontFamily: 'var(--font-mono)' }}>
            {dashboard.keyDrivers.realYield10Y.current}%
          </div>
          <div style={{ fontSize: '12px', color: '#10b981', marginTop: '4px' }}>
            20d Δ: {dashboard.keyDrivers.realYield10Y.delta20d}%
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '8px', borderTop: '1px solid var(--border-color)', paddingTop: '6px' }}>
            Gold Correlation: <strong style={{ color: '#fff' }}>{dashboard.keyDrivers.realYield10Y.correlationWithGold}</strong> (p &lt; 0.01)
          </div>
        </div>

        {/* Driver 2: Broad Dollar Index */}
        <div className="card">
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>BROAD DOLLAR (DXY PROXY)</div>
          <div style={{ fontSize: '24px', fontWeight: 800, marginTop: '4px', fontFamily: 'var(--font-mono)' }}>
            {dashboard.keyDrivers.dollarIndexDxy.current}
          </div>
          <div style={{ fontSize: '12px', color: '#10b981', marginTop: '4px' }}>
            20d Δ: {dashboard.keyDrivers.dollarIndexDxy.delta20d}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '8px', borderTop: '1px solid var(--border-color)', paddingTop: '6px' }}>
            Gold Correlation: <strong style={{ color: '#fff' }}>{dashboard.keyDrivers.dollarIndexDxy.correlationWithGold}</strong> (p &lt; 0.01)
          </div>
        </div>

        {/* Driver 3: Gold / Silver Ratio */}
        <div className="card">
          <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>GOLD / SILVER RATIO (XAU/XAG)</div>
          <div style={{ fontSize: '24px', fontWeight: 800, marginTop: '4px', fontFamily: 'var(--font-mono)' }}>
            {dashboard.keyDrivers.goldSilverRatio.ratio}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
            Z-Score: <strong>{dashboard.keyDrivers.goldSilverRatio.zScore}</strong> (Mean: {dashboard.keyDrivers.goldSilverRatio.mean})
          </div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '8px', borderTop: '1px solid var(--border-color)', paddingTop: '6px' }}>
            Valuation: <strong style={{ color: '#fff' }}>{dashboard.keyDrivers.goldSilverRatio.valuation}</strong>
          </div>
        </div>
      </div>

      {/* COT Report Card */}
      <div className="card">
        <h4 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '10px' }}>
          CFTC Commitments of Traders (COT) - COMEX Gold (Code 088691)
        </h4>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px', fontSize: '12px' }}>
          <div>
            <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '11px' }}>MANAGED MONEY NET</span>
            <strong style={{ fontFamily: 'var(--font-mono)' }}>+{dashboard.cotReport.managedMoney.net.toLocaleString()} contracts</strong>
          </div>
          <div>
            <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '11px' }}>3-YEAR PERCENTILE</span>
            <strong style={{ fontFamily: 'var(--font-mono)', color: '#f59e0b' }}>{dashboard.cotReport.managedMoney.percentile3Y}%</strong>
          </div>
          <div>
            <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '11px' }}>COMMERCIAL NET</span>
            <strong style={{ fontFamily: 'var(--font-mono)' }}>{dashboard.cotReport.commercial.net.toLocaleString()} contracts</strong>
          </div>
          <div>
            <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '11px' }}>SENTIMENT POSTURE</span>
            <span className="badge" style={{ background: 'rgba(245, 158, 11, 0.2)', color: '#f59e0b' }}>
              {dashboard.cotReport.sentimentLabel}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
