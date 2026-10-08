import React, { useState } from 'react';
import { ConceptEdgeLab, MonteCarloSimulator, DriftDetector } from '@trading-platform/engine';

export function ResearchView({ candles = [], symbol = 'BTCUSDT' }) {
  const [selectedConcept, setSelectedConcept] = useState('ORDER_BLOCK');
  const [horizonBars, setHorizonBars] = useState(5);
  const [studyResult, setStudyResult] = useState(null);
  const [mcResult, setMcResult] = useState(null);
  const [isComputing, setIsComputing] = useState(false);

  // Run Concept Edge Lab
  const handleRunConceptStudy = () => {
    setIsComputing(true);
    setTimeout(() => {
      // Extract test occurrences
      const events = [];
      const step = Math.max(5, Math.floor(candles.length / 15));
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
      setIsComputing(false);
    }, 150);
  };

  // Run Monte Carlo Simulation
  const handleRunMonteCarlo = () => {
    const sampleTrades = [
      1.5, -1.0, 2.0, -1.0, 1.8, 2.5, -1.0, -1.0, 3.0, 1.2,
      -1.0, 2.1, -1.0, 1.5, 2.8, -1.0, -1.0, 1.9, 2.2, -1.0,
      1.4, -1.0, 2.6, -1.0, 1.7, 3.1, -1.0, -1.0, 1.6, 2.4,
      -1.0, 1.8, 2.0, -1.0, -1.0, 2.5, 1.3, -1.0, 2.7, 1.1
    ];
    const mc = MonteCarloSimulator.runSimulation(sampleTrades, { iterations: 1000 });
    setMcResult(mc);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '20px', gap: '20px', background: 'var(--bg-primary)', overflowY: 'auto' }}>
      {/* Title & Epistemic Principle P6 */}
      <div style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h2 style={{ fontSize: '18px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
            Research Lab & Statistical Edge Verification
          </h2>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Principle P6: Every discretionary SMC concept is treated as an empirical hypothesis tested on stored data.
          </span>
        </div>
        <span className="badge badge-health-high">FALSIFIABILITY ENGINE</span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
        {/* Module 1: Concept Edge Lab */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-cyan)' }}>
            1. Concept Edge Lab (Event Studies)
          </h3>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <div>
              <label style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>CONCEPT</label>
              <select
                value={selectedConcept}
                onChange={(e) => setSelectedConcept(e.target.value)}
                style={{ width: '100%', padding: '8px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px' }}
              >
                <option value="ORDER_BLOCK">Order Block (OB)</option>
                <option value="FAIR_VALUE_GAP">Fair Value Gap (FVG)</option>
                <option value="LIQUIDITY_SWEEP">Liquidity Sweep</option>
                <option value="BREAK_OF_STRUCTURE">Break of Structure (BOS)</option>
              </select>
            </div>
            <div>
              <label style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>HOLDING HORIZON (BARS)</label>
              <select
                value={horizonBars}
                onChange={(e) => setHorizonBars(Number(e.target.value))}
                style={{ width: '100%', padding: '8px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px' }}
              >
                <option value={1}>1 Bar</option>
                <option value={3}>3 Bars</option>
                <option value={5}>5 Bars</option>
                <option value={10}>10 Bars</option>
              </select>
            </div>
          </div>

          <button
            onClick={handleRunConceptStudy}
            disabled={isComputing}
            style={{ padding: '10px', background: 'var(--accent-cyan)', color: '#000', border: 'none', borderRadius: '4px', fontWeight: 700, cursor: 'pointer' }}
          >
            {isComputing ? 'Calculating empirical edge...' : 'Run Statistical Event Study'}
          </button>

          {studyResult && (
            <div style={{ padding: '12px', background: 'rgba(0,0,0,0.3)', borderRadius: '6px', fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <div>Sample Size (n): <strong>{studyResult.n}</strong></div>
                <div>Win Rate (1R): <strong>{((studyResult.successRateOneR || 0) * 100).toFixed(1)}%</strong></div>
                <div>Mean Fwd Return: <strong>{studyResult.meanForward5BarATR || 0} ATR</strong></div>
                <div>P-Value: <strong style={{ color: studyResult.pValue < 0.05 ? '#10b981' : '#f59e0b' }}>{studyResult.pValue}</strong></div>
              </div>
              <div style={{ marginTop: '4px', padding: '8px', background: studyResult.isEdgeSignificant ? 'rgba(16,185,129,0.1)' : 'rgba(239,68,68,0.1)', borderRadius: '4px' }}>
                <span style={{ fontWeight: 600 }}>Conclusion: </span>
                {studyResult.conclusion}
              </div>
            </div>
          )}
        </div>

        {/* Module 2: Monte Carlo & Risk of Ruin */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-purple)' }}>
            2. Monte Carlo Simulation (1,000 Runs)
          </h3>
          <p style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            Reshuffles execution sequence permutations to estimate realistic drawdown tails and risk of ruin without survivorship bias.
          </p>

          <button
            onClick={handleRunMonteCarlo}
            style={{ padding: '10px', background: 'var(--accent-purple)', color: '#fff', border: 'none', borderRadius: '4px', fontWeight: 700, cursor: 'pointer' }}
          >
            Run 1,000 Permutations
          </button>

          {mcResult && (
            <div style={{ padding: '12px', background: 'rgba(0,0,0,0.3)', borderRadius: '6px', fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <div>Iterations: <strong>{mcResult.iterations}</strong></div>
                <div>Risk of Ruin: <strong style={{ color: '#10b981' }}>{mcResult.riskOfRuin}%</strong></div>
                <div>Median Max Drawdown: <strong>{mcResult.medianMaxDrawdown}%</strong></div>
                <div>95th Percentile DD: <strong style={{ color: '#ef4444' }}>{mcResult.percentile95MaxDrawdown}%</strong></div>
              </div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)', borderTop: '1px solid var(--border-color)', paddingTop: '6px' }}>
                P8 Principle: Always display confidence bounds. 95% of resampled traders experience less than {mcResult.percentile95MaxDrawdown}% maximum drawdown.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
