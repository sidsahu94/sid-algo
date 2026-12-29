import React, { useState, useEffect } from 'react';
import { AssetEmblem } from '../Shell/Icons.jsx';

export function AlertsLedgerView({ authenticated = true, onOpenChart, onNotice }) {
  const [rules, setRules] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [deliveryLogs, setDeliveryLogs] = useState([]);
  const [signals, setSignals] = useState([]);
  const [ledgerEvents, setLedgerEvents] = useState([]);
  const [verifyResult, setVerifyResult] = useState(null);
  const [providers, setProviders] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [checklist, setChecklist] = useState(null);
  const [explained, setExplained] = useState(null);
  const [selectedAlert, setSelectedAlert] = useState(null);
  const [soundChime, setSoundChime] = useState(() => {
    try { return localStorage.getItem('sid_alert_sound_v1') !== '0'; } catch { return true; }
  });

  const [newRule, setNewRule] = useState({
    name: 'Breakout Confluence Alert',
    symbol: 'ANY',
    timeframe: '5m',
    minScore: 70,
    cooldownMinutes: 10,
    webhookUrl: ''
  });

  const loadAll = async () => {
    try {
      const sRes = await fetch('/api/signals');
      const sJson = await sRes.json();
      if (sJson.data) setSignals(sJson.data);
      if (sJson.ledgerEvents) setLedgerEvents(sJson.ledgerEvents);

      if (authenticated) {
        const [rRes, nRes, dRes] = await Promise.all([
          fetch('/api/alerts/rules', { credentials: 'include' }),
          fetch('/api/alerts/notifications?limit=30', { credentials: 'include' }),
          fetch('/api/alerts/delivery-logs?limit=30', { credentials: 'include' })
        ]);
        const [rJson, nJson, dJson] = await Promise.all([rRes.json(), nRes.json(), dRes.json()]);
        if (rJson?.data) setRules(rJson.data);
        if (nJson?.data) setNotifications(nJson.data);
        if (dJson?.data) setDeliveryLogs(dJson.data);
      }
    } catch (err) {
      onNotice?.(`Failed loading Alerts & Ledger: ${err.message}`, 'error');
    }
    Promise.all([
      fetch('/api/status/providers').then(r => r.json()).catch(() => null),
      authenticated ? fetch('/api/audit-logs?limit=30', { credentials: 'include' }).then(r => r.json()).catch(() => null) : Promise.resolve(null),
      fetch('/api/system/checklist').then(r => r.json()).catch(() => null)
    ]).then(([pJson, aJson, cJson]) => {
      if (pJson?.data) setProviders(pJson.data);
      if (aJson?.data) setAuditLogs(aJson.data);
      if (cJson?.data) setChecklist(cJson.data);
    });
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleCreateRule = async (e) => {
    e.preventDefault();
    try {
      const channels = newRule.webhookUrl.trim() ? ['IN_APP', 'WEBHOOK'] : ['IN_APP'];
      const res = await fetch('/api/alerts/rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newRule.name,
          symbol: newRule.symbol.toUpperCase(),
          timeframe: newRule.timeframe,
          channels,
          webhookUrl: newRule.webhookUrl.trim() || undefined,
          cooldownMinutes: Number(newRule.cooldownMinutes) || 10,
          conditions: [{ field: 'confluenceScore', operator: '>=', value: Number(newRule.minScore) || 70 }],
          template: `${newRule.name}: {{symbol}} scored {{confluenceScore}}/100 at {{price}}`
        })
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        throw new Error('Operator authentication required');
      }
      if (!res.ok) throw new Error('Create rule failed');
      onNotice?.('Alert rule created', 'success');
      await loadAll();
    } catch (err) {
      onNotice?.(err.message, 'error');
    }
  };

  const handleDeleteRule = async (id) => {
    const res = await fetch(`/api/alerts/rules/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.status === 401) {
      window.dispatchEvent(new CustomEvent('sid:auth-required'));
      onNotice?.('Operator authentication required to delete alert rules', 'error');
      return;
    }
    await loadAll();
  };

  const handleTestRule = async (id) => {
    const res = await fetch(`/api/alerts/rules/${encodeURIComponent(id)}/test`, { method: 'POST' });
    if (res.status === 401) {
      window.dispatchEvent(new CustomEvent('sid:auth-required'));
      onNotice?.('Operator authentication required to test alert rules', 'error');
      return;
    }
    if (res.ok) {
      onNotice?.('Alert rule test notification dispatched', 'info');
      await loadAll();
    }
  };

  const handleVerifyChain = async () => {
    const res = await fetch('/api/ledger/verify');
    const json = await res.json();
    setVerifyResult(json);
    onNotice?.(json.verified ? `Hash Chain Verified (${json.totalRecords} records)` : 'Tamper detected in ledger!', json.verified ? 'success' : 'error');
  };

  const handleExplainSignal = async (sig) => {
    const res = await fetch('/api/ai/explain-signal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sig)
    });
    const json = await res.json();
    if (json.data) setExplained(json.data);
  };

  const handleDownloadBackup = async () => {
    try {
      const res = await fetch('/api/system/backup', { credentials: 'include' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Backup export failed');
      const blob = new Blob([JSON.stringify(json.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sid-algo-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onNotice?.('System snapshot backup downloaded', 'success');
    } catch (err) {
      onNotice?.(err.message, 'error');
    }
  };

  const handleRestoreBackup = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await fetch('/api/system/restore', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backup: parsed })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Backup restore failed');
      onNotice?.(`Backup restored (${json.data?.keys?.length || 0} sections)`, 'success');
      loadAll();
    } catch (err) {
      onNotice?.(err.message, 'error');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '18px 22px', gap: '18px', background: 'var(--bg-primary)', overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h2 style={{ fontSize: '16px', fontWeight: 600 }}>
            Alerts Engine, SHA-256 Signal Ledger &amp; Provider Console
          </h2>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Manage real-time alert rules, verify cryptographic signal transitions, and monitor live feed provider latency
          </span>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            onClick={() => {
              const next = !soundChime;
              setSoundChime(next);
              try { localStorage.setItem('sid_alert_sound_v1', next ? '1' : '0'); } catch {}
              onNotice?.(next ? 'Alert audio chimes enabled' : 'Alert audio chimes muted', 'info');
            }}
            className="btn"
          >
            Sound: {soundChime ? 'ON' : 'MUTED'}
          </button>
          <button type="button" onClick={handleVerifyChain} className="btn btn-primary">Verify SHA-256 Ledger</button>
          <button type="button" onClick={handleDownloadBackup} className="btn">Export Backup JSON</button>
          <label className="btn" style={{ cursor: 'pointer' }}>
            Restore Backup
            <input type="file" accept=".json" onChange={handleRestoreBackup} style={{ display: 'none' }} />
          </label>
          <button type="button" onClick={loadAll} className="btn">Refresh</button>
        </div>
      </div>

      {verifyResult && (
        <div style={{ padding: '10px 14px', borderRadius: '4px', background: verifyResult.verified ? 'rgba(32,201,151,0.12)' : 'rgba(229,107,114,0.14)', border: `1px solid ${verifyResult.verified ? 'var(--accent-green)' : 'var(--accent-red)'}`, fontSize: '12px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
          <span>
            <strong style={{ color: verifyResult.verified ? 'var(--accent-green)' : 'var(--accent-red)' }}>
              {verifyResult.verified ? 'LEDGER INTEGRITY VERIFIED' : 'LEDGER HASH MISMATCH'}
            </strong> · Records Checked: {verifyResult.totalRecords}
          </span>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px', color: 'var(--text-muted)' }}>
            Latest: {verifyResult.latestHash?.slice(0, 24)}...
          </span>
        </div>
      )}

      {/* Row 1: Rule Builder + Active Rules */}
      <div className="responsive-2col">
        <form onSubmit={handleCreateRule} className="card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, color: 'var(--accent-cyan)', textTransform: 'uppercase' }}>
            Create Multi-Channel Alert Rule
          </h3>
          <div className="responsive-2col" style={{ gap: '8px' }}>
            <div>
              <label htmlFor="ar-name" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>RULE NAME</label>
              <input id="ar-name" value={newRule.name} onChange={e => setNewRule({ ...newRule, name: e.target.value })} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-primary)', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
            </div>
            <div>
              <label htmlFor="ar-sym" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>SYMBOL (or ANY)</label>
              <input id="ar-sym" value={newRule.symbol} onChange={e => setNewRule({ ...newRule, symbol: e.target.value })} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-primary)', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
            </div>
            <div>
              <label htmlFor="ar-tf" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>TIMEFRAME</label>
              <select id="ar-tf" value={newRule.timeframe} onChange={e => setNewRule({ ...newRule, timeframe: e.target.value })} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-primary)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
                {['1m', '5m', '15m', '1H', '4H', '1D'].map(tf => <option key={tf} value={tf}>{tf}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="ar-score" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>MIN CONFLUENCE SCORE</label>
              <input id="ar-score" type="number" value={newRule.minScore} onChange={e => setNewRule({ ...newRule, minScore: e.target.value })} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-primary)', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
            </div>
            <div>
              <label htmlFor="ar-cd" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>COOLDOWN (MIN)</label>
              <input id="ar-cd" type="number" value={newRule.cooldownMinutes} onChange={e => setNewRule({ ...newRule, cooldownMinutes: e.target.value })} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-primary)', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
            </div>
          </div>
          <div>
            <label htmlFor="ar-hook" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>OPTIONAL WEBHOOK URL (HMAC-SHA256 Signed HTTP POST)</label>
            <input id="ar-hook" placeholder="https://example.com/webhook" value={newRule.webhookUrl} onChange={e => setNewRule({ ...newRule, webhookUrl: e.target.value })} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-primary)', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
          </div>
          <button type="submit" className="btn btn-primary">Save Alert Rule</button>
        </form>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '280px', overflowY: 'auto' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase' }}>Active Alert Rules ({rules.length})</h3>
          {rules.map(r => (
            <div key={r.id} style={{ padding: '8px 10px', background: 'var(--bg-secondary)', borderRadius: '4px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <div>
                <div style={{ fontSize: '12px', fontWeight: 700 }}>{r.name} <span style={{ color: 'var(--accent-cyan)' }}>({r.symbol})</span></div>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Channels: {r.channels.join(', ')} • Blackout Muted: {r.muteDuringBlackout ? 'Yes' : 'No'}</div>
              </div>
              <div style={{ display: 'flex', gap: '4px' }}>
                <button onClick={() => handleTestRule(r.id)} className="btn" style={{ padding: '3px 7px', fontSize: '10px' }}>Test</button>
                <button onClick={() => handleDeleteRule(r.id)} className="btn" style={{ padding: '3px 7px', fontSize: '10px', color: 'var(--accent-red)' }}>Delete</button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Row 2: Notifications & Delivery Telemetry */}
      <div className="responsive-2col">
        <div className="card" style={{ maxHeight: '260px', overflowY: 'auto' }}>
          <h4 style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '8px', color: 'var(--accent-amber)' }}>
            Fired Notifications ({notifications.length})
          </h4>
          {notifications.map(n => (
            <button
              key={n.id}
              type="button"
              onClick={() => setSelectedAlert(n)}
              style={{
                width: '100%',
                textAlign: 'left',
                padding: '8px 10px',
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border-color)',
                borderRadius: '3px',
                marginBottom: '6px',
                fontSize: '11px',
                color: 'var(--text-main)',
                cursor: 'pointer',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
                touchAction: 'manipulation'
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{n.message}</div>
                <div className="mono" style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>{new Date(n.timestamp).toLocaleTimeString()} · {n.urgency || 'INFO'}</div>
              </div>
              <span style={{ fontSize: '10px', color: 'var(--accent-cyan)', flexShrink: 0 }}>Inspect →</span>
            </button>
          ))}
          {notifications.length === 0 && <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>No notifications fired yet.</div>}
        </div>

        <div className="card" style={{ maxHeight: '240px', overflowY: 'auto' }}>
          <h4 style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '8px' }}>
            Delivery Audit Logs ({deliveryLogs.length})
          </h4>
          {deliveryLogs.map((l, idx) => (
            <div key={idx} style={{ padding: '6px 8px', background: 'var(--bg-secondary)', borderRadius: '4px', marginBottom: '5px', fontSize: '11px', display: 'flex', justifyContent: 'space-between' }}>
              <span>{l.channel} · {l.symbol}</span>
              <span style={{ color: l.status === 'DELIVERED' ? 'var(--accent-green)' : 'var(--accent-gold)', fontWeight: 700 }}>{l.status}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Row 3: SHA-256 Signal Ledger Timeline + Explainer */}
      <div className="card">
        <h4 style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '8px', color: 'var(--accent-cyan)' }}>
          Cryptographic Signal Transition Ledger ({ledgerEvents.length} recorded state transitions)
        </h4>
        {explained && (
          <div style={{ padding: '10px', marginBottom: '10px', background: 'rgba(33,198,165,0.1)', border: '1px solid var(--accent-cyan)', borderRadius: '4px', fontSize: '12px' }}>
            <strong>Signal Explainer ({explained.symbol}):</strong> {explained.explanation}
            <div style={{ fontSize: '11px', color: 'var(--accent-green)', marginTop: '4px' }}>Checks Verified: {explained.vetoesVerified.join(' · ')}</div>
          </div>
        )}
        <div style={{ overflowX: 'auto', maxHeight: '240px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px', textAlign: 'left' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border-color)', color: 'var(--text-muted)' }}>
                <th style={{ padding: '6px' }}>Seq</th>
                <th style={{ padding: '6px' }}>Symbol</th>
                <th style={{ padding: '6px' }}>Transition</th>
                <th style={{ padding: '6px' }}>Score</th>
                <th style={{ padding: '6px' }}>Prev Hash -&gt; Event Hash</th>
                <th style={{ padding: '6px' }}>Inspect</th>
              </tr>
            </thead>
            <tbody>
              {ledgerEvents.slice(0, 30).map((ev, i) => (
                <tr key={i} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                  <td style={{ padding: '6px', fontFamily: 'var(--font-mono)' }}>#{ev.seq}</td>
                  <td style={{ padding: '6px', fontWeight: 700 }}>{ev.symbol} ({ev.timeframe})</td>
                  <td style={{ padding: '6px' }}>{ev.fromState} → <strong>{ev.state}</strong> ({ev.direction})</td>
                  <td style={{ padding: '6px', fontFamily: 'var(--font-mono)' }}>{ev.score}/100</td>
                  <td style={{ padding: '6px', fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--text-muted)' }}>
                    {ev.previousHash?.slice(0, 8)} → {ev.eventHash?.slice(0, 12)}...
                  </td>
                  <td style={{ padding: '6px' }}>
                    <button onClick={() => handleExplainSignal(ev)} className="btn" style={{ padding: '2px 7px', fontSize: '10px' }}>Explain</button>
                  </td>
                </tr>
              ))}
              {ledgerEvents.length === 0 && (
                <tr><td colSpan={6} style={{ padding: '12px', color: 'var(--text-muted)' }}>Waiting for closed-bar state transitions (or view live scores in Signal table).</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Row 4: Provider Diagnostics */}
      <div className="card">
        <h4 style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '8px' }}>
          Live Provider Diagnostics
        </h4>
        <div className="responsive-3col">
          {providers.map(p => (
            <div key={p.id} style={{ padding: '8px 10px', background: 'var(--bg-secondary)', borderRadius: '4px', fontSize: '11px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                <strong>{p.name}</strong>
                <span style={{ color: p.health?.healthy ? 'var(--accent-green)' : 'var(--accent-red)', fontWeight: 700 }}>
                  {p.health?.healthy ? `HEALTHY (${p.health.latencyMs}ms)` : 'UNAVAILABLE'}
                </span>
              </div>
              <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                {p.health?.error || `Stream: ${p.capabilities?.streaming} • Real Volume: ${p.capabilities?.volumeType}`}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Row 5: Audit Logs & 51-Point Blueprint Readiness Checklist */}
      <div className="responsive-2col">
        <div className="card" style={{ maxHeight: '260px', overflowY: 'auto' }}>
          <h4 style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '8px', color: 'var(--accent-cyan)' }}>
            Immutable Operator &amp; System Audit Trail ({auditLogs.length})
          </h4>
          {auditLogs.map((log, i) => (
            <div key={log.id || i} style={{ padding: '6px 8px', background: 'var(--bg-secondary)', borderRadius: '4px', marginBottom: '4px', fontSize: '11px', display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
              <span><strong>{log.action}</strong> ({log.actor})</span>
              <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', fontSize: '10px' }}>{new Date(log.timestamp).toLocaleTimeString()}</span>
            </div>
          ))}
          {auditLogs.length === 0 && <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>No operator or risk mutations recorded yet in this session.</div>}
        </div>

        <div className="card" style={{ maxHeight: '260px', overflowY: 'auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
            <h4 style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-green)' }}>
              51-Point Institutional Readiness Checklist
            </h4>
            {checklist && (
              <span className="badge badge-live">{checklist.completed}/{checklist.total} ({checklist.readinessPct}%)</span>
            )}
          </div>
          {checklist?.categories?.map((cat, idx) => (
            <div key={idx} style={{ marginBottom: '8px', padding: '6px 8px', background: 'var(--bg-secondary)', borderRadius: '4px', fontSize: '11px' }}>
              <div style={{ fontWeight: 700, marginBottom: '4px' }}>{cat.name}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                {cat.items.map((it, j) => (
                  <span key={j} style={{ fontSize: '10px', padding: '2px 5px', borderRadius: '3px', background: it.ready ? 'rgba(32,201,151,0.14)' : 'rgba(232,180,90,0.14)', color: it.ready ? 'var(--accent-green)' : 'var(--accent-gold)' }}>
                    {it.ready ? 'Ready' : 'Pending'}: {it.label}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Alert Detail Inspection Modal */}
      {selectedAlert && (
        <div className="modal-backdrop" onClick={() => setSelectedAlert(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="alert-detail-title" className="modal-panel" style={{ maxWidth: '480px', display: 'flex', flexDirection: 'column', gap: '12px' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {selectedAlert.symbol && <AssetEmblem symbol={selectedAlert.symbol} size={22} />}
                <h3 id="alert-detail-title" style={{ fontSize: '15px', fontWeight: 600 }}>Alert Trigger Detail</h3>
              </div>
              <button type="button" onClick={() => setSelectedAlert(null)} className="btn" style={{ minHeight: '28px', padding: '4px 10px' }}>Close</button>
            </div>
            <div style={{ fontSize: '13px', fontWeight: 600 }}>{selectedAlert.message || selectedAlert.condition}</div>
            <div className="mono" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '11px', background: 'var(--bg-card)', padding: '10px', borderRadius: '3px', border: '1px solid var(--border-color)' }}>
              <div><span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '10px' }}>SYMBOL</span>{selectedAlert.symbol || '--'}</div>
              <div><span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '10px' }}>URGENCY</span>{selectedAlert.urgency || 'STANDARD'}</div>
              <div><span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '10px' }}>TRIGGERED AT</span>{selectedAlert.timestamp ? new Date(selectedAlert.timestamp).toLocaleString() : '--'}</div>
              <div><span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '10px' }}>RULE / CHANNEL</span>{selectedAlert.ruleId || 'IN_APP'}</div>
            </div>
            {onOpenChart && selectedAlert.symbol && (
              <button
                type="button"
                onClick={() => {
                  const sym = selectedAlert.symbol;
                  setSelectedAlert(null);
                  onOpenChart(sym);
                }}
                className="btn btn-primary"
              >
                Open {selectedAlert.symbol} Live Chart
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
