import React, { useState, useEffect, useMemo } from 'react';

export function StrategyMarketplaceView({ onNavigate, onSelectStrategy, onNotice }) {
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filterCat, setFilterCat] = useState('ALL');
  const [sortBy, setSortBy] = useState('PROFIT_FACTOR');
  const [detailStrat, setDetailStrat] = useState(null);
  const [expandedId, setExpandedId] = useState(null);

  const loadCatalog = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/strategies/marketplace', { credentials: 'include' });
      const json = await res.json();
      if (json.data) setCatalog(json.data);
    } catch (err) {
      onNotice?.(`Failed loading strategies: ${err.message}`, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCatalog();
  }, []);

  const handleToggleActive = async (strat) => {
    if (strat.reserved) return;
    try {
      const res = await fetch(`/api/strategies/${encodeURIComponent(strat.id)}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !strat.enabled })
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        return;
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Could not update strategy');
      onNotice?.(`${strat.name} ${!strat.enabled ? 'activated' : 'paused'}`, 'success');
      loadCatalog();
    } catch (err) {
      onNotice?.(err.message, 'error');
    }
  };

  const filtered = useMemo(() => {
    const list = catalog.filter((s) => {
      if (filterCat === 'ALL') return true;
      if (filterCat === 'EMA_OBSERVER') return Boolean(s.observationOnly || s.category === 'EMA_OBSERVER');
      if (filterCat === 'FREE') return (s.pricingTier || 'FREE') === 'FREE';
      if (filterCat === 'PREMIUM') return s.pricingTier === 'PREMIUM';
      if (filterCat === 'GOLD') return s.assets?.includes('XAUUSD') || s.assets?.includes('XAGUSD');
      if (filterCat === 'FOREX') return s.assets?.some((a) => ['EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD'].includes(a));
      if (filterCat === 'CRYPTO') return s.assets?.some((a) => a.endsWith('USDT') || a.endsWith('USD'));
      if (filterCat === 'SCALPING') return s.styleTag === 'Scalping' || s.timeframes?.includes('1m') || s.timeframes?.includes('5m');
      if (filterCat === 'INTRADAY') return s.styleTag === 'Intraday' || s.timeframes?.includes('15m');
      if (filterCat === 'SWING') return s.styleTag === 'Swing' || s.timeframes?.includes('1H') || s.timeframes?.includes('4H');
      return true;
    });

    return [...list].sort((a, b) => {
      if (a.reserved && !b.reserved) return 1;
      if (!a.reserved && b.reserved) return -1;
      if (sortBy === 'PROFIT_FACTOR') return (b.performance?.profitFactor || 0) - (a.performance?.profitFactor || 0);
      if (sortBy === 'LOW_DD') return (a.performance?.maxDrawdownPct ?? 999) - (b.performance?.maxDrawdownPct ?? 999);
      if (sortBy === 'WIN_RATE') return (b.performance?.winRate || 0) - (a.performance?.winRate || 0);
      if (sortBy === 'MOST_TESTED') return (b.performance?.totalTrades || 0) - (a.performance?.totalTrades || 0);
      return (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0);
    });
  }, [catalog, filterCat, sortBy]);

  return (
    <div className="sid-stage-scroll sid-constrained-view">
      {/* Marketplace Precision Header */}
      <section className="sid-band" style={{ background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ minWidth: 0 }}>
          <span className="sid-eyebrow" style={{ color: 'var(--accent-sky)' }}>STRATEGY MARKETPLACE · COMPARISON MATRIX</span>
          <h2 className="sid-editorial-title" style={{ fontSize: 'clamp(16px, 2vw, 20px)', margin: '2px 0' }}>Systematic &amp; Observation Engines</h2>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Evidence-backed performance metrics, drawdown bounds, and live 10/200 EMA regime diagnostics</span>
        </div>
        <button type="button" onClick={() => onNavigate('/backtesting')} className="btn btn-primary" style={{ fontSize: '11px', padding: '6px 12px' }}>
          + Create Custom in AI Backtesting
        </button>
      </section>

      {/* Marketplace Filter & Sort Band */}
      <section className="sid-band" style={{ padding: '10px 20px', background: 'var(--bg-secondary)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {[
            { id: 'ALL', label: 'All' },
            { id: 'EMA_OBSERVER', label: '10/200 EMA' },
            { id: 'FREE', label: 'Free' },
            { id: 'GOLD', label: 'Gold' },
            { id: 'FOREX', label: 'Forex' },
            { id: 'CRYPTO', label: 'Crypto' },
            { id: 'SCALPING', label: 'Scalping' },
            { id: 'INTRADAY', label: 'Intraday' },
            { id: 'SWING', label: 'Swing' }
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilterCat(f.id)}
              className={filterCat === f.id ? 'btn btn-primary' : 'btn'}
              style={{ padding: '4px 10px', fontSize: '11px' }}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', maxWidth: '100%' }}>
          <select
            aria-label="Sort strategies"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            style={{ padding: '5px 8px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '3px', fontSize: '11px' }}
          >
            <option value="PROFIT_FACTOR">Sort: Profit Factor</option>
            <option value="LOW_DD">Sort: Lowest Drawdown</option>
            <option value="WIN_RATE">Sort: Historical Win Rate</option>
            <option value="MOST_TESTED">Sort: Most Tested</option>
            <option value="RECENT">Sort: Recently Updated</option>
          </select>
        </div>
      </section>

      {/* Strategy Comparison Table */}
      <div style={{ padding: '14px 16px' }}>
      {loading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div className="skeleton" style={{ height: '42px' }} />
          <div className="skeleton" style={{ height: '42px' }} />
          <div className="skeleton" style={{ height: '42px' }} />
        </div>
      ) : (
        <div style={{ overflowX: 'auto', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-sm)', background: 'var(--bg-card)' }}>
          <table className="data-table" style={{ minWidth: '860px' }}>
            <thead>
              <tr>
                <th>Strategy &amp; Category</th>
                <th>Instruments / TF</th>
                <th style={{ textAlign: 'right' }}>Win Rate</th>
                <th style={{ textAlign: 'right' }}>Profit Factor</th>
                <th style={{ textAlign: 'right' }}>Max DD</th>
                <th style={{ textAlign: 'right' }}>Trades</th>
                <th>Testing Period</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Controls</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((st) => {
                const perf = st.performance || {};
                const hasVerifiedStats = perf.sampleStatus === 'VERIFIED';
                const isObs = Boolean(st.observationOnly || st.category === 'EMA_OBSERVER');
                const isExpanded = expandedId === st.id;
                return (
                  <React.Fragment key={st.id}>
                    <tr
                      onClick={() => setExpandedId(isExpanded ? null : st.id)}
                      style={{
                        cursor: 'pointer',
                        background: isExpanded ? 'rgba(56, 189, 248, 0.06)' : undefined
                      }}
                    >
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <span className="mono" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{isExpanded ? '▼' : '▶'}</span>
                          <strong style={{ fontSize: '13px' }}>{st.name}</strong>
                          <span className="badge" style={{
                            fontSize: '9px',
                            background: st.reserved ? 'rgba(214,179,106,0.14)' : (isObs ? 'rgba(56,189,248,0.14)' : 'var(--bg-secondary)'),
                            color: st.reserved ? 'var(--accent-gold)' : (isObs ? 'var(--accent-sky)' : 'var(--text-muted)')
                          }}>
                            {st.reserved ? 'RESERVED' : (isObs ? 'OBSERVER' : (st.styleTag || st.category))}
                          </span>
                        </div>
                        <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px', maxWidth: '320px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {st.description}
                        </div>
                      </td>
                      <td className="mono" style={{ fontSize: '11px' }}>
                        <div>{(st.assets || []).slice(0, 3).join(', ')}{(st.assets || []).length > 3 ? ` +${st.assets.length - 3}` : ''}</div>
                        <div style={{ color: 'var(--text-muted)', fontSize: '10px' }}>TF: {(st.timeframes || []).join(', ') || '--'}</div>
                      </td>
                      <td className="mono" style={{ textAlign: 'right', fontWeight: 600 }}>
                        {st.reserved ? '--' : isObs ? (perf.noiseReductionPct != null ? `${perf.noiseReductionPct}% filt` : '--') : (hasVerifiedStats ? `${perf.winRate}%` : 'Unverified')}
                      </td>
                      <td className="mono" style={{ textAlign: 'right', fontWeight: 600, color: hasVerifiedStats && Number(perf.profitFactor) >= 1.2 ? 'var(--accent-green)' : 'var(--text-main)' }}>
                        {st.reserved ? '--' : isObs ? `${perf.magneticEventsRetained ?? 0} mag` : (hasVerifiedStats ? perf.profitFactor : '--')}
                      </td>
                      <td className="mono" style={{ textAlign: 'right', color: perf.maxDrawdownPct != null ? 'var(--accent-red)' : 'var(--text-muted)' }}>
                        {st.reserved ? '--' : isObs ? (perf.sidewaysPct != null ? `${perf.sidewaysPct}% sw` : '--') : (perf.maxDrawdownPct != null ? `${perf.maxDrawdownPct}%` : '--')}
                      </td>
                      <td className="mono" style={{ textAlign: 'right' }}>
                        {perf.totalTrades ?? 0}
                      </td>
                      <td className="mono" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                        {st.reserved ? 'Awaiting rules' : `${perf.symbolTested || '--'} ${perf.timeframeTested || ''}`}
                        <div style={{ fontSize: '10px' }}>{perf.testingPeriod || 'Pending bars'}</div>
                      </td>
                      <td>
                        <span className="badge" style={{
                          fontSize: '9px',
                          background: st.reserved ? 'rgba(214,179,106,0.12)' : (st.enabled ? 'rgba(32,201,151,0.14)' : 'var(--bg-secondary)'),
                          color: st.reserved ? 'var(--accent-gold)' : (st.enabled ? 'var(--accent-green)' : 'var(--text-muted)')
                        }}>
                          {st.reserved ? 'UNAVAILABLE' : (st.enabled ? '▲ ACTIVE' : 'PAUSED')}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: 'inline-flex', gap: '4px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          <button type="button" onClick={() => setDetailStrat(st)} className="btn" style={{ fontSize: '10px', padding: '3px 8px' }}>
                            Rules
                          </button>
                          {!st.reserved && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleToggleActive(st)}
                                className={st.enabled ? 'btn' : 'btn btn-primary'}
                                style={{ fontSize: '10px', padding: '3px 8px' }}
                              >
                                {st.enabled ? 'Pause' : 'Enable'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (isObs) {
                                    onNavigate('/ema-observer');
                                  } else {
                                    onSelectStrategy?.(st);
                                    onNavigate('/paper');
                                  }
                                }}
                                className="btn"
                                style={{ fontSize: '10px', padding: '3px 8px' }}
                              >
                                {isObs ? 'Observer' : 'Risk'}
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr>
                        <td colSpan={9} style={{ background: 'var(--bg-secondary)', padding: '12px 16px' }}>
                          {st.reserved ? (
                            <div style={{ fontSize: '11px', color: 'var(--accent-gold)' }}>
                              Awaiting explicit entry/exit rules &amp; walk-forward verification. No metrics or win rates are fabricated.
                            </div>
                          ) : (
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', fontSize: '11px' }}>
                              <div>
                                <div style={{ color: 'var(--accent-sky)', fontWeight: 600, marginBottom: '4px' }}>ENTRY &amp; FILTER EVIDENCE</div>
                                <ul style={{ paddingLeft: '16px', margin: 0, color: 'var(--text-main)' }}>
                                  {(st.entryRules || []).slice(0, 3).map((r, idx) => <li key={idx}>{r}</li>)}
                                </ul>
                              </div>
                              <div>
                                <div style={{ color: 'var(--text-muted)', fontWeight: 600, marginBottom: '4px' }}>RISK &amp; EXIT CONTRACT</div>
                                <div style={{ color: 'var(--text-main)' }}>
                                  Stop Rule: <span className="mono">{st.stopRule || 'ATR/Structure'}</span> · Min R:R <span className="mono">{st.minRRR ?? '--'}</span>
                                </div>
                                <div style={{ color: 'var(--text-muted)', marginTop: '4px' }}>
                                  {st.limitations || 'Deterministic spread & slippage simulation; historical sample does not establish forward returns.'}
                                </div>
                              </div>
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      </div>

      {/* Strategy Details Modal */}
          {detailStrat && (
        <div className="modal-backdrop" onClick={() => setDetailStrat(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="strat-detail-title" className="modal-panel" onClick={(e) => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '10px' }}>
              <div>
                <h3 id="strat-detail-title" style={{ fontSize: '16px', fontWeight: 600 }}>{detailStrat.name}</h3>
                <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{detailStrat.styleTag || detailStrat.category} · Version {detailStrat.version}</span>
              </div>
              <button type="button" onClick={() => setDetailStrat(null)} className="btn" style={{ padding: '4px 10px' }}>Close</button>
            </div>
            <div style={{ fontSize: '12px', lineHeight: 1.6 }}>
              <strong>What it does:</strong> {detailStrat.description}
            </div>
            <div className="responsive-2col" style={{ fontSize: '12px' }}>
              <div style={{ padding: '10px', background: 'var(--bg-primary)', borderRadius: '6px' }}>
                <strong style={{ color: 'var(--accent-cyan)' }}>Entry Rules</strong>
                <ul style={{ paddingLeft: '16px', marginTop: '6px' }}>
                  {(detailStrat.entryRules || []).map((r, i) => <li key={i}>{r}</li>)}
                </ul>
              </div>
              <div style={{ padding: '10px', background: 'var(--bg-primary)', borderRadius: '6px' }}>
                <strong style={{ color: 'var(--accent-gold)' }}>Exit &amp; Risk Controls</strong>
                <ul style={{ paddingLeft: '16px', marginTop: '6px' }}>
                  {(detailStrat.exitRules || []).map((r, i) => <li key={i}>{r}</li>)}
                  <li>Stop Rule: {detailStrat.stopRule} · Min R:R {detailStrat.minRRR}</li>
                </ul>
              </div>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', padding: '8px 10px', background: 'var(--bg-primary)', borderRadius: '6px' }}>
              <strong>Limitations &amp; Disclosure:</strong> {detailStrat.limitations || 'Historical performance uses deterministic spread/slippage assumptions and does not represent future outcomes.'}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
