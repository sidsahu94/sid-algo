import React, { useState, useEffect } from 'react';

export function SettingsView({
  theme,
  onToggleTheme,
  userPrefs,
  onUpdatePrefs,
  executionState,
  onSetOperatingMode,
  onSwitchEnvironment,
  onResetDefaults
}) {
  const [vaultBrokers, setVaultBrokers] = useState([]);
  const [vaultForm, setVaultForm] = useState({ broker: 'OANDA', environment: 'PAPER', apiKey: '', apiSecret: '' });
  const [vaultMsg, setVaultMsg] = useState('');
  const [envBroker, setEnvBroker] = useState('PAPER_INTERNAL');
  const [envMsg, setEnvMsg] = useState('');

  const loadVault = async () => {
    try {
      const res = await fetch('/api/vault/brokers', { credentials: 'include' });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        return;
      }
      if (!res.ok) return;
      const json = await res.json();
      if (json.data) setVaultBrokers(json.data);
    } catch {}
  };

  useEffect(() => {
    loadVault();
  }, []);

  const handleSaveVaultBroker = async (e) => {
    e.preventDefault();
    setVaultMsg('');
    try {
      const res = await fetch('/api/vault/brokers', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          broker: vaultForm.broker,
          environment: vaultForm.environment,
          credentials: {
            apiKey: vaultForm.apiKey,
            ...(vaultForm.apiSecret ? { apiSecret: vaultForm.apiSecret } : {})
          }
        })
      });
      const json = await res.json();
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        throw new Error('Operator authentication required');
      }
      if (!res.ok) throw new Error(json.error?.message || 'Vault save failed');
      setVaultForm(prev => ({ ...prev, apiKey: '', apiSecret: '' }));
      setVaultMsg(`Encrypted & saved ${json.data?.broker} (${json.data?.encryption})`);
      loadVault();
    } catch (err) {
      setVaultMsg(err.message);
    }
  };

  const handleDeleteVaultBroker = async (id) => {
    await fetch(`/api/vault/brokers/${encodeURIComponent(id)}`, { method: 'DELETE', credentials: 'include' }).catch(() => {});
    loadVault();
  };

  const accentChoices = [
    { name: 'SID Teal', value: '#20C9A6' },
    { name: 'Gold', value: '#D6B46A' },
    { name: 'Cyan', value: '#06b6d4' },
    { name: 'Emerald', value: '#20C997' }
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', padding: '18px 22px', overflowY: 'auto', height: '100%' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
        <div>
          <h2 style={{ fontSize: '17px', fontWeight: 600 }}>
            Settings, Workspace Customization &amp; Execution Guardrails
          </h2>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Preferences persist across sessions and apply immediately across charts, filters, and trading profiles
          </span>
        </div>
        <button type="button" onClick={onResetDefaults} className="btn">Restore Defaults</button>
      </div>

      <div className="responsive-2col">
        {/* Appearance & Chart Styling */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px', borderTop: '2px solid var(--accent-cyan)' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--accent-cyan)' }}>
            Appearance &amp; chart preferences
          </h3>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '12px' }}>Interface Theme</span>
            <button onClick={onToggleTheme} className="btn">Active: {theme === 'dark' ? 'Dark' : 'Light'} (Switch)</button>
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
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', paddingTop: '6px', borderTop: '1px solid var(--border-color)' }}>
            <div>
              <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block', marginBottom: '3px' }}>Display Currency</span>
              <select aria-label="Display Currency" value={userPrefs.currency || 'USD'} onChange={(e) => onUpdatePrefs({ currency: e.target.value })} style={{ width: '100%', padding: '5px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '12px' }}>
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
                <option value="INR">INR (₹)</option>
                <option value="GBP">GBP (£)</option>
              </select>
            </div>
            <div>
              <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block', marginBottom: '3px' }}>Timezone</span>
              <select aria-label="Display Timezone" value={userPrefs.timezone || 'UTC'} onChange={(e) => onUpdatePrefs({ timezone: e.target.value })} style={{ width: '100%', padding: '5px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '12px' }}>
                <option value="UTC">UTC</option>
                <option value="America/New_York">New York (ET)</option>
                <option value="Europe/London">London (UK)</option>
                <option value="Asia/Kolkata">Mumbai (IST)</option>
              </select>
            </div>
            <div>
              <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block', marginBottom: '3px' }}>Language</span>
              <select aria-label="Interface Language" value={userPrefs.language || 'en'} onChange={(e) => onUpdatePrefs({ language: e.target.value })} style={{ width: '100%', padding: '5px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '12px' }}>
                <option value="en">English (Global)</option>
              </select>
            </div>
            <div>
              <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block', marginBottom: '3px' }}>Number Format</span>
              <select aria-label="Number Format" value={userPrefs.numberFormat || 'en-US'} onChange={(e) => onUpdatePrefs({ numberFormat: e.target.value })} style={{ width: '100%', padding: '5px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '12px' }}>
                <option value="en-US">1,234.56 (International)</option>
                <option value="en-IN">1,23,456.78 (Indian)</option>
              </select>
            </div>
          </div>
        </div>

        {/* Analysis Profile & Execution Safety */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px', borderTop: '2px solid var(--accent-gold)' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--accent-gold)' }}>
            Analysis profile &amp; execution environment
          </h3>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '12px' }}>Experience Tier</span>
            <select
              aria-label="Experience Tier"
              value={userPrefs.experienceLevel || 'INTERMEDIATE'}
              onChange={(e) => onUpdatePrefs({ experienceLevel: e.target.value })}
              style={{ padding: '5px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '12px' }}
            >
              <option value="BEGINNER">Beginner</option>
              <option value="INTERMEDIATE">Intermediate</option>
              <option value="ADVANCED">Advanced</option>
              <option value="PROFESSIONAL">Professional</option>
            </select>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '12px' }}>Chart Layout</span>
            <select
              aria-label="Chart Layout"
              value={userPrefs.chartLayout || 'ADVANCED'}
              onChange={(e) => onUpdatePrefs({ chartLayout: e.target.value })}
              style={{ padding: '5px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '12px' }}
            >
              <option value="SIMPLE">Simple</option>
              <option value="ADVANCED">Advanced</option>
            </select>
          </div>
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
                  <option value="SHADOW">SHADOW MODE (Zero Balance Impact)</option>
                  <option value="AUTOMATED">AUTOMATED PAPER ALGO</option>
                </select>
              </div>
              <div style={{ color: 'var(--text-muted)' }}>
                Environment: <strong>{executionState.environment === 'LIVE' ? 'LIVE BROKER AUTHORIZED' : 'PAPER SIMULATION (LIVE LOCKED)'}</strong>
                {!executionState.hasVerifiedLiveBroker && ' — Configure OANDA_API_KEY or BINANCE_API_KEY on server to unlock external live routing.'}
              </div>
              {onSwitchEnvironment && (
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginTop: '4px' }}>
                  <select
                    aria-label="Execution Broker Environment"
                    value={envBroker}
                    onChange={(e) => setEnvBroker(e.target.value)}
                    style={{ padding: '4px 6px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '11px' }}
                  >
                    <option value="PAPER_INTERNAL">Internal Paper Engine</option>
                    <option value="OANDA">OANDA v20</option>
                    <option value="BINANCE">Binance</option>
                    <option value="BYBIT">Bybit</option>
                  </select>
                  <button
                    type="button"
                    className="btn"
                    style={{ padding: '4px 9px', fontSize: '11px', borderColor: executionState.environment === 'LIVE' ? '#ef4444' : 'var(--accent-cyan)' }}
                    onClick={async () => {
                      const targetEnv = executionState.environment === 'LIVE' ? 'PAPER' : 'LIVE';
                      if (targetEnv === 'LIVE' && !window.confirm('Authorize LIVE execution environment? Orders will only route if verified broker credentials are present on server.')) return;
                      const out = await onSwitchEnvironment(targetEnv, envBroker);
                      setEnvMsg(out?.message || '');
                    }}
                  >
                    {executionState.environment === 'LIVE' ? 'Lock Back to PAPER' : 'Request LIVE Unlock'}
                  </button>
                  {envMsg && <span style={{ color: 'var(--text-muted)' }}>{envMsg}</span>}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Encrypted Broker Credential Vault (AES-256-GCM at rest) */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px', borderTop: '2px solid var(--accent-violet)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <div>
            <h3 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--accent-violet)' }}>
              Broker Credential Vault (AES-256-GCM encrypted at rest)
            </h3>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              Secrets are encrypted server-side and never returned in API responses
            </span>
          </div>
          <span className="badge" style={{ fontSize: '10px', background: 'rgba(16,185,129,0.14)', color: '#34d399' }}>
            {vaultBrokers.length} Stored Profile(s)
          </span>
        </div>

        <form onSubmit={handleSaveVaultBroker} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px', alignItems: 'end' }}>
          <div>
            <label htmlFor="vb-broker" style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>BROKER</label>
            <select id="vb-broker" value={vaultForm.broker} onChange={e => setVaultForm({ ...vaultForm, broker: e.target.value })} style={{ width: '100%', padding: '6px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '12px' }}>
              <option value="OANDA">OANDA v20</option>
              <option value="BINANCE">Binance Futures/Spot</option>
              <option value="BYBIT">Bybit V5</option>
              <option value="ZERODHA_KITE">Zerodha Kite Connect</option>
              <option value="DHAN">DhanHQ</option>
              <option value="ANGEL_ONE">Angel One SmartAPI</option>
            </select>
          </div>
          <div>
            <label htmlFor="vb-env" style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>ENVIRONMENT</label>
            <select id="vb-env" value={vaultForm.environment} onChange={e => setVaultForm({ ...vaultForm, environment: e.target.value })} style={{ width: '100%', padding: '6px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '12px' }}>
              <option value="PAPER">PAPER / PRACTICE</option>
              <option value="LIVE">LIVE</option>
            </select>
          </div>
          <div>
            <label htmlFor="vb-key" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>API key / token</label>
            <input id="vb-key" type="password" autoComplete="off" value={vaultForm.apiKey} onChange={e => setVaultForm({ ...vaultForm, apiKey: e.target.value })} placeholder="Paste API key…" style={{ width: '100%', padding: '6px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px', fontSize: '12px' }} />
          </div>
          <div>
            <label htmlFor="vb-sec" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Secret / TOTP (optional)</label>
            <input id="vb-sec" type="password" autoComplete="off" value={vaultForm.apiSecret} onChange={e => setVaultForm({ ...vaultForm, apiSecret: e.target.value })} placeholder="API secret or TOTP key…" style={{ width: '100%', padding: '6px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px', fontSize: '12px' }} />
          </div>
          <button type="submit" className="btn btn-primary" style={{ padding: '7px 12px', fontSize: '11px' }}>Encrypt &amp; Save</button>
        </form>

        {vaultMsg && <div style={{ fontSize: '11px', color: '#34d399' }}>{vaultMsg}</div>}

        {vaultBrokers.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px' }}>
            {vaultBrokers.map(b => (
              <div key={b.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 8px', background: 'var(--bg-secondary)', borderRadius: '4px', border: '1px solid var(--border-color)' }}>
                <span>
                  <strong>{b.broker}</strong> ({b.environment}) • Encrypted: <code>{b.encryption}</code> • Fields: {b.fieldNames.join(', ')}
                </span>
                <button onClick={() => handleDeleteVaultBroker(b.id)} className="btn" style={{ padding: '2px 7px', fontSize: '10px', color: '#ef4444' }}>Remove</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
