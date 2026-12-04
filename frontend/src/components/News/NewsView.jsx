import React, { useState, useEffect } from 'react';

export function NewsView({ selectedSymbol = 'BTCUSDT' }) {
  const [headlines, setHeadlines] = useState([]);
  const [calendar, setCalendar] = useState([]);
  const [embargo, setEmbargo] = useState(null);
  const [loading, setLoading] = useState(false);

  const loadFeed = async () => {
    setLoading(true);
    try {
      const syms = [selectedSymbol, 'BTCUSDT', 'XAUUSD', 'TSLA', 'NVDA', 'SPY'].filter((v, i, a) => a.indexOf(v) === i);
      const [newsRes, calRes] = await Promise.all([
        fetch(`/api/news?symbols=${encodeURIComponent(syms.join(','))}`),
        fetch('/api/economic-calendar?currency=USD')
      ]);
      const newsJson = await newsRes.json();
      const calJson = await calRes.json();
      if (newsJson.data) setHeadlines(newsJson.data);
      if (calJson.data) setCalendar(calJson.data);
      if (calJson.embargo) setEmbargo(calJson.embargo);
    } catch (err) {
      console.warn('News fetch failed:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFeed();
  }, [selectedSymbol]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '18px 22px', gap: '16px', background: 'var(--bg-primary)', overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px' }}>
        <div>
          <h2 style={{ fontSize: '17px', fontWeight: 700, textTransform: 'uppercase' }}>
            Live Market News & Economic Embargo Monitor
          </h2>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Real-time RSS headline stream with automated keyword tagging (earnings, deal, legal, macro) & pre-news veto timer.
          </span>
        </div>
        <button onClick={loadFeed} disabled={loading} className="btn btn-primary">
          {loading ? 'Refreshing...' : '↻ Refresh Live News'}
        </button>
      </div>

      {embargo?.active && (
        <div style={{ padding: '12px 16px', background: 'rgba(239, 68, 68, 0.15)', border: '1px solid #ef4444', borderRadius: '6px' }}>
          <strong style={{ color: '#ef4444' }}>EMBARGO VETO ACTIVE: </strong>{embargo.banner}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: '18px', flex: 1, minHeight: 0 }}>
        {/* Live Headlines */}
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
          {headlines.length === 0 && !loading && (
            <div style={{ color: 'var(--text-muted)', fontSize: '12px' }}>No headlines loaded for current symbols.</div>
          )}
        </div>

        {/* Upcoming Economic Calendar Events */}
        <div className="card" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-amber)' }}>
            Economic Calendar Schedule (USD)
          </h3>
          {calendar.map(evt => (
            <div key={evt.id} style={{ padding: '10px', background: 'rgba(0,0,0,0.28)', borderRadius: '5px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: '13px' }}>{evt.event}</div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  {evt.currency} • Forecast: {evt.forecast} • Prev: {evt.previous}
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
        </div>
      </div>
    </div>
  );
}
