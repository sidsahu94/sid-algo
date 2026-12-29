import React, { useState, useEffect } from 'react';
import { SidCgiGraphic } from '../Shell/Icons.jsx';

const SETTINGS_SECTIONS = [
  { id: 'APPEARANCE', label: 'Appearance & Chart' },
  { id: 'PROFILE', label: 'Trading Profile' },
  { id: 'NOTIFICATIONS', label: 'Alerts & Sound' },
  { id: 'EXECUTION', label: 'Execution & Safety' },
  { id: 'VAULT', label: 'Broker Vault (AES-256)' }
];

export function SettingsView({
  authenticated = true,
  theme,
  onToggleTheme,
  userPrefs,
  onUpdatePrefs,
  executionState,
  onSetOperatingMode,
  onSwitchEnvironment,
  onResetDefaults
}) {
  const [section, setSection] = useState('APPEARANCE');
  const [vaultBrokers, setVaultBrokers] = useState([]);
  const [vaultForm, setVaultForm] = useState({ broker: 'OANDA', environment: 'PAPER', apiKey: '', apiSecret: '' });
  const [vaultMsg, setVaultMsg] = useState('');
  const [envBroker, setEnvBroker] = useState('PAPER_INTERNAL');
  const [envMsg, setEnvMsg] = useState('');
  const [soundChime, setSoundChime] = useState(() => {
    try { return localStorage.getItem('sid_alert_sound_v1') !== '0'; } catch { return true; }
  });

  const loadVault = async () => {
    if (!authenticated) return;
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
  }, [authenticated]);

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
      setVaultForm((prev) => ({ ...prev, apiKey: '', apiSecret: '' }));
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
    { name: 'Emerald', value: '#00C987' },
    { name: 'Gold', value: '#D6B36A' },
    { name: 'Cyan', value: '#42C8E8' },
    { name: 'Teal', value: '#20C9A6' }
  ];

  return (
    <div className="sid-stage-scroll sid-constrained-view">
      {/* Top Preferences Header Band */}
      <section className="sid-band sid-band-petrol" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <div className="sid-eyebrow">Workstation Configuration</div>
          <h2 className="sid-editorial-title" style={{ marginTop: '2px' }}>
            Preferences, Appearance &amp; Security Vault
          </h2>
          <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '3px' }}>
            Clean organized workspace settings persisted across browser sessions and synced server-side
          </p>
        </div>
        <button type="button" onClick={onResetDefaults} className="btn">Restore Defaults</button>
      </section>

      {/* Dedicated Split Preferences Layout: Left Category Navigation + Focused Configuration Pane */}
      <div className="sid-settings-grid">
        <div style={{ borderRight: '1px solid var(--border-color)', borderBottom: '1px solid var(--border-color)', background: 'var(--bg-secondary)', padding: '14px' }}>
          <div style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '8px', paddingLeft: '4px' }}>
            Configuration Categories
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {SETTINGS_SECTIONS.map((s) => {
              const active = section === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSection(s.id)}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '10px 12px',
                    borderRadius: '3px',
                    border: `1px solid ${active ? 'var(--accent-cyan)' : 'transparent'}`,
                    background: active ? 'var(--bg-petrol)' : 'transparent',
                    color: active ? 'var(--accent-cyan)' : 'var(--text-main)',
                    fontSize: '12px',
                    fontWeight: active ? 600 : 500,
                    cursor: 'pointer',
                    touchAction: 'manipulation'
                  }}
                >
                  {s.label}
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ background: 'var(--bg-primary)', padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
          {section === 'APPEARANCE' && (
            <div style={{ maxWidth: '640px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <h3 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--accent-cyan)' }}>Appearance &amp; Chart Styling</h3>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '10px', borderBottom: '1px solid var(--border-color)' }}>
                <span style={{ fontSize: '13px' }}>Interface Theme</span>
                <button type="button" onClick={onToggleTheme} className="btn">Active: {theme === 'dark' ? 'Dark' : 'Light'} (Switch)</button>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', paddingBottom: '10px', borderBottom: '1px solid var(--border-color)' }}>
                <span style={{ fontSize: '13px' }}>Accent Color</span>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {accentChoices.map((c) => (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => onUpdatePrefs({ accentColor: c.value })}
                      className="btn"
                      style={{
                        padding: '4px 10px',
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
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '10px', borderBottom: '1px solid var(--border-color)' }}>
                <span style={{ fontSize: '13px' }}>Layout Density</span>
                <select
                  aria-label="Layout Density"
                  value={userPrefs.density}
                  onChange={(e) => onUpdatePrefs({ density: e.target.value })}
                  style={{ padding: '6px 10px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '3px', fontSize: '12px' }}
                >
                  <option value="COMFORTABLE">Comfortable</option>
                  <option value="COMPACT">Compact</option>
                </select>
              </div>
              <div className="responsive-2col" style={{ gap: '12px', fontSize: '12px' }}>
                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  Bull Candle Color
                  <input type="color" value={userPrefs.bullColor} onChange={(e) => onUpdatePrefs({ bullColor: e.target.value })} />
                </label>
                <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  Bear Candle Color
                  <input type="color" value={userPrefs.bearColor} onChange={(e) => onUpdatePrefs({ bearColor: e.target.value })} />
                </label>
              </div>
              <div style={{ display: 'flex', gap: '16px', fontSize: '12px', flexWrap: 'wrap' }}>
                <label style={{ display: 'flex', gap: '6px', alignItems: 'center', cursor: 'pointer' }}>
                  <input type="checkbox" checked={userPrefs.showGrid} onChange={(e) => onUpdatePrefs({ showGrid: e.target.checked })} />
                  Show Price Grid
                </label>
                <label style={{ display: 'flex', gap: '6px', alignItems: 'center', cursor: 'pointer' }}>
                  <input type="checkbox" checked={userPrefs.showVolume} onChange={(e) => onUpdatePrefs({ showVolume: e.target.checked })} />
                  Show Volume Bars
                </label>
              </div>
              <div className="responsive-2col" style={{ gap: '10px', paddingTop: '8px', borderTop: '1px solid var(--border-color)' }}>
                <div>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Display Currency</span>
                  <select aria-label="Display Currency" value={userPrefs.currency || 'USD'} onChange={(e) => onUpdatePrefs({ currency: e.target.value })} style={{ width: '100%', padding: '6px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '3px', fontSize: '12px' }}>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="INR">INR (₹)</option>
                    <option value="GBP">GBP (£)</option>
                  </select>
                </div>
                <div>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Timezone</span>
                  <select aria-label="Display Timezone" value={userPrefs.timezone || 'UTC'} onChange={(e) => onUpdatePrefs({ timezone: e.target.value })} style={{ width: '100%', padding: '6px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '3px', fontSize: '12px' }}>
                    <option value="UTC">UTC</option>
                    <option value="America/New_York">New York (ET)</option>
                    <option value="Europe/London">London (UK)</option>
                    <option value="Asia/Kolkata">Mumbai (IST)</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {section === 'PROFILE' && (
            <div style={{ maxWidth: '640px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <h3 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--accent-gold)' }}>Analysis Profile &amp; Market Preferences</h3>
              {[
                { label: 'Experience Tier', key: 'experienceLevel', opts: [['BEGINNER', 'Beginner'], ['INTERMEDIATE', 'Intermediate'], ['ADVANCED', 'Advanced'], ['PROFESSIONAL', 'Professional']] },
                { label: 'Chart Layout', key: 'chartLayout', opts: [['SIMPLE', 'Simple'], ['ADVANCED', 'Advanced']] },
                { label: 'Trading Style', key: 'tradingStyle', opts: [['SCALPING', 'Scalping'], ['INTRADAY', 'Intraday'], ['SWING', 'Swing Trading'], ['POSITION', 'Position Trading']] },
                { label: 'Risk Profile', key: 'riskProfile', opts: [['CONSERVATIVE', 'Conservative (0.5% risk)'], ['MODERATE', 'Moderate (1.0% risk)'], ['AGGRESSIVE', 'Aggressive (2.0% risk)']] },
                { label: 'Signal Direction Filter', key: 'signalPreference', opts: [['BOTH', 'Buy & Sell Setups'], ['BUY', 'Long Setups Only'], ['SELL', 'Short Setups Only']] }
              ].map((row) => (
                <div key={row.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '10px', borderBottom: '1px solid var(--border-color)', gap: '12px' }}>
                  <span style={{ fontSize: '13px' }}>{row.label}</span>
                  <select
                    aria-label={row.label}
                    value={userPrefs[row.key] || row.opts[0][0]}
                    onChange={(e) => onUpdatePrefs({ [row.key]: e.target.value })}
                    style={{ padding: '6px 10px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '3px', fontSize: '12px' }}
                  >
                    {row.opts.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
                  </select>
                </div>
              ))}
            </div>
          )}

          {section === 'NOTIFICATIONS' && (
            <div style={{ maxWidth: '640px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <h3 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--accent-cyan)' }}>Alert &amp; Notification Controls</h3>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '3px' }}>
                <div>
                  <div style={{ fontSize: '13px', fontWeight: 600 }}>Audio Chime for 10/200 EMA &amp; Price Alerts</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Plays a gentle non-intrusive acoustic tone when a verified alert triggers</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = !soundChime;
                    setSoundChime(next);
                    try { localStorage.setItem('sid_alert_sound_v1', next ? '1' : '0'); } catch {}
                  }}
                  className={soundChime ? 'btn btn-primary' : 'btn'}
                >
                  {soundChime ? 'Enabled' : 'Muted'}
                </button>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '3px' }}>
                <div>
                  <div style={{ fontSize: '13px', fontWeight: 600 }}>Number Formatting Style</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Controls how large prices and portfolio balances display across tables</div>
                </div>
                <select aria-label="Number Format" value={userPrefs.numberFormat || 'en-US'} onChange={(e) => onUpdatePrefs({ numberFormat: e.target.value })} style={{ padding: '6px 10px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '3px', fontSize: '12px' }}>
                  <option value="en-US">1,234.56 (International)</option>
                  <option value="en-IN">1,23,456.78 (Indian)</option>
                </select>
              </div>
            </div>
          )}

          {section === 'EXECUTION' && (
            <div style={{ maxWidth: '640px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <h3 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--accent-gold)' }}>Execution Environment &amp; Risk Isolation</h3>
              {executionState ? (
                <div style={{ padding: '14px', background: 'var(--bg-secondary)', borderRadius: '3px', border: '1px solid var(--border-color)', fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong>Operating Mode</strong>
                    <select
                      aria-label="Operating Mode"
                      value={executionState.operatingMode}
                      onChange={(e) => onSetOperatingMode(e.target.value)}
                      style={{ padding: '5px 8px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '3px', fontWeight: 600 }}
                    >
                      <option value="ANALYSIS_ONLY">ANALYSIS ONLY (No Orders)</option>
                      <option value="MANUAL">MANUAL PAPER DESK</option>
                      <option value="SHADOW">SHADOW MODE (Zero Balance Impact)</option>
                      <option value="AUTOMATED">AUTOMATED PAPER ALGO</option>
                    </select>
                  </div>
                  <div style={{ color: 'var(--text-muted)' }}>
                    Environment: <strong>{executionState.environment === 'LIVE' ? 'LIVE BROKER AUTHORIZED' : 'PAPER SIMULATION (LIVE LOCKED)'}</strong>
                    {!executionState.hasVerifiedLiveBroker && ': Configure OANDA_API_KEY or BINANCE_API_KEY on server to unlock external live routing.'}
                  </div>
                  {onSwitchEnvironment && (
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginTop: '4px' }}>
                      <select
                        aria-label="Execution Broker Environment"
                        value={envBroker}
                        onChange={(e) => setEnvBroker(e.target.value)}
                        style={{ padding: '5px 8px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '3px', fontSize: '12px' }}
                      >
                        <option value="PAPER_INTERNAL">Internal Paper Engine</option>
                        <option value="OANDA">OANDA v20</option>
                        <option value="BINANCE">Binance</option>
                        <option value="BYBIT">Bybit</option>
                      </select>
                      <button
                        type="button"
                        className="btn"
                        style={{ borderColor: executionState.environment === 'LIVE' ? 'var(--accent-red)' : 'var(--accent-cyan)' }}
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
              ) : (
                <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Execution state syncing from backend…</div>
              )}
            </div>
          )}

          {section === 'VAULT' && (
            <div style={{ maxWidth: '720px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <SidCgiGraphic variant="vault" width={92} height={48} />
                  <div>
                    <h3 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--accent-gold)' }}>
                      Broker Credential Vault (AES-256-GCM)
                    </h3>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                      Encrypted server-side with domain-separated keys; secrets never leave backend
                    </span>
                  </div>
                </div>
                <span className="badge badge-live">{vaultBrokers.length} Stored Profile(s)</span>
              </div>

              <form onSubmit={handleSaveVaultBroker} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px', alignItems: 'end', padding: '14px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '3px' }}>
                <div>
                  <label htmlFor="vb-broker" style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block', marginBottom: '3px' }}>BROKER</label>
                  <select id="vb-broker" value={vaultForm.broker} onChange={e => setVaultForm({ ...vaultForm, broker: e.target.value })} style={{ width: '100%', padding: '6px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '3px', fontSize: '12px' }}>
                    <option value="OANDA">OANDA v20</option>
                    <option value="BINANCE">Binance Futures/Spot</option>
                    <option value="BYBIT">Bybit V5</option>
                    <option value="ZERODHA_KITE">Zerodha Kite Connect</option>
                    <option value="DHAN">DhanHQ</option>
                    <option value="ANGEL_ONE">Angel One SmartAPI</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="vb-env" style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block', marginBottom: '3px' }}>ENVIRONMENT</label>
                  <select id="vb-env" value={vaultForm.environment} onChange={e => setVaultForm({ ...vaultForm, environment: e.target.value })} style={{ width: '100%', padding: '6px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '3px', fontSize: '12px' }}>
                    <option value="PAPER">PAPER / PRACTICE</option>
                    <option value="LIVE">LIVE</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="vb-key" style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block', marginBottom: '3px' }}>API KEY / TOKEN</label>
                  <input id="vb-key" type="password" autoComplete="off" value={vaultForm.apiKey} onChange={e => setVaultForm({ ...vaultForm, apiKey: e.target.value })} placeholder="Paste API key…" style={{ width: '100%', padding: '6px 8px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '3px', fontSize: '12px' }} />
                </div>
                <div>
                  <label htmlFor="vb-sec" style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block', marginBottom: '3px' }}>SECRET / TOTP (OPT)</label>
                  <input id="vb-sec" type="password" autoComplete="off" value={vaultForm.apiSecret} onChange={e => setVaultForm({ ...vaultForm, apiSecret: e.target.value })} placeholder="API secret…" style={{ width: '100%', padding: '6px 8px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '3px', fontSize: '12px' }} />
                </div>
                <button type="submit" className="btn btn-primary" style={{ padding: '7px 12px', fontSize: '12px' }}>Encrypt &amp; Save</button>
              </form>

              {vaultMsg && <div style={{ fontSize: '12px', color: 'var(--accent-green)' }}>{vaultMsg}</div>}

              {vaultBrokers.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px' }}>
                  {vaultBrokers.map((b) => (
                    <div key={b.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', background: 'var(--bg-secondary)', borderRadius: '3px', border: '1px solid var(--border-color)' }}>
                      <span>
                        <strong>{b.broker}</strong> ({b.environment}) · <code>{b.encryption}</code> · Fields: {b.fieldNames.join(', ')}
                      </span>
                      <button type="button" onClick={() => handleDeleteVaultBroker(b.id)} className="btn" style={{ minHeight: '26px', padding: '2px 8px', fontSize: '11px', color: 'var(--accent-red)' }}>Remove</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
