import React from 'react';

export function SettingsView({
  theme,
  onToggleTheme,
  userPrefs,
  onUpdatePrefs,
  executionState,
  onSetOperatingMode,
  onResetDefaults
}) {
  const accentChoices = [
    { name: 'Cyan', value: '#06b6d4' },
    { name: 'Emerald', value: '#10b981' },
    { name: 'Amber', value: '#f59e0b' },
    { name: 'Violet', value: '#8b5cf6' }
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', padding: '18px 22px', overflowY: 'auto', height: '100%' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
        <div>
          <h2 style={{ fontSize: '17px', fontWeight: 700, textTransform: 'uppercase' }}>
            Settings, Workspace Customization &amp; Execution Guardrails
          </h2>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Preferences persist cleanly in browser storage and apply immediately across charts, filters, and trading profiles.
          </span>
        </div>
        <button onClick={onResetDefaults} className="btn">Restore Defaults</button>
      </div>

      <div className="responsive-2col">
        {/* Appearance & Chart Styling */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, color: 'var(--accent-cyan)', textTransform: 'uppercase' }}>
            Appearance &amp; Chart Preferences
          </h3>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '12px' }}>Interface Theme</span>
            <button onClick={onToggleTheme} className="btn">{theme === 'dark' ? 'Dark Mode' : 'Light Mode'} (Switch)</button>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '12px' }}>Accent Color</span>
            <div style={{ display: 'flex', gap: '6px' }}>
              {accentChoices.map(c => (
                <button
                  key={c.value}
                  onClick={() => onUpdatePrefs({ accentColor: c.value })}
                  className="btn"
                  style={{
                    padding: '4px 8px',
                    fontSize: '11px',
                    borderColor: userPrefs.accentColor === c.value ? c.value : undefined,
                    color: c.value
                  }}
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '12px' }}>Layout Density</span>
            <select
              value={userPrefs.density}
              onChange={(e) => onUpdatePrefs({ density: e.target.value })}
              style={{ padding: '5px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '12px' }}
            >
              <option value="COMFORTABLE">Comfortable</option>
              <option value="COMPACT">Compact</option>
            </select>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', fontSize: '12px' }}>
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              Bull Candle
              <input type="color" value={userPrefs.bullColor} onChange={(e) => onUpdatePrefs({ bullColor: e.target.value })} />
            </label>
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              Bear Candle
              <input type="color" value={userPrefs.bearColor} onChange={(e) => onUpdatePrefs({ bearColor: e.target.value })} />
            </label>
          </div>
          <div style={{ display: 'flex', gap: '14px', fontSize: '12px' }}>
            <label style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <input type="checkbox" checked={userPrefs.showGrid} onChange={(e) => onUpdatePrefs({ showGrid: e.target.checked })} />
              Show Price Grid
            </label>
            <label style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <input type="checkbox" checked={userPrefs.showVolume} onChange={(e) => onUpdatePrefs({ showVolume: e.target.checked })} />
              Show Volume Bars
            </label>
          </div>
        </div>

        {/* Analysis Profile & Execution Safety */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, color: 'var(--accent-cyan)', textTransform: 'uppercase' }}>
            Analysis Profile &amp; Execution Environment
          </h3>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '12px' }}>Trading Style</span>
            <select
              value={userPrefs.tradingStyle}
              onChange={(e) => onUpdatePrefs({ tradingStyle: e.target.value })}
              style={{ padding: '5px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '12px' }}
            >
              <option value="SCALPING">Scalping</option>
              <option value="INTRADAY">Intraday</option>
              <option value="SWING">Swing Trading</option>
              <option value="POSITION">Position Trading</option>
            </select>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '12px' }}>Risk Profile</span>
            <select
              value={userPrefs.riskProfile}
              onChange={(e) => onUpdatePrefs({ riskProfile: e.target.value })}
              style={{ padding: '5px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '12px' }}
            >
              <option value="CONSERVATIVE">Conservative (0.5% risk)</option>
              <option value="MODERATE">Moderate (1.0% risk)</option>
              <option value="AGGRESSIVE">Aggressive (2.0% risk)</option>
            </select>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '12px' }}>Signal Direction Filter</span>
            <select
              value={userPrefs.signalPreference}
              onChange={(e) => onUpdatePrefs({ signalPreference: e.target.value })}
              style={{ padding: '5px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '12px' }}
            >
              <option value="BOTH">Buy &amp; Sell Setups</option>
              <option value="BUY">Long Setups Only</option>
              <option value="SELL">Short Setups Only</option>
            </select>
          </div>

          {executionState && (
            <div style={{ padding: '10px', background: 'var(--bg-secondary)', borderRadius: '6px', border: '1px solid var(--border-color)', fontSize: '11px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>Operating Mode</strong>
                <select
                  value={executionState.operatingMode}
                  onChange={(e) => onSetOperatingMode(e.target.value)}
                  style={{ padding: '4px 6px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontWeight: 700 }}
                >
                  <option value="ANALYSIS_ONLY">ANALYSIS ONLY (No Orders)</option>
                  <option value="MANUAL">MANUAL PAPER DESK</option>
                  <option value="AUTOMATED">AUTOMATED PAPER ALGO</option>
                </select>
              </div>
              <div style={{ color: 'var(--text-muted)' }}>
                Environment: <strong>{executionState.environment === 'LIVE' ? 'LIVE BROKER AUTHORIZED' : 'PAPER SIMULATION (LIVE LOCKED)'}</strong>
                {!executionState.hasVerifiedLiveBroker && ' — Configure OANDA_API_KEY or BINANCE_API_KEY on server to unlock external live routing.'}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
