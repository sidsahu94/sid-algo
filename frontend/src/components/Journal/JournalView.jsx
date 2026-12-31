import React, { useState, useEffect } from 'react';

export function JournalView({ onNotice }) {
  const [trades, setTrades] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [taxonomy, setTaxonomy] = useState([]);
  const [filterQuadrant, setFilterQuadrant] = useState('ALL');
  const [sectionTab, setSectionTab] = useState('OVERVIEW'); // OVERVIEW | CALENDAR | ALL | WINNING | LOSING | OPEN | CLOSED
  const [searchQuery, setSearchQuery] = useState('');
  const [newTradeOpen, setNewTradeOpen] = useState(false);
  const [selectedTrade, setSelectedTrade] = useState(null);
  const [editDraft, setEditDraft] = useState(null);
  const [postMortem, setPostMortem] = useState(null);
  const [equityCurve, setEquityCurve] = useState([]);
  const [attachName, setAttachName] = useState('');
  const [attachUrl, setAttachUrl] = useState('');

  const [form, setForm] = useState({
    symbol: 'BTCUSDT',
    side: 'BUY',
    entryPrice: 51000,
    exitPrice: 51500,
    pnl: 250,
    rMultiple: 1.5,
    plannedRisk: 150,
    strategy: 'Manual Setup',
    entryReason: '',
    exitReason: '',
    mistakes: '',
    notes: ''
  });

  const loadJournal = async () => {
    try {
      const [tRes, aRes, eqRes] = await Promise.all([
        fetch('/api/trades', { credentials: 'include' }),
        fetch('/api/analytics/journal', { credentials: 'include' }),
        fetch('/api/trades/equity-curve', { credentials: 'include' })
      ]);
      if (tRes.status === 401 || aRes.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        return;
      }
      const [tJson, aJson, eqJson] = await Promise.all([tRes.json(), aRes.json(), eqRes.ok ? eqRes.json() : Promise.resolve({})]);
      if (tJson.data) setTrades(tJson.data);
      if (aJson.data) setAnalytics(aJson.data);
      if (aJson.mistakesTaxonomy) setTaxonomy(aJson.mistakesTaxonomy);
      if (eqJson?.data?.points || eqJson?.data?.curve) setEquityCurve(eqJson.data.points || eqJson.data.curve);
    } catch (err) {
      onNotice?.(`Failed loading journal: ${err.message}`, 'error');
    }
  };

  useEffect(() => {
    loadJournal();
  }, []);

  const handleLogTrade = async (e) => {
    e.preventDefault();
    try {
      const mistakesArr = form.mistakes ? [form.mistakes] : [];
      const res = await fetch('/api/trades', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: form.symbol.toUpperCase(),
          side: form.side,
          entryPrice: Number(form.entryPrice),
          exitPrice: Number(form.exitPrice),
          pnl: Number(form.pnl),
          rMultiple: Number(form.rMultiple),
          plannedRisk: Number(form.plannedRisk) || null,
          strategyId: form.strategy || 'MANUAL_JOURNAL',
          setupContext: form.entryReason || '',
          mistakes: mistakesArr,
          planFollowed: mistakesArr.length === 0,
          notes: [form.entryReason ? `Entry: ${form.entryReason}` : '', form.exitReason ? `Exit: ${form.exitReason}` : '', form.notes].filter(Boolean).join(' | ')
        })
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        throw new Error('Operator authentication required');
      }
      if (!res.ok) throw new Error('Failed saving trade');
      setNewTradeOpen(false);
      onNotice?.('Trade saved to Journal', 'success');
      await loadJournal();
    } catch (err) {
      onNotice?.(err.message, 'error');
    }
  };

  const handleDeleteTrade = async (e, id) => {
    e.stopPropagation();
    if (!window.confirm(`Delete trade #${id} from journal?`)) return;
    try {
      const res = await fetch(`/api/trades/${encodeURIComponent(id)}`, { method: 'DELETE', credentials: 'include' });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        throw new Error('Operator authentication required');
      }
      if (!res.ok) throw new Error('Delete failed');
      onNotice?.(`Removed trade #${id}`, 'info');
      if (selectedTrade?.id === id) setSelectedTrade(null);
      await loadJournal();
    } catch (err) {
      onNotice?.(err.message, 'error');
    }
  };

  const handleCsvExport = async () => {
    try {
      const res = await fetch('/api/trades/export?format=csv', { credentials: 'include' });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        throw new Error('Operator authentication required');
      }
      if (!res.ok) throw new Error('CSV export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sid-algo-journal-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      onNotice?.(err.message, 'error');
    }
  };

  const handleCsvImport = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await fetch('/api/trades/import', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csv: text })
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        throw new Error('Operator authentication required');
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'CSV import failed');
      onNotice?.(`Imported ${json.data.importedCount} trades from CSV`, 'success');
      await loadJournal();
    } catch (err) {
      onNotice?.(err.message, 'error');
    } finally {
      e.target.value = '';
    }
  };

  const openTradeModal = (t) => {
    setSelectedTrade(t);
    setEditDraft({
      notes: t.notes || '',
      planFollowed: t.planFollowed !== false,
      slMoved: Boolean(t.slMoved),
      mistakes: Array.isArray(t.mistakes) ? t.mistakes : []
    });
    setPostMortem(null);
  };

  const handleSaveEdit = async () => {
    if (!selectedTrade) return;
    try {
      const res = await fetch(`/api/trades/${selectedTrade.id}`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editDraft)
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        throw new Error('Operator authentication required');
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Update failed');
      setSelectedTrade(json.data);
      onNotice?.('Trade review updated', 'success');
      await loadJournal();
    } catch (err) {
      onNotice?.(err.message, 'error');
    }
  };

  const handleAddAttachment = async () => {
    if (!selectedTrade || !attachName.trim()) return;
    try {
      const res = await fetch(`/api/trades/${selectedTrade.id}/attachments`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: attachName.trim(), url: attachUrl.trim(), type: 'IMAGE' })
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        throw new Error('Operator authentication required');
      }
      const json = await res.json();
      if (!res.ok) throw new Error('Attachment failed');
      setSelectedTrade(json.data);
      setAttachName('');
      setAttachUrl('');
      await loadJournal();
    } catch (err) {
      onNotice?.(err.message, 'error');
    }
  };

  const handleRunPostMortem = async () => {
    if (!selectedTrade) return;
    try {
      const res = await fetch('/api/ai/post-mortem', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...selectedTrade, ...editDraft })
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        throw new Error('Operator authentication required');
      }
      const json = await res.json();
      if (json.data) setPostMortem(json.data);
    } catch (err) {
      onNotice?.(err.message, 'error');
    }
  };

  const filteredTrades = trades.filter((t) => {
    if (filterQuadrant !== 'ALL' && t.quality?.quadrant !== filterQuadrant) return false;
    if (sectionTab === 'WINNING' && Number(t.pnl || 0) <= 0) return false;
    if (sectionTab === 'LOSING' && Number(t.pnl || 0) > 0) return false;
    if (sectionTab === 'OPEN' && t.exitPrice != null) return false;
    if (sectionTab === 'CLOSED' && t.exitPrice == null) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      if (!t.symbol?.toLowerCase().includes(q) && !t.notes?.toLowerCase().includes(q) && !t.strategyId?.toLowerCase().includes(q)) {
        return false;
      }
    }
    return true;
  });

  const nowMs = Date.now();
  const dayStart = nowMs - 86400000;
  const weekStart = nowMs - 7 * 86400000;
  const monthStart = nowMs - 30 * 86400000;
  const calcWindowPnl = (sinceMs) => trades
    .filter((t) => Number(t.closedAt || t.createdAt || 0) >= sinceMs)
    .reduce((s, t) => s + Number(t.pnl || 0), 0);

  const calendarGroups = Object.values(
    trades.reduce((acc, t) => {
      const key = new Date(t.closedAt || t.createdAt || Date.now()).toISOString().slice(0, 10);
      if (!acc[key]) acc[key] = { date: key, count: 0, pnl: 0, wins: 0 };
      acc[key].count += 1;
      acc[key].pnl += Number(t.pnl || 0);
      if (Number(t.pnl || 0) > 0) acc[key].wins += 1;
      return acc;
    }, {})
  ).sort((a, b) => b.date.localeCompare(a.date));

  const quadrants = analytics?.quadrants || {
    DESERVED_WIN: 0, BAD_BEAT: 0, LUCKY_WIN: 0, DESERVED_LOSS: 0
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '16px 20px', gap: '14px', background: 'var(--bg-primary)', overflowY: 'auto' }}>
      {/* Clean Daily Journal Tabs + Search + Actions */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
          {[
            { id: 'OVERVIEW', label: 'Overview' },
            { id: 'ALL', label: `All (${trades.length})` },
            { id: 'WINNING', label: 'Winning' },
            { id: 'LOSING', label: 'Losing' },
            { id: 'OPEN', label: 'Open' },
            { id: 'CLOSED', label: 'Closed' },
            { id: 'CALENDAR', label: 'Calendar' }
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSectionTab(tab.id)}
              className={sectionTab === tab.id ? 'btn btn-primary' : 'btn'}
              style={{ fontSize: '11px', padding: '5px 10px' }}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            aria-label="Search journal trades"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search symbol/strategy..."
            style={{ padding: '5px 8px', fontSize: '11px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}
          />
          <button onClick={() => setNewTradeOpen(!newTradeOpen)} className="btn btn-primary">+ Log Trade</button>
          <label className="btn" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
            Import CSV
            <input type="file" accept=".csv" onChange={handleCsvImport} style={{ display: 'none' }} />
          </label>
          <button type="button" onClick={handleCsvExport} className="btn">Export CSV</button>
        </div>
      </div>

      {/* Daily / Weekly / Monthly Summary Strip */}
      <div className="responsive-4col" style={{ fontSize: '12px' }}>
        <div className="card">
          <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>TODAY P&amp;L</span>
          <strong className="mono" style={{ fontSize: '16px', color: calcWindowPnl(dayStart) >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>${calcWindowPnl(dayStart).toFixed(2)}</strong>
        </div>
        <div className="card">
          <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>7-DAY P&amp;L</span>
          <strong className="mono" style={{ fontSize: '16px', color: calcWindowPnl(weekStart) >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>${calcWindowPnl(weekStart).toFixed(2)}</strong>
        </div>
        <div className="card">
          <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>30-DAY P&amp;L</span>
          <strong className="mono" style={{ fontSize: '16px', color: calcWindowPnl(monthStart) >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>${calcWindowPnl(monthStart).toFixed(2)}</strong>
        </div>
        <div className="card">
          <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>WIN RATE / PF</span>
          <strong className="mono" style={{ fontSize: '16px' }}>{analytics?.winRate ?? 0}% · PF {analytics?.profitFactor ?? 0}</strong>
        </div>
      </div>

      {sectionTab === 'CALENDAR' && (
        <div className="card">
          <h3 style={{ fontSize: '13px', fontWeight: 700, color: 'var(--accent-gold)', marginBottom: '10px' }}>Trading Activity Calendar</h3>
          {calendarGroups.length === 0 ? (
            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>No trading sessions logged yet. Execute paper trades or click + Log Trade to populate the calendar.</div>
          ) : (
            <div className="responsive-4col">
              {calendarGroups.slice(0, 28).map((day) => (
                <div key={day.date} style={{ padding: '10px', background: 'var(--bg-secondary)', borderRadius: '6px', border: `1px solid ${day.pnl >= 0 ? 'var(--accent-green)' : 'var(--accent-red)'}` }}>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{day.date}</div>
                  <div className="mono" style={{ fontSize: '15px', fontWeight: 800, marginTop: '3px', color: day.pnl >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                    {day.pnl >= 0 ? `+$${day.pnl.toFixed(2)}` : `-$${Math.abs(day.pnl).toFixed(2)}`}
                  </div>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>{day.count} trades ({day.wins} wins)</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {equityCurve.length > 0 && (
        <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', fontSize: '12px' }}>
          <span><strong>Cumulative Closed Equity Curve ({equityCurve.length} trades)</strong></span>
          <div style={{ display: 'flex', gap: '16px', fontFamily: 'var(--font-mono)' }}>
            <span>Latest: <strong style={{ color: equityCurve[equityCurve.length - 1].cumulativePnl >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>${equityCurve[equityCurve.length - 1].equity?.toLocaleString?.() ?? equityCurve[equityCurve.length - 1].cumulativePnl}</strong></span>
            <span>Peak DD: <strong style={{ color: 'var(--accent-amber)' }}>{Math.max(...equityCurve.map(p => p.drawdownPct || 0)).toFixed(2)}%</strong></span>
          </div>
        </div>
      )}

      {analytics?.behavioralAlerts?.length > 0 && (
        <div style={{ padding: '10px 14px', background: 'rgba(229,107,114,0.12)', border: '1px solid var(--accent-red)', borderRadius: '6px', fontSize: '12px' }}>
          <strong style={{ color: 'var(--accent-red)' }}>BEHAVIORAL ANOMALY DETECTED: </strong>
          {analytics.behavioralAlerts[0].details}
        </div>
      )}

      {newTradeOpen && (
        <form onSubmit={handleLogTrade} className="card responsive-4col" style={{ alignItems: 'end' }}>
          <div>
            <label htmlFor="jt-sym" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>SYMBOL</label>
            <input id="jt-sym" value={form.symbol} onChange={e => setForm({ ...form, symbol: e.target.value })} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
          </div>
          <div>
            <label htmlFor="jt-side" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>SIDE</label>
            <select id="jt-side" value={form.side} onChange={e => setForm({ ...form, side: e.target.value })} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
              <option value="BUY">BUY</option>
              <option value="SELL">SELL</option>
            </select>
          </div>
          <div>
            <label htmlFor="jt-entry" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>ENTRY PRICE</label>
            <input id="jt-entry" type="number" step="any" value={form.entryPrice} onChange={e => setForm({ ...form, entryPrice: e.target.value })} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
          </div>
          <div>
            <label htmlFor="jt-exit" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>EXIT PRICE</label>
            <input id="jt-exit" type="number" step="any" value={form.exitPrice} onChange={e => setForm({ ...form, exitPrice: e.target.value })} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
          </div>
          <div>
            <label htmlFor="jt-pnl" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>PNL ($)</label>
            <input id="jt-pnl" type="number" step="any" value={form.pnl} onChange={e => setForm({ ...form, pnl: e.target.value })} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
          </div>
          <div>
            <label htmlFor="jt-r" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>R-MULTIPLE</label>
            <input id="jt-r" type="number" step="0.1" value={form.rMultiple} onChange={e => setForm({ ...form, rMultiple: e.target.value })} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
          </div>
          <div>
            <label htmlFor="jt-mis" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>MISTAKE TAG</label>
            <select id="jt-mis" value={form.mistakes} onChange={e => setForm({ ...form, mistakes: e.target.value })} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
              <option value="">None (Clean Execution)</option>
              {taxonomy.map(m => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="jt-strat" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>STRATEGY</label>
            <input id="jt-strat" value={form.strategy} onChange={e => setForm({ ...form, strategy: e.target.value })} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
          </div>
          <div>
            <label htmlFor="jt-risk" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>PLANNED RISK ($)</label>
            <input id="jt-risk" type="number" step="any" value={form.plannedRisk} onChange={e => setForm({ ...form, plannedRisk: e.target.value })} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
          </div>
          <div>
            <label htmlFor="jt-er" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>ENTRY REASON</label>
            <input id="jt-er" value={form.entryReason} onChange={e => setForm({ ...form, entryReason: e.target.value })} placeholder="Why did you enter?" style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
          </div>
          <div>
            <label htmlFor="jt-xr" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>EXIT REASON</label>
            <input id="jt-xr" value={form.exitReason} onChange={e => setForm({ ...form, exitReason: e.target.value })} placeholder="Why did you exit?" style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
          </div>
          <div>
            <label htmlFor="jt-notes" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>NOTES</label>
            <input id="jt-notes" value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} placeholder="Setup execution notes..." style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
          </div>
          <button type="submit" className="btn btn-primary" style={{ padding: '8px' }}>Save Entry</button>
        </form>
      )}

      {/* 2x2 Quadrants */}
      <div className="responsive-4col">
        {[
          { key: 'DESERVED_WIN', title: 'Deserved Win', color: 'var(--accent-green)', bg: 'rgba(32, 201, 151, 0.08)', desc: 'Good Process + Profit' },
          { key: 'BAD_BEAT', title: 'Bad Beat', color: 'var(--accent-sky)', bg: 'rgba(56, 189, 248, 0.08)', desc: 'Good Process + Loss' },
          { key: 'LUCKY_WIN', title: 'Dangerous Habit', color: 'var(--accent-amber)', bg: 'rgba(232, 180, 90, 0.08)', desc: 'Bad Process + Profit' },
          { key: 'DESERVED_LOSS', title: 'Deserved Loss', color: 'var(--accent-red)', bg: 'rgba(229, 107, 114, 0.08)', desc: 'Bad Process + Loss' }
        ].map(q => (
          <button
            key={q.key}
            aria-pressed={filterQuadrant === q.key}
            onClick={() => setFilterQuadrant(filterQuadrant === q.key ? 'ALL' : q.key)}
            style={{ textAlign: 'left', padding: '12px', background: q.bg, border: `1px solid ${filterQuadrant === q.key ? 'var(--text-main)' : q.color}`, borderRadius: '6px', cursor: 'pointer', color: 'var(--text-main)' }}
          >
            <div style={{ fontSize: '10px', color: q.color, fontWeight: 700 }}>{q.desc.toUpperCase()}</div>
            <div style={{ fontSize: '18px', fontWeight: 800, marginTop: '2px' }}>{q.title} ({quadrants[q.key] || 0})</div>
          </button>
        ))}
      </div>

      {/* Long vs Short & Risk Consistency Performance Breakdown */}
      {trades.length > 0 && (
        <div className="card responsive-5col" style={{ fontSize: '12px' }}>
          {(() => {
            const longs = trades.filter(t => t.side === 'BUY');
            const shorts = trades.filter(t => t.side === 'SELL');
            const lWin = longs.length ? Math.round((longs.filter(t => (t.pnl || 0) > 0).length / longs.length) * 100) : 0;
            const sWin = shorts.length ? Math.round((shorts.filter(t => (t.pnl || 0) > 0).length / shorts.length) * 100) : 0;
            const avgR = trades.filter(t => t.rMultiple != null).length
              ? (trades.filter(t => t.rMultiple != null).reduce((s, t) => s + Number(t.rMultiple), 0) / trades.filter(t => t.rMultiple != null).length).toFixed(2)
              : '0.00';
            const disc = Math.round((trades.filter(t => t.planFollowed !== false).length / trades.length) * 100);
            return (
              <>
                <div><span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>LONG WIN RATE</span><strong>{lWin}% ({longs.length})</strong></div>
                <div><span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>SHORT WIN RATE</span><strong>{sWin}% ({shorts.length})</strong></div>
                <div><span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>AVERAGE R</span><strong>{avgR}R</strong></div>
                <div><span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>DISCIPLINE SCORE</span><strong style={{ color: disc >= 75 ? 'var(--accent-green)' : 'var(--accent-amber)' }}>{disc}%</strong></div>
                <div><span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>SHARPE / SORTINO</span><strong>{analytics?.sharpeRatio ?? '--'} / {analytics?.sortinoRatio ?? '--'}</strong></div>
              </>
            );
          })()}
        </div>
      )}

      {/* Top Mistake Cost Breakdown */}
      {(analytics?.topMistakes?.length || 0) > 0 && (
        <div className="card">
          <h4 style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '8px', color: 'var(--accent-red)' }}>
            Top Mistakes Cost Leaderboard
          </h4>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {analytics.topMistakes.slice(0, 6).map(m => (
              <div key={m.category} style={{ padding: '6px 10px', background: 'var(--bg-secondary)', borderRadius: '4px', fontSize: '11px' }}>
                <strong>{m.category}</strong> ({m.count}x) · <span style={{ color: 'var(--accent-red)' }}>{m.estimatedRImpact}R / ${m.dollarCost}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Trades Table */}
      <div className="card" style={{ flex: 1, overflow: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', textAlign: 'left' }}>
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border-color)', color: 'var(--text-muted)' }}>
              <th style={{ padding: '8px' }}>ID</th>
              <th style={{ padding: '8px' }}>Symbol</th>
              <th style={{ padding: '8px' }}>Side</th>
              <th style={{ padding: '8px' }}>Entry / Exit</th>
              <th style={{ padding: '8px' }}>PnL</th>
              <th style={{ padding: '8px' }}>R-Multiple</th>
              <th style={{ padding: '8px' }}>Quadrant</th>
              <th style={{ padding: '8px' }}>Mistakes / Notes</th>
              <th style={{ padding: '8px', textAlign: 'right' }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {filteredTrades.slice().reverse().map(t => (
              <tr
                key={t.id}
                onClick={() => openTradeModal(t)}
                style={{ borderBottom: '1px solid var(--border-color)', cursor: 'pointer' }}
              >
                <td style={{ padding: '8px' }}>#{t.id}</td>
                <td style={{ padding: '8px', fontWeight: 700 }}>{t.symbol}</td>
                <td style={{ padding: '8px', color: t.side === 'BUY' ? 'var(--accent-green)' : 'var(--accent-red)' }}>{t.side}</td>
                <td style={{ padding: '8px', fontFamily: 'var(--font-mono)' }}>{t.entryPrice} -&gt; {t.exitPrice || '--'}</td>
                <td style={{ padding: '8px', fontFamily: 'var(--font-mono)', color: (t.pnl || 0) >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>${t.pnl}</td>
                <td style={{ padding: '8px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: (t.rMultiple || 0) >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                  {t.rMultiple != null ? `${t.rMultiple >= 0 ? `+${t.rMultiple}` : t.rMultiple} R` : '--'}
                </td>
                <td style={{ padding: '8px' }}><span className="badge" style={{ background: 'var(--bg-secondary)' }}>{t.quality?.quadrant || '--'}</span></td>
                <td style={{ padding: '8px', fontSize: '11px', color: 'var(--text-muted)' }}>
                  {(t.mistakes || []).join(', ') || t.notes || 'Click to inspect'}
                </td>
                <td style={{ padding: '8px', textAlign: 'right' }}>
                  <button onClick={(e) => handleDeleteTrade(e, t.id)} className="btn" style={{ padding: '2px 7px', fontSize: '10px', color: 'var(--accent-red)' }}>Delete</button>
                </td>
              </tr>
            ))}
            {filteredTrades.length === 0 && (
              <tr>
                <td colSpan={9} style={{ padding: '20px', textAlign: 'center', color: 'var(--text-muted)' }}>
                  No recorded trades yet. Execute a paper position, import a CSV statement, or click + Log Trade.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Trade Detail, Edit, Attachments & AI Post-Mortem Modal */}
      {selectedTrade && editDraft && (
        <div className="modal-backdrop" onClick={() => setSelectedTrade(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="journal-trade-title" className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 id="journal-trade-title" style={{ fontSize: '15px', fontWeight: 600 }}>Trade #{selectedTrade.id} · {selectedTrade.symbol} ({selectedTrade.side})</h3>
              <button type="button" onClick={() => setSelectedTrade(null)} className="btn">Close</button>
            </div>

            <div className="responsive-3col" style={{ marginBottom: '12px', fontSize: '12px' }}>
              <div className="card">PnL: <strong>${selectedTrade.pnl}</strong></div>
              <div className="card">R-Multiple: <strong>{selectedTrade.rMultiple ?? 'N/A'}</strong></div>
              <div className="card">Quadrant: <strong>{selectedTrade.quality?.quadrant}</strong></div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '14px' }}>
              <label style={{ fontSize: '12px' }}>
                <input type="checkbox" checked={editDraft.planFollowed} onChange={e => setEditDraft({ ...editDraft, planFollowed: e.target.checked })} /> Plan Followed Strictly
              </label>
              <label style={{ fontSize: '12px' }}>
                <input type="checkbox" checked={editDraft.slMoved} onChange={e => setEditDraft({ ...editDraft, slMoved: e.target.checked })} /> Stop Loss Was Moved
              </label>
              <div>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginBottom: '4px' }}>MISTAKES TAGS</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {taxonomy.map(m => {
                    const active = editDraft.mistakes.includes(m);
                    return (
                      <button
                        type="button"
                        key={m}
                        onClick={() => setEditDraft({
                          ...editDraft,
                          mistakes: active ? editDraft.mistakes.filter(x => x !== m) : [...editDraft.mistakes, m]
                        })}
                        className="btn"
                        style={{ fontSize: '10px', padding: '3px 7px', borderColor: active ? 'var(--accent-red)' : undefined, color: active ? 'var(--accent-red)' : undefined }}
                      >
                        {m}
                      </button>
                    );
                  })}
                </div>
              </div>
              <textarea
                aria-label="Trade review notes"
                rows={3}
                value={editDraft.notes}
                onChange={e => setEditDraft({ ...editDraft, notes: e.target.value })}
                placeholder="Trade review notes…"
                style={{ width: '100%', padding: '8px', background: 'var(--bg-primary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px', fontSize: '12px' }}
              />
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button type="button" onClick={handleSaveEdit} className="btn btn-primary">Save Trade Review</button>
                <button type="button" onClick={handleRunPostMortem} className="btn" style={{ borderColor: 'var(--accent-violet)', color: 'var(--accent-violet)' }}>AI Post-Mortem Interview</button>
              </div>
            </div>

            {postMortem && (
              <div className="card" style={{ marginBottom: '12px', borderColor: 'var(--accent-violet)' }}>
                <h4 style={{ fontSize: '12px', fontWeight: 600, color: 'var(--accent-violet)', marginBottom: '6px' }}>AI Post-Mortem Reflection</h4>
                <p style={{ fontSize: '12px', marginBottom: '8px' }}>{postMortem.coachingNote}</p>
                {postMortem.reflectionQuestions.map((q, idx) => (
                  <div key={idx} style={{ fontSize: '11px', color: 'var(--text-muted)', marginBottom: '3px' }}>• {q}</div>
                ))}
              </div>
            )}

            <div className="card">
              <h4 style={{ fontSize: '11px', fontWeight: 700, marginBottom: '6px' }}>Chart Screenshots / Attachments ({selectedTrade.attachments?.length || 0})</h4>
              <div style={{ display: 'flex', gap: '6px', marginBottom: '8px', flexWrap: 'wrap' }}>
                <input aria-label="Attachment filename" placeholder="Filename (setup.png)" value={attachName} onChange={e => setAttachName(e.target.value)} style={{ flex: 1, padding: '6px 8px', background: 'var(--bg-primary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px', fontSize: '11px' }} />
                <input aria-label="Attachment image URL" placeholder="Image URL (optional)" value={attachUrl} onChange={e => setAttachUrl(e.target.value)} style={{ flex: 1, padding: '6px 8px', background: 'var(--bg-primary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px', fontSize: '11px' }} />
                <button type="button" onClick={handleAddAttachment} className="btn">Attach</button>
              </div>
              {(selectedTrade.attachments || []).map(a => {
                const safeHref = typeof a.url === 'string' && (/^https?:\/\//i.test(a.url) || a.url.startsWith('/api/trades/attachments/')) ? a.url : '';
                return (
                  <div key={a.id} style={{ fontSize: '11px', color: 'var(--accent-cyan)', marginBottom: '6px' }}>
                    {safeHref ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        <a href={safeHref} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-cyan)' }}>• {a.filename} ↗</a>
                        <img src={safeHref} width="240" height="120" alt={a.filename} style={{ maxHeight: '120px', maxWidth: '100%', width: 'auto', objectFit: 'contain', borderRadius: '4px', border: '1px solid var(--border-color)' }} />
                      </div>
                    ) : (
                      <span>• {a.filename}</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
