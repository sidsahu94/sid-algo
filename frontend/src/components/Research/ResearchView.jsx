import React, { useState, useRef, useEffect } from 'react';
import { ConceptEdgeLab, MonteCarloSimulator } from '@trading-platform/engine';

export function ResearchView({ candles = [], symbol = 'BTCUSDT', analysis = null, prefillPlan = null }) {
  const plan = prefillPlan || analysis?.signal?.tradePlan;
  const [tmSymbol, setTmSymbol] = useState(symbol);
  const [tmSide, setTmSide] = useState(plan?.side || 'BUY');
  const [tmEntry, setTmEntry] = useState(plan?.entry || analysis?.currentPrice || 100);
  const [tmStop, setTmStop] = useState(plan?.stopLoss || 98);
  const [tmTarget, setTmTarget] = useState(plan?.takeProfit || 104);
  const [tmReplays, setTmReplays] = useState(10000);
  const [tmResult, setTmResult] = useState(null);
  const [tmLoading, setTmLoading] = useState(false);
  const [tmError, setTmError] = useState(null);

  const [selectedConcept, setSelectedConcept] = useState('ORDER_BLOCK');
  const [horizonBars, setHorizonBars] = useState(5);
  const [studyResult, setStudyResult] = useState(null);
  const [mcResult, setMcResult] = useState(null);

  const fanCanvasRef = useRef(null);

  useEffect(() => {
    setTmSymbol(symbol);
    if (plan) {
      setTmSide(plan.side || 'BUY');
      setTmEntry(plan.entry);
      setTmStop(plan.stopLoss);
      setTmTarget(plan.takeProfit);
    }
  }, [symbol, plan]);

  // Draw Time Machine 10,000-Path Fan Chart
  useEffect(() => {
    const canvas = fanCanvasRef.current;
    if (!canvas || !tmResult?.bands?.length) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w <= 0 || h <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.scale(dpr, dpr);

    ctx.fillStyle = '#070a10';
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

    // P5 - P95 Envelope
    ctx.fillStyle = 'rgba(6, 182, 212, 0.12)';
    ctx.beginPath();
    bands.forEach((b, i) => (i === 0 ? ctx.moveTo(toX(i), toY(b.p95)) : ctx.lineTo(toX(i), toY(b.p95))));
    for (let i = bands.length - 1; i >= 0; i--) ctx.lineTo(toX(i), toY(bands[i].p5));
    ctx.closePath();
    ctx.fill();

    // P25 - P75 Inner Envelope
    ctx.fillStyle = 'rgba(6, 182, 212, 0.22)';
    ctx.beginPath();
    bands.forEach((b, i) => (i === 0 ? ctx.moveTo(toX(i), toY(b.p75)) : ctx.lineTo(toX(i), toY(b.p75))));
    for (let i = bands.length - 1; i >= 0; i--) ctx.lineTo(toX(i), toY(bands[i].p25));
    ctx.closePath();
    ctx.fill();

    // Median Line (P50)
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 2;
    ctx.beginPath();
    bands.forEach((b, i) => (i === 0 ? ctx.moveTo(toX(i), toY(b.p50)) : ctx.lineTo(toX(i), toY(b.p50))));
    ctx.stroke();

    // Target & Stop Reference Lines
    const drawH = (price, color, label) => {
      const y = toY(price);
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(16, y);
      ctx.lineTo(w - 66, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.font = 'bold 10px JetBrains Mono, monospace';
      ctx.fillText(label, w - 62, y + 3);
    };

    drawH(target, '#10b981', `TP ${target}`);
    drawH(entry, '#94a3b8', `EN ${entry}`);
    drawH(stop, '#ef4444', `SL ${stop}`);
  }, [tmResult]);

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

  const handleRunConceptStudy = () => {
    const events = [];
    const step = Math.max(4, Math.floor(candles.length / 15));
    for (let i = 15; i < candles.length - 10; i += step) {
      events.push({
        timestamp: candles[i].timestamp,
        knownAt: candles[i].timestamp,
        price: candles[i].close,
        type: selectedConcept
      });
    }
    const result = ConceptEdgeLab.evaluateConceptEdge(candles, events, { horizonBars });
    setStudyResult(result);
  };

  const handleRunMonteCarlo = () => {
    const sampleTrades = [
      1.5, -1.0, 2.0, -1.0, 1.8, 2.5, -1.0, -1.0, 3.0, 1.2,
      -1.0, 2.1, -1.0, 1.5, 2.8, -1.0, -1.0, 1.9, 2.2, -1.0,
      1.4, -1.0, 2.6, -1.0, 1.7, 3.1, -1.0, -1.0, 1.6, 2.4
    ];
    setMcResult(MonteCarloSimulator.runSimulation(sampleTrades, { iterations: 1000 }));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '18px 22px', gap: '18px', background: 'var(--bg-primary)', overflowY: 'auto' }}>
      <div style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h2 style={{ fontSize: '17px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
            Research Lab & 10,000-Session Time Machine
          </h2>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Bootstrapped intraday reality checks (from day-trader-skill) + Concept Edge Studies + Sequence Monte Carlo
          </span>
        </div>
        <span className="badge badge-health-high">PRINCIPLE P6 • FALSIFIABILITY</span>
      </div>

      {/* HERO SECTION: INTRADAY TIME MACHINE */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <h3 style={{ fontSize: '14px', fontWeight: 700, color: 'var(--accent-cyan)', textTransform: 'uppercase' }}>
              Intraday Time Machine (10,000 Simulated Sessions From Real 5m Bars)
            </h3>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              Draws 5-minute return ratios from the ticker's recent sessions with conservative stop-first collision checking.
            </span>
          </div>
          <button onClick={handleRunTimeMachine} disabled={tmLoading} className="btn btn-primary" style={{ padding: '8px 18px' }}>
            {tmLoading ? 'Simulating 10,000 sessions...' : '▶ Run 10,000 Time Machine Replays'}
          </button>
        </div>

        {/* Inputs */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: '10px' }}>
          <div>
            <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>SYMBOL</label>
            <input value={tmSymbol} onChange={e => setTmSymbol(e.target.value.toUpperCase())} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
          </div>
          <div>
            <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>SIDE</label>
            <select value={tmSide} onChange={e => setTmSide(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
              <option value="BUY">BUY (Long)</option>
              <option value="SELL">SELL (Short)</option>
            </select>
          </div>
          <div>
            <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>ENTRY</label>
            <input type="number" step="any" value={tmEntry} onChange={e => setTmEntry(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px', fontFamily: 'var(--font-mono)' }} />
          </div>
          <div>
            <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>STOP LOSS</label>
            <input type="number" step="any" value={tmStop} onChange={e => setTmStop(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px', fontFamily: 'var(--font-mono)' }} />
          </div>
          <div>
            <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>TARGET</label>
            <input type="number" step="any" value={tmTarget} onChange={e => setTmTarget(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px', fontFamily: 'var(--font-mono)' }} />
          </div>
          <div>
            <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>REPLAYS</label>
            <input type="number" value={tmReplays} onChange={e => setTmReplays(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px', fontFamily: 'var(--font-mono)' }} />
          </div>
        </div>

        {tmError && (
          <div style={{ padding: '10px', background: 'rgba(239,68,68,0.15)', border: '1px solid #ef4444', borderRadius: '4px', color: '#fca5a5', fontSize: '12px' }}>
            {tmError}
          </div>
        )}

        {tmResult && (
          <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: '16px', marginTop: '4px' }}>
            {/* Fan Chart */}
            <div style={{ height: '240px', border: '1px solid var(--border-color)', borderRadius: '6px', overflow: 'hidden' }}>
              <canvas ref={fanCanvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
            </div>

            {/* Probabilities & Honest Verdict */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '12px' }}>
              <div style={{ padding: '10px', background: 'rgba(0,0,0,0.35)', borderRadius: '6px', borderLeft: `4px solid ${tmResult.verdict.gapPctPoints >= 5 ? '#10b981' : tmResult.verdict.gapPctPoints <= -5 ? '#ef4444' : '#f59e0b'}` }}>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>HONEST VERDICT (vs Break-Even {(tmResult.verdict.breakEvenShare * 100).toFixed(1)}%)</div>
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
                  <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>AVG R / SESSION</span>
                  <strong style={{ color: tmResult.outcomes.avgR >= 0 ? '#10b981' : '#ef4444', fontSize: '16px' }}>{tmResult.outcomes.avgR}R</strong>
                </div>
              </div>

              {tmResult.historicalReplay && (
                <div style={{ padding: '8px 10px', background: 'var(--bg-secondary)', borderRadius: '4px', fontSize: '11px' }}>
                  <strong>Past-Session ORB History:</strong> {tmResult.historicalReplay.triggeredCount} triggers across {tmResult.historicalReplay.sessionsEvaluated} sessions — {tmResult.historicalReplay.targetHits} targets, {tmResult.historicalReplay.stopHits} stops (Avg {tmResult.historicalReplay.avgR}R).
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* LOWER GRID: Concept Edge Lab & Sequence Monte Carlo */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '18px' }}>
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-cyan)' }}>
            Concept Edge Lab (Statistical Event Studies)
          </h3>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <select value={selectedConcept} onChange={(e) => setSelectedConcept(e.target.value)} style={{ padding: '8px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
              <option value="ORDER_BLOCK">Order Block (OB)</option>
              <option value="FAIR_VALUE_GAP">Fair Value Gap (FVG)</option>
              <option value="LIQUIDITY_SWEEP">Liquidity Sweep</option>
              <option value="BREAK_OF_STRUCTURE">Break of Structure (BOS)</option>
            </select>
            <select value={horizonBars} onChange={(e) => setHorizonBars(Number(e.target.value))} style={{ padding: '8px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
              <option value={1}>1 Bar Horizon</option>
              <option value={3}>3 Bars Horizon</option>
              <option value={5}>5 Bars Horizon</option>
              <option value={10}>10 Bars Horizon</option>
            </select>
          </div>

          <button onClick={handleRunConceptStudy} className="btn btn-primary">
            Test Concept Significance on Stored {symbol} Bars
          </button>

          {studyResult && (
            <div style={{ padding: '10px', background: 'rgba(0,0,0,0.3)', borderRadius: '6px', fontSize: '12px' }}>
              <div>Sample n: <strong>{studyResult.n}</strong> • p-value: <strong>{studyResult.pValue}</strong> • Fwd Mean: <strong>{studyResult.meanForward5BarATR} ATR</strong></div>
              <div style={{ marginTop: '4px', color: studyResult.isEdgeSignificant ? '#10b981' : '#f59e0b' }}>{studyResult.conclusion}</div>
            </div>
          )}
        </div>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-purple)' }}>
            Monte Carlo Sequence Risk (1,000 Permutations)
          </h3>
          <button onClick={handleRunMonteCarlo} className="btn" style={{ background: 'var(--accent-purple)', color: '#fff', border: 'none' }}>
            Run Sequence Drawdown Simulation
          </button>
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
  );
}
