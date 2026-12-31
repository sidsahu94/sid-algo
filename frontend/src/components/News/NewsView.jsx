import React, { useState, useEffect, useMemo } from 'react';
import { AssetEmblem, NewsTopicThumb, SidCgiGraphic } from '../Shell/Icons.jsx';

function isSafeHttpUrl(raw) {
  if (typeof raw !== 'string') return false;
  return /^https?:\/\/[^\s]+$/i.test(raw.trim());
}

const TOPIC_DESKS = [
  { id: 'ALL', label: 'All Desks' },
  { id: 'METALS', label: 'Gold & Silver' },
  { id: 'CRYPTO', label: 'Crypto' },
  { id: 'FOREX', label: 'Forex' },
  { id: 'MACRO_INDIA', label: 'Equities & Global/India' }
];

function inferHeadlineDesk(h) {
  const txt = `${h?.ticker || ''} ${h?.title || ''} ${(h?.tags || []).join(' ')}`.toUpperCase();
  if (/XAU|XAG|GOLD|SILVER|BULLION|COMEX/.test(txt)) return 'METALS';
  if (/BTC|ETH|SOL|XRP|BNB|CRYPTO|BITCOIN|ETHEREUM|DEFI/.test(txt)) return 'CRYPTO';
  if (/EUR|GBP|JPY|AUD|FOREX|DOLLAR|DXY|FED|ECB|BOJ|INR/.test(txt)) return 'FOREX';
  return 'MACRO_INDIA';
}

