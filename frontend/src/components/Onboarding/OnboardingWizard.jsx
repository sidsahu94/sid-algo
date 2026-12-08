import React, { useState } from 'react';

export function OnboardingWizard({ user, userPrefs, onComplete, onNavigate }) {
  const [preferredMarket, setPreferredMarket] = useState(userPrefs?.preferredMarket || 'ALL');
  const [experienceLevel, setExperienceLevel] = useState(userPrefs?.experienceLevel || 'BEGINNER');
  const [tradingMode, setTradingMode] = useState('PAPER');
  const [saving, setSaving] = useState(false);

  const handleFinish = async (skipped = false) => {
    setSaving(true);
    await onComplete({
      preferredMarket,
      experienceLevel,
      tradingStyle: experienceLevel === 'BEGINNER' ? 'SWING' : 'INTRADAY',
      chartLayout: experienceLevel === 'BEGINNER' ? 'SIMPLE' : 'ADVANCED',
      executionPreference: tradingMode,
      homeInstruments: ['XAUUSD', 'BTCUSD', 'ETHUSD', 'EURUSD'],
      skipped
    });
    setSaving(false);
    onNavigate('/dashboard', { replace: true });
  };

  return (
    <div className="auth-shell">
      <div className="card" style={{ width: '100%', maxWidth: '540px', padding: '24px', display: 'flex', flexDirection: 'column', gap: '18px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <img src="/logo-sid-algo.png" alt="SID ALGO" style={{ height: '36px', width: 'auto', objectFit: 'contain', borderRadius: '5px' }} />
            <div>
              <div style={{ fontSize: '10px', color: 'var(--accent-gold)', fontWeight: 700, letterSpacing: '0.8px', textTransform: 'uppercase' }}>Quick Setup</div>
              <h1 style={{ fontSize: '18px', fontWeight: 800 }}>Personalize SID ALGO{user?.name ? `, ${user.name}` : ''}</h1>
            </div>
          </div>
          <button type="button" onClick={() => handleFinish(true)} className="btn" style={{ fontSize: '11px' }}>
            Skip Setup →
          </button>
        </div>

        <div>
          <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '8px', textTransform: 'uppercase' }}>
            1. Preferred Instruments
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            {[
              { id: 'ALL', label: 'Multi-Asset (Gold, Crypto, FX)' },
              { id: 'COMMODITY_METALS', label: 'Gold & Silver (XAUUSD)' },
              { id: 'CRYPTO', label: 'Crypto (BTCUSD, ETHUSD)' },
              { id: 'FOREX', label: 'Forex (EURUSD, GBPUSD)' }
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setPreferredMarket(m.id)}
                className="btn"
                style={{
                  justifyContent: 'flex-start',
                  textAlign: 'left',
                  padding: '9px 10px',
                  fontSize: '12px',
                  borderColor: preferredMarket === m.id ? 'var(--accent-cyan)' : undefined,
                  background: preferredMarket === m.id ? 'rgba(32, 201, 166, 0.1)' : undefined
                }}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '8px', textTransform: 'uppercase' }}>
            2. Trading Experience
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
            {[
              { id: 'BEGINNER', label: 'Beginner' },
              { id: 'INTERMEDIATE', label: 'Intermediate' },
              { id: 'ADVANCED', label: 'Advanced' }
            ].map((lvl) => (
              <button
                key={lvl.id}
                type="button"
                onClick={() => setExperienceLevel(lvl.id)}
                className="btn"
                style={{
                  justifyContent: 'center',
                  padding: '9px',
                  fontSize: '12px',
                  borderColor: experienceLevel === lvl.id ? 'var(--accent-cyan)' : undefined,
                  background: experienceLevel === lvl.id ? 'rgba(32, 201, 166, 0.1)' : undefined
                }}
              >
                {lvl.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div style={{ fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '8px', textTransform: 'uppercase' }}>
            3. Preferred Trading Mode
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            {[
              { id: 'PAPER', label: 'Paper Simulation (Safe)' },
              { id: 'ANALYSIS_ONLY', label: 'Signals & Research Only' }
            ].map((md) => (
              <button
                key={md.id}
                type="button"
                onClick={() => setTradingMode(md.id)}
                className="btn"
                style={{
                  justifyContent: 'center',
                  padding: '9px',
                  fontSize: '12px',
                  borderColor: tradingMode === md.id ? 'var(--accent-cyan)' : undefined,
                  background: tradingMode === md.id ? 'rgba(32, 201, 166, 0.1)' : undefined
                }}
              >
                {md.label}
              </button>
            ))}
          </div>
        </div>

        <button type="button" disabled={saving} onClick={() => handleFinish(false)} className="btn btn-primary" style={{ padding: '11px', fontSize: '13px', marginTop: '4px' }}>
          {saving ? 'Saving...' : 'Enter Home →'}
        </button>
      </div>
    </div>
  );
}
