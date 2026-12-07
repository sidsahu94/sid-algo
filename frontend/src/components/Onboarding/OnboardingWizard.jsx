import React, { useState } from 'react';

const STEPS = [
  { key: 'welcome', title: 'Welcome to SID ALGO', badge: 'Step 1 of 8' },
  { key: 'areas', title: 'Platform Architecture Overview', badge: 'Step 2 of 8' },
  { key: 'market', title: 'Select Preferred Market', badge: 'Step 3 of 8' },
  { key: 'experience', title: 'Select Experience Level', badge: 'Step 4 of 8' },
  { key: 'style', title: 'Select Trading Approach', badge: 'Step 5 of 8' },
  { key: 'risk', title: 'Workspaces & Risk Controls', badge: 'Step 6 of 8' },
  { key: 'feeds', title: 'Live Data & Connection Transparency', badge: 'Step 7 of 8' },
  { key: 'ready', title: 'Ready to Enter SID ALGO', badge: 'Step 8 of 8' }
];

export function OnboardingWizard({ user, userPrefs, onComplete, onSkip, onNavigate }) {
  const [stepIdx, setStepIdx] = useState(0);
  const [preferredMarket, setPreferredMarket] = useState(userPrefs?.preferredMarket || 'CRYPTO');
  const [experienceLevel, setExperienceLevel] = useState(userPrefs?.experienceLevel || 'INTERMEDIATE');
  const [tradingStyle, setTradingStyle] = useState(userPrefs?.tradingStyle || 'INTRADAY');
  const [chartLayout, setChartLayout] = useState(userPrefs?.chartLayout || 'ADVANCED');
  const [saving, setSaving] = useState(false);

  const current = STEPS[stepIdx];

  const handleFinish = async (skipped = false) => {
    setSaving(true);
    await onComplete({
      preferredMarket,
      experienceLevel,
      tradingStyle,
      chartLayout: experienceLevel === 'BEGINNER' ? 'SIMPLE' : chartLayout,
      skipped
    });
    setSaving(false);
    onNavigate('/dashboard', { replace: true });
  };

  return (
    <div className="auth-shell">
      <div className="card" style={{ width: '100%', maxWidth: '640px', padding: '26px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <img src="/icon-192.png" alt="SID ALGO" style={{ width: '32px', height: '32px', borderRadius: '6px' }} />
            <div>
              <div style={{ fontSize: '10px', color: 'var(--accent-gold)', fontWeight: 700, textTransform: 'uppercase' }}>{current.badge}</div>
              <h1 style={{ fontSize: '18px', fontWeight: 800 }}>{current.title}</h1>
            </div>
          </div>
          <button type="button" onClick={() => handleFinish(true)} className="btn" style={{ fontSize: '11px' }}>
            Skip Setup →
          </button>
        </div>

        {/* Step Progress Strip */}
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${STEPS.length}, 1fr)`, gap: '4px' }}>
          {STEPS.map((s, idx) => (
            <div key={s.key} style={{ height: '4px', borderRadius: '2px', background: idx <= stepIdx ? 'var(--accent-cyan)' : 'var(--border-color)' }} />
          ))}
        </div>

        {/* Step Body */}
        {stepIdx === 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '14px', lineHeight: 1.6, color: 'var(--accent-silver)' }}>
            <p>Welcome{user?.name ? `, ${user.name}` : ''}. SID ALGO is an institutional quantitative intelligence workstation built for structured market research, strategy validation, and risk-controlled execution.</p>
            <div style={{ padding: '12px', background: 'var(--bg-secondary)', borderRadius: '6px', border: '1px solid var(--border-color)', fontSize: '12px' }}>
              <strong style={{ color: 'var(--accent-cyan)' }}>Important Safeguard:</strong> Preferences configured here adapt your layout and default filters only—they never enable automated trading or unlock real-money orders.
            </div>
          </div>
        )}

        {stepIdx === 1 && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', fontSize: '12px' }}>
            {[
              { name: 'Control Centre', desc: 'SID Intelligence Centre, data status & next-step guidance.' },
              { name: 'Trading Workspace', desc: '3 resizable panels: Watchlist, Chart, AI Structure & Orders.' },
              { name: 'Risk & Paper Desk', desc: '13-Gate Risk Firewall, position sizer & kill switch.' },
              { name: 'Backtesting & Replay', desc: 'PIT historical simulations, 70/30 OOS & candle replay.' }
            ].map((a) => (
              <div key={a.name} style={{ padding: '12px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '6px' }}>
                <strong style={{ color: 'var(--accent-cyan)' }}>{a.name}</strong>
                <div style={{ color: 'var(--text-muted)', marginTop: '4px' }}>{a.desc}</div>
              </div>
            ))}
          </div>
        )}

        {stepIdx === 2 && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            {[
              { id: 'CRYPTO', label: 'Cryptocurrency', sub: 'BTCUSDT, ETHUSDT, SOLUSDT + L2 Depth' },
              { id: 'FOREX', label: 'Foreign Exchange', sub: 'EURUSD, GBPUSD, USDJPY, AUDUSD' },
              { id: 'COMMODITY_METALS', label: 'Commodities & Metals', sub: 'XAUUSD (Gold), XAGUSD (Silver)' },
              { id: 'EQUITY', label: 'Indices & US Equities', sub: 'SPY, QQQ, NVDA, TSLA, AAPL' }
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setPreferredMarket(m.id)}
                className="card"
                style={{
                  textAlign: 'left',
                  cursor: 'pointer',
                  borderColor: preferredMarket === m.id ? 'var(--accent-cyan)' : 'var(--border-color)',
                  background: preferredMarket === m.id ? 'rgba(32, 201, 166, 0.09)' : 'var(--bg-secondary)'
                }}
              >
                <div style={{ fontWeight: 700, fontSize: '14px', color: 'var(--text-main)' }}>{m.label}</div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px' }}>{m.sub}</div>
              </button>
            ))}
          </div>
        )}

        {stepIdx === 3 && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            {[
              { id: 'BEGINNER', label: 'Beginner Workspace', sub: 'Simplified chart overlays, inline tooltips & guided prompts' },
              { id: 'INTERMEDIATE', label: 'Intermediate', sub: 'Standard technical + SMC structure & Risk Checklist' },
              { id: 'ADVANCED', label: 'Advanced Workstation', sub: 'Full MTF matrix, L2 liquidity walls & custom backtests' },
              { id: 'PROFESSIONAL', label: 'Professional Desk', sub: 'Maximum density, CUSUM drift, PIT Replay & Vault tools' }
            ].map((lvl) => (
              <button
                key={lvl.id}
                type="button"
                onClick={() => setExperienceLevel(lvl.id)}
                className="card"
                style={{
                  textAlign: 'left',
                  cursor: 'pointer',
                  borderColor: experienceLevel === lvl.id ? 'var(--accent-cyan)' : 'var(--border-color)',
                  background: experienceLevel === lvl.id ? 'rgba(32, 201, 166, 0.09)' : 'var(--bg-secondary)'
                }}
              >
                <div style={{ fontWeight: 700, fontSize: '13px', color: 'var(--text-main)' }}>{lvl.label}</div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px' }}>{lvl.sub}</div>
              </button>
            ))}
          </div>
        )}

        {stepIdx === 4 && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            {[
              { id: 'SCALPING', label: 'Scalping (1m–5m)', sub: 'Short intraday horizon, rapid L2/ORB focus' },
              { id: 'INTRADAY', label: 'Intraday (5m–15m)', sub: 'Session liquidity sweeps, ORB & R:R structures' },
              { id: 'SWING', label: 'Swing Trading (1H–4H)', sub: 'Multi-day order blocks, FVGs & macro yields' },
              { id: 'POSITION', label: 'Position Trading (1D)', sub: 'High-timeframe regime, CFTC & DXY positioning' }
            ].map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setTradingStyle(st.id)}
                className="card"
                style={{
                  textAlign: 'left',
                  cursor: 'pointer',
                  borderColor: tradingStyle === st.id ? 'var(--accent-cyan)' : 'var(--border-color)',
                  background: tradingStyle === st.id ? 'rgba(32, 201, 166, 0.09)' : 'var(--bg-secondary)'
                }}
              >
                <div style={{ fontWeight: 700, fontSize: '13px', color: 'var(--text-main)' }}>{st.label}</div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px' }}>{st.sub}</div>
              </button>
            ))}
          </div>
        )}

        {stepIdx === 5 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '13px', color: 'var(--accent-silver)' }}>
            <div style={{ padding: '12px', background: 'var(--bg-secondary)', borderRadius: '6px' }}>
              <strong style={{ color: 'var(--accent-gold)' }}>Manual Approval by Default:</strong> Signals in AI Intelligence do not automatically open trades. Every order passes through Position Sizing and the 13-Gate Risk Firewall.
            </div>
            <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
              <span style={{ fontSize: '12px' }}>Chart Layout Mode:</span>
              <button type="button" onClick={() => setChartLayout('SIMPLE')} className={chartLayout === 'SIMPLE' ? 'btn btn-primary' : 'btn'}>Simple Chart</button>
              <button type="button" onClick={() => setChartLayout('ADVANCED')} className={chartLayout === 'ADVANCED' ? 'btn btn-primary' : 'btn'}>Advanced Multi-Overlay</button>
            </div>
          </div>
        )}

        {stepIdx === 6 && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '12px' }}>
            <div style={{ padding: '10px', background: 'var(--bg-secondary)', borderRadius: '5px' }}><span className="badge badge-live">LIVE</span><div style={{ marginTop: '5px', color: 'var(--text-muted)' }}>Fresh real-time tick stream passing health &gt;= 60.</div></div>
            <div style={{ padding: '10px', background: 'var(--bg-secondary)', borderRadius: '5px' }}><span className="badge badge-synthetic">DELAYED</span><div style={{ marginTop: '5px', color: 'var(--text-muted)' }}>Exchange-delayed quotes (flagged explicitly).</div></div>
            <div style={{ padding: '10px', background: 'var(--bg-secondary)', borderRadius: '5px' }}><span className="badge badge-synthetic">STALE / CLOSED</span><div style={{ marginTop: '5px', color: 'var(--text-muted)' }}>Market closed or quiet feed; automation gated.</div></div>
            <div style={{ padding: '10px', background: 'var(--bg-secondary)', borderRadius: '5px' }}><span className="badge badge-health-warn">OFFLINE</span><div style={{ marginTop: '5px', color: 'var(--text-muted)' }}>Disconnected; execution safely disabled.</div></div>
          </div>
        )}

        {stepIdx === 7 && (
          <div style={{ padding: '14px', background: 'var(--bg-secondary)', borderRadius: '6px', fontSize: '13px', lineHeight: 1.6 }}>
            <div><strong>Selected Profile Summary:</strong></div>
            <div style={{ marginTop: '6px', fontFamily: 'var(--font-mono)', fontSize: '12px', color: 'var(--accent-cyan)' }}>
              Market: {preferredMarket} · Tier: {experienceLevel} · Style: {tradingStyle} · Layout: {chartLayout}
            </div>
            <div style={{ marginTop: '8px', color: 'var(--text-muted)', fontSize: '12px' }}>
              You can change these settings anytime in Account Preferences or replay this tour from the User Menu.
            </div>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border-color)', paddingTop: '14px' }}>
          <button type="button" disabled={stepIdx === 0} onClick={() => setStepIdx((i) => Math.max(0, i - 1))} className="btn">
            ← Previous
          </button>
          {stepIdx < STEPS.length - 1 ? (
            <button type="button" onClick={() => setStepIdx((i) => Math.min(STEPS.length - 1, i + 1))} className="btn btn-primary">
              Next Step →
            </button>
          ) : (
            <button type="button" disabled={saving} onClick={() => handleFinish(false)} className="btn btn-primary">
              {saving ? 'Saving Preferences...' : 'Enter Control Centre →'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