export function NewsView({ selectedSymbol = 'BTCUSDT', candles = [], lastEmaAlert = null, onOpenObserver, onOpenChart, onNotice }) {
  const [headlines, setHeadlines] = useState([]);
  const [calendar, setCalendar] = useState([]);
  const [calSource, setCalSource] = useState('');
  const [embargo, setEmbargo] = useState(null);
  const [secFacts, setSecFacts] = useState(null);
  const [congressData, setCongressData] = useState(null);
  const [congressMember, setCongressMember] = useState('');
  const [congressLoading, setCongressLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [impactFilter, setImpactFilter] = useState('ALL');
  const [currencyFilter, setCurrencyFilter] = useState('ALL');
  const [topicDesk, setTopicDesk] = useState('ALL');
  const [newsSearch, setNewsSearch] = useState('');
  const [activeSection, setActiveSection] = useState('ALL'); // ALL | HEADLINES | CALENDAR | SEC | CONGRESS
  const [selectedStory, setSelectedStory] = useState(null);

  const loadCongress = async (memberOverride = congressMember) => {
    setCongressLoading(true);
    try {
      const params = new URLSearchParams({ limit: '15' });
      if (memberOverride.trim()) params.set('member', memberOverride.trim());
      const res = await fetch(`/api/news/congress?${params.toString()}`);
      const json = await res.json();
      if (json.data) setCongressData(json.data);
    } catch {
      // Handled in UI state
    } finally {
      setCongressLoading(false);
    }
  };

  const loadFeed = async () => {
    setLoading(true);
    try {
      const syms = [selectedSymbol, 'BTCUSDT', 'XAUUSD', 'XAGUSD', 'EURUSD', 'TSLA', 'NVDA'].filter((v, i, a) => a.indexOf(v) === i);
      const calUrl = currencyFilter === 'ALL'
        ? `/api/economic-calendar/impact?symbol=${encodeURIComponent(selectedSymbol)}`
        : `/api/economic-calendar/impact?symbol=${encodeURIComponent(selectedSymbol)}&currency=${encodeURIComponent(currencyFilter)}`;
      const [newsRes, calRes, secRes] = await Promise.all([
        fetch(`/api/news?symbols=${encodeURIComponent(syms.join(','))}`),
        fetch(calUrl),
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
  }, [selectedSymbol, currencyFilter]);

  useEffect(() => {
    loadCongress('');
  }, []);

  const computeObservedEventMove = (scheduledTs) => {
    if (!candles || candles.length < 2 || scheduledTs > Date.now()) return { label: 'Pending release', pct: null };
    const pre = [...candles].reverse().find(b => b.timestamp <= scheduledTs);
    const post = candles.find(b => b.timestamp >= scheduledTs + 30 * 60000);
    if (!pre || !post || !pre.close) return { label: 'Outside loaded bars', pct: null };
    const pct = Number((((post.close - pre.close) / pre.close) * 100).toFixed(2));
    return { label: `${selectedSymbol} +30m observed move: ${pct >= 0 ? '+' : ''}${pct}% (non-causal)`, pct };
  };

  const filteredHeadlines = useMemo(() => {
    return headlines.filter((h) => {
      if (topicDesk !== 'ALL' && inferHeadlineDesk(h) !== topicDesk) return false;
      if (newsSearch.trim()) {
        const q = newsSearch.toLowerCase();
        if (!h.title?.toLowerCase().includes(q) && !h.ticker?.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [headlines, topicDesk, newsSearch]);

  const filteredCalendar = calendar.filter(evt => impactFilter === 'ALL' || evt.impact === impactFilter);
  const leadStory = filteredHeadlines[0] || null;
  const secondaryStories = filteredHeadlines.slice(1);

  const fmtMoney = (m) => {
    if (!m || !Number.isFinite(m.val)) return '--';
    if (Math.abs(m.val) >= 1e9) return `$${(m.val / 1e9).toFixed(2)}B (${m.form})`;
    if (Math.abs(m.val) >= 1e6) return `$${(m.val / 1e6).toFixed(1)}M (${m.form})`;
    return `${m.val} ${m.unit}`;
  };

  return (
    <div className="sid-stage-scroll sid-constrained-view">
      {/* Financial Research Broadsheet Masthead */}
      <section className="sid-band sid-band-petrol" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
          <SidCgiGraphic variant="globe" width={148} height={74} />
          <div>
            <div className="sid-eyebrow">SID ALGO INTELLIGENCE DESK</div>
            <h2 className="sid-editorial-title" style={{ marginTop: '2px' }}>
              Global Financial Research, Filings &amp; Macro Releases
            </h2>
            <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '3px' }}>
              Live headlines, +15m/+30m/+60m event reaction windows, US 10-Q/10-K XBRL fundamentals &amp; House PTRs
            </p>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            aria-label="Filter news headlines"
            name="news-search"
            autoComplete="off"
            value={newsSearch}
            onChange={(e) => setNewsSearch(e.target.value)}
            placeholder="Search news or ticker…"
            style={{ padding: '6px 10px', fontSize: '12px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '3px' }}
          />
          <select aria-label="Filter calendar currency" value={currencyFilter} onChange={(e) => setCurrencyFilter(e.target.value)} style={{ padding: '6px 8px', fontSize: '12px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '3px' }}>
            <option value="ALL">All Currencies</option>
            <option value="USD">USD</option>
            <option value="EUR">EUR</option>
            <option value="GBP">GBP</option>
            <option value="JPY">JPY</option>
          </select>
          <select aria-label="Filter event impact" value={impactFilter} onChange={(e) => setImpactFilter(e.target.value)} style={{ padding: '6px 8px', fontSize: '12px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '3px' }}>
            <option value="ALL">All Impact</option>
            <option value="RED">High (RED)</option>
            <option value="ORANGE">Medium</option>
            <option value="YELLOW">Low</option>
          </select>
          <button type="button" onClick={loadFeed} disabled={loading} className="btn btn-primary">
            {loading ? 'Refreshing…' : 'Refresh Intel'}
          </button>
        </div>
      </section>

      {embargo?.active && (
        <div role="alert" style={{ padding: '10px 20px', background: 'rgba(255, 93, 104, 0.12)', borderBottom: '1px solid var(--accent-red)', fontSize: '12px' }}>
          <strong style={{ color: 'var(--accent-red)' }}>EMBARGO VETO ACTIVE: </strong>{embargo.banner}
        </div>
      )}

      {/* Navigation Tabs + Topic Desks */}
      <section className="sid-band" style={{ padding: '10px 20px', background: 'var(--bg-secondary)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div className="sid-tab-strip" role="tablist" aria-label="News intelligence sections">
          {[
            { id: 'ALL', label: 'All Feeds' },
            { id: 'HEADLINES', label: `Headlines (${filteredHeadlines.length})` },
            { id: 'CALENDAR', label: `Calendar (${filteredCalendar.length})` },
            { id: 'SEC', label: 'SEC EDGAR' },
            { id: 'CONGRESS', label: 'Congress PTRs' }
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeSection === tab.id}
              onClick={() => setActiveSection(tab.id)}
              className={activeSection === tab.id ? 'btn btn-primary' : 'btn'}
              style={{ minHeight: '30px', padding: '4px 10px', fontSize: '11px', flexShrink: 0 }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="sid-tab-strip" aria-label="Topic desks">
          {TOPIC_DESKS.map((desk) => (
            <button
              key={desk.id}
              type="button"
              onClick={() => setTopicDesk(desk.id)}
              style={{
                minHeight: '28px',
                padding: '3px 9px',
                fontSize: '11px',
                borderRadius: '2px',
                border: `1px solid ${topicDesk === desk.id ? 'var(--accent-gold)' : 'var(--border-color)'}`,
                background: topicDesk === desk.id ? 'rgba(214, 179, 106, 0.14)' : 'transparent',
                color: topicDesk === desk.id ? 'var(--accent-gold)' : 'var(--text-muted)',
                cursor: 'pointer',
                flexShrink: 0
              }}
            >
              {desk.label}
            </button>
          ))}
        </div>
      </section>

      {lastEmaAlert && (
        <div style={{ padding: '10px 20px', background: 'var(--bg-emerald)', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', fontSize: '12px' }}>
          <span>
            <strong style={{ color: 'var(--accent-cyan)' }}>Latest 10/200 EMA Event:</strong> {lastEmaAlert.symbol} ({lastEmaAlert.timeframe}) · {String(lastEmaAlert.alertType || '').replaceAll('_', ' ')} at {lastEmaAlert.price}
          </span>
          {onOpenObserver && (
            <button type="button" onClick={onOpenObserver} className="btn" style={{ minHeight: '28px', padding: '3px 10px', fontSize: '11px' }}>
              Open EMA Observer
            </button>
          )}
        </div>
      )}

      {/* SEC EDGAR Corporate Filings Banner (Only for US SEC Equities, Transparent Unavailable State for Crypto/FX) */}
      {(activeSection === 'ALL' || activeSection === 'SEC') && secFacts && (
        <section className="sid-band" style={{ padding: '12px 20px', background: 'var(--bg-card)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: secFacts.available ? '10px' : '4px' }}>
            <strong style={{ fontSize: '13px', color: 'var(--accent-sky)' }}>SEC EDGAR XBRL Fundamentals ({secFacts.symbol || selectedSymbol})</strong>
            <span className="badge" style={{ fontSize: '10px', background: secFacts.available ? 'rgba(0, 201, 135, 0.14)' : 'var(--bg-secondary)', color: secFacts.available ? 'var(--accent-green)' : 'var(--text-muted)' }}>
              {secFacts.available ? `CIK ${secFacts.cik}` : 'NON-SEC / UNAVAILABLE'}
            </span>
          </div>
          {secFacts.available ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div className="responsive-3col" style={{ gap: '8px', fontSize: '11px', fontFamily: 'var(--font-mono)' }}>
                <div style={{ padding: '8px 10px', background: 'var(--bg-secondary)', borderRadius: '3px', border: '1px solid var(--border-color)' }}>
                  <span style={{ color: 'var(--text-muted)', fontSize: '10px', display: 'block' }}>LATEST REVENUE</span>
                  <strong>{fmtMoney(secFacts.revenue)}</strong>
                </div>
                <div style={{ padding: '8px 10px', background: 'var(--bg-secondary)', borderRadius: '3px', border: '1px solid var(--border-color)' }}>
                  <span style={{ color: 'var(--text-muted)', fontSize: '10px', display: 'block' }}>NET INCOME</span>
                  <strong>{fmtMoney(secFacts.netIncome)}</strong>
                </div>
                <div style={{ padding: '8px 10px', background: 'var(--bg-secondary)', borderRadius: '3px', border: '1px solid var(--border-color)' }}>
                  <span style={{ color: 'var(--text-muted)', fontSize: '10px', display: 'block' }}>DILUTED EPS</span>
                  <strong>{secFacts.epsDiluted ? `$${secFacts.epsDiluted.val} (${secFacts.epsDiluted.form})` : '--'}</strong>
                </div>
              </div>
              {secFacts.recentFilings?.length > 0 && (
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', fontSize: '11px' }}>
                  {secFacts.recentFilings.slice(0, 4).map((rf, i) => (
                    <a key={i} href={rf.url} target="_blank" rel="noopener noreferrer" className="btn" style={{ minHeight: '26px', padding: '3px 8px', fontSize: '11px' }}>
                      {rf.form} ({rf.filingDate})
                    </a>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{secFacts.reason}</div>
          )}
        </section>
      )}

      {/* Editorial Broadsheet Split: Headlines + Story Reader Left, Economic Calendar Timeline Right */}
      {(activeSection === 'ALL' || activeSection === 'HEADLINES' || activeSection === 'CALENDAR') && (
        <div className={activeSection === 'ALL' ? 'sid-split-deck' : ''} style={{ flex: 1 }}>
          {(activeSection === 'ALL' || activeSection === 'HEADLINES') && (
            <div className="sid-split-left" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--accent-cyan)' }}>
                  Breaking Market Wire ({filteredHeadlines.length})
                </h3>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Click any headline for full brief</span>
              </div>

              {loading && filteredHeadlines.length === 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div className="skeleton" style={{ height: '110px' }} />
                  <div className="skeleton" style={{ height: '64px' }} />
                </div>
              )}

              {/* Lead Story Masthead Card */}
              {leadStory && (
                <button
                  type="button"
                  onClick={() => setSelectedStory(leadStory)}
                  className="card-interactive"
                  style={{
                    textAlign: 'left',
                    padding: '16px',
                    background: 'var(--bg-petrol)',
                    border: '1px solid var(--border-strong)',
                    borderRadius: '3px',
                    color: 'var(--text-main)',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                    touchAction: 'manipulation'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: '8px' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '11px', fontWeight: 600, color: 'var(--accent-gold)' }}>
                      <NewsTopicThumb ticker={leadStory.ticker || selectedSymbol} title={leadStory.title} size={32} />
                      LEAD DISPATCH · {leadStory.ticker || selectedSymbol}
                    </span>
                    <span className="mono" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                      {new Date(leadStory.timestamp).toLocaleString()}
                    </span>
                  </div>
                  <div style={{ fontSize: '17px', fontWeight: 600, lineHeight: 1.35, color: 'var(--text-main)' }}>
                    {leadStory.title}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', fontSize: '11px', color: 'var(--accent-cyan)' }}>
                    <span>Open Story Brief</span>
                    <span>Tags: {(leadStory.tags || ['MARKET']).join(', ')}</span>
                  </div>
                </button>
              )}

              {/* Secondary Wire List */}
              <div style={{ border: '1px solid var(--border-color)', borderRadius: '3px', background: 'var(--bg-secondary)', overflow: 'hidden' }}>
                {secondaryStories.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => setSelectedStory(h)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '11px 12px',
                      background: 'transparent',
                      border: 'none',
                      borderBottom: '1px solid var(--border-color)',
                      color: 'var(--text-main)',
                      cursor: 'pointer',
                      display: 'flex',
                      gap: '10px',
                      alignItems: 'flex-start',
                      touchAction: 'manipulation'
                    }}
                  >
                    <NewsTopicThumb ticker={h.ticker || selectedSymbol} title={h.title} size={46} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '3px', gap: '6px' }}>
                        <span className="mono" style={{ fontSize: '11px', color: 'var(--accent-cyan)', fontWeight: 600 }}>{h.ticker}</span>
                        <span className="mono" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                          {new Date(h.timestamp).toLocaleString()}
                        </span>
                      </div>
                      <div style={{ fontWeight: 500, fontSize: '13px', lineHeight: 1.4 }}>{h.title}</div>
                      {h.tags && h.tags.length > 0 && (
                        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', marginTop: '5px' }}>
                          {h.tags.map((t) => (
                            <span key={t} className="badge" style={{ fontSize: '10px', background: 'rgba(214, 179, 106, 0.14)', color: 'var(--accent-gold)' }}>{t}</span>
                          ))}
                        </div>
                      )}
                    </div>
                  </button>
                ))}
                {!loading && filteredHeadlines.length === 0 && (
                  <div style={{ padding: '14px', fontSize: '12px', color: 'var(--text-muted)' }}>No headlines match current desk/filter criteria.</div>
                )}
              </div>
            </div>
          )}

          {(activeSection === 'ALL' || activeSection === 'CALENDAR') && (
            <div className="sid-split-right" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <h3 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--accent-gold)' }}>
                  Economic Calendar &amp; Market Reactions ({calSource || 'UNAVAILABLE'})
                </h3>
                {!loading && (calSource === 'UNAVAILABLE' || filteredCalendar.length === 0) && (
                  <button type="button" onClick={loadFeed} className="btn" style={{ minHeight: '26px', padding: '3px 9px', fontSize: '11px' }}>
                    Retry Calendar
                  </button>
                )}
              </div>
              {loading && filteredCalendar.length === 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div className="skeleton" style={{ height: '64px' }} />
                  <div className="skeleton" style={{ height: '64px' }} />
                </div>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {filteredCalendar.map((evt) => {
                  const iw = evt.impactWindow;
                  const obs = iw
                    ? {
                        pct: iw.move30mPct ?? iw.move15mPct ?? iw.move60mPct,
                        label: `${selectedSymbol} Move: 15m ${iw.move15mPct != null ? `${iw.move15mPct >= 0 ? '+' : ''}${iw.move15mPct}%` : '--'} | 30m ${iw.move30mPct != null ? `${iw.move30mPct >= 0 ? '+' : ''}${iw.move30mPct}%` : '--'} | 60m ${iw.move60mPct != null ? `${iw.move60mPct >= 0 ? '+' : ''}${iw.move60mPct}%` : '--'}`
                      }
                    : computeObservedEventMove(evt.scheduledTime);
                  const isFuture = evt.scheduledTime > Date.now();
                  const horizonBars = iw
                    ? [
                        { label: '+15m', val: iw.move15mPct },
                        { label: '+30m', val: iw.move30mPct },
                        { label: '+60m', val: iw.move60mPct }
                      ]
                    : [];
                  const maxHorizonMag = Math.max(
                    0.15,
                    ...horizonBars.map((b) => (Number.isFinite(Number(b.val)) ? Math.abs(Number(b.val)) : 0))
                  );
                  return (
                    <div key={evt.id} style={{ padding: '10px 12px', background: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '3px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: '13px' }}>{evt.event}</div>
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                            {evt.currency} · {new Date(evt.scheduledTime).toLocaleString()} · Actual: <strong>{evt.actual || (isFuture ? 'Pending' : '--')}</strong> | Forecast: {evt.forecast || '--'} | Prev: {evt.previous || '--'}
                            {evt.surprise != null && (
                              <span style={{ marginLeft: '6px', color: evt.surprise >= 0 ? 'var(--accent-green)' : 'var(--accent-red)', fontWeight: 600 }}>
                                (Surprise: {evt.surprise >= 0 ? '+' : ''}{evt.surprise})
                              </span>
                            )}
                          </div>
                          <div className="mono" style={{ fontSize: '11px', color: obs.pct != null ? (obs.pct >= 0 ? 'var(--accent-green)' : 'var(--accent-red)') : 'var(--text-muted)', marginTop: '4px' }}>
                            {obs.label}
                          </div>
                        </div>
                        <span className="badge" style={{
                          background: evt.impact === 'RED' ? 'rgba(255, 93, 104, 0.16)' : 'rgba(214, 179, 106, 0.16)',
                          color: evt.impact === 'RED' ? 'var(--accent-red)' : 'var(--accent-gold)'
                        }}>
                          {evt.impact}
                        </span>
                      </div>
                      {horizonBars.some((b) => Number.isFinite(Number(b.val))) && (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px', paddingTop: '6px', borderTop: '1px solid var(--border-color)' }}>
                          {horizonBars.map((b) => {
                            const num = Number(b.val);
                            const valid = Number.isFinite(num);
                            const widthPct = valid ? Math.min(100, Math.max(8, (Math.abs(num) / maxHorizonMag) * 100)) : 0;
                            const barColor = !valid ? 'var(--text-muted)' : (num >= 0 ? 'var(--accent-green)' : 'var(--accent-red)');
                            return (
                              <div key={b.label} style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                                <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', fontVariantNumeric: 'tabular-nums' }}>
                                  <span style={{ color: 'var(--text-muted)' }}>{b.label}</span>
                                  <span style={{ color: barColor, fontWeight: 700 }}>
                                    {valid ? `${num >= 0 ? '+' : ''}${num}%` : '--'}
                                  </span>
                                </div>
                                <div style={{ height: '4px', width: '100%', background: 'var(--bg-secondary)', borderRadius: '2px', overflow: 'hidden' }}>
                                  {valid && (
                                    <div style={{ height: '100%', width: `${widthPct}%`, background: barColor }} />
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
                {filteredCalendar.length === 0 && !loading && (
                  <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>No economic events matching current filter ({calSource || 'UNAVAILABLE'}).</div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Congressional STOCK Act PTR Disclosures (House Clerk Live Feed) */}
      {(activeSection === 'ALL' || activeSection === 'CONGRESS') && (
        <section className="sid-band" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <h3 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-main)' }}>
                Congressional STOCK Act disclosures (House PTRs)
              </h3>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                Public House Clerk Periodic Transaction Reports (filed 30-45 days post-trade)
              </span>
            </div>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                aria-label="Filter House member name"
                name="congress-member"
                value={congressMember}
                onChange={(e) => setCongressMember(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') loadCongress(congressMember); }}
                placeholder="Member (e.g. Pelosi)…"
                style={{ padding: '5px 8px', fontSize: '12px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '3px', width: '165px' }}
              />
              <button type="button" onClick={() => loadCongress('pelosi')} className="btn" style={{ minHeight: '28px', padding: '4px 8px', fontSize: '11px' }}>Pelosi</button>
              <button type="button" onClick={() => loadCongress(congressMember)} disabled={congressLoading} className="btn btn-primary" style={{ minHeight: '28px', padding: '4px 10px', fontSize: '11px' }}>
                {congressLoading ? 'Loading…' : 'Query PTRs'}
              </button>
            </div>
          </div>

          {congressLoading && !congressData && (
            <div className="skeleton" style={{ height: '72px' }} />
          )}

          {congressData && !congressData.available && (
            <div style={{ fontSize: '12px', color: 'var(--text-muted)', padding: '8px 10px', background: 'var(--bg-secondary)', borderRadius: '3px' }}>
              House Clerk index unavailable ({congressData.reason}). Manual Senate PTR search:{' '}
              <a href={congressData.senateManualUrl} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-cyan)' }}>
                efdsearch.senate.gov
              </a>
            </div>
          )}

          {congressData?.available && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '8px' }}>
              {(congressData.filings || []).slice(0, 9).map((f) => (
                <div key={f.docId} style={{ padding: '8px 10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '3px', fontSize: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <div>
                    <div style={{ fontWeight: 600 }}>{f.name} {f.district ? `(${f.district})` : ''}</div>
                    <div className="mono" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                      Filed {f.filingDate || f.filingDateRaw || '--'} · Doc {f.docId}
                    </div>
                  </div>
                  {isSafeHttpUrl(f.pdfUrl) && (
                    <a href={f.pdfUrl} target="_blank" rel="noopener noreferrer" className="btn" style={{ minHeight: '26px', padding: '2px 8px', fontSize: '11px' }}>
                      PTR PDF
                    </a>
                  )}
                </div>
              ))}
              {congressData.filings?.length === 0 && (
                <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>No matching House PTR filings found for {congressData.year}.</div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Story Detail Modal Reader */}
      {selectedStory && (
        <div className="modal-backdrop" onClick={() => setSelectedStory(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="news-story-title" className="modal-panel" style={{ maxWidth: '580px', display: 'flex', flexDirection: 'column', gap: '14px' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', borderBottom: '1px solid var(--border-color)', paddingBottom: '10px' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '12px', fontWeight: 600, color: 'var(--accent-gold)' }}>
                <AssetEmblem symbol={selectedStory.ticker || selectedSymbol} size={22} />
                {selectedStory.ticker || selectedSymbol} · {selectedStory.source || 'Market Intelligence'}
              </span>
              <button type="button" onClick={() => setSelectedStory(null)} className="btn" style={{ minHeight: '28px', padding: '4px 10px' }}>Close</button>
            </div>
            <h3 id="news-story-title" style={{ fontSize: '18px', fontWeight: 600, lineHeight: 1.35 }}>
              {selectedStory.title}
            </h3>
            <div className="mono" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              Published: {new Date(selectedStory.timestamp).toLocaleString()} · Tags: {(selectedStory.tags || ['GENERAL']).join(', ')}
            </div>
            <div style={{ padding: '12px', background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '3px', fontSize: '13px', lineHeight: 1.6, color: 'var(--accent-silver)' }}>
              {selectedStory.summary || 'Headline dispatch retrieved from live market news stream. Inspect linked price action or open the full publisher source below.'}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              {onOpenChart && selectedStory.ticker && (
                <button
                  type="button"
                  onClick={() => {
                    const sym = selectedStory.ticker;
                    setSelectedStory(null);
                    onOpenChart(sym);
                  }}
                  className="btn btn-primary"
                >
                  Open {selectedStory.ticker} Live Chart
                </button>
              )}
              {isSafeHttpUrl(selectedStory.link) && (
                <a href={selectedStory.link.trim()} target="_blank" rel="noopener noreferrer" className="btn btn-gold">
                  Read Full External Source →
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
