import React, { useState, useRef, useEffect } from 'react';
import { getSymbolSpec } from '@trading-platform/shared';
import { Watchlist } from '../Watchlist/Watchlist.jsx';
import { Chart } from '../Chart/Chart.jsx';
import { Icon, AssetEmblem } from '../Shell/Icons.jsx';
import { useKronosForecast } from '../../hooks/useKronosForecast.js';
import { useFootprint } from '../../hooks/useFootprint.js';

const TIMEFRAMES = ['1m', '3m', '5m', '15m', '30m', '1H', '4H', '1D', '1W'];

const MARKET_CATEGORIES = [
  { id: 'ALL', label: 'All Markets', match: () => true },
  { id: 'CRYPTO', label: 'Crypto', match: (w) => w.assetClass === 'CRYPTO' },
  { id: 'FOREX', label: 'Forex', match: (w) => w.assetClass === 'FOREX' },
  { id: 'COMMODITIES', label: 'Commodities', match: (w) => w.assetClass === 'COMMODITY_METALS' || w.assetClass === 'COMMODITY_ENERGY' },
  { id: 'INDICES', label: 'Indices', match: (w) => w.assetClass === 'INDEX' },
  { id: 'EQUITIES', label: 'Equities & ETFs', match: (w) => w.assetClass === 'EQUITY' || w.assetClass === 'ETF' }
];

