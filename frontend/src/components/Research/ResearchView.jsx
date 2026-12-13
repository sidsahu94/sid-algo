import React, { useState, useRef, useEffect } from 'react';
import {
  ConceptEdgeLab,
  MonteCarloSimulator,
  detectFractalSwings,
  detectBOS,
  detectOrderBlocks,
  detectFVG,
  detectLiquiditySweeps
} from '@trading-platform/engine';
import { getSymbolSpec } from '@trading-platform/shared';

export function ResearchView({ candles = [], symbol = 'BTCUSDT', analysis = null, prefillPlan = null, onNotice }) {
  const plan = prefillPlan || analysis?.signal?.tradePlan;
  const specPrec = getSymbolSpec(symbol)?.pricePrecision ?? 2;
  const baseEntry = plan?.entry || analysis?.currentPrice || 100;
  const baseAtr = analysis?.indicators?.atr14 || baseEntry * 0.015;
  const [tmSymbol, setTmSymbol] = useState(symbol);
  const [tmSide, setTmSide] = useState(plan?.side || 'BUY');
  const [tmEntry, setTmEntry] = useState(baseEntry);
  const [tmStop, setTmStop] = useState(plan?.stopLoss || Number((baseEntry - baseAtr).toFixed(specPrec)));
  const [tmTarget, setTmTarget] = useState(plan?.takeProfit || Number((baseEntry + baseAtr * 2).toFixed(specPrec)));
  const [tmReplays, setTmReplays] = useState(10000);
  const [tmResult, setTmResult] = useState(null);
  const [tmLoading, setTmLoading] = useState(false);
  const [tmError, setTmError] = useState(null);

  const [driftData, setDriftData] = useState(null);
  const [btResult, setBtResult] = useState(null);
  const [wfResult, setWfResult] = useState(null);
  const [btLoading, setBtLoading] = useState(false);

  const [simFast, setSimFast] = useState(12);
  const [simSlow, setSimSlow] = useState(26);
  const [simStopMult, setSimStopMult] = useState(1.5);
  const [simTpMult, setSimTpMult] = useState(3.0);
  const [simResult, setSimResult] = useState(null);
  const [compareResults, setCompareResults] = useState(null);
  const [sensitivityGrid, setSensitivityGrid] = useState(null);
  const [quantLoading, setQuantLoading] = useState(false);

  // AI Natural-Language Strategy Studio (Side-by-Side)
  const [studioTab, setStudioTab] = useState('AI_STUDIO'); // AI_STUDIO | COMPARE | TIME_MACHINE
  const [nlDesc, setNlDesc] = useState('Buy when 20 EMA crosses above 50 EMA and RSI is above 55. Exit when the opposite crossover occurs.');
  const [parseOut, setParseOut] = useState(null);
  const [parsedRules, setParsedRules] = useState(null);
  const [aiSymbol, setAiSymbol] = useState(symbol);
  const [aiTimeframe, setAiTimeframe] = useState('5m');
  const [aiCapital, setAiCapital] = useState(25000);
  const [aiLots, setAiLots] = useState(0.1);
  const [aiCommission, setAiCommission] = useState(5.0);
  const [aiSlippage, setAiSlippage] = useState(0.5);
  const [aiResult, setAiResult] = useState(null);
  const [aiBusy, setAiBusy] = useState(false);

  useEffect(() => {
    setAiSymbol(symbol);
  }, [symbol]);

  const handleParseStrategy = async () => {
    setAiBusy(true);
    try {
      const res = await fetch('/api/backtest/parse-strategy', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: nlDesc, symbol: aiSymbol, timeframe: aiTimeframe })
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        return;
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Rule extraction failed');
      setParseOut(json.data);
      setParsedRules(json.data?.parsed || null);
      if (json.data?.parsed?.symbol) setAiSymbol(json.data.parsed.symbol);
      if (json.data?.parsed?.timeframe) setAiTimeframe(json.data.parsed.timeframe);
    } catch (err) {
      onNotice?.(err.message, 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const handleRunAiBacktest = async () => {
    if (!parsedRules) {
      onNotice?.('Extract and confirm strategy rules before running backtest.', 'error');
      return;
    }
    setAiBusy(true);
    try {
      const res = await fetch('/api/backtest/run-rules', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: aiSymbol,
          timeframe: aiTimeframe,
          rules: parsedRules,
          initialCapital: Number(aiCapital) || 25000,
          lots: Number(aiLots) || 0.1,
          commissionPerLot: Number(aiCommission) || 5.0,
          slippagePips: Number(aiSlippage) || 0.5
        })
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        return;
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Backtest failed');
      setAiResult(json.data);
      onNotice?.(`Backtest complete on ${aiSymbol} (${json.data.trades?.length || 0} trades)`, 'success');
    } catch (err) {
      onNotice?.(err.message, 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const handleSaveParsedStrategy = async () => {
    if (!parsedRules) return;
    try {
      const res = await fetch('/api/strategies', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Custom ${parsedRules.indicators?.join(' + ') || 'Rule'}`,
          category: 'CUSTOM',
          assets: [aiSymbol],
          timeframes: [aiTimeframe],
          entryRules: parsedRules.entryRules,
          exitRules: parsedRules.exitRules,
          indicators: parsedRules.indicators,
          minConfluence: 65,
          minRRR: 1.5,
          description: nlDesc.slice(0, 260)
        })
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        return;
      }
      if (!res.ok) throw new Error('Save failed');
      onNotice?.('Saved tested strategy to Strategy Marketplace', 'success');
    } catch (err) {
      onNotice?.(err.message, 'error');
    }
  };

  const [selectedConcept, setSelectedConcept] = useState('BREAK_OF_STRUCTURE');
  const [horizonBars, setHorizonBars] = useState(5);
  const [studyResult, setStudyResult] = useState(null);
  const [mcResult, setMcResult] = useState(null);
  const [mcSource, setMcSource] = useState('');

  const [fanSizeRev, setFanSizeRev] = useState(0);
  const fanCanvasRef = useRef(null);

  useEffect(() => {
    setTmSymbol(symbol);
    const prec = getSymbolSpec(symbol)?.pricePrecision ?? 2;
    if (plan) {
      setTmSide(plan.side || 'BUY');
      setTmEntry(plan.entry);
      setTmStop(plan.stopLoss);
      setTmTarget(plan.takeProfit);
    } else if (analysis?.symbol === symbol && analysis?.currentPrice) {
      const px = Number(analysis.currentPrice);
      const atr = Number(analysis.indicators?.atr14) || px * 0.015;
      setTmEntry(Number(px.toFixed(prec)));
      setTmStop(Number((px - atr).toFixed(prec)));
      setTmTarget(Number((px + atr * 2).toFixed(prec)));
    }
  }, [symbol, plan, analysis?.symbol, analysis?.currentPrice]);

  // BUG-16 fix: ResizeObserver for Time Machine fan chart
  useEffect(() => {
    const canvas = fanCanvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setFanSizeRev(v => v + 1));
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [tmResult]);

  const loadDrift = async () => {
    try {
      const res = await fetch(`/api/research/drift?symbol=${encodeURIComponent(symbol)}&timeframe=5m`);
      const json = await res.json();
      if (json.data) setDriftData(json.data);
    } catch {}
  };

  useEffect(() => {
    loadDrift();
  }, [symbol]);

  useEffect(() => {
    const canvas = fanCanvasRef.current;
    if (!canvas || !tmResult?.bands?.length) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w <= 0 || h <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const styles = getComputedStyle(document.documentElement);
    ctx.fillStyle = styles.getPropertyValue('--bg-canvas').trim() || '#0B0E12';
    ctx.fillRect(0, 0, w, h);

    const bands = tmResult.bands;
    const { stop, target, entry } = tmResult.meta;
    let lo = Math.min(stop, ...bands.map(b => b.p5));
    let hi = Math.max(target, ...bands.map(b => b.p95));
    const pad = (hi - lo) * 0.08 || 1;
    lo -= pad;
    hi += pad;

    const toX = (i) => 16 + (i / (bands.length - 1)) * (w - 82);
    const toY = (p) => h - 20 - ((p - lo) / (hi - lo)) * (h - 36);

    ctx.fillStyle = 'rgba(6, 182, 212, 0.12)';
    ctx.beginPath();
    bands.forEach((b, i) => (i === 0 ? ctx.moveTo(toX(i), toY(b.p95)) : ctx.lineTo(toX(i), toY(b.p95))));
    for (let i = bands.length - 1; i >= 0; i--) ctx.lineTo(toX(i), toY(bands[i].p5));
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(6, 182, 212, 0.22)';
    ctx.beginPath();
    bands.forEach((b, i) => (i === 0 ? ctx.moveTo(toX(i), toY(b.p75)) : ctx.lineTo(toX(i), toY(b.p75))));
    for (let i = bands.length - 1; i >= 0; i--) ctx.lineTo(toX(i), toY(bands[i].p25));
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 2;
    ctx.beginPath();
    bands.forEach((b, i) => (i === 0 ? ctx.moveTo(toX(i), toY(b.p50)) : ctx.lineTo(toX(i), toY(b.p50))));
    ctx.stroke();

    const drawH = (price, color, label) => {
      const y = toY(price);
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(16, y); ctx.lineTo(w - 66, y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.font = 'bold 10px JetBrains Mono, monospace';
      ctx.fillText(label, w - 62, y + 3);
    };

    drawH(target, '#10b981', `TP ${target}`);
    drawH(entry, '#94a3b8', `EN ${entry}`);
    drawH(stop, '#ef4444', `SL ${stop}`);
  }, [tmResult, fanSizeRev]);

  const handleRunTimeMachine = async () => {
    setTmLoading(true);
    setTmError(null);
    try {
      const res = await fetch('/api/timemachine/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: tmSymbol,
          side: tmSide === 'SELL' ? 'sell' : 'buy',
          entry: Number(tmEntry),
          stop: Number(tmStop),
          target: Number(tmTarget),
          replays: Number(tmReplays),
          seed: 19
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Time Machine failed');
      setTmResult(json.data);
    } catch (err) {
      setTmError(err.message);
    } finally {
      setTmLoading(false);
    }
  };

  const handleRunBacktest = async () => {
    setBtLoading(true);
    try {
      const res = await fetch('/api/research/backtest', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol, timeframe: '5m' })
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        throw new Error('Operator authentication required');
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Backtest failed');
      setBtResult(json.data);
      setStudioTab('TIME_MACHINE');
      onNotice?.(`Backtest complete: ${json.data.trades.length} real historical trades`, 'success');
    } catch (err) {
      onNotice?.(err.message, 'error');
    } finally {
      setBtLoading(false);
    }
  };

  const handleRunWalkForward = async () => {
    setBtLoading(true);
    try {
      const res = await fetch('/api/research/walk-forward', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol, timeframe: '5m' })
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        throw new Error('Operator authentication required');
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Walk-Forward check failed');
      setWfResult(json.data);
      setStudioTab('TIME_MACHINE');
      onNotice?.(`Walk-Forward OOS checked (${json.data.robustnessPct}% OOS/IS parity)`, 'success');
    } catch (err) {
      onNotice?.(err.message, 'error');
    } finally {
      setBtLoading(false);
    }
  };

  const handleSimulateStrategy = async (e) => {
    e.preventDefault();
    setBtLoading(true);
    try {
      const res = await fetch('/api/research/simulate-strategy', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          timeframe: '5m',
          fastEma: Number(simFast),
          slowEma: Number(simSlow),
          stopAtrMult: Number(simStopMult),
          tpAtrMult: Number(simTpMult)
        })
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        throw new Error('Operator authentication required');
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Strategy simulation failed');
      setSimResult(json.data);
      onNotice?.(`Custom EMA(${simFast}/${simSlow}) backtest finished (${json.data.trades?.length || 0} trades)`, 'success');
    } catch (err) {
      onNotice?.(err.message, 'error');
    } finally {
      setBtLoading(false);
    }
  };

  const handleRunConceptStudy = () => {
    const closed = candles.filter(b => b.state !== 'FORMING');
    if (closed.length < 20) {
      setStudyResult({ n: 0, pValue: 1.0, meanForward5BarATR: 0, isEdgeSignificant: false, conclusion: 'Need at least 20 closed bars to detect structural events.' });
      return;
    }
    const swings = detectFractalSwings(closed, 2, 2);
    let rawEvents = [];
    if (selectedConcept === 'BREAK_OF_STRUCTURE') {
      rawEvents = [...detectBOS(closed, swings, 'UPTREND'), ...detectBOS(closed, swings, 'DOWNTREND')];
    } else if (selectedConcept === 'ORDER_BLOCK') {
      const allBos = [...detectBOS(closed, swings, 'UPTREND'), ...detectBOS(closed, swings, 'DOWNTREND')];
      rawEvents = detectOrderBlocks(closed, allBos);
    } else if (selectedConcept === 'FAIR_VALUE_GAP') {
      rawEvents = detectFVG(closed);
    } else if (selectedConcept === 'LIQUIDITY_SWEEP') {
      rawEvents = detectLiquiditySweeps(closed, swings);
    }
    const events = rawEvents
      .sort((a, b) => (a.eventTime || 0) - (b.eventTime || 0))
      .map(ev => ({
        timestamp: ev.eventTime || ev.knownAt,
        knownAt: ev.knownAt || ((ev.eventTime || 0) + 60000),
        direction: ev.direction || 'bull',
        type: selectedConcept
      }));
    const result = ConceptEdgeLab.evaluateConceptEdge(closed, events, [1, 3, 5, 10]);
    setStudyResult(result);
  };

  const handleRunMonteCarlo = async () => {
    try {
      const res = await fetch('/api/trades');
      const json = await res.json();
      const trades = (json.data || []).filter(t => t.pnl !== undefined && t.pnl !== null);
      if (trades.length >= 5) {
        setMcSource(`Real Journal History (n=${trades.length})`);
        setMcResult(MonteCarloSimulator.runSimulation(trades, { iterations: 1000, seed: 42 }));
        return;
      }
      setMcSource('Insufficient Journal Trades (< 5 needed)');
      setMcResult(null);
      onNotice?.('Record at least 5 closed trades in Paper Broker / Journal to run Sequence Monte Carlo on real returns.', 'info');
    } catch (err) {
      onNotice?.(err.message, 'error');
    }
  };

  const handleRunCompare = async () => {
    setQuantLoading(true);
    try {
      const res = await fetch('/api/research/compare-strategies', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol, timeframe: '5m' })
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        return;
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Strategy comparison failed');
      setCompareResults(json.data);
      setStudioTab('COMPARE');
      onNotice?.(`Compared ${json.data.comparisons?.length || 0} variants on real ${symbol} bars`, 'success');
    } catch (err) {
      onNotice?.(err.message, 'error');
    } finally {
      setQuantLoading(false);
    }
  };

  const handleRunSensitivity = async () => {
    setQuantLoading(true);
    try {
      const res = await fetch('/api/research/sensitivity', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol, timeframe: '5m' })
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        return;
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Sensitivity sweep failed');
      setSensitivityGrid(json.data);
      setStudioTab('COMPARE');
      onNotice?.(`Sensitivity grid completed (${json.data.grid?.length || 0} combinations)`, 'success');
    } catch (err) {
      onNotice?.(err.message, 'error');
    } finally {
      setQuantLoading(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '16px 20px', gap: '16px', background: 'var(--bg-primary)', overflowY: 'auto' }}>
      {/* Clean Studio Navigation Strip */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', borderBottom: '1px solid var(--border-color)', paddingBottom: '10px' }}>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {[
            { id: 'AI_STUDIO', label: '1. AI Strategy Backtesting Studio' },
            { id: 'COMPARE', label: '2. Compare & Sensitivity' },
            { id: 'TIME_MACHINE', label: '3. Time Machine & Drift' }
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setStudioTab(t.id)}
              className={studioTab === t.id ? 'btn btn-primary' : 'btn'}
              style={{ fontSize: '12px', padding: '6px 12px' }}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <button onClick={handleRunBacktest} disabled={btLoading} className="btn" style={{ fontSize: '11px' }}>
            {btLoading ? 'Running...' : `▶ Run Real EMA Backtest (${symbol})`}
          </button>
          <button onClick={handleRunWalkForward} disabled={btLoading} className="btn" style={{ fontSize: '11px' }}>
            🔀 Walk-Forward 70/30
          </button>
          <button onClick={handleRunCompare} disabled={quantLoading} className="btn" style={{ fontSize: '11px' }}>
            ⚖ Compare Variants
          </button>
          <button onClick={handleRunSensitivity} disabled={quantLoading} className="btn" style={{ fontSize: '11px' }}>
            ⊞ Sensitivity Grid
          </button>
        </div>
      </div>

      {/* SIDE-BY-SIDE AI BACKTESTING STUDIO */}
      {studioTab === 'AI_STUDIO' && (
        <div className="responsive-2col" style={{ alignItems: 'start' }}>
          {/* LEFT: Natural-Language Input -> Extracted Rules -> Testing Config */}
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div>
              <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--accent-cyan)', textTransform: 'uppercase' }}>
                Step 1 — Describe Your Strategy in Plain English
              </span>
              <textarea
                aria-label="Describe strategy rules"
                rows={3}
                value={nlDesc}
                onChange={(e) => setNlDesc(e.target.value)}
                placeholder="e.g., Buy when 20 EMA crosses above 50 EMA and RSI is above 55. Exit on reverse crossover."
                style={{ width: '100%', marginTop: '6px', padding: '10px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '6px', fontSize: '12px' }}
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px', gap: '8px', flexWrap: 'wrap' }}>
                <button type="button" onClick={handleParseStrategy} disabled={aiBusy} className="btn btn-primary" style={{ fontSize: '12px' }}>
                  {aiBusy ? 'Analyzing Rules...' : '✦ Extract Rules with AI'}
                </button>
                <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                  AI extracts explicit rules only; ambiguous prompts request clarification.
                </span>
              </div>
            </div>

            {parseOut?.ambiguous && (
              <div style={{ padding: '10px', background: 'rgba(214,180,106,0.12)', border: '1px solid var(--accent-gold)', borderRadius: '6px', fontSize: '12px' }}>
                <strong style={{ color: 'var(--accent-gold)' }}>Clarification Needed Before Testing:</strong>
                <ul style={{ paddingLeft: '18px', marginTop: '4px' }}>
                  {(parseOut.clarificationsNeeded || []).map((c, idx) => <li key={idx}>{c}</li>)}
                </ul>
              </div>
            )}

            {parsedRules && (
              <div style={{ padding: '12px', background: 'var(--bg-secondary)', borderRadius: '6px', border: '1px solid rgba(32,201,166,0.35)', display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px' }}>
                <strong style={{ color: 'var(--accent-cyan)' }}>Step 2 &amp; 3 — Review &amp; Confirm Extracted Rules</strong>
                <div><strong>Indicators:</strong> {parsedRules.indicators?.join(', ') || '--'}</div>
                <div><strong>Entry:</strong> {parsedRules.entryRules?.join(' AND ')}</div>
                <div><strong>Exit:</strong> {parsedRules.exitRules?.join(' | ')}</div>

                <div className="responsive-3col" style={{ marginTop: '4px', gap: '6px' }}>
                  <div>
                    <label style={{ fontSize: '9px', color: 'var(--text-muted)' }}>INSTRUMENT</label>
                    <input value={aiSymbol} onChange={(e) => setAiSymbol(e.target.value.toUpperCase())} style={{ width: '100%', padding: '5px', background: 'var(--bg-primary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '11px' }} />
                  </div>
                  <div>
                    <label style={{ fontSize: '9px', color: 'var(--text-muted)' }}>TIMEFRAME</label>
                    <select value={aiTimeframe} onChange={(e) => setAiTimeframe(e.target.value)} style={{ width: '100%', padding: '5px', background: 'var(--bg-primary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '11px' }}>
                      <option value="1m">1m</option>
                      <option value="5m">5m</option>
                      <option value="15m">15m</option>
                      <option value="1H">1H</option>
                      <option value="4H">4H</option>
                      <option value="1D">1D</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ fontSize: '9px', color: 'var(--text-muted)' }}>CAPITAL ($)</label>
                    <input type="number" value={aiCapital} onChange={(e) => setAiCapital(e.target.value)} style={{ width: '100%', padding: '5px', background: 'var(--bg-primary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '11px' }} />
                  </div>
                  <div>
                    <label style={{ fontSize: '9px', color: 'var(--text-muted)' }}>SIZE (LOTS)</label>
                    <input type="number" step="0.01" value={aiLots} onChange={(e) => setAiLots(e.target.value)} style={{ width: '100%', padding: '5px', background: 'var(--bg-primary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '11px' }} />
                  </div>
                  <div>
                    <label style={{ fontSize: '9px', color: 'var(--text-muted)' }}>SLIPPAGE (PIPS)</label>
                    <input type="number" step="0.1" value={aiSlippage} onChange={(e) => setAiSlippage(e.target.value)} style={{ width: '100%', padding: '5px', background: 'var(--bg-primary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '11px' }} />
                  </div>
                  <div>
                    <label style={{ fontSize: '9px', color: 'var(--text-muted)' }}>COMMISSION ($)</label>
                    <input type="number" step="0.5" value={aiCommission} onChange={(e) => setAiCommission(e.target.value)} style={{ width: '100%', padding: '5px', background: 'var(--bg-primary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '11px' }} />
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
                  <button type="button" onClick={handleRunAiBacktest} disabled={aiBusy} className="btn btn-primary" style={{ flex: 1 }}>
                    {aiBusy ? 'Running Engine...' : '▶ Run Verified Historical Backtest'}
                  </button>
                  <button type="button" onClick={handleSaveParsedStrategy} className="btn btn-gold">
                    Save Strategy
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* RIGHT: Deterministic Results Panel (Side-by-Side with Expandable Full Report) */}
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-gold)' }}>
                Verified Backtest Results (Deterministic Engine)
              </h3>
              {aiResult?.testedPeriod && (
                <span style={{ fontSize: '10px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{aiResult.testedPeriod}</span>
              )}
            </div>

            {!aiResult ? (
              <div style={{ padding: '24px 12px', textAlign: 'center', fontSize: '12px', color: 'var(--text-muted)', background: 'var(--bg-secondary)', borderRadius: '6px' }}>
                Extract rules on the left, confirm parameters, and run the historical engine to inspect real trade statistics here. AI explains rules — BacktestEngine computes every metric from real candles.
              </div>
            ) : (
              <>
                {(() => {
                  const wins = aiResult.trades.filter(t => t.pnl > 0);
                  const losses = aiResult.trades.filter(t => t.pnl <= 0);
                  const avgWin = wins.length ? (wins.reduce((s, t) => s + t.pnl, 0) / wins.length).toFixed(2) : '0.00';
                  const avgLoss = losses.length ? (losses.reduce((s, t) => s + t.pnl, 0) / losses.length).toFixed(2) : '0.00';
                  const netProfit = Number((aiResult.finalBalance - aiResult.initialCapital).toFixed(2));
                  return (
                    <div className="responsive-3col" style={{ fontSize: '11px' }}>
                      <div style={{ padding: '8px', background: 'var(--bg-secondary)', borderRadius: '5px' }}>Total / W / L: <strong>{aiResult.trades.length}</strong> ({wins.length}W / {losses.length}L)</div>
                      <div style={{ padding: '8px', background: 'var(--bg-secondary)', borderRadius: '5px' }}>Win Rate: <strong>{aiResult.metrics?.winRate ?? 0}%</strong></div>
                      <div style={{ padding: '8px', background: 'var(--bg-secondary)', borderRadius: '5px' }}>Net Profit: <strong style={{ color: netProfit >= 0 ? '#20C997' : '#F06464' }}>${netProfit.toLocaleString()}</strong></div>
                      <div style={{ padding: '8px', background: 'var(--bg-secondary)', borderRadius: '5px' }}>Profit Factor: <strong>{aiResult.metrics?.profitFactor ?? 0}</strong></div>
                      <div style={{ padding: '8px', background: 'var(--bg-secondary)', borderRadius: '5px' }}>Max Drawdown: <strong style={{ color: '#F06464' }}>{aiResult.metrics?.maxDrawdownPct ?? 0}%</strong></div>
                      <div style={{ padding: '8px', background: 'var(--bg-secondary)', borderRadius: '5px' }}>Expectancy: <strong>{aiResult.metrics?.expectancy ?? 0}R</strong></div>
                      <div style={{ padding: '8px', background: 'var(--bg-secondary)', borderRadius: '5px' }}>Avg Win: <strong style={{ color: '#20C997' }}>${avgWin}</strong></div>
                      <div style={{ padding: '8px', background: 'var(--bg-secondary)', borderRadius: '5px' }}>Avg Loss: <strong style={{ color: '#F06464' }}>${avgLoss}</strong></div>
                      <div style={{ padding: '8px', background: 'var(--bg-secondary)', borderRadius: '5px' }}>Final Capital: <strong>${aiResult.finalBalance?.toLocaleString()}</strong></div>
                    </div>
                  );
                })()}

                {Array.isArray(aiResult.equityCurve) && aiResult.equityCurve.length > 1 && (() => {
                  const pts = aiResult.equityCurve;
                  const minB = Math.min(...pts.map(p => p.balance));
                  const maxB = Math.max(...pts.map(p => p.balance));
                  const span = maxB - minB || 1;
                  const d = pts.map((p, idx) => {
                    const x = (idx / (pts.length - 1)) * 320;
                    const y = 52 - ((p.balance - minB) / span) * 44;
                    return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
                  }).join(' ');
                  return (
                    <div style={{ padding: '8px', background: 'var(--bg-secondary)', borderRadius: '6px' }}>
                      <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginBottom: '4px' }}>Historical Equity Curve ({pts.length} checkpoints)</div>
                      <svg viewBox="0 0 320 56" style={{ width: '100%', height: '56px', display: 'block' }}>
                        <path d={d} fill="none" stroke={aiResult.finalBalance >= aiResult.initialCapital ? '#20C997' : '#F06464'} strokeWidth="2" />
                      </svg>
                    </div>
                  );
                })()}

                <details style={{ fontSize: '11px' }}>
                  <summary style={{ cursor: 'pointer', fontWeight: 700, color: 'var(--accent-cyan)' }}>
                    Expand Full Trade History Report ({aiResult.trades.length} trades)
                  </summary>
                  <div style={{ overflowX: 'auto', maxHeight: '220px', marginTop: '8px' }}>
                    <table className="data-table">
                      <thead>
                        <tr><th>#</th><th>Side</th><th>Entry</th><th>Exit</th><th>P&amp;L</th><th>R</th><th>Fees</th></tr>
                      </thead>
                      <tbody>
                        {aiResult.trades.map((tr) => (
                          <tr key={tr.id}>
                            <td className="mono">{tr.id}</td>
                            <td style={{ color: tr.direction === 'BUY' ? '#20C997' : '#F06464' }}>{tr.direction}</td>
                            <td className="mono">{tr.entryPrice}</td>
                            <td className="mono">{tr.exitPrice}</td>
                            <td className="mono" style={{ color: tr.pnl >= 0 ? '#20C997' : '#F06464' }}>${tr.pnl}</td>
                            <td className="mono">{tr.rMultiple}R</td>
                            <td className="mono">${tr.commission}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </>
            )}
          </div>
        </div>
      )}

      {/* Secondary Quant Labs: Time Machine / Drift */}
      {studioTab === 'TIME_MACHINE' && (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>

      {/* HERO SECTION: INTRADAY TIME MACHINE */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <h3 style={{ fontSize: '14px', fontWeight: 700, color: 'var(--accent-cyan)', textTransform: 'uppercase' }}>
              Intraday Time Machine (10,000 Simulated Sessions From Real 5m Bars)
            </h3>
          </div>
          <button onClick={handleRunTimeMachine} disabled={tmLoading} className="btn btn-primary">
            {tmLoading ? 'Simulating...' : '▶ Run 10,000 Replays'}
          </button>
        </div>

        <div className="responsive-6col">
          <div>
            <label htmlFor="tm-sym" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>SYMBOL</label>
            <input id="tm-sym" value={tmSymbol} onChange={e => setTmSymbol(e.target.value.toUpperCase())} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
          </div>
          <div>
            <label htmlFor="tm-side" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>SIDE</label>
            <select id="tm-side" value={tmSide} onChange={e => setTmSide(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
              <option value="BUY">BUY (Long)</option>
              <option value="SELL">SELL (Short)</option>
            </select>
          </div>
          <div>
            <label htmlFor="tm-entry" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>ENTRY</label>
            <input id="tm-entry" type="number" step="any" value={tmEntry} onChange={e => setTmEntry(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px', fontFamily: 'var(--font-mono)' }} />
          </div>
          <div>
            <label htmlFor="tm-stop" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>STOP LOSS</label>
            <input id="tm-stop" type="number" step="any" value={tmStop} onChange={e => setTmStop(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px', fontFamily: 'var(--font-mono)' }} />
          </div>
          <div>
            <label htmlFor="tm-target" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>TARGET</label>
            <input id="tm-target" type="number" step="any" value={tmTarget} onChange={e => setTmTarget(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px', fontFamily: 'var(--font-mono)' }} />
          </div>
          <div>
            <label htmlFor="tm-rep" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>REPLAYS</label>
            <input id="tm-rep" type="number" value={tmReplays} onChange={e => setTmReplays(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px', fontFamily: 'var(--font-mono)' }} />
          </div>
        </div>

        {tmError && <div style={{ padding: '10px', background: 'rgba(239,68,68,0.15)', borderRadius: '4px', color: '#fca5a5', fontSize: '12px' }}>{tmError}</div>}

        {tmResult && (
          <div className="responsive-2col">
            <div style={{ height: '240px', border: '1px solid var(--border-color)', borderRadius: '6px', overflow: 'hidden' }}>
              <canvas ref={fanCanvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '12px' }}>
              <div style={{ padding: '10px', background: 'rgba(0,0,0,0.35)', borderRadius: '6px', borderLeft: `4px solid ${tmResult.verdict.gapPctPoints >= 5 ? '#10b981' : '#f59e0b'}` }}>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>VERDICT (vs Break-Even {(tmResult.verdict.breakEvenShare * 100).toFixed(1)}%)</div>
                <div style={{ fontSize: '14px', fontWeight: 700, marginTop: '2px' }}>{tmResult.verdict.headline}</div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
                <div style={{ background: 'var(--bg-secondary)', padding: '8px', borderRadius: '4px' }}>
                  <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>TARGET FIRST</span>
                  <strong style={{ color: '#10b981', fontSize: '16px' }}>{(tmResult.probabilities.targetFirst * 100).toFixed(1)}%</strong>
                </div>
                <div style={{ background: 'var(--bg-secondary)', padding: '8px', borderRadius: '4px' }}>
                  <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>STOP FIRST</span>
                  <strong style={{ color: '#ef4444', fontSize: '16px' }}>{(tmResult.probabilities.stopFirst * 100).toFixed(1)}%</strong>
                </div>
                <div style={{ background: 'var(--bg-secondary)', padding: '8px', borderRadius: '4px' }}>
                  <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>AVG R</span>
                  <strong style={{ color: tmResult.outcomes.avgR >= 0 ? '#10b981' : '#ef4444', fontSize: '16px' }}>{tmResult.outcomes.avgR}R</strong>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Backtest + Drift CUSUM Row */}
      <div className="responsive-2col">
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: '#34d399' }}>
              Forward vs. Backtest Drift (CUSUM)
            </h3>
            <button onClick={loadDrift} className="btn" style={{ padding: '3px 8px', fontSize: '10px' }}>↻ Check</button>
          </div>
          {driftData ? (
            <div style={{ fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div>Status: <strong style={{ color: driftData.driftDetected ? '#ef4444' : '#10b981' }}>{driftData.status}</strong> ({driftData.baselineSource})</div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{driftData.alertMessage}</div>
              <div className="responsive-3col" style={{ marginTop: '4px' }}>
                <div style={{ background: 'var(--bg-secondary)', padding: '7px', borderRadius: '4px' }}>BT Mean R: <strong>{driftData.backtestBaseline?.expectancy ?? '--'}</strong></div>
                <div style={{ background: 'var(--bg-secondary)', padding: '7px', borderRadius: '4px' }}>Fwd Mean R: <strong>{driftData.forwardPerformance?.expectancy ?? '--'}</strong></div>
                <div style={{ background: 'var(--bg-secondary)', padding: '7px', borderRadius: '4px' }}>CUSUM: <strong>{driftData.statistics?.cusumValue ?? 0}</strong></div>
              </div>
            </div>
          ) : (
            <div className="skeleton" style={{ height: '60px' }} />
          )}
        </div>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-cyan)' }}>
            Historical BacktestEngine Result ({symbol})
          </h3>
          {btResult ? (
            <>
              <div className="responsive-4col" style={{ fontSize: '12px' }}>
                <div style={{ background: 'var(--bg-secondary)', padding: '8px', borderRadius: '4px' }}>Trades: <strong>{btResult.trades.length}</strong></div>
                <div style={{ background: 'var(--bg-secondary)', padding: '8px', borderRadius: '4px' }}>Win Rate: <strong>{btResult.metrics?.winRate ?? 0}%</strong></div>
                <div style={{ background: 'var(--bg-secondary)', padding: '8px', borderRadius: '4px' }}>Final $: <strong>${btResult.finalBalance?.toLocaleString()}</strong></div>
                <div style={{ background: 'var(--bg-secondary)', padding: '8px', borderRadius: '4px' }}>PF: <strong>{btResult.metrics?.profitFactor ?? 0}</strong></div>
              </div>
              {Array.isArray(btResult.equityCurve) && btResult.equityCurve.length > 1 && (() => {
                const pts = btResult.equityCurve;
                const minB = Math.min(...pts.map(p => p.balance));
                const maxB = Math.max(...pts.map(p => p.balance));
                const span = maxB - minB || 1;
                const d = pts.map((p, idx) => {
                  const x = (idx / (pts.length - 1)) * 300;
                  const y = 44 - ((p.balance - minB) / span) * 38;
                  return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
                }).join(' ');
                return (
                  <div style={{ padding: '6px 8px', background: 'rgba(0,0,0,0.28)', borderRadius: '4px' }}>
                    <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginBottom: '3px' }}>Backtest Equity Curve ({pts.length} points)</div>
                    <svg viewBox="0 0 300 48" style={{ width: '100%', height: '48px', display: 'block' }}>
                      <path d={d} fill="none" stroke={btResult.finalBalance >= btResult.initialCapital ? '#20C997' : '#F06464'} strokeWidth="1.8" />
                    </svg>
                  </div>
                );
              })()}
            </>
          ) : (
            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Click "Run Real EMA Backtest" above to evaluate real historical bars with spread, slippage &amp; commission.</div>
          )}
          {wfResult && (
            <div style={{ marginTop: '8px', padding: '10px', background: 'rgba(0,0,0,0.32)', borderRadius: '6px', fontSize: '11px', borderLeft: `3px solid ${wfResult.overfitWarning ? '#ef4444' : '#10b981'}` }}>
              <div style={{ fontWeight: 700, marginBottom: '4px' }}>
                Walk-Forward OOS Split ({wfResult.inSampleBars} IS / {wfResult.outSampleBars} OOS bars) • Parity: {wfResult.robustnessPct}%
              </div>
              <div>IS Win: {wfResult.inSample?.winRate}% (PF {wfResult.inSample?.profitFactor}) → OOS Win: {wfResult.outOfSample?.winRate}% (PF {wfResult.outOfSample?.profitFactor})</div>
            </div>
          )}
          <form onSubmit={handleSimulateStrategy} style={{ marginTop: '6px', paddingTop: '8px', borderTop: '1px solid var(--border-color)', display: 'grid', gridTemplateColumns: 'repeat(4, 1fr) auto', gap: '6px', alignItems: 'end', fontSize: '10px' }}>
            <div>
              <label htmlFor="sim-fast" style={{ color: 'var(--text-muted)', display: 'block' }}>FAST EMA</label>
              <input id="sim-fast" type="number" value={simFast} onChange={e => setSimFast(e.target.value)} style={{ width: '100%', padding: '4px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '3px' }} />
            </div>
            <div>
              <label htmlFor="sim-slow" style={{ color: 'var(--text-muted)', display: 'block' }}>SLOW EMA</label>
              <input id="sim-slow" type="number" value={simSlow} onChange={e => setSimSlow(e.target.value)} style={{ width: '100%', padding: '4px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '3px' }} />
            </div>
            <div>
              <label htmlFor="sim-sl" style={{ color: 'var(--text-muted)', display: 'block' }}>SL ATR×</label>
              <input id="sim-sl" type="number" step="0.1" value={simStopMult} onChange={e => setSimStopMult(e.target.value)} style={{ width: '100%', padding: '4px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '3px' }} />
            </div>
            <div>
              <label htmlFor="sim-tp" style={{ color: 'var(--text-muted)', display: 'block' }}>TP ATR×</label>
              <input id="sim-tp" type="number" step="0.1" value={simTpMult} onChange={e => setSimTpMult(e.target.value)} style={{ width: '100%', padding: '4px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '3px' }} />
            </div>
            <button type="submit" disabled={btLoading} className="btn" style={{ padding: '5px 9px', fontSize: '11px' }}>Simulate</button>
          </form>
          {simResult && (
            <div style={{ padding: '8px', background: 'rgba(6,182,212,0.08)', borderRadius: '4px', fontSize: '11px', fontFamily: 'var(--font-mono)' }}>
              EMA({simResult.params?.fastPeriod}/{simResult.params?.slowPeriod}): {simResult.trades?.length ?? 0} trades • Win {simResult.metrics?.winRate ?? 0}% • PF {simResult.metrics?.profitFactor ?? 0} • Final ${simResult.finalBalance?.toLocaleString?.()}
            </div>
          )}
        </div>
      </div>

      {/* LOWER GRID: Concept Edge Lab & Real Sequence Monte Carlo */}
      <div className="responsive-2col">
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-cyan)' }}>
            Concept Edge Lab (Statistical Event Studies)
          </h3>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <select aria-label="Concept type" value={selectedConcept} onChange={(e) => setSelectedConcept(e.target.value)} style={{ padding: '8px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
              <option value="BREAK_OF_STRUCTURE">Break of Structure (BOS)</option>
              <option value="ORDER_BLOCK">Order Block (OB)</option>
              <option value="FAIR_VALUE_GAP">Fair Value Gap (FVG)</option>
              <option value="LIQUIDITY_SWEEP">Liquidity Sweep</option>
            </select>
            <select aria-label="Forward horizon" value={horizonBars} onChange={(e) => setHorizonBars(Number(e.target.value))} style={{ padding: '8px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
              <option value={1}>1 Bar Horizon</option>
              <option value={3}>3 Bars Horizon</option>
              <option value={5}>5 Bars Horizon</option>
              <option value={10}>10 Bars Horizon</option>
            </select>
          </div>
          <button onClick={handleRunConceptStudy} className="btn btn-primary">
            Test Real {symbol} Closed Bars ({candles.length})
          </button>
          {studyResult && (
            <div style={{ padding: '10px', background: 'rgba(0,0,0,0.3)', borderRadius: '6px', fontSize: '12px' }}>
              {(() => {
                const hs = studyResult.horizons?.[horizonBars];
                const sampleN = hs?.n ?? studyResult.n ?? 0;
                const pVal = hs?.pValue ?? studyResult.pValue ?? 1;
                const meanAtr = hs?.meanATR ?? studyResult.meanForward5BarATR ?? 0;
                const isSig = sampleN >= 30 && pVal < 0.05 && meanAtr > 0;
                const verdictText = sampleN < 30
                  ? `Insufficient sample at ${horizonBars}-bar horizon (n=${sampleN} < 30). Inconclusive.`
                  : isSig
                  ? `Statistically measurable positive ${horizonBars}-bar edge detected (n=${sampleN}, p=${pVal}).`
                  : `No statistically significant ${horizonBars}-bar edge on this sample (n=${sampleN}, p=${pVal}).`;
                return (
                  <>
                    <div>
                      Sample n: <strong>{sampleN}</strong> • {horizonBars}-Bar p-value: <strong>{pVal}</strong> • Fwd Mean: <strong>{meanAtr} ATR</strong>
                      {hs?.winRate != null && <> • Win Rate: <strong>{hs.winRate}%</strong></>}
                    </div>
                    <div style={{ marginTop: '4px', color: isSig ? '#10b981' : '#f59e0b' }}>{verdictText}</div>
                  </>
                );
              })()}
            </div>
          )}
        </div>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-purple)' }}>
            Monte Carlo Sequence Risk (Real Journal Trades)
          </h3>
          <button onClick={handleRunMonteCarlo} className="btn" style={{ background: 'var(--accent-purple)', color: '#fff', border: 'none' }}>
            Run Sequence Drawdown Simulation
          </button>
          {mcSource && <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Source: {mcSource}</div>}
          {mcResult && (
            <div style={{ padding: '10px', background: 'rgba(0,0,0,0.3)', borderRadius: '6px', fontSize: '12px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
              <div>Risk of Ruin: <strong style={{ color: '#10b981' }}>{mcResult.riskOfRuin}%</strong></div>
              <div>Median Max DD: <strong>{mcResult.medianMaxDrawdown}%</strong></div>
              <div>95th % Drawdown: <strong style={{ color: '#ef4444' }}>{mcResult.percentile95MaxDrawdown}%</strong></div>
              <div>Iterations: <strong>{mcResult.iterations}</strong></div>
            </div>
          )}
        </div>
      </div>
      </div>
      )}

      {/* STRATEGY COMPARISON & PARAMETER SENSITIVITY MATRIX */}
      {studioTab === 'COMPARE' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {!(compareResults || sensitivityGrid) && (
            <div className="card" style={{ padding: '18px', fontSize: '12px', color: 'var(--text-muted)' }}>
              Click Compare Variants or Sensitivity Grid above to evaluate multiple setups on verified bars.
            </div>
          )}
          {(compareResults || sensitivityGrid) && (
        <div className="responsive-2col">
          {compareResults && (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-cyan)' }}>
                Strategy Variant Comparison ({compareResults.symbol} · {compareResults.candleCount} bars)
              </h3>
              <div style={{ overflowX: 'auto' }}>
                <table className="data-table">
                  <thead>
                    <tr><th>Variant</th><th>Trades</th><th>Win %</th><th>PF</th><th>Max DD</th><th>Final $</th></tr>
                  </thead>
                  <tbody>
                    {compareResults.comparisons.map((row) => (
                      <tr key={row.name}>
                        <td><strong>{row.name}</strong></td>
                        <td className="mono">{row.metrics?.totalTrades ?? 0}</td>
                        <td className="mono">{row.metrics?.winRate ?? 0}%</td>
                        <td className="mono">{row.metrics?.profitFactor ?? 0}</td>
                        <td className="mono">{row.metrics?.maxDrawdownPct ?? 0}%</td>
                        <td className="mono" style={{ color: row.finalBalance >= 25000 ? '#20C997' : '#F06464' }}>${row.finalBalance?.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {sensitivityGrid && (
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-gold)' }}>
                EMA Parameter Sensitivity Matrix ({sensitivityGrid.symbol})
              </h3>
              <div style={{ overflowX: 'auto', maxHeight: '240px' }}>
                <table className="data-table">
                  <thead>
                    <tr><th>Fast / Slow</th><th>Trades</th><th>Win %</th><th>PF</th><th>Sharpe</th><th>Net P&amp;L</th></tr>
                  </thead>
                  <tbody>
                    {sensitivityGrid.grid.map((cell) => (
                      <tr key={`${cell.fastPeriod}-${cell.slowPeriod}`}>
                        <td className="mono"><strong>EMA {cell.fastPeriod}/{cell.slowPeriod}</strong></td>
                        <td className="mono">{cell.trades}</td>
                        <td className="mono">{cell.winRate}%</td>
                        <td className="mono">{cell.profitFactor}</td>
                        <td className="mono">{cell.sharpeRatio}</td>
                        <td className="mono" style={{ color: cell.netPnl >= 0 ? '#20C997' : '#F06464' }}>${cell.netPnl}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
          )}
        </div>
      )}
    </div>
  );
}
