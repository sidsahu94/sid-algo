import React, { useState, useEffect } from 'react';
import { AssetEmblem, SidCgiGraphic } from '../Shell/Icons.jsx';

function isSafeHttpUrl(raw) {
  if (typeof raw !== 'string') return false;
  return /^https?:\/\/[^\s]+$/i.test(raw.trim());
}

export function NewsView({ selectedSymbol = 'BTCUSDT', candles = [], lastEmaAlert = null, onOpenObserver, onNotice }) {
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
  const [newsSearch, setNewsSearch] = useState('');
  const [activeSection, setActiveSection] = useState('ALL'); // ALL | HEADLINES | CALENDAR | SEC | CONGRESS

  const loadCongress = async (memberOverride = congressMember) => {
    setCongressLoading(true);
    try {
      const params = new URLSearchParams({ limit: '15' });
      if (memberOverride.trim()) params.set('member', memberOverride.trim());
      const res = await fetch(`/api/news/congress?${params.toString()}`);
      const json = await res.json();
      if (json.data) setCongressData(json.data);
    } catch {
      // Handled gracefully in panel state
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

  const filteredHeadlines = headlines.filter(h =>
    !newsSearch.trim() || h.title?.toLowerCase().includes(newsSearch.toLowerCase()) || h.ticker?.toLowerCase().includes(newsSearch.toLowerCase())
  );
  const filteredCalendar = calendar.filter(evt => impactFilter === 'ALL' || evt.impact === impactFilter);

  const fmtMoney = (m) => {
    if (!m || !Number.isFinite(m.val)) return '--';
    if (Math.abs(m.val) >= 1e9) return `$${(m.val / 1e9).toFixed(2)}B (${m.form})`;
    if (Math.abs(m.val) >= 1e6) return `$${(m.val / 1e6).toFixed(1)}M (${m.form})`;
    return `${m.val} ${m.unit}`;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '18px 22px', gap: '16px', background: 'var(--bg-primary)', overflowY: 'auto' }}>
      <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', flexWrap: 'wrap', gap: '10px', background: 'var(--bg-secondary)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <SidCgiGraphic variant="globe" width={116} height={58} />
          <div>
            <h2 style={{ fontSize: '17px', fontWeight: 600, margin: 0 }}>
              Live News, SEC EDGAR Filings &amp; Economic Calendar
            </h2>
            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
              RSS headline stream, US 10-Q/10-K XBRL fundamentals, House PTRs &amp; weekly calendar embargoes
            </span>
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
            style={{ padding: '6px 10px', fontSize: '12px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px' }}
          />
          <select aria-label="Filter calendar currency" value={currencyFilter} onChange={(e) => setCurrencyFilter(e.target.value)} style={{ padding: '6px 8px', fontSize: '12px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px' }}>
            <option value="ALL">All Currencies</option>
            <option value="USD">USD</option>
            <option value="EUR">EUR</option>
            <option value="GBP">GBP</option>
            <option value="JPY">JPY</option>
          </select>
          <select aria-label="Filter event impact" value={impactFilter} onChange={(e) => setImpactFilter(e.target.value)} style={{ padding: '6px 8px', fontSize: '12px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px' }}>
            <option value="ALL">All Impact</option>
            <option value="RED">High (RED)</option>
            <option value="ORANGE">Medium</option>
            <option value="YELLOW">Low</option>
          </select>
          <button type="button" onClick={loadFeed} disabled={loading} className="btn btn-primary">
            {loading ? 'Refreshing…' : 'Refresh Intel'}
          </button>
        </div>
      </div>

      {embargo?.active && (
        <div style={{ padding: '12px 16px', background: 'rgba(240, 100, 100, 0.14)', border: '1px solid var(--accent-red)', borderRadius: '4px' }}>
          <strong style={{ color: 'var(--accent-red)' }}>EMBARGO VETO ACTIVE: </strong>{embargo.banner}
        </div>
      )}

      {/* Segmented Section Filter for Mobile & Desktop */}
      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }} role="tablist" aria-label="News intelligence sections">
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
            style={{ minHeight: '32px', padding: '4px 10px', fontSize: '11px' }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* SEC EDGAR Company XBRL Fundamentals Card */}
      {secFacts && (activeSection === 'ALL' || activeSection === 'SEC') && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
            <h3 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--accent-green)' }}>
              SEC EDGAR XBRL Fundamentals ({secFacts.ticker})
            </h3>
            <span className="badge" style={{ background: secFacts.available ? 'rgba(32,201,151,0.14)' : 'var(--bg-secondary)', color: secFacts.available ? 'var(--accent-green)' : 'var(--text-muted)', border: '1px solid var(--border-color)' }}>
              {secFacts.available ? `CIK ${secFacts.cik} · ${secFacts.entityName}` : 'NON-SEC / UNAVAILABLE'}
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

      {(activeSection === 'ALL' || activeSection === 'HEADLINES' || activeSection === 'CALENDAR') && (
      <div className={activeSection === 'ALL' ? 'responsive-2col' : ''} style={{ display: activeSection === 'ALL' ? undefined : 'flex', flexDirection: 'column', flex: '1 1 340px', minHeight: '340px' }}>
        {(activeSection === 'ALL' || activeSection === 'HEADLINES') && (
        <div className="card" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px', borderTop: '2px solid var(--accent-cyan)', flex: 1 }}>
          <h3 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--accent-cyan)' }}>
            Breaking headlines ({filteredHeadlines.length})
          </h3>
          {loading && filteredHeadlines.length === 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div className="skeleton" style={{ height: '64px' }} />
              <div className="skeleton" style={{ height: '64px' }} />
            </div>
          )}
          {filteredHeadlines.map((h) => (
            <div key={h.id} style={{ padding: '10px 12px', background: 'var(--bg-secondary)', borderRadius: '3px', border: '1px solid var(--border-color)', display: 'flex', gap: '10px', alignItems: 'flex-start' }}>
              <AssetEmblem symbol={h.ticker || selectedSymbol} size={28} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px', gap: '6px' }}>
                  <span className="badge" style={{ background: 'rgba(31, 168, 139, 0.14)', color: 'var(--accent-cyan)', fontSize: '10px' }}>{h.ticker}</span>
                  <span style={{ fontSize: '10px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                    {new Date(h.timestamp).toLocaleString()}
                  </span>
                </div>
                {isSafeHttpUrl(h.link) ? (
                  <a href={h.link.trim()} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--text-main)', fontWeight: 600, fontSize: '13px', textDecoration: 'none', display: 'block', marginBottom: '4px' }}>
                    {h.title}
                  </a>
                ) : (
                  <span style={{ color: 'var(--text-main)', fontWeight: 600, fontSize: '13px', display: 'block', marginBottom: '4px' }}>
                    {h.title}
                  </span>
                )}
                {h.tags && h.tags.length > 0 && (
                  <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                    {h.tags.map(t => (
                      <span key={t} className="badge" style={{ fontSize: '10px', background: 'rgba(214,180,106,0.14)', color: 'var(--accent-gold)' }}>{t}</span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
        )}

        {(activeSection === 'ALL' || activeSection === 'CALENDAR') && (
        <div className="card" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '10px', borderTop: '2px solid var(--accent-gold)', flex: 1 }}>
          <h3 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--accent-gold)' }}>
            Economic calendar &amp; historical reactions ({calSource || 'UNAVAILABLE'})
          </h3>
          {loading && filteredCalendar.length === 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div className="skeleton" style={{ height: '64px' }} />
              <div className="skeleton" style={{ height: '64px' }} />
            </div>
          )}
          {filteredCalendar.map(evt => {
            const iw = evt.impactWindow;
            const obs = iw
              ? {
                  pct: iw.move30mPct ?? iw.move15mPct ?? iw.move60mPct,
                  label: `${selectedSymbol} Move: 15m ${iw.move15mPct != null ? `${iw.move15mPct >= 0 ? '+' : ''}${iw.move15mPct}%` : '--'} | 30m ${iw.move30mPct != null ? `${iw.move30mPct >= 0 ? '+' : ''}${iw.move30mPct}%` : '--'} | 60m ${iw.move60mPct != null ? `${iw.move60mPct >= 0 ? '+' : ''}${iw.move60mPct}%` : '--'}${iw.volatilityRatio != null ? ` · Vol Ratio ${iw.volatilityRatio}x` : ''}`
                }
              : computeObservedEventMove(evt.scheduledTime);
            const isFuture = evt.scheduledTime > Date.now();
            return (
              <div key={evt.id} style={{ padding: '10px 12px', background: 'var(--bg-secondary)', borderRadius: '4px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: '13px' }}>{evt.event}</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    {evt.currency} · {new Date(evt.scheduledTime).toLocaleString()} · Actual: <strong>{evt.actual || (isFuture ? 'Pending' : '--')}</strong> | Forecast: {evt.forecast || '--'} | Prev: {evt.previous || '--'}
                    {evt.surprise != null && (
                      <span style={{ marginLeft: '6px', color: evt.surprise >= 0 ? 'var(--accent-green)' : 'var(--accent-red)', fontWeight: 600 }}>
                        (Surprise: {evt.surprise >= 0 ? '+' : ''}{evt.surprise})
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '11px', color: obs.pct != null ? (obs.pct >= 0 ? 'var(--accent-green)' : 'var(--accent-red)') : 'var(--text-muted)', marginTop: '3px', fontFamily: 'var(--font-mono)' }}>
                    {obs.label}
                  </div>
                </div>
                <span className="badge" style={{
                  background: evt.impact === 'RED' ? 'rgba(240,100,100,0.16)' : 'rgba(214,180,106,0.16)',
                  color: evt.impact === 'RED' ? 'var(--accent-red)' : 'var(--accent-gold)'
                }}>
                  {evt.impact}
                </span>
              </div>
            );
          })}
          {filteredCalendar.length === 0 && !loading && (
            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>No economic events matching current filter ({calSource || 'UNAVAILABLE'}).</div>
          )}
        </div>
        )}
      </div>
      )}

      {/* Congressional STOCK Act PTR Disclosures (House Clerk Live Feed) */}
      {(activeSection === 'ALL' || activeSection === 'CONGRESS') && (
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '10px', borderTop: '2px solid var(--border-strong)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <div>
            <h3 style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-main)' }}>
              Congressional STOCK Act disclosures (House PTRs)
            </h3>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              Public House Clerk Periodic Transaction Reports (filed 30-45 days post-trade; no inside information)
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
              style={{ padding: '5px 8px', fontSize: '12px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '4px', width: '165px' }}
            />
            <button type="button" onClick={() => loadCongress('pelosi')} className="btn" style={{ minHeight: '28px', padding: '4px 8px', fontSize: '11px' }}>
              Pelosi
            </button>
            <button type="button" onClick={() => loadCongress(congressMember)} disabled={congressLoading} className="btn btn-primary" style={{ minHeight: '28px', padding: '4px 10px', fontSize: '11px' }}>
              {congressLoading ? 'Syncing…' : 'Query PTRs'}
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
      </div>
      )}
      {lastEmaAlert?.symbol && (
        <div style={{ padding: '8px 12px', background: 'var(--bg-secondary)', border: '1px solid var(--accent-cyan)', borderRadius: '4px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', fontSize: '12px', fontFamily: 'var(--font-mono)' }}>
          <span>
            <strong style={{ color: 'var(--accent-cyan)' }}>{lastEmaAlert.symbol} ({lastEmaAlert.timeframe})</strong> · {String(lastEmaAlert.eventType || '').replaceAll('_', ' ')}
          </span>
          {onOpenObserver && (
            <button type="button" onClick={onOpenObserver} className="btn" style={{ minHeight: '26px', padding: '2px 8px', fontSize: '11px' }}>
              Inspect Observer
            </button>
          )}
        </div>
      )}
    </div>
  );
}