export function TradingWorkspace({
  selectedSymbol,
  setSelectedSymbol,
  selectedTimeframe,
  setSelectedTimeframe,
  watchlist,
  candles,
  analysis,
  dataMode,
  dataHealth,
  userPrefs,
  updateUserPrefs,
  toggleFavoriteSymbol,
  addSymbol,
  removeSymbol,
  overlays,
  toggleOverlay,
  paperPortfolio,
  executionState,
  wsStatus = 'connected',
  authenticated = true,
  onSetOperatingMode,
  onRefreshPortfolio,
  loadAnalysis,
  microstructure,
  mtfMatrix,
  liquidityWalls,
  tradeMarkers,
  onNavigate,
  onOpenTimeMachineWithPlan,
  onCopyAiBrief,
  copiedBrief,
  canGoBack,
  onGoBack,
  onOpenHelp,
  onNotice
}) {
  const [mobilePane, setMobilePane] = useState('CHART'); // MARKETS | CHART | SIGNAL | POSITIONS
  const [leftWidth, setLeftWidth] = useState(255);
  const [rightWidth, setRightWidth] = useState(355);
  const [drawerHeight, setDrawerHeight] = useState(190);
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState('POSITIONS');
  const [swappedSides, setSwappedSides] = useState(false);
  const [splitChartMode, setSplitChartMode] = useState(false);
  const [secondarySymbol, setSecondarySymbol] = useState('XAUUSD');
  const [secondaryCandles, setSecondaryCandles] = useState([]);
  const [indicatorMenuOpen, setIndicatorMenuOpen] = useState(false);
  const [indicatorFilter, setIndicatorFilter] = useState('');
  const [marketCat, setMarketCat] = useState('ALL');
  const [stratPerf, setStratPerf] = useState([]);
  const [qtSide, setQtSide] = useState('BUY');
  const [qtType, setQtType] = useState('MARKET');
  const [qtEntry, setQtEntry] = useState('');
  const [qtSl, setQtSl] = useState('');
  const [qtTp, setQtTp] = useState('');
  const [qtRisk, setQtRisk] = useState(null);
  const [qtBusy, setQtBusy] = useState(false);

  const containerRef = useRef(null);

  useEffect(() => {
    const px = analysis?.currentPrice ?? activeItem?.price;
    const atr = analysis?.indicators?.atr14 ?? (px ? px * 0.01 : 0);
    if (Number.isFinite(Number(px)) && Number(px) > 0) {
      const p = Number(px);
      const specPrec = getSymbolSpec(selectedSymbol)?.pricePrecision ?? 2;
      setQtEntry(p.toFixed(specPrec));
      setQtSl((qtSide === 'BUY' ? p - atr * 1.5 : p + atr * 1.5).toFixed(specPrec));
      setQtTp((qtSide === 'BUY' ? p + atr * 3.0 : p - atr * 3.0).toFixed(specPrec));
    }
    setQtRisk(null);
  }, [selectedSymbol, qtSide, analysis?.symbol]);

  const handleQuickRiskCheck = async () => {
    setQtBusy(true);
    try {
      const entry = Number(qtEntry);
      const sl = Number(qtSl);
      const tp = Number(qtTp);
      const sr = await fetch('/api/risk/size', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol: selectedSymbol, side: qtSide, entry, stopLoss: sl, takeProfit: tp })
      });
      const sj = await sr.json();
      if (!sr.ok || !sj.data?.valid) {
        setQtRisk({ valid: false, passed: false, reason: sj.data?.reason || sj.error?.message || 'Sizing rejected' });
        return;
      }
      const cr = await fetch('/api/risk/check', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: selectedSymbol,
          side: qtSide,
          orderType: qtType,
          limitPrice: qtType === 'MARKET' ? undefined : entry,
          qty: sj.data.qty,
          entryPrice: sj.data.entry,
          stopLoss: sj.data.stopLoss,
          takeProfit: sj.data.takeProfit
        })
      });
      if (cr.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        return;
      }
      const cj = await cr.json();
      setQtRisk({
        valid: true,
        qty: sj.data.qty,
        maxLossUsd: sj.data.maxLossUsd,
        rrr: sj.data.rrr,
        passed: Boolean(cj.data?.passed),
        verdict: cj.data?.verdict || 'BLOCK',
        fingerprint: cj.data?.fingerprint,
        reason: cj.data?.reasons?.[0] || cj.error?.message || ''
      });
    } catch (err) {
      setQtRisk({ valid: false, passed: false, reason: err.message });
    } finally {
      setQtBusy(false);
    }
  };

  const handleQuickOrderSubmit = async () => {
    if (!qtRisk?.passed || !qtRisk?.fingerprint) return;
    setQtBusy(true);
    try {
      const res = await fetch('/api/paper/orders', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: selectedSymbol,
          side: qtSide,
          orderType: qtType,
          qty: qtRisk.qty,
          entryPrice: Number(qtEntry),
          limitPrice: qtType === 'MARKET' ? undefined : Number(qtEntry),
          stopLoss: Number(qtSl),
          takeProfit: Number(qtTp),
          fingerprint: qtRisk.fingerprint,
          idempotencyKey: `ws_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          environment: 'PAPER',
          confirmed: true
        })
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error?.message || 'Paper order rejected');
      onNotice?.(`Paper ${qtSide} ${qtRisk.qty} ${selectedSymbol} submitted`, 'success');
      setQtRisk(null);
      onRefreshPortfolio?.();
    } catch (err) {
      onNotice?.(err.message, 'error');
    } finally {
      setQtBusy(false);
    }
  };

  useEffect(() => {
    if (!splitChartMode) return;
    fetch(`/api/candles/${encodeURIComponent(secondarySymbol)}?timeframe=${selectedTimeframe}&limit=200`)
      .then((r) => r.json())
      .then((j) => { if (j.data) setSecondaryCandles(j.data); })
      .catch(() => {});
  }, [splitChartMode, secondarySymbol, selectedTimeframe]);

  useEffect(() => {
    if (!authenticated || !drawerOpen || drawerTab !== 'PERFORMANCE') return;
    fetch('/api/strategies/performance', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j?.data) setStratPerf(j.data); })
      .catch(() => {});
  }, [authenticated, drawerOpen, drawerTab]);

  const startColResize = (side) => (e) => {
    e.preventDefault();
    const startX = e.clientX;
    const initW = side === 'LEFT' ? leftWidth : rightWidth;
    const onMove = (ev) => {
      const dx = ev.clientX - startX;
      if (side === 'LEFT') {
        const next = swappedSides ? initW - dx : initW + dx;
        setLeftWidth(Math.min(380, Math.max(190, next)));
      } else {
        const next = swappedSides ? initW + dx : initW - dx;
        setRightWidth(Math.min(480, Math.max(280, next)));
      }
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startDrawerResize = (e) => {
    e.preventDefault();
    const startY = e.clientY;
    const initH = drawerHeight;
    const onMove = (ev) => {
      const dy = startY - ev.clientY;
      setDrawerHeight(Math.min(360, Math.max(120, initH + dy)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const filteredWatchlist = watchlist.filter((w) => {
    const cat = MARKET_CATEGORIES.find((c) => c.id === marketCat);
    return cat ? cat.match(w) : true;
  });

  const activeItem = watchlist.find((w) => w.symbol === selectedSymbol);
  const sig = analysis?.signal;
  const plan = sig?.tradePlan;
  const ind = analysis?.indicators;
  const smc = analysis?.smc;
  const orb = analysis?.dayTrader?.orb;
  const prec = analysis?.precision || 2;
  const isSimpleLayout = userPrefs?.chartLayout === 'SIMPLE';
  const isBeginner = userPrefs?.experienceLevel === 'BEGINNER';
  const { forecast: kronosForecast, loading: kronosLoading, runForecast: runKronosForecast } = useKronosForecast({
    symbol: selectedSymbol,
    timeframe: selectedTimeframe,
    autoFetchStatus: false
  });
  const { footprint } = useFootprint({
    symbol: selectedSymbol,
    timeframe: selectedTimeframe,
    enabled: Boolean(overlays.footprint)
  });

  const effectiveOverlays = isSimpleLayout
    ? { ema: true, sr: true, plan: true, bollinger: false, rsi: false, smc: false, orb: false, kronos: Boolean(overlays.kronos), footprint: Boolean(overlays.footprint) }
    : overlays;

  const sigStateColor = sig?.state === 'CONFIRMED'
    ? (sig.direction === 'bear' ? 'var(--accent-red)' : 'var(--accent-green)')
    : sig?.state === 'POTENTIAL' ? 'var(--accent-cyan)'
    : 'var(--accent-gold)';

  const indicatorRows = ind ? [
    { key: 'RSI (14)', val: ind.rsi14 ?? '--', color: ind.rsi14 > 70 ? 'var(--accent-red)' : ind.rsi14 < 30 ? 'var(--accent-green)' : 'var(--text-main)' },
    { key: 'Support / Res', val: `${analysis?.structure?.nearestSupport?.level?.toFixed(prec) ?? '--'} / ${analysis?.structure?.nearestResistance?.level?.toFixed(prec) ?? '--'}` },
    { key: 'RVOL / ADX', val: `${ind.rvol ?? '--'}x / ${ind.adx14 ?? '--'}` },
    { key: 'EMA (20)', val: ind.ema20?.toFixed(prec) ?? '--' },
    { key: 'VWAP', val: ind.vwap?.toFixed(prec) ?? '--' },
    { key: 'Supertrend', val: ind.supertrendDir ? `${ind.supertrendDir.toUpperCase()} (${ind.supertrendLevel ?? '--'})` : '--', color: ind.supertrendDir === 'bull' ? 'var(--accent-green)' : 'var(--accent-red)' },
    { key: 'MFI / CCI', val: `${ind.mfi14 ?? '--'} / ${ind.cci20 ?? '--'}` },
    { key: 'HMA (16) / CMF', val: `${ind.hma16 ?? '--'} / ${ind.cmf20 ?? '--'}` },
    { key: 'SAR / Pivot PP', val: `${ind.parabolicSarDir?.toUpperCase() || '--'} / ${analysis?.structure?.pivots?.pp ?? '--'}` },
    { key: 'PDH / PDL', val: `${analysis?.structure?.sessionLevels?.pdh?.toFixed(prec) ?? '--'} / ${analysis?.structure?.sessionLevels?.pdl?.toFixed(prec) ?? '--'}` }
  ].filter((r) => !indicatorFilter.trim() || r.key.toLowerCase().includes(indicatorFilter.toLowerCase())) : [];

  const leftPanelEl = !leftCollapsed && (
    <aside
      className={`pane ${mobilePane !== 'MARKETS' ? 'pane-mobile-hidden' : ''}`}
      style={{ width: `${leftWidth}px`, flexShrink: 0, borderRight: swappedSides ? 'none' : '1px solid var(--border-color)', borderLeft: swappedSides ? '1px solid var(--border-color)' : 'none', display: 'flex', flexDirection: 'column' }}
    >
      <div style={{ padding: '8px 10px', borderBottom: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '6px', background: 'var(--bg-secondary)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--accent-gold)' }}>
            {activeItem?.assetClass || 'Market'} · {selectedSymbol}
          </span>
          <button type="button" onClick={() => setLeftCollapsed(true)} className="btn" aria-label="Collapse watchlist panel" style={{ minHeight: '24px', padding: '2px 6px', fontSize: '11px' }} title="Collapse Watchlist Panel">
            <Icon name="close" size={12} />
          </button>
        </div>
        <select
          aria-label="Workspace market category"
          value={marketCat}
          onChange={(e) => {
            setMarketCat(e.target.value);
            const firstMatch = watchlist.find((w) => MARKET_CATEGORIES.find((c) => c.id === e.target.value)?.match(w));
            if (firstMatch) setSelectedSymbol(firstMatch.symbol);
          }}
          style={{ width: '100%', padding: '4px 6px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '11px' }}
        >
          {MARKET_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        <Watchlist
          watchlist={filteredWatchlist}
          selectedSymbol={selectedSymbol}
          favoriteSymbols={userPrefs?.favoriteSymbols || []}
          onToggleFavorite={toggleFavoriteSymbol}
          onSelectSymbol={(sym) => {
            setSelectedSymbol(sym);
            setMobilePane('CHART');
          }}
          onAddSymbol={addSymbol}
          onRemoveSymbol={removeSymbol}
        />
      </div>
    </aside>
  );

  const rightPanelEl = !rightCollapsed && (
    <section
      className={`pane ${mobilePane !== 'SIGNAL' ? 'pane-mobile-hidden' : ''}`}
      style={{ width: `${rightWidth}px`, flexShrink: 0, padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px', borderLeft: swappedSides ? 'none' : '1px solid var(--border-color)', borderRight: swappedSides ? '1px solid var(--border-color)' : 'none' }}
    >
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
          <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--accent-gold)' }}>
            AI Intelligence ({selectedSymbol} · {selectedTimeframe})
          </span>
          <div style={{ display: 'flex', gap: '4px' }}>
            <button type="button" aria-label={userPrefs.favoriteSymbols?.includes(selectedSymbol) ? `Remove ${selectedSymbol} from favorites` : `Add ${selectedSymbol} to favorites`} onClick={() => toggleFavoriteSymbol(selectedSymbol)} className="btn" style={{ minHeight: '26px', padding: '2px 8px', fontSize: '11px', color: userPrefs.favoriteSymbols?.includes(selectedSymbol) ? 'var(--accent-gold)' : undefined }} title="Toggle favorite">
              {userPrefs.favoriteSymbols?.includes(selectedSymbol) ? 'Saved' : 'Save'}
            </button>
            <button type="button" aria-label="Copy AI Brief" onClick={onCopyAiBrief} className="btn" style={{ minHeight: '26px', padding: '2px 8px', fontSize: '11px' }}>
              {copiedBrief ? 'Copied' : 'Brief'}
            </button>
            <button type="button" aria-label="Recalculate analysis" onClick={() => loadAnalysis(selectedSymbol, selectedTimeframe, true)} className="btn" style={{ minHeight: '26px', padding: '2px 8px', fontSize: '11px' }}>
              Refresh
            </button>
            <button type="button" aria-label="Collapse AI Panel" onClick={() => setRightCollapsed(true)} className="btn" style={{ minHeight: '26px', padding: '2px 8px', fontSize: '11px' }} title="Collapse AI Panel">
              Hide
            </button>
          </div>
        </div>

        {/* Headline Decision Card + Timestamp/Source */}
        <div style={{ padding: '12px', background: 'var(--bg-secondary)', borderRadius: '4px', border: `1px solid ${sigStateColor}`, marginBottom: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <div style={{ fontSize: '17px', fontWeight: 600, color: sigStateColor }}>
              {sig ? `${sig.state}${sig.direction !== 'neutral' ? ` · ${sig.direction.toUpperCase()}` : ''}` : 'Analyzing…'}
            </div>
            <div className="mono" style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', fontWeight: 600 }}>
              {sig?.score ?? 0}/100
            </div>
          </div>
          <div style={{ height: '4px', background: 'var(--bg-primary)', borderRadius: '3px', marginTop: '7px', overflow: 'hidden' }}>
            <div style={{ width: `${sig?.score || 0}%`, height: '100%', background: sigStateColor, transition: 'width 0.3s ease' }} />
          </div>
          <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '6px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px' }}>
            <span>Regime: <strong style={{ color: 'var(--text-main)' }}>{analysis?.structure?.trend || '--'}</strong></span>
            <span>HTF: <strong style={{ color: 'var(--accent-cyan)' }}>{analysis?.htfBias?.bias?.toUpperCase() || 'N/A'}</strong></span>
            <span>Agreement: <strong>{sig?.confidence ?? 0}%</strong></span>
          </div>
          <div style={{ fontSize: '9px', color: 'var(--text-muted)', marginTop: '4px', fontFamily: 'var(--font-mono)' }}>
            Source: {analysis?.dataSource || activeItem?.feed || 'feed'} · {analysis?.timestamp ? new Date(analysis.timestamp).toLocaleTimeString() : '--'}
          </div>
        </div>

        {/* Supporting & Contradictions */}
        {(sig?.reasons?.length > 0 || sig?.risks?.length > 0 || sig?.contradictions?.length > 0) && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '8px', fontSize: '11px' }}>
            {sig?.reasons?.length > 0 && (
              <div style={{ padding: '7px 10px', background: 'rgba(32, 201, 151, 0.08)', border: '1px solid rgba(32, 201, 151, 0.28)', borderRadius: '5px' }}>
                <strong style={{ color: 'var(--accent-green)' }}>Supporting Evidence:</strong>
                {sig.reasons.slice(0, 2).map((r, i) => <div key={`sp-${i}`}>• [{r.group}] {r.text}</div>)}
              </div>
            )}
            {(sig?.risks?.length > 0 || sig?.contradictions?.length > 0) && (
              <div style={{ padding: '7px 10px', background: 'rgba(214, 180, 106, 0.08)', border: '1px solid rgba(214, 180, 106, 0.3)', borderRadius: '5px' }}>
                <strong style={{ color: 'var(--accent-gold)' }}>{sig?.state === 'NO_TRADE' ? 'Why No Trade:' : 'Risks & Contradictions:'}</strong>
                {(sig?.risks || []).slice(0, 2).map((r, i) => <div key={`rk-${i}`}>• {r}</div>)}
                {(sig?.contradictions || []).slice(0, 2).map((c, i) => <div key={`ct-${i}`}>• [{c.group}] {c.text}</div>)}
              </div>
            )}
          </div>
        )}

        {plan && (
          <div style={{ padding: '10px', background: 'var(--bg-secondary)', borderRadius: '5px', marginBottom: '8px', border: '1px solid var(--border-color)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '6px' }}>
              <strong>Setup Reasoning ({plan.side})</strong>
              <span style={{ color: 'var(--accent-cyan)' }}>RRR {plan.targetR}R ({userPrefs.riskProfile})</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', fontSize: '11px', fontFamily: 'var(--font-mono)', marginBottom: '8px' }}>
              <div><span style={{ fontSize: '9px', color: 'var(--text-muted)', display: 'block' }}>ENTRY</span>{plan.entry}</div>
              <div><span style={{ fontSize: '9px', color: 'var(--accent-red)', display: 'block' }}>STOP LOSS</span>{plan.stopLoss}</div>
              <div><span style={{ fontSize: '9px', color: 'var(--accent-green)', display: 'block' }}>TARGET</span>{plan.takeProfit}</div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
              <button onClick={() => onOpenTimeMachineWithPlan(selectedSymbol, plan)} className="btn" style={{ fontSize: '11px', padding: '5px' }}>Backtest / Replay</button>
              <button onClick={() => onNavigate('/paper')} className="btn btn-primary" style={{ fontSize: '11px', padding: '5px' }}>Size &amp; Review</button>
            </div>
          </div>
        )}

        <details style={{ marginTop: '6px' }}>
          <summary style={{ cursor: 'pointer', fontSize: '11px', fontWeight: 700, color: 'var(--accent-cyan)', padding: '5px 0' }}>
            Technical Indicators ({indicatorRows.length})
          </summary>
          <input
            aria-label="Search indicators"
            name="indicator-filter"
            autoComplete="off"
            value={indicatorFilter}
            onChange={(e) => setIndicatorFilter(e.target.value)}
            placeholder="Filter indicator…"
            style={{ width: '100%', padding: '6px 8px', fontSize: '11px', marginBottom: '6px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px' }}
          />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px', fontSize: '11px' }}>
            {indicatorRows.map((row) => (
              <div key={row.key} style={{ background: 'var(--bg-secondary)', padding: '5px 7px', borderRadius: '4px' }}>
                <span style={{ color: 'var(--text-muted)', fontSize: '9px', display: 'block' }}>{row.key}</span>
                <strong style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: row.color || 'var(--text-main)' }}>{row.val}</strong>
              </div>
            ))}
          </div>
        </details>

        {!isBeginner && (
          <details style={{ marginTop: '6px' }}>
            <summary style={{ cursor: 'pointer', fontSize: '11px', fontWeight: 700, color: 'var(--accent-gold)', padding: '5px 0' }}>
              SMC &amp; Liquidity Structure ({smc?.orderBlocks?.length || 0} OB · {smc?.fvgs?.length || 0} FVG)
            </summary>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div>ORB: <strong style={{ color: 'var(--text-main)' }}>{orb?.status || '--'}</strong></div>
              <div>Dealing Range: <strong style={{ color: 'var(--text-main)' }}>{smc?.dealingRange?.zone || '--'}</strong> (Eq: {smc?.dealingRange?.equilibrium ?? '--'})</div>
              <div>Liquidity Pools: EQH {smc?.liquidityPools?.eqh?.length || 0} / EQL {smc?.liquidityPools?.eql?.length || 0}</div>
            </div>
          </details>
        )}

        {(() => {
          const spec = getSymbolSpec(selectedSymbol);
          if (!spec) return null;
          return (
            <details style={{ marginTop: '6px' }}>
              <summary style={{ cursor: 'pointer', fontSize: '11px', fontWeight: 700, color: 'var(--text-muted)', padding: '5px 0' }}>
                Instrument Contract Specs ({spec.assetClass})
              </summary>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px', fontSize: '10px', fontFamily: 'var(--font-mono)' }}>
                <div style={{ background: 'var(--bg-secondary)', padding: '5px 7px', borderRadius: '4px' }}>
                  <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '9px' }}>TICK / PIP</span>
                  {spec.tickSize} / {spec.pipSize}
                </div>
                <div style={{ background: 'var(--bg-secondary)', padding: '5px 7px', borderRadius: '4px' }}>
                  <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '9px' }}>CONTRACT / STEP</span>
                  {spec.contractSize} / {spec.lotStep}
                </div>
                <div style={{ background: 'var(--bg-secondary)', padding: '5px 7px', borderRadius: '4px' }}>
                  <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '9px' }}>MARGIN / LEV</span>
                  {(spec.marginRate * 100).toFixed(1)}% ({spec.defaultLeverage}x)
                </div>
                <div style={{ background: 'var(--bg-secondary)', padding: '5px 7px', borderRadius: '4px' }}>
                  <span style={{ color: 'var(--text-muted)', display: 'block', fontSize: '9px' }}>CLOSE / VOL</span>
                  {spec.dailyCloseHourUTC}:00Z ({spec.volumeType})
                </div>
              </div>
            </details>
          );
        })()}
      </div>

      {!isBeginner && microstructure?.available && (
        <div className="card" style={{ padding: '10px 12px', fontSize: '11px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
            <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--accent-cyan)' }}>L2 Depth ({microstructure.source})</span>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: microstructure.imbalancePct >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>
              Imbal: {microstructure.imbalancePct}%
            </span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', fontFamily: 'var(--font-mono)' }}>
            <div><span style={{ fontSize: '9px', color: 'var(--text-muted)', display: 'block' }}>BID/ASK</span>{microstructure.bestBid} / {microstructure.bestAsk}</div>
            <div><span style={{ fontSize: '9px', color: 'var(--text-muted)', display: 'block' }}>SPREAD</span>{microstructure.spread}</div>
            <div><span style={{ fontSize: '9px', color: 'var(--text-muted)', display: 'block' }}>OI / VOL</span>{microstructure.openInterest != null ? Math.round(microstructure.openInterest).toLocaleString() : (microstructure.spotVolume24h != null ? Math.round(microstructure.spotVolume24h).toLocaleString() : '--')}</div>
          </div>
        </div>
      )}

      {Array.isArray(mtfMatrix?.matrix) && mtfMatrix.matrix.length > 0 && (
        <div className="card" style={{ padding: '10px 12px', fontSize: '11px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '5px' }}>
            <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--accent-cyan)', textTransform: 'uppercase' }}>MTF Alignment</span>
            <span style={{ fontSize: '10px', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
              {mtfMatrix.consensus || 'MIXED'}
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '4px', fontFamily: 'var(--font-mono)', fontSize: '10px' }}>
            {mtfMatrix.matrix.slice(0, 5).map((info) => {
              const isBull = info.direction === 'bull' || info.trend === 'UPTREND';
              const isBear = info.direction === 'bear' || info.trend === 'DOWNTREND';
              return (
                <div key={info.timeframe} style={{ padding: '4px', background: 'var(--bg-secondary)', borderRadius: '3px', textAlign: 'center' }} title={`${info.timeframe}: ${info.trend}`}>
                  <div style={{ color: 'var(--text-muted)', fontSize: '9px' }}>{info.timeframe}</div>
                  <div style={{ fontWeight: 700, color: isBull ? 'var(--accent-green)' : isBear ? 'var(--accent-red)' : 'var(--accent-gold)' }}>
                    {info.score ?? '--'}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {!isBeginner && liquidityWalls?.available && ((liquidityWalls.bidWalls?.length || 0) > 0 || (liquidityWalls.askWalls?.length || 0) > 0) && (
        <div className="card" style={{ padding: '10px 12px', fontSize: '11px' }}>
          <div style={{ fontSize: '10px', fontWeight: 700, color: 'var(--accent-gold)', textTransform: 'uppercase', marginBottom: '4px' }}>
            Liquidity Walls ({liquidityWalls.source})
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', fontFamily: 'var(--font-mono)', fontSize: '10px' }}>
            <div>
              <span style={{ color: 'var(--accent-green)', fontSize: '9px', display: 'block' }}>TOP BID WALL</span>
              {liquidityWalls.bidWalls?.[0] ? `${liquidityWalls.bidWalls[0].price} ($${Number(liquidityWalls.bidWalls[0].notionalUsd).toLocaleString()})` : '--'}
            </div>
            <div>
              <span style={{ color: 'var(--accent-red)', fontSize: '9px', display: 'block' }}>TOP ASK WALL</span>
              {liquidityWalls.askWalls?.[0] ? `${liquidityWalls.askWalls[0].price} ($${Number(liquidityWalls.askWalls[0].notionalUsd).toLocaleString()})` : '--'}
            </div>
          </div>
        </div>
      )}

      {/* Quick Risk-Checked Paper Order Ticket */}
      <div className="card" style={{ padding: '10px 12px', fontSize: '11px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--accent-cyan)' }}>Quick Trade Panel ({selectedSymbol})</span>
          <span className="mono" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{executionState?.operatingMode || 'ANALYSIS_ONLY'}</span>
        </div>
        {executionState?.operatingMode === 'ANALYSIS_ONLY' && onSetOperatingMode && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', padding: '6px 8px', background: 'rgba(232,180,90,0.12)', border: '1px solid rgba(232,180,90,0.35)', borderRadius: '4px', fontSize: '10px', color: 'var(--accent-gold)' }}>
            <span>Paper orders locked in ANALYSIS_ONLY</span>
            <button type="button" onClick={() => onSetOperatingMode('MANUAL')} className="btn" style={{ minHeight: '24px', padding: '2px 7px', fontSize: '10px' }}>Enable Manual</button>
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
          <button type="button" onClick={() => setQtSide('BUY')} className={qtSide === 'BUY' ? 'btn btn-primary' : 'btn'} style={{ minHeight: '30px', fontSize: '11px' }}>Buy</button>
          <button type="button" onClick={() => setQtSide('SELL')} className="btn" style={{ minHeight: '30px', fontSize: '11px', borderColor: qtSide === 'SELL' ? 'var(--accent-red)' : undefined, color: qtSide === 'SELL' ? 'var(--accent-red)' : undefined }}>Sell</button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
          <div>
            <label htmlFor="ws-qt-type" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Type</label>
            <select id="ws-qt-type" value={qtType} onChange={(e) => setQtType(e.target.value)} style={{ width: '100%', padding: '4px 6px', fontSize: '11px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
              <option value="MARKET">Market</option>
              <option value="LIMIT">Limit</option>
            </select>
          </div>
          <div>
            <label htmlFor="ws-qt-entry" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Entry</label>
            <input id="ws-qt-entry" type="number" step="any" value={qtEntry} onChange={(e) => setQtEntry(e.target.value)} style={{ width: '100%', padding: '4px 6px', fontSize: '11px', fontFamily: 'var(--font-mono)', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
          </div>
          <div>
            <label htmlFor="ws-qt-sl" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Stop Loss</label>
            <input id="ws-qt-sl" type="number" step="any" value={qtSl} onChange={(e) => setQtSl(e.target.value)} style={{ width: '100%', padding: '4px 6px', fontSize: '11px', fontFamily: 'var(--font-mono)', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
          </div>
          <div>
            <label htmlFor="ws-qt-tp" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Target</label>
            <input id="ws-qt-tp" type="number" step="any" value={qtTp} onChange={(e) => setQtTp(e.target.value)} style={{ width: '100%', padding: '4px 6px', fontSize: '11px', fontFamily: 'var(--font-mono)', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
          </div>
        </div>
        <button type="button" onClick={handleQuickRiskCheck} disabled={qtBusy} className="btn" style={{ minHeight: '32px', fontSize: '11px' }}>
          {qtBusy ? 'Checking…' : 'Check Risk & Size'}
        </button>
        {qtRisk && (
          <div style={{ padding: '7px 8px', background: 'var(--bg-secondary)', borderRadius: '4px', border: `1px solid ${qtRisk.passed ? 'var(--accent-green)' : 'var(--accent-red)'}`, fontSize: '11px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {qtRisk.valid ? (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <strong style={{ color: qtRisk.passed ? 'var(--accent-green)' : 'var(--accent-red)' }}>{qtRisk.verdict}</strong>
                  <span className="mono">{qtRisk.qty} units · {qtRisk.rrr}R</span>
                </div>
                {qtRisk.reason && <div style={{ color: 'var(--accent-red)', fontSize: '10px' }}>{qtRisk.reason}</div>}
                {qtRisk.passed && (
                  <button type="button" onClick={handleQuickOrderSubmit} disabled={qtBusy} className="btn btn-primary" style={{ minHeight: '30px', fontSize: '11px', marginTop: '2px' }}>
                    Submit Paper {qtSide}
                  </button>
                )}
              </>
            ) : (
              <span style={{ color: 'var(--accent-red)' }}>{qtRisk.reason}</span>
            )}
          </div>
        )}
      </div>
    </section>
  );

  const centerPanelEl = (
    <section
      className={`pane ${mobilePane !== 'CHART' ? 'pane-mobile-hidden' : ''}`}
      style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
    >
      {/* Chart & Workspace Adaptive Toolbar */}
      <div style={{ padding: '6px 10px', borderBottom: '1px solid var(--border-color)', background: 'var(--bg-secondary)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: '3px', alignItems: 'center', flexWrap: 'wrap' }}>
          {leftCollapsed && (
            <button type="button" onClick={() => setLeftCollapsed(false)} className="btn" style={{ padding: '3px 7px', fontSize: '10px' }}>+ Watchlist</button>
          )}
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf}
              onClick={() => setSelectedTimeframe(tf)}
              style={{
                padding: '3px 7px',
                borderRadius: '3px',
                border: '1px solid var(--border-color)',
                fontSize: '10px',
                fontWeight: 700,
                cursor: 'pointer',
                background: selectedTimeframe === tf ? 'var(--accent-cyan)' : 'var(--bg-card)',
                color: selectedTimeframe === tf ? 'var(--on-accent)' : 'var(--text-muted)'
              }}
            >
              {tf}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: '5px', alignItems: 'center', position: 'relative', flexWrap: 'wrap' }}>
          <select
            aria-label="Workspace tier"
            value={userPrefs.experienceLevel || 'INTERMEDIATE'}
            onChange={(e) => updateUserPrefs({ experienceLevel: e.target.value })}
            style={{ padding: '3px 6px', fontSize: '10px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}
          >
            <option value="BEGINNER">Beginner</option>
            <option value="INTERMEDIATE">Intermediate</option>
            <option value="ADVANCED">Advanced</option>
            <option value="PROFESSIONAL">Professional</option>
          </select>
          <select
            aria-label="Trading style"
            value={userPrefs.tradingStyle || 'INTRADAY'}
            onChange={(e) => updateUserPrefs({ tradingStyle: e.target.value })}
            style={{ padding: '3px 6px', fontSize: '10px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}
          >
            <option value="SCALPING">Scalping</option>
            <option value="INTRADAY">Intraday</option>
            <option value="SWING">Swing</option>
            <option value="POSITION">Position</option>
          </select>
          <button
            type="button"
            onClick={() => updateUserPrefs({ chartLayout: isSimpleLayout ? 'ADVANCED' : 'SIMPLE' })}
            className="btn"
            style={{ padding: '3px 7px', fontSize: '10px' }}
          >
            {isSimpleLayout ? 'Simple Chart' : 'Adv Chart'}
          </button>
          {!isSimpleLayout && (
            <span style={{ position: 'relative', display: 'inline-flex', gap: '5px', alignItems: 'center' }}>
              <button
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  e.currentTarget.dataset.alignLeft = (rect.right < 225 || rect.left < 180) ? '1' : '0';
                  setIndicatorMenuOpen(!indicatorMenuOpen);
                }}
                className="btn"
                style={{ padding: '3px 8px', fontSize: '10px' }}
              >
                Indicators ({Object.values(overlays).filter(Boolean).length}) ▾
              </button>
              <button onClick={() => setSplitChartMode(!splitChartMode)} className="btn" style={{ padding: '3px 7px', fontSize: '10px', borderColor: splitChartMode ? 'var(--accent-cyan)' : undefined }}>
                {splitChartMode ? '1x1' : '1x2 Split'}
              </button>
              {indicatorMenuOpen && (
                <div style={{ position: 'absolute', left: typeof window !== 'undefined' && window.innerWidth <= 768 ? 0 : 'auto', right: typeof window !== 'undefined' && window.innerWidth <= 768 ? 'auto' : 0, top: '30px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '4px', padding: '10px', zIndex: 2000, width: '205px', maxWidth: 'calc(100vw - 24px)', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {[
                    { key: 'ema', label: 'EMAs (10 / 20 / 50 / 200)' },
                    { key: 'sr', label: 'Support / Resistance' },
                    { key: 'bollinger', label: 'Bollinger Bands' },
                    { key: 'keltner', label: 'Keltner Channels' },
                    { key: 'rsi', label: 'RSI Pane' },
                    { key: 'smc', label: 'SMC / OrderBlocks' },
                    { key: 'orb', label: 'Opening Range (ORB)' },
                    { key: 'plan', label: 'Entry / SL / TP Plan' },
                    { key: 'footprint', label: 'Footprint (Bid x Ask)' },
                    { key: 'kronos', label: 'Kronos K-Line Forecast' }
                  ].map((ov) => (
                    <label key={ov.key} style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '11px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(overlays[ov.key])}
                        onChange={() => {
                          const nextOn = !overlays[ov.key];
                          toggleOverlay(ov.key);
                          if (ov.key === 'kronos' && nextOn && !kronosForecast && !kronosLoading) {
                            runKronosForecast({ predLen: 16 });
                          }
                        }}
                      />
                      {ov.label}
                    </label>
                  ))}
                </div>
              )}
            </span>
          )}
          <button type="button" onClick={() => setSwappedSides(!swappedSides)} className="btn" style={{ padding: '3px 7px', fontSize: '10px' }} title="Rearrange Left/Right Panels">
            ⇄ Swap Panels
          </button>
          <button type="button" onClick={() => setDrawerOpen(!drawerOpen)} className="btn" style={{ padding: '3px 7px', fontSize: '10px', borderColor: drawerOpen ? 'var(--accent-gold)' : undefined }}>
            {drawerOpen ? 'Hide Positions ▾' : `Positions (${paperPortfolio?.positions?.length ?? 0}) ▴`}
          </button>
          {rightCollapsed && (
            <button type="button" onClick={() => setRightCollapsed(false)} className="btn" style={{ padding: '3px 7px', fontSize: '10px' }}>+ AI Panel</button>
          )}
        </div>
      </div>

      {/* Main Chart Canvas */}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: splitChartMode ? 'column' : 'row' }}>
        <div style={{ flex: 1, minHeight: 0, width: '100%' }}>
          <Chart
            symbol={selectedSymbol}
            timeframe={selectedTimeframe}
            candles={candles}
            overlays={effectiveOverlays}
            analysis={analysis}
            dataMode={dataMode}
            dataHealth={dataHealth}
            chartPrefs={userPrefs}
            activePositions={paperPortfolio?.positions || []}
            pendingOrders={paperPortfolio?.pendingOrders || []}
            tradeMarkers={tradeMarkers?.closed || []}
            kronosForecast={kronosForecast}
            footprintData={footprint}
          />
        </div>
        {splitChartMode && !isSimpleLayout && (
          <div style={{ flex: 1, minHeight: 0, width: '100%', borderTop: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column' }}>
            <div style={{ padding: '4px 10px', background: 'var(--bg-secondary)', fontSize: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Compare Asset:</span>
              <select aria-label="Compare secondary symbol" value={secondarySymbol} onChange={(e) => setSecondarySymbol(e.target.value)} style={{ background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', fontSize: '11px' }}>
                {watchlist.map((w) => <option key={w.symbol} value={w.symbol}>{w.symbol}</option>)}
              </select>
            </div>
            <div style={{ flex: 1, minHeight: 0 }}>
              <Chart
                symbol={secondarySymbol}
                timeframe={selectedTimeframe}
                candles={secondaryCandles}
                overlays={{ ema: true, rsi: false }}
                dataMode={watchlist.find((w) => w.symbol === secondarySymbol)?.dataMode || 'LIVE'}
                chartPrefs={userPrefs}
              />
            </div>
          </div>
        )}
      </div>
    </section>
  );

  return (
    <div ref={containerRef} className="workspace-split-shell">
      {/* Compact Breadcrumb + Back Navigation Strip */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 12px', background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)', fontSize: '11px', flexShrink: 0 }}>
        <div className="breadcrumbs">
          {canGoBack && (
            <button type="button" onClick={onGoBack} style={{ color: 'var(--accent-cyan)', fontWeight: 700, marginRight: '4px' }}>
              ← Back
            </button>
          )}
          <button type="button" onClick={() => onNavigate('/dashboard')}>Home</button>
          <span>/</span>
          <span>Market Intelligence</span>
          <span>/</span>
          <strong style={{ color: 'var(--text-main)' }}>Trading Workspace ({selectedSymbol})</strong>
        </div>
        {onOpenHelp && (
          <button type="button" onClick={() => onOpenHelp('trading-workspace')} style={{ background: 'none', border: 'none', color: 'var(--accent-gold)', cursor: 'pointer', fontSize: '11px', fontWeight: 700 }}>
            ? Workspace Guide
          </button>
        )}
      </div>

      {/* Top 4-Card Live Market Sparkline Switcher */}
      {watchlist.length > 0 && (
        <div className="ws-ticker-strip" aria-label="Quick market switcher">
          {watchlist.slice(0, 4).map((w) => {
            const active = w.symbol === selectedSymbol;
            const up = (w.changePct ?? 0) >= 0;
            const wPrec = w.pricePrecision ?? 2;
            return (
              <button
                key={w.symbol}
                type="button"
                onClick={() => setSelectedSymbol(w.symbol)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '8px',
                  padding: '6px 10px',
                  borderRadius: '4px',
                  border: `1px solid ${active ? 'var(--accent-cyan)' : 'var(--border-color)'}`,
                  background: active ? 'rgba(33, 198, 165, 0.12)' : 'var(--bg-secondary)',
                  color: 'var(--text-main)',
                  cursor: 'pointer',
                  minWidth: '175px',
                  textAlign: 'left',
                  fontFamily: 'var(--font-mono)'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                  <AssetEmblem symbol={w.symbol} size={22} />
                  <div>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: active ? 'var(--accent-cyan)' : 'var(--text-main)' }}>{w.symbol}</div>
                    <div style={{ fontSize: '11px', fontWeight: 600 }}>{w.price != null ? Number(w.price).toFixed(wPrec) : '--'}</div>
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '2px' }}>
                  {w.changePct != null && (
                    <span style={{ fontSize: '10px', fontWeight: 600, color: up ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                      {up ? '+' : ''}{w.changePct}%
                    </span>
                  )}
                  <svg width="46" height="16" viewBox="0 0 46 16" aria-hidden="true">
                    <polyline
                      fill="none"
                      stroke={up ? 'var(--accent-green)' : 'var(--accent-red)'}
                      strokeWidth="1.5"
                      points={up ? '1,13 11,10 21,11 32,5 45,2' : '1,3 11,6 21,5 32,11 45,14'}
                    />
                  </svg>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Mobile Sub-Navigation */}
      <div className="mobile-pane-tabs" role="tablist" aria-label="Mobile pane switcher">
        {[
          { id: 'MARKETS', label: `Markets (${selectedSymbol})` },
          { id: 'CHART', label: `Chart (${selectedTimeframe})` },
          { id: 'SIGNAL', label: `AI (${sig?.score ?? 0})` },
          { id: 'POSITIONS', label: `Pos (${paperPortfolio?.positions?.length ?? 0})` }
        ].map((p) => (
          <button
            key={p.id}
            role="tab"
            aria-selected={mobilePane === p.id}
            onClick={() => {
              setMobilePane(p.id);
              if (p.id === 'POSITIONS') setDrawerOpen(true);
            }}
            className={`mobile-pane-btn ${mobilePane === p.id ? 'active' : ''}`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* 3-Panel Resizable Columns */}
      <div className="workspace-columns">
        {swappedSides ? rightPanelEl : leftPanelEl}
        {(swappedSides ? !rightCollapsed : !leftCollapsed) && (
          <div className="resizer-col" onMouseDown={startColResize(swappedSides ? 'RIGHT' : 'LEFT')} title="Drag to resize panel" />
        )}
        {centerPanelEl}
        {(swappedSides ? !leftCollapsed : !rightCollapsed) && (
          <div className="resizer-col" onMouseDown={startColResize(swappedSides ? 'LEFT' : 'RIGHT')} title="Drag to resize panel" />
        )}
        {swappedSides ? leftPanelEl : rightPanelEl}
      </div>

      {/* Bottom Execution Drawer (Desktop Resizable / Mobile Tab) */}
      {(drawerOpen || mobilePane === 'POSITIONS') && (
        <>
          <div className="resizer-row" onMouseDown={startDrawerResize} title="Drag to resize bottom drawer" />
          <div style={{ height: mobilePane === 'POSITIONS' ? '260px' : `${drawerHeight}px`, background: 'var(--bg-secondary)', borderTop: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 12px', borderBottom: '1px solid var(--border-color)', gap: '8px', overflowX: 'auto' }}>
              <div style={{ display: 'flex', gap: '4px' }}>
                {[
                  { id: 'POSITIONS', label: `Open Positions (${paperPortfolio?.positions?.length ?? 0})` },
                  { id: 'ORDERS', label: `Pending Orders (${paperPortfolio?.pendingOrders?.length ?? 0})` },
                  { id: 'HISTORY', label: `Trade History` },
                  { id: 'PERFORMANCE', label: `Strategy Perf` },
                  { id: 'LOGS', label: `Execution Logs (${paperPortfolio?.recentOrders?.length ?? 0})` }
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDrawerTab(t.id)}
                    style={{
                      padding: '4px 9px',
                      borderRadius: '4px',
                      border: 'none',
                      fontSize: '11px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      background: drawerTab === t.id ? 'var(--accent-cyan)' : 'transparent',
                      color: drawerTab === t.id ? 'var(--on-accent)' : 'var(--text-muted)'
                    }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button type="button" onClick={() => onNavigate('/paper')} className="btn" style={{ padding: '2px 8px', fontSize: '10px' }}>Full Paper Desk →</button>
                <button type="button" onClick={() => { setDrawerOpen(false); if (mobilePane === 'POSITIONS') setMobilePane('CHART'); }} className="btn" aria-label="Close positions drawer" style={{ padding: '2px 8px', fontSize: '10px' }}><Icon name="close" size={12} /></button>
              </div>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', padding: '8px 12px', fontSize: '11px', fontFamily: 'var(--font-mono)' }}>
              {drawerTab === 'POSITIONS' && (
                (paperPortfolio?.positions || []).length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                    {paperPortfolio.positions.map((p) => (
                      <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 8px', background: 'var(--bg-card)', borderRadius: '4px', gap: '8px' }}>
                        <span><strong>{p.symbol}</strong> {p.side} {p.qty} @ {p.entryPrice} -&gt; {p.markPrice}</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <span style={{ color: p.unrealizedPnl >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                            {p.unrealizedPnl >= 0 ? `+$${p.unrealizedPnl}` : `-$${Math.abs(p.unrealizedPnl)}`}
                          </span>
                          <button
                            type="button"
                            className="btn"
                            style={{ minHeight: '24px', padding: '2px 8px', fontSize: '10px', color: 'var(--accent-red)', borderColor: 'var(--accent-red)' }}
                            onClick={async () => {
                              const r = await fetch(`/api/paper/positions/${encodeURIComponent(p.id)}/close`, { method: 'POST', credentials: 'include' });
                              if (r.ok) { onRefreshPortfolio?.(); onNotice?.(`Closed ${p.symbol} position`, 'success'); }
                            }}
                          >
                            Close
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : <div style={{ color: 'var(--text-muted)' }}>No active positions. Use Trade Panel after verifying risk checks.</div>
              )}

              {drawerTab === 'ORDERS' && (
                (paperPortfolio?.pendingOrders || []).length > 0 ? (
                  paperPortfolio.pendingOrders.map((o) => (
                    <div key={o.id} style={{ padding: '5px 8px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                      <span>{o.symbol} {o.orderType} {o.side} {o.qty} @ {o.triggerPrice || o.limitPrice} ({o.timeInForce})</span>
                      <button
                        type="button"
                        className="btn"
                        style={{ minHeight: '22px', padding: '1px 8px', fontSize: '10px', color: 'var(--accent-red)' }}
                        onClick={async () => {
                          const r = await fetch(`/api/paper/orders/${encodeURIComponent(o.id)}`, { method: 'DELETE', credentials: 'include' });
                          if (r.ok) { onRefreshPortfolio?.(); onNotice?.(`Cancelled order ${o.id}`, 'info'); }
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  ))
                ) : <div style={{ color: 'var(--text-muted)' }}>No pending resting orders.</div>
              )}

              {drawerTab === 'HISTORY' && (
                (tradeMarkers?.closed || []).length > 0 ? (
                  tradeMarkers.closed.map((t) => (
                    <div key={t.id} style={{ padding: '5px 8px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between' }}>
                      <span>#{t.id} {t.side} {t.entryPrice} → {t.exitPrice}</span>
                      <span style={{ color: (t.pnl || 0) >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>${t.pnl}</span>
                    </div>
                  ))
                ) : <div style={{ color: 'var(--text-muted)' }}>No closed trades on {selectedSymbol} yet. Open Trade Journal for full ledger.</div>
              )}

              {drawerTab === 'PERFORMANCE' && (
                stratPerf.length > 0 ? (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '8px' }}>
                    {stratPerf.map((s) => {
                      const pnlVal = Number(s.netPnl ?? s.totalPnl ?? 0);
                      return (
                        <div key={s.id || s.strategyId || s.name} style={{ padding: '7px 9px', background: 'var(--bg-card)', borderRadius: '4px' }}>
                          <strong>{s.name || s.id}</strong>: {s.trades} trades · Win {s.winRate}% · ${pnlVal.toFixed(2)}
                        </div>
                      );
                    })}
                  </div>
                ) : <div style={{ color: 'var(--text-muted)' }}>No strategy attribution metrics recorded yet.</div>
              )}

              {drawerTab === 'LOGS' && (
                (paperPortfolio?.recentOrders || []).length > 0 ? (
                  paperPortfolio.recentOrders.slice(0, 15).map((o) => (
                    <div key={o.id} style={{ padding: '4px 8px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between' }}>
                      <span>{o.symbol} {o.side} {o.qty} @ {o.entryPrice} [{o.status}]</span>
                      <span style={{ color: 'var(--text-muted)' }}>{o.source}</span>
                    </div>
                  ))
                ) : <div style={{ color: 'var(--text-muted)' }}>No execution logs recorded in this session yet.</div>
              )}
            </div>
          </div>
        </>
      )}

      {/* Slim Workspace Status Footer */}
      <div className="hide-on-mobile" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 12px', background: 'var(--bg-canvas)', borderTop: '1px solid var(--border-color)', fontSize: '10px', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)', flexShrink: 0 }}>
        <span>Stream: <strong style={{ color: wsStatus === 'connected' ? 'var(--accent-green)' : 'var(--accent-gold)' }}>{wsStatus === 'connected' ? 'Connected' : 'Reconnecting'}</strong> · Health {dataHealth}/100</span>
        <span>Paper Equity: <strong style={{ color: 'var(--text-main)' }}>${(paperPortfolio?.equity ?? 25000).toLocaleString()}</strong> · {new Date().toLocaleTimeString()}</span>
      </div>
    </div>
  );
}
