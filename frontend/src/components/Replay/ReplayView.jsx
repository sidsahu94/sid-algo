import React, { useState, useEffect, useMemo } from 'react';
import { AlgoAnalyzer, ReplayEngine } from '@trading-platform/engine';
import { getSymbolSpec } from '@trading-platform/shared';
import { Chart } from '../Chart/Chart.jsx';

export function ReplayView({ candles = [], symbol = 'BTCUSDT', timeframe = '5m', onNotice }) {
  const prec = getSymbolSpec(symbol)?.pricePrecision ?? 2;
  const [replayVersion, setReplayVersion] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [riskPct, setRiskPct] = useState(1.0);
  const [customSlDistPct, setCustomSlDistPct] = useState(0.5);
  const [customTpR, setCustomTpR] = useState(2.0);
  const [savingId, setSavingId] = useState(null);

  // Snapshot historical bars on mount/symbol/tf change so streaming live candle closes never reset active replay
  const initialCleanRef = React.useRef([]);
  const [sessionSeedKey, setSessionSeedKey] = useState(`${symbol}:${timeframe}`);
  const engine = useMemo(() => {
    const clean = candles.filter(b => b.state !== 'FORMING');
    initialCleanRef.current = clean;
    const re = new ReplayEngine(symbol, timeframe, clean, 10000);
    if (clean.length > 35) re.reset(35);
    return re;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, timeframe, sessionSeedKey, candles.length === 0]);

  const activeCandles = useMemo(() => {
    void replayVersion;
    return engine.getCurrentView().getBars();
  }, [engine, replayVersion]);

  const currentBar = activeCandles[activeCandles.length - 1];

  // Live Point-in-Time AlgoAnalyzer at the active Replay timestamp
  const pitAnalysis = useMemo(() => {
    if (activeCandles.length < 25) return null;
    return AlgoAnalyzer.analyze({
      symbol,
      timeframe,
      bars: activeCandles,
      accountBalance: engine.balance,
      riskPct,
      dataHealth: 100,
      dataMode: 'REPLAY'
    });
  }, [activeCandles, symbol, timeframe, engine.balance, riskPct]);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = setInterval(() => {
      const moved = engine.stepForward();
      setReplayVersion(v => v + 1);
      if (!moved) setIsPlaying(false);
    }, 1000 / speed);
    return () => clearInterval(timer);
  }, [isPlaying, speed, engine]);

  const handleOpenTrade = (side) => {
    if (!currentBar) return;
    const entry = currentBar.close;
    const dist = entry * (Number(customSlDistPct) / 100);
    const sl = side === 'BUY' ? entry - dist : entry + dist;
    const tp = side === 'BUY' ? entry + dist * Number(customTpR) : entry - dist * Number(customTpR);
    engine.placeOrder({
      direction: side,
      entry,
      stopLoss: sl,
      takeProfit: tp,
      lots: 0.1,
      decisionSnapshot: pitAnalysis?.signal || null
    });
    setReplayVersion(v => v + 1);
  };

  const handleCloseManual = (posId) => {
    engine.closePosition(posId);
    setReplayVersion(v => v + 1);
  };

  const handleSaveToJournal = async (t) => {
    setSavingId(t.id);
    try {
      const res = await fetch('/api/trades', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: t.symbol,
          side: t.direction,
          entryPrice: t.entryPrice,
          exitPrice: t.exitPrice,
          stopLoss: t.stopLoss,
          takeProfit: t.takeProfit,
          lots: t.lots,
          pnl: t.pnl,
          rMultiple: t.rMultiple,
          source: 'REPLAY',
          notes: `PIT Replay trade (${timeframe}) MAE=${t.mae?.toFixed(2)} MFE=${t.mfe?.toFixed(2)}`
        })
      });
      if (!res.ok) throw new Error('Save failed');
      onNotice?.(`Saved Replay trade on ${t.symbol} to Journal`, 'success');
    } catch (err) {
      onNotice?.(err.message, 'error');
    } finally {
      setSavingId(null);
    }
  };

  const openPos = engine.openPositions[0] || null;
  const totalBars = engine.allCandles.length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--bg-primary)' }}>
      {/* Replay Control Bar */}
      <div style={{ padding: '10px 14px', background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <button
            onClick={() => { engine.stepBackward(); setReplayVersion(v => v + 1); }}
            className="btn"
          >
            Step Back
          </button>
          <button
            onClick={() => setIsPlaying(!isPlaying)}
            className="btn btn-primary"
          >
            {isPlaying ? 'Pause' : 'Play'}
          </button>
          <button
            onClick={() => { engine.stepForward(); setReplayVersion(v => v + 1); }}
            className="btn"
          >
            Step Forward
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px' }}>
          {[0.5, 1, 2, 5].map(s => (
            <button
              key={s}
              type="button"
              onClick={() => setSpeed(s)}
              className={speed === s ? 'btn btn-primary' : 'btn'}
              style={{ minHeight: '28px', padding: '4px 8px', fontSize: '11px' }}
            >
              {s}x
            </button>
          ))}
        </div>

        <div className="mono" style={{ fontSize: '11px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
          Bar {engine.visibleCandleCount} / {totalBars} · Balance <strong style={{ color: 'var(--accent-green)' }}>${engine.balance.toLocaleString()}</strong>
        </div>

        <span className="badge badge-synthetic">PIT Replay · No Lookahead</span>
      </div>

      {/* Main Responsive Split Area */}
      <div className="replay-layout" style={{ flex: 1, minHeight: '420px' }}>
        <div style={{ minHeight: '380px', height: '100%', position: 'relative' }}>
          <Chart
            symbol={symbol}
            timeframe={timeframe}
            candles={activeCandles}
            overlays={{ ema: true, smc: true, sr: true, plan: true, rsi: true }}
            analysis={pitAnalysis}
            dataMode="REPLAY"
          />
        </div>

        <div style={{ background: 'var(--bg-secondary)', borderLeft: '1px solid var(--border-color)', padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px', overflowY: 'auto' }}>
          {/* Point-in-Time Engine Signal Telemetry */}
          {pitAnalysis && (
            <div className="card" style={{ fontSize: '11px' }}>
              <div style={{ color: 'var(--accent-cyan)', fontWeight: 700, marginBottom: '4px' }}>
                REPLAY ALGO ENGINE • {pitAnalysis.signal.state} ({pitAnalysis.signal.score}/100)
              </div>
              <div>Trend: <strong>{pitAnalysis.structure.trend}</strong> | RSI: <strong>{pitAnalysis.indicators.rsi14}</strong></div>
            </div>
          )}

          {/* Execution Panel */}
          <div className="card">
            <h3 style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '8px' }}>
              Bar-by-bar execution (High/Low SL/TP)
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginBottom: '8px', fontSize: '11px' }}>
              <label>SL % <input type="number" step="0.1" className="mono" value={customSlDistPct} onChange={e => setCustomSlDistPct(e.target.value)} style={{ width: '100%', padding: '5px 6px', background: 'var(--bg-primary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '4px' }} /></label>
              <label>Target R <input type="number" step="0.5" className="mono" value={customTpR} onChange={e => setCustomTpR(e.target.value)} style={{ width: '100%', padding: '5px 6px', background: 'var(--bg-primary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '4px' }} /></label>
            </div>

            {!openPos ? (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <button type="button" onClick={() => handleOpenTrade('BUY')} style={{ padding: '9px', background: 'rgba(32,201,151,0.16)', border: '1px solid var(--accent-green)', color: 'var(--accent-green)', borderRadius: '6px', fontWeight: 600, cursor: 'pointer', touchAction: 'manipulation' }}>
                  BUY
                </button>
                <button type="button" onClick={() => handleOpenTrade('SELL')} style={{ padding: '9px', background: 'rgba(240,100,100,0.16)', border: '1px solid var(--accent-red)', color: 'var(--accent-red)', borderRadius: '6px', fontWeight: 600, cursor: 'pointer', touchAction: 'manipulation' }}>
                  SELL
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px' }}>
                <div className="mono" style={{ padding: '8px', background: 'var(--bg-primary)', borderRadius: '6px' }}>
                  <div><strong>{openPos.direction}</strong> @ {openPos.entryPrice}</div>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>SL {openPos.stopLoss?.toFixed(prec)} · TP {openPos.takeProfit?.toFixed(prec)}</div>
                  <div style={{ fontSize: '11px' }}>MAE {openPos.mae?.toFixed(prec)} · MFE {openPos.mfe?.toFixed(prec)}</div>
                </div>
                <button type="button" onClick={() => handleCloseManual(openPos.id)} className="btn" style={{ background: 'var(--accent-gold)', color: 'var(--on-accent)', border: 'none', fontWeight: 600 }}>
                  Close at Market
                </button>
              </div>
            )}
          </div>

          <div className="card" style={{ flex: 1, overflowY: 'auto' }}>
            <h4 style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '8px' }}>
              Closed replay trades ({engine.closedTrades.length})
            </h4>
            {engine.closedTrades.map(t => (
              <div key={t.id} style={{ padding: '6px 8px', background: 'var(--bg-primary)', borderRadius: '6px', marginBottom: '6px', fontSize: '11px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div className="mono">
                  <strong>{t.direction}</strong> <span style={{ color: (t.pnl || 0) >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>${t.pnl} ({t.rMultiple}R)</span>
                </div>
                <button type="button" onClick={() => handleSaveToJournal(t)} disabled={savingId === t.id} className="btn" style={{ minHeight: '24px', padding: '2px 8px', fontSize: '10px' }}>
                  {savingId === t.id ? 'Saving…' : 'Save Journal'}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
