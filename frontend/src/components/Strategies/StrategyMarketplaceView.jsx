import React, { useState, useEffect, useMemo } from 'react';
import { SidCgiGraphic } from '../Shell/Icons.jsx';

export function StrategyMarketplaceView({ onNavigate, onSelectStrategy, onNotice }) {
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filterCat, setFilterCat] = useState('ALL');
  const [sortBy, setSortBy] = useState('PROFIT_FACTOR');
  const [detailStrat, setDetailStrat] = useState(null);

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
      {/* Marketplace Editorial Header */}
      <section className="sid-band sid-band-petrol" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', minWidth: 0 }}>
          <SidCgiGraphic variant="strategy" width={116} height={56} />
          <div style={{ minWidth: 0 }}>
            <span className="sid-eyebrow">STRATEGY MARKETPLACE</span>
            <h2 className="sid-editorial-title" style={{ fontSize: 'clamp(16px, 2vw, 21px)', margin: '2px 0' }}>Verified Systematic &amp; Observation Engines</h2>
            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Compare backtest metrics, risk drawdown, and live EMA regime diagnostics</span>
          </div>
        </div>
        <button type="button" onClick={() => onNavigate('/backtesting')} className="btn btn-gold" style={{ fontSize: '11px', padding: '5px 10px' }}>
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

      {/* Strategy Marketplace Grid */}
      <div style={{ padding: '16px 20px' }}>
      {loading ? (
        <div className="responsive-2col">
          <div className="skeleton" style={{ height: '180px' }} />
          <div className="skeleton" style={{ height: '180px' }} />
        </div>
      ) : (
        <div className="responsive-2col">
          {filtered.map((st) => {
            const perf = st.performance || {};
            const hasVerifiedStats = perf.sampleStatus === 'VERIFIED';
            return (
              <div
                key={st.id}
                className="card"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '12px',
                  borderColor: st.reserved ? 'var(--accent-gold)' : (st.enabled ? 'var(--accent-cyan)' : 'var(--border-color)')
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                    <div>
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '15px' }}>{st.name}</strong>
                        <span className="badge" style={{ fontSize: '10px', background: st.reserved ? 'rgba(201,164,92,0.16)' : (st.observationOnly ? 'rgba(56,189,248,0.14)' : 'rgba(33,198,165,0.12)'), color: st.reserved ? 'var(--accent-gold)' : (st.observationOnly ? 'var(--accent-sky)' : 'var(--accent-cyan)') }}>
                          {st.reserved ? 'RESERVED SLOT' : (st.observationOnly ? 'OBSERVATION ENGINE' : (st.pricingTier || 'FREE'))}
                        </span>
                      </div>
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px' }}>
                        {st.styleTag || st.category} · {(st.assets || []).slice(0, 4).join(', ')} · TF: {(st.timeframes || []).join(', ')}
                      </div>
                    </div>
                    <span className="badge" style={{ fontSize: '9px', background: st.enabled ? 'rgba(32,201,151,0.16)' : 'var(--bg-secondary)', color: st.enabled ? 'var(--accent-green)' : 'var(--text-muted)' }}>
                      {st.reserved ? 'UNAVAILABLE' : (st.enabled ? 'ACTIVE' : 'PAUSED')}
                    </span>
                  </div>

                  <p style={{ fontSize: '12px', color: 'var(--accent-silver)', lineHeight: 1.5 }}>{st.description}</p>

                  {st.reserved ? (
                    <div style={{ padding: '10px', background: 'rgba(201,164,92,0.08)', border: '1px dashed rgba(201,164,92,0.4)', borderRadius: '4px', fontSize: '11px', color: 'var(--accent-gold)' }}>
                      Awaiting explicit entry/exit rules &amp; verification. No metrics or win rates are fabricated.
                    </div>
                  ) : st.observationOnly || st.category === 'EMA_OBSERVER' ? (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: '8px', fontSize: '11px', padding: '10px 0', borderTop: '1px solid var(--border-color)', borderBottom: '1px solid var(--border-color)' }}>
                      <div>
                        <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>RETAINED ALERTS</span>
                        <strong className="mono" style={{ color: 'var(--accent-cyan)' }}>{perf.totalTrades ?? 0}</strong>
                      </div>
                      <div>
                        <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>NOISE FILTERED</span>
                        <strong className="mono" style={{ color: 'var(--accent-green)' }}>{perf.noiseReductionPct != null ? `${perf.noiseReductionPct}%` : '--'}</strong>
                      </div>
                      <div>
                        <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>200 MAGNETIC</span>
                        <strong className="mono" style={{ color: 'var(--accent-gold)' }}>{perf.magneticEventsRetained ?? 0}</strong>
                      </div>
                      <div>
                        <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>SIDEWAYS %</span>
                        <strong className="mono">{perf.sidewaysPct != null ? `${perf.sidewaysPct}%` : '--'}</strong>
                      </div>
                      <div style={{ gridColumn: '1 / -1', fontSize: '10px', color: 'var(--text-muted)', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
                        <span>Validated ({perf.symbolTested} {perf.timeframeTested}): {perf.testingPeriod || 'Pending bars'}</span>
                        {st.liveObserver?.regime && (
                          <span className="mono" style={{ color: 'var(--accent-gold)' }}>
                            Live regime: {st.liveObserver.regime}
                          </span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: '8px', fontSize: '11px', padding: '10px 0', borderTop: '1px solid var(--border-color)', borderBottom: '1px solid var(--border-color)' }}>
                      <div>
                        <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>WIN RATE</span>
                        <strong className="mono">{hasVerifiedStats ? `${perf.winRate}%` : '--'}</strong>
                        <div className="progress-track" style={{ marginTop: '4px', height: '3px' }}>
                          <div className="progress-fill" style={{ width: `${hasVerifiedStats ? Math.min(100, Math.max(0, Number(perf.winRate) || 0)) : 0}%`, background: 'var(--accent-green)' }} />
                        </div>
                      </div>
                      <div>
                        <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>PROFIT FACTOR</span>
                        <strong className="mono">{hasVerifiedStats ? perf.profitFactor : '--'}</strong>
                        <div className="progress-track" style={{ marginTop: '4px', height: '3px' }}>
                          <div className="progress-fill" style={{ width: `${hasVerifiedStats ? Math.min(100, Math.max(0, (Number(perf.profitFactor) || 0) * 25)) : 0}%`, background: 'var(--accent-cyan)' }} />
                        </div>
                      </div>
                      <div>
                        <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>MAX DD</span>
                        <strong className="mono" style={{ color: 'var(--accent-red)' }}>{perf.maxDrawdownPct != null ? `${perf.maxDrawdownPct}%` : '--'}</strong>
                        <div className="progress-track" style={{ marginTop: '4px', height: '3px' }}>
                          <div className="progress-fill" style={{ width: `${perf.maxDrawdownPct != null ? Math.min(100, Math.max(0, Number(perf.maxDrawdownPct) * 4)) : 0}%`, background: 'var(--accent-red)' }} />
                        </div>
                      </div>
                      <div>
                        <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>SAMPLE</span>
                        <strong className="mono">{perf.totalTrades ?? 0} trades</strong>
                      </div>
                      <div style={{ gridColumn: '1 / -1', fontSize: '10px', color: 'var(--text-muted)', borderTop: '1px solid var(--border-color)', paddingTop: '6px' }}>
                        Testing Period ({perf.symbolTested} {perf.timeframeTested}): {perf.testingPeriod || 'Pending bars'}
                      </div>
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', borderTop: '1px solid var(--border-color)', paddingTop: '10px' }}>
                  <button type="button" onClick={() => setDetailStrat(st)} className="btn" style={{ fontSize: '11px', padding: '5px 10px' }}>
                    Strategy Details →
                  </button>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {!st.reserved && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleToggleActive(st)}
                          className={st.enabled ? 'btn' : 'btn btn-primary'}
                          style={{ fontSize: '11px', padding: '5px 12px' }}
                        >
                          {st.enabled ? 'Pause Strategy' : 'Select Strategy'}
                        </button>
                        {st.observationOnly || st.category === 'EMA_OBSERVER' ? (
                          <button
                            type="button"
                            onClick={() => onNavigate('/ema-observer')}
                            className="btn btn-primary"
                            style={{ fontSize: '11px', padding: '5px 10px' }}
                          >
                            Open 10/200 Observer →
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectStrategy?.(st);
                              onNavigate('/paper');
                            }}
                            className="btn"
                            style={{ fontSize: '11px', padding: '5px 10px' }}
                          >
                            Configure Risk
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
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
