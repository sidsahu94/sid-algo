import React, { useState, useEffect } from 'react';

export function JournalView() {
  const [trades, setTrades] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [taxonomy, setTaxonomy] = useState([]);
  const [filterQuadrant, setFilterQuadrant] = useState('ALL');
  const [newTradeOpen, setNewTradeOpen] = useState(false);
  const [form, setForm] = useState({
    symbol: 'BTCUSDT',
    side: 'BUY',
    entryPrice: 51000,
    exitPrice: 51500,
    pnl: 250,
    rMultiple: 1.5,
    mistakes: '',
    notes: ''
  });

  const loadJournal = async () => {
    try {
      const [tRes, aRes] = await Promise.all([
        fetch('/api/trades'),
        fetch('/api/analytics/journal')
      ]);
      const tJson = await tRes.json();
      const aJson = await aRes.json();
      if (tJson.data) setTrades(tJson.data);
      if (aJson.data) setAnalytics(aJson.data);
      if (aJson.mistakesTaxonomy) setTaxonomy(aJson.mistakesTaxonomy);
    } catch (err) {
      console.warn('Failed loading journal:', err);
    }
  };

  useEffect(() => {
    loadJournal();
  }, []);

  const handleLogTrade = async (e) => {
    e.preventDefault();
    const mistakesArr = form.mistakes ? [form.mistakes] : [];
    await fetch('/api/trades', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol: form.symbol.toUpperCase(),
        side: form.side,
        entryPrice: Number(form.entryPrice),
        exitPrice: Number(form.exitPrice),
        pnl: Number(form.pnl),
        rMultiple: Number(form.rMultiple),
        mistakes: mistakesArr,
        planFollowed: mistakesArr.length === 0,
        notes: form.notes
      })
    });
    setNewTradeOpen(false);
    await loadJournal();
  };

  const filteredTrades = filterQuadrant === 'ALL'
    ? trades
    : trades.filter(t => t.quality?.quadrant === filterQuadrant);

  const quadrants = analytics?.quadrants || {
    DESERVED_WIN: trades.filter(t => t.quality?.quadrant === 'DESERVED_WIN').length,
    BAD_BEAT: trades.filter(t => t.quality?.quadrant === 'BAD_BEAT').length,
    LUCKY_WIN: trades.filter(t => t.quality?.quadrant === 'LUCKY_WIN').length,
    DESERVED_LOSS: trades.filter(t => t.quality?.quadrant === 'DESERVED_LOSS').length
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '18px 22px', gap: '16px', background: 'var(--bg-primary)', overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px' }}>
        <div>
          <h2 style={{ fontSize: '17px', fontWeight: 700, textTransform: 'uppercase' }}>
            Trade Journal & Behavioral Analytics (Live Backend Sync)
          </h2>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Win Rate: {analytics?.winRate ?? 0}% • Expectancy: {analytics?.expectancyR ?? 0}R • Profit Factor: {analytics?.profitFactor ?? 0} • Auto-synced with Paper Broker
          </span>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button onClick={() => setNewTradeOpen(!newTradeOpen)} className="btn btn-primary">
            + Log Trade
          </button>
          <a href="/api/trades/export?format=csv" className="btn" style={{ textDecoration: 'none' }}>
            Export CSV
          </a>
        </div>
      </div>

      {/* Behavioral Alerts (Tilt / Revenge) */}
      {analytics?.behavioralAlerts?.length > 0 && (
        <div style={{ padding: '10px 14px', background: 'rgba(239,68,68,0.14)', border: '1px solid #ef4444', borderRadius: '6px', fontSize: '12px' }}>
          <strong style={{ color: '#ef4444' }}>BEHAVIORAL ANOMALY DETECTED: </strong>
          {analytics.behavioralAlerts[0].details}
        </div>
      )}

      {newTradeOpen && (
        <form onSubmit={handleLogTrade} className="card" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px', alignItems: 'end' }}>
          <div>
            <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>SYMBOL</label>
            <input value={form.symbol} onChange={e => setForm({ ...form, symbol: e.target.value })} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
          </div>
          <div>
            <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>SIDE</label>
            <select value={form.side} onChange={e => setForm({ ...form, side: e.target.value })} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
              <option value="BUY">BUY</option>
              <option value="SELL">SELL</option>
            </select>
          </div>
          <div>
            <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>PNL ($)</label>
            <input type="number" value={form.pnl} onChange={e => setForm({ ...form, pnl: e.target.value })} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
          </div>
          <div>
            <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>R-MULTIPLE</label>
            <input type="number" step="0.1" value={form.rMultiple} onChange={e => setForm({ ...form, rMultiple: e.target.value })} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
          </div>
          <div>
            <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>MISTAKE TAG</label>
            <select value={form.mistakes} onChange={e => setForm({ ...form, mistakes: e.target.value })} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
              <option value="">None (Clean Execution)</option>
              {taxonomy.map(m => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          <div style={{ gridColumn: '2 / span 2' }}>
            <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>NOTES</label>
            <input value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} placeholder="Setup execution notes..." style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
          </div>
          <button type="submit" className="btn btn-primary" style={{ padding: '8px' }}>Save Entry</button>
        </form>
      )}

      {/* 2x2 Quadrants */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '12px' }}>
        {[
          { key: 'DESERVED_WIN', title: 'Deserved Win', color: '#10b981', desc: 'Good Process + Profit' },
          { key: 'BAD_BEAT', title: 'Bad Beat', color: '#3b82f6', desc: 'Good Process + Loss' },
          { key: 'LUCKY_WIN', title: 'Dangerous Habit', color: '#f59e0b', desc: 'Bad Process + Profit' },
          { key: 'DESERVED_LOSS', title: 'Deserved Loss', color: '#ef4444', desc: 'Bad Process + Loss' }
        ].map(q => (
          <div
            key={q.key}
            onClick={() => setFilterQuadrant(filterQuadrant === q.key ? 'ALL' : q.key)}
            style={{ padding: '12px', background: `${q.color}14`, border: `1px solid ${q.color}`, borderRadius: '6px', cursor: 'pointer' }}
          >
            <div style={{ fontSize: '10px', color: q.color, fontWeight: 700 }}>{q.desc.toUpperCase()}</div>
            <div style={{ fontSize: '18px', fontWeight: 800, marginTop: '2px' }}>{q.title} ({quadrants[q.key] || 0})</div>
          </div>
        ))}
      </div>

      {/* Table */}
      <div className="card" style={{ flex: 1, overflowY: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', textAlign: 'left' }}>
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border-color)', color: 'var(--text-muted)' }}>
              <th style={{ padding: '8px' }}>ID</th>
              <th style={{ padding: '8px' }}>Symbol</th>
              <th style={{ padding: '8px' }}>Side</th>
              <th style={{ padding: '8px' }}>Entry</th>
              <th style={{ padding: '8px' }}>Exit</th>
              <th style={{ padding: '8px' }}>PnL</th>
              <th style={{ padding: '8px' }}>R-Multiple</th>
              <th style={{ padding: '8px' }}>Quadrant</th>
              <th style={{ padding: '8px' }}>Mistakes / Notes</th>
            </tr>
          </thead>
          <tbody>
            {filteredTrades.slice().reverse().map(t => (
              <tr key={t.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                <td style={{ padding: '8px' }}>#{t.id}</td>
                <td style={{ padding: '8px', fontWeight: 700 }}>{t.symbol}</td>
                <td style={{ padding: '8px', color: t.side === 'BUY' ? '#10b981' : '#ef4444' }}>{t.side}</td>
                <td style={{ padding: '8px', fontFamily: 'var(--font-mono)' }}>{t.entryPrice}</td>
                <td style={{ padding: '8px', fontFamily: 'var(--font-mono)' }}>{t.exitPrice || '--'}</td>
                <td style={{ padding: '8px', fontFamily: 'var(--font-mono)', color: (t.pnl || 0) >= 0 ? '#10b981' : '#ef4444' }}>${t.pnl}</td>
                <td style={{ padding: '8px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: (t.rMultiple || 0) >= 0 ? '#10b981' : '#ef4444' }}>
                  {(t.rMultiple || 0) >= 0 ? `+${t.rMultiple}` : t.rMultiple} R
                </td>
                <td style={{ padding: '8px' }}><span className="badge" style={{ background: 'var(--bg-secondary)' }}>{t.quality?.quadrant || '--'}</span></td>
                <td style={{ padding: '8px', fontSize: '11px', color: 'var(--text-muted)' }}>
                  {(t.mistakes || []).join(', ') || t.notes || 'Clean'}
                </td>
              </tr>
            ))}
            {filteredTrades.length === 0 && (
              <tr>
                <td colSpan={9} style={{ padding: '20px', textAlign: 'center', color: 'var(--text-muted)' }}>
                  No recorded trades yet. Execute a paper position or click + Log Trade above.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
