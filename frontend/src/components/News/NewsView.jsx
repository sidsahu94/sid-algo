import React, { useState, useEffect } from 'react';

export function NewsView({ selectedSymbol = 'BTCUSDT', onNotice }) {
  const [headlines, setHeadlines] = useState([]);
  const [calendar, setCalendar] = useState([]);
  const [calSource, setCalSource] = useState('');
  const [embargo, setEmbargo] = useState(null);
  const [secFacts, setSecFacts] = useState(null);
  const [loading, setLoading] = useState(false);

  const loadFeed = async () => {
    setLoading(true);
    try {
      const syms = [selectedSymbol, 'BTCUSDT', 'XAUUSD', 'TSLA', 'NVDA', 'SPY'].filter((v, i, a) => a.indexOf(v) === i);
      const [newsRes, calRes, secRes] = await Promise.all([
        fetch(`/api/news?symbols=${encodeURIComponent(syms.join(','))}`),
        fetch('/api/economic-calendar?currency=USD'),
        fetch(`/api/analyst/facts/${encodeURIComponent(selectedSymbol)}`)
      ]);
      const [newsJson, calJson, secJson] = await Promise.all([newsRes.json(), calRes.json(), secRes.json()]);
      if (newsJson.data) setHeadlines(newsJson.data);
      if (calJson.data) setCalendar(calJson.data);
      if (calJson.source) setCalSource(calJson.source);
      if (calJson.embargo) setEmbargo(calJson.embargo);
      if (secJson.data) setSecFacts(secJson.data);
    } catch (err) {
      onNotice?.(`News load error: ${err.message}`, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFeed();
  }, [selectedSymbol]);

  const fmtMoney = (m) => {
    if (!m || !Number.isFinite(m.val)) return '--';
    if (Math.abs(m.val) >= 1e9) return `$${(m.val / 1e9).toFixed(2)}B (${m.form})`;
    if (Math.abs(m.val) >= 1e6) return `$${(m.val / 1e6).toFixed(1)}M (${m.form})`;
    return `${m.val} ${m.unit}`;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '18px 22px', gap: '16px', background: 'var(--bg-primary)', overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
        <div>
          <h2 style={{ fontSize: '17px', fontWeight: 700, textTransform: 'uppercase' }}>
            Live News, SEC EDGAR Fundamentals &amp; Economic Calendar
          </h2>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Real-time RSS headline stream, US 10-Q/10-K XBRL Fundamentals, and live weekly USD Calendar Embargoes.
          </span>
        </div>
        <button onClick={loadFeed} disabled={loading} className="btn btn-primary">
          {loading ? 'Refreshing...' : '↻ Refresh Live Intel'}
        </button>
      </div>

      {embargo?.active && (
        <div style={{ padding: '12px 16px', background: 'rgba(239, 68, 68, 0.15)', border: '1px solid #ef4444', borderRadius: '6px' }}>
          <strong style={{ color: '#ef4444' }}>EMBARGO VETO ACTIVE: </strong>{embargo.banner}
        </div>
      )}

      {/* SEC EDGAR Company XBRL Fundamentals Card */}
      {secFacts && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
            <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: '#34d399' }}>
              SEC EDGAR XBRL Fundamentals ({secFacts.ticker})
            </h3>
            <span className="badge" style={{ background: secFacts.available ? 'rgba(16,185,129,0.14)' : 'rgba(148,163,184,0.15)', color: secFacts.available ? '#34d399' : '#94a3b8' }}>
              {secFacts.available ? `CIK ${secFacts.cik} • ${secFacts.entityName}` : 'NON-SEC / UNAVAILABLE'}
            </span>
          </div>
          {secFacts.available && secFacts.metrics ? (
            <div className="responsive-5col" style={{ fontSize: '12px' }}>
              <div style={{ background: 'var(--bg-secondary)', padding: '8px', borderRadius: '4px' }}>
                <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>REVENUE</span>
                <strong>{fmtMoney(secFacts.metrics.revenue)}</strong>
              </div>
              <div style={{ background: 'var(--bg-secondary)', padding: '8px', borderRadius: '4px' }}>
                <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>NET INCOME</span>
                <strong>{fmtMoney(secFacts.metrics.netIncome)}</strong>
              </div>
              <div style={{ background: 'var(--bg-secondary)', padding: '8px', borderRadius: '4px' }}>
                <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>DILUTED EPS</span>
                <strong>{secFacts.metrics.epsDiluted ? `$${secFacts.metrics.epsDiluted.val} (${secFacts.metrics.epsDiluted.form})` : '--'}</strong>
              </div>
              <div style={{ background: 'var(--bg-secondary)', padding: '8px', borderRadius: '4px' }}>
                <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>CASH &amp; EQUIV</span>
                <strong>{fmtMoney(secFacts.metrics.cashAndEquiv)}</strong>
              </div>
              <div style={{ background: 'var(--bg-secondary)', padding: '8px', borderRadius: '4px' }}>
                <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>LONG-TERM DEBT</span>
                <strong>{fmtMoney(secFacts.metrics.longTermDebt)}</strong>
              </div>
            </div>
          ) : (
            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{secFacts.reason}</div>
          )}
        </div>
      )}

      <div className="responsive-2col" style={{ flex: 1, minHeight: 0 }}>
        <div className="card" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-cyan)' }}>
            Breaking Headlines ({headlines.length})
          </h3>
          {headlines.map((h) => (
            <div key={h.id} style={{ padding: '10px', background: 'rgba(0,0,0,0.28)', borderRadius: '5px', borderLeft: '3px solid var(--accent-cyan)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <span className="badge" style={{ background: 'rgba(6,182,212,0.15)', color: '#22d3ee', fontSize: '10px' }}>{h.ticker}</span>
                <span style={{ fontSize: '10px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                  {new Date(h.timestamp).toLocaleString()}
                </span>
              </div>
              <a href={h.link} target="_blank" rel="noreferrer" style={{ color: '#f1f5f9', fontWeight: 600, fontSize: '13px', textDecoration: 'none', display: 'block', marginBottom: '4px' }}>
                {h.title}
              </a>
              {h.tags && h.tags.length > 0 && (
                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                  {h.tags.map(t => (
                    <span key={t} className="badge" style={{ fontSize: '9px', background: 'rgba(245,158,11,0.14)', color: '#fbbf24' }}>{t}</span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="card" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-amber)' }}>
            Weekly Economic Calendar ({calSource || 'LIVE'})
          </h3>
          {calendar.map(evt => (
            <div key={evt.id} style={{ padding: '10px', background: 'rgba(0,0,0,0.28)', borderRadius: '5px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: '13px' }}>{evt.event}</div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  {evt.currency} • {new Date(evt.scheduledTime).toLocaleString()} • Fwd: {evt.forecast || '--'} | Prev: {evt.previous || '--'}
                </div>
              </div>
              <span className="badge" style={{
                background: evt.impact === 'RED' ? 'rgba(239,68,68,0.18)' : 'rgba(245,158,11,0.18)',
                color: evt.impact === 'RED' ? '#f87171' : '#fbbf24'
              }}>
                {evt.impact}
              </span>
            </div>
          ))}
          {calendar.length === 0 && !loading && (
            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>No upcoming USD events in active calendar feed window.</div>
          )}
        </div>
      </div>
    </div>
  );
}
