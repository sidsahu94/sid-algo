import React, { useState, useEffect, useRef } from 'react';
import { Chart } from '../Chart/Chart.jsx';

export function ReplayView({ candles = [], symbol = 'BTCUSDT', timeframe = '1m' }) {
  const [currentIdx, setCurrentIdx] = useState(30);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [position, setPosition] = useState(null);
  const [mae, setMae] = useState(0);
  const [mfe, setMfe] = useState(0);
  const [closedTrades, setClosedTrades] = useState([]);

  const totalBars = candles.length || 100;
  const activeCandles = candles.slice(0, Math.min(totalBars, currentIdx + 1));
  const currentBar = activeCandles[activeCandles.length - 1];

  // Auto-play timer
  useEffect(() => {
    let interval;
    if (isPlaying && currentIdx < totalBars - 1) {
      interval = setInterval(() => {
        setCurrentIdx(prev => {
          if (prev >= totalBars - 1) {
            setIsPlaying(false);
            return prev;
          }
          return prev + 1;
        });
      }, 1000 / speed);
    }
    return () => clearInterval(interval);
  }, [isPlaying, currentIdx, totalBars, speed]);

  // Update MAE / MFE for open position
  useEffect(() => {
    if (!position || !currentBar) return;
    const price = currentBar.close;
    const isLong = position.side === 'BUY';
    const diff = isLong ? price - position.entryPrice : position.entryPrice - price;
    const rDiff = diff / Math.max(1e-4, position.risk);

    setMae(prev => Math.min(prev, rDiff));
    setMfe(prev => Math.max(prev, rDiff));
  }, [currentIdx, position, currentBar]);

  const handleOpenTrade = (side) => {
    if (!currentBar) return;
    const entryPrice = currentBar.close;
    const slDistance = entryPrice * 0.005;
    const stopLoss = side === 'BUY' ? entryPrice - slDistance : entryPrice + slDistance;
    const takeProfit = side === 'BUY' ? entryPrice + (slDistance * 2) : entryPrice - (slDistance * 2);

    setPosition({
      id: Date.now(),
      symbol,
      side,
      entryPrice,
      stopLoss,
      takeProfit,
      risk: slDistance,
      entryBar: currentIdx
    });
    setMae(0);
    setMfe(0);
  };

  const handleCloseTrade = () => {
    if (!position || !currentBar) return;
    const exitPrice = currentBar.close;
    const isLong = position.side === 'BUY';
    const diff = isLong ? exitPrice - position.entryPrice : position.entryPrice - exitPrice;
    const rMultiple = Number((diff / Math.max(1e-4, position.risk)).toFixed(2));

    setClosedTrades(prev => [
      ...prev,
      {
        ...position,
        exitPrice,
        exitBar: currentIdx,
        rMultiple,
        mae: Number(mae.toFixed(2)),
        mfe: Number(mfe.toFixed(2))
      }
    ]);
    setPosition(null);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--bg-primary)' }}>
      {/* Replay Scrubber & Control Bar */}
      <div style={{ padding: '10px 16px', background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
        {/* Playback Buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            onClick={() => setCurrentIdx(Math.max(10, currentIdx - 1))}
            className="replay-btn"
            style={{ padding: '6px 12px', background: 'var(--bg-card)', border: '1px solid var(--border-color)', color: '#fff', borderRadius: '4px', cursor: 'pointer' }}
          >
            ◀ Step Back
          </button>
          <button
            onClick={() => setIsPlaying(!isPlaying)}
            style={{
              padding: '6px 16px',
              background: isPlaying ? 'var(--accent-amber)' : 'var(--accent-cyan)',
              color: '#000',
              border: 'none',
              borderRadius: '4px',
              fontWeight: 700,
              cursor: 'pointer'
            }}
          >
            {isPlaying ? '❚❚ Pause' : '▶ Play'}
          </button>
          <button
            onClick={() => setCurrentIdx(Math.min(totalBars - 1, currentIdx + 1))}
            style={{ padding: '6px 12px', background: 'var(--bg-card)', border: '1px solid var(--border-color)', color: '#fff', borderRadius: '4px', cursor: 'pointer' }}
          >
            Step Forward ▶
          </button>
        </div>

        {/* Speed Selector */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px' }}>
          <span style={{ color: 'var(--text-muted)' }}>Speed:</span>
          {[0.5, 1, 2, 5].map(s => (
            <button
              key={s}
              onClick={() => setSpeed(s)}
              style={{
                padding: '3px 8px',
                borderRadius: '3px',
                border: 'none',
                background: speed === s ? 'var(--accent-cyan)' : 'var(--bg-card)',
                color: speed === s ? '#000' : 'var(--text-muted)',
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              {s}x
            </button>
          ))}
        </div>

        {/* Bar Index Scrubber */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: '200px' }}>
          <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
            Bar {currentIdx + 1} / {totalBars}
          </span>
          <input
            type="range"
            min={10}
            max={Math.max(10, totalBars - 1)}
            value={currentIdx}
            onChange={(e) => setCurrentIdx(Number(e.target.value))}
            style={{ flex: 1, accentColor: 'var(--accent-cyan)' }}
          />
        </div>

        <div className="badge badge-synthetic" style={{ fontSize: '11px' }}>
          PIT FREEZE: NO LOOKAHEAD
        </div>
      </div>

      {/* Main Content Area */}
      <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
        {/* Left: Isolated Chart */}
        <div style={{ flex: 1, position: 'relative' }}>
          <Chart
            symbol={symbol}
            timeframe={timeframe}
            candles={activeCandles}
            overlays={{ ema: true, bollinger: false }}
            dataMode="REPLAY"
          />
        </div>

        {/* Right: Manual Trade Execution & MAE/MFE Tracker */}
        <div style={{ width: '320px', background: 'var(--bg-secondary)', borderLeft: '1px solid var(--border-color)', padding: '16px', display: 'flex', flexDirection: 'column', gap: '14px', overflowY: 'auto' }}>
          <div className="card">
            <h3 style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '10px' }}>
              Manual Replay Execution
            </h3>

            {!position ? (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <button
                  onClick={() => handleOpenTrade('BUY')}
                  style={{ padding: '10px', background: 'rgba(16, 185, 129, 0.2)', border: '1px solid #10b981', color: '#10b981', borderRadius: '4px', fontWeight: 700, cursor: 'pointer' }}
                >
                  BUY (LONG)
                </button>
                <button
                  onClick={() => handleOpenTrade('SELL')}
                  style={{ padding: '10px', background: 'rgba(239, 68, 68, 0.2)', border: '1px solid #ef4444', color: '#ef4444', borderRadius: '4px', fontWeight: 700, cursor: 'pointer' }}
                >
                  SELL (SHORT)
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ padding: '8px', background: 'rgba(0,0,0,0.3)', borderRadius: '4px', fontSize: '12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                    <span style={{ color: 'var(--text-muted)' }}>Position:</span>
                    <strong style={{ color: position.side === 'BUY' ? '#10b981' : '#ef4444' }}>{position.side} @ {position.entryPrice.toFixed(2)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                    <span style={{ color: 'var(--text-muted)' }}>MFE (Peak Run):</span>
                    <strong style={{ color: '#10b981' }}>+{mfe.toFixed(2)} R</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-muted)' }}>MAE (Max Drawdown):</span>
                    <strong style={{ color: '#ef4444' }}>{mae.toFixed(2)} R</strong>
                  </div>
                </div>

                <button
                  onClick={handleCloseTrade}
                  style={{ padding: '8px', background: 'var(--accent-amber)', color: '#000', border: 'none', borderRadius: '4px', fontWeight: 700, cursor: 'pointer' }}
                >
                  Close Position
                </button>
              </div>
            )}
          </div>

          {/* Closed Replay Trades Log */}
          <div className="card" style={{ flex: 1, minHeight: '150px' }}>
            <h4 style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '8px' }}>
              Replay Trade History ({closedTrades.length})
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {closedTrades.map((t, idx) => (
                <div key={idx} style={{ padding: '6px 8px', background: 'rgba(0,0,0,0.2)', borderRadius: '4px', fontSize: '11px', display: 'flex', justifyContent: 'space-between' }}>
                  <span>{t.side}</span>
                  <span style={{ color: t.rMultiple >= 0 ? '#10b981' : '#ef4444', fontWeight: 700 }}>
                    {t.rMultiple >= 0 ? `+${t.rMultiple}` : t.rMultiple} R
                  </span>
                </div>
              ))}
              {closedTrades.length === 0 && (
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                  No replay trades executed yet.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
