import React, { useRef, useEffect, useState } from 'react';
import { calculateEMA, calculateBollingerBands, calculateRSI } from '@trading-platform/engine';

export function Chart({ symbol, timeframe, candles = [], overlays = {}, analysis = null, dataMode = 'LIVE' }) {
  const canvasRef = useRef(null);
  const [viewState, setViewState] = useState({ count: 90, offset: 0 });
  const [hoverIdx, setHoverIdx] = useState(null);
  const [mousePos, setMousePos] = useState(null);
  const dragRef = useRef({ dragging: false, startX: 0, startOffset: 0 });

  // Reset pan when symbol changes
  useEffect(() => {
    setViewState({ count: 90, offset: 0 });
    setHoverIdx(null);
  }, [symbol, timeframe]);

  const totalLen = candles.length;
  const visibleCount = Math.min(totalLen, Math.max(20, viewState.count));
  const maxOffset = Math.max(0, totalLen - visibleCount);
  const safeOffset = Math.min(maxOffset, Math.max(0, viewState.offset));
  const startIndex = Math.max(0, totalLen - visibleCount - safeOffset);
  const visibleCandles = candles.slice(startIndex, startIndex + visibleCount);

  // ResizeObserver so rotating mobile/tablet or resizing window crisp-redraws High-DPI canvas
  const [sizeRev, setSizeRev] = useState(0);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setSizeRev(v => v + 1));
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || visibleCandles.length === 0) return;

    const ctx = canvas.getContext('2d');
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width <= 0 || height <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    // Clear canvas
    ctx.fillStyle = '#070a10';
    ctx.fillRect(0, 0, width, height);

    const showRsi = Boolean(overlays.rsi);
    const paddingRight = 72;
    const paddingBottom = 24;
    const chartWidth = width - paddingRight;
    const rsiHeight = showRsi ? Math.min(110, Math.floor(height * 0.22)) : 0;
    const rsiGap = showRsi ? 12 : 0;
    const chartHeight = Math.max(120, height - paddingBottom - rsiHeight - rsiGap);

    // Precompute indicators across full candle series so EMA/BB/RSI have warm history
    const fullCloses = candles.map(c => c.close);
    const fullEma20 = overlays.ema ? calculateEMA(fullCloses, 20) : [];
    const fullEma50 = overlays.ema ? calculateEMA(fullCloses, Math.min(50, fullCloses.length)) : [];
    const fullBB = overlays.bollinger ? calculateBollingerBands(fullCloses, 20, 2) : [];
    const fullRsi = showRsi ? calculateRSI(fullCloses, 14) : [];

    // Price range over visible window (also include TP/SL if plan overlay active)
    let minPrice = Infinity;
    let maxPrice = -Infinity;
    let maxVol = 0;

    for (let i = 0; i < visibleCandles.length; i++) {
      const c = visibleCandles[i];
      if (c.low < minPrice) minPrice = c.low;
      if (c.high > maxPrice) maxPrice = c.high;
      if ((c.volume || 0) > maxVol) maxVol = c.volume || 0;
    }

    const plan = analysis?.signal?.tradePlan;
    if (overlays.plan && plan && plan.valid && safeOffset === 0) {
      // Gently include SL/TP if reasonably within 2x visible range
      const span = maxPrice - minPrice || 1;
      if (Math.abs(plan.stopLoss - minPrice) < span * 1.5) {
        minPrice = Math.min(minPrice, plan.stopLoss);
        maxPrice = Math.max(maxPrice, plan.stopLoss);
      }
      if (Math.abs(plan.takeProfit - maxPrice) < span * 1.5) {
        minPrice = Math.min(minPrice, plan.takeProfit);
        maxPrice = Math.max(maxPrice, plan.takeProfit);
      }
    }

    const priceRange = maxPrice - minPrice || 1;
    const paddedMin = minPrice - priceRange * 0.08;
    const paddedMax = maxPrice + priceRange * 0.08;
    const paddedRange = paddedMax - paddedMin;
    const precision = analysis?.precision ?? (paddedMax > 500 ? 2 : paddedMax < 5 ? 4 : 2);

    const priceToY = (p) => chartHeight - ((p - paddedMin) / paddedRange) * chartHeight;
    const stepX = chartWidth / visibleCandles.length;
    const candleWidth = Math.max(2, stepX * 0.7);

    // 1. Horizontal Price Grid
    ctx.strokeStyle = '#131926';
    ctx.lineWidth = 1;
    const gridSteps = 5;
    for (let i = 0; i <= gridSteps; i++) {
      const y = (chartHeight / gridSteps) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(chartWidth, y);
      ctx.stroke();

      const priceVal = paddedMax - (paddedRange / gridSteps) * i;
      ctx.fillStyle = '#64748b';
      ctx.font = '11px JetBrains Mono, monospace';
      ctx.fillText(priceVal.toFixed(precision), chartWidth + 6, y + 4);
    }

    // 2. SMC Zones (Order Blocks, FVGs, Liquidity EQH/EQL)
    if (overlays.smc && analysis?.smc) {
      // Order Blocks
      for (const ob of analysis.smc.orderBlocks || []) {
        const zHigh = ob.zone?.high ?? ob.high;
        const zLow = ob.zone?.low ?? ob.low;
        if (zHigh == null || zLow == null) continue;
        const yTop = Math.max(0, Math.min(chartHeight, priceToY(zHigh)));
        const yBot = Math.max(0, Math.min(chartHeight, priceToY(zLow)));
        const isBull = ob.direction === 'bull' || ob.type === 'BULLISH_OB';
        ctx.fillStyle = isBull ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)';
        ctx.fillRect(0, yTop, chartWidth, Math.max(3, yBot - yTop));
        ctx.strokeStyle = isBull ? 'rgba(16, 185, 129, 0.45)' : 'rgba(239, 68, 68, 0.45)';
        ctx.lineWidth = 1;
        ctx.strokeRect(0, yTop, chartWidth, Math.max(3, yBot - yTop));

        ctx.fillStyle = isBull ? '#34d399' : '#f87171';
        ctx.font = '9px Inter, sans-serif';
        ctx.fillText(`${isBull ? 'Bull OB' : 'Bear OB'} [${ob.state}]`, 8, yTop + 11);
      }

      // Fair Value Gaps (FVG)
      for (const fvg of analysis.smc.fvgs || []) {
        const fTop = fvg.zone?.high ?? fvg.top;
        const fBot = fvg.zone?.low ?? fvg.bottom;
        if (fTop == null || fBot == null) continue;
        const yTop = Math.max(0, Math.min(chartHeight, priceToY(fTop)));
        const yBot = Math.max(0, Math.min(chartHeight, priceToY(fBot)));
        const isBull = fvg.direction === 'bull' || fvg.type === 'BULLISH_FVG';
        ctx.fillStyle = isBull ? 'rgba(6, 182, 212, 0.10)' : 'rgba(139, 92, 246, 0.10)';
        ctx.fillRect(chartWidth * 0.35, yTop, chartWidth * 0.65, Math.max(2, yBot - yTop));
      }

      // Liquidity Pools (EQH / EQL)
      ctx.setLineDash([3, 4]);
      for (const pool of analysis.smc.liquidityPools || []) {
        const y = priceToY(pool.price);
        if (y < 0 || y > chartHeight) continue;
        const isEqh = pool.type === 'EQUAL_HIGHS' || pool.type === 'EQH';
        ctx.strokeStyle = isEqh ? '#f59e0b' : '#22d3ee';
        ctx.beginPath();
        ctx.moveTo(chartWidth * 0.4, y);
        ctx.lineTo(chartWidth, y);
        ctx.stroke();
        ctx.fillStyle = isEqh ? '#fbbf24' : '#22d3ee';
        ctx.font = '9px JetBrains Mono, monospace';
        ctx.fillText(isEqh ? 'EQH' : 'EQL', chartWidth - 34, y - 3);
      }
      ctx.setLineDash([]);
    }

    // 3. Opening Range Breakout Levels (day-trader-skill ORB)
    const orb = analysis?.dayTrader?.orb;
    if (overlays.orb && orb && orb.orHigh != null && orb.orLow != null) {
      const yOrH = priceToY(orb.orHigh);
      const yOrL = priceToY(orb.orLow);
      if (yOrH >= 0 && yOrH <= chartHeight && yOrL >= 0 && yOrL <= chartHeight) {
        ctx.fillStyle = 'rgba(245, 158, 11, 0.05)';
        ctx.fillRect(0, yOrH, chartWidth, Math.max(2, yOrL - yOrH));
      }
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.7)';
      ctx.beginPath();
      if (yOrH >= 0 && yOrH <= chartHeight) {
        ctx.moveTo(0, yOrH);
        ctx.lineTo(chartWidth, yOrH);
      }
      if (yOrL >= 0 && yOrL <= chartHeight) {
        ctx.moveTo(0, yOrL);
        ctx.lineTo(chartWidth, yOrL);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 4. Trade Plan Projection Box (Entry / Stop Loss / Take Profit)
    if (overlays.plan && plan && plan.valid) {
      const yEntry = priceToY(plan.entry);
      const ySL = priceToY(plan.stopLoss);
      const yTP = priceToY(plan.takeProfit);
      const zoneLeft = chartWidth * 0.72;
      const zoneW = chartWidth - zoneLeft;

      // Profit Zone Green Tint
      ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
      ctx.fillRect(zoneLeft, Math.min(yEntry, yTP), zoneW, Math.abs(yTP - yEntry));

      // Loss Zone Red Tint
      ctx.fillStyle = 'rgba(239, 68, 68, 0.14)';
      ctx.fillRect(zoneLeft, Math.min(yEntry, ySL), zoneW, Math.abs(ySL - yEntry));

      const drawLevelLine = (y, color, text) => {
        if (y < 0 || y > chartHeight) return;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(zoneLeft, y);
        ctx.lineTo(chartWidth, y);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = color;
        ctx.fillRect(chartWidth + 2, y - 8, paddingRight - 4, 16);
        ctx.fillStyle = '#030712';
        ctx.font = 'bold 10px JetBrains Mono, monospace';
        ctx.fillText(text, chartWidth + 6, y + 3);
      };

      drawLevelLine(yTP, '#10b981', `TP ${plan.takeProfit.toFixed(precision)}`);
      drawLevelLine(yEntry, '#06b6d4', `EN ${plan.entry.toFixed(precision)}`);
      drawLevelLine(ySL, '#ef4444', `SL ${plan.stopLoss.toFixed(precision)}`);
    }

    // 5. Volume Histogram (bottom 15% of main chart)
    if (maxVol > 0) {
      const volMaxH = chartHeight * 0.16;
      visibleCandles.forEach((c, i) => {
        const x = i * stepX + stepX / 2;
        const h = ((c.volume || 0) / maxVol) * volMaxH;
        const isUp = c.close >= c.open;
        ctx.fillStyle = isUp ? 'rgba(16, 185, 129, 0.22)' : 'rgba(239, 68, 68, 0.22)';
        ctx.fillRect(x - candleWidth / 2, chartHeight - h, candleWidth, h);
      });
    }

    // 6. Candlesticks
    visibleCandles.forEach((c, i) => {
      const x = i * stepX + stepX / 2;
      const isUp = c.close >= c.open;
      const color = isUp ? '#10b981' : '#ef4444';

      ctx.strokeStyle = color;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(x, priceToY(c.high));
      ctx.lineTo(x, priceToY(c.low));
      ctx.stroke();

      const yOpen = priceToY(c.open);
      const yClose = priceToY(c.close);
      const top = Math.min(yOpen, yClose);
      const bodyHeight = Math.max(1.5, Math.abs(yClose - yOpen));
      ctx.fillStyle = color;
      ctx.fillRect(x - candleWidth / 2, top, candleWidth, bodyHeight);
    });

    // 7. Moving Average & Bollinger Overlays
    if (overlays.ema) {
      const drawSeries = (arr, color, dash = []) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.setLineDash(dash);
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < visibleCandles.length; i++) {
          const val = arr[startIndex + i];
          if (val !== null && val !== undefined) {
            const x = i * stepX + stepX / 2;
            const y = priceToY(val);
            if (!started) { ctx.moveTo(x, y); started = true; }
            else ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
        ctx.setLineDash([]);
      };
      drawSeries(fullEma20, '#06b6d4');
      drawSeries(fullEma50, '#f59e0b', [4, 3]);
    }

    if (overlays.bollinger) {
      ctx.strokeStyle = 'rgba(139, 92, 246, 0.65)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ['upper', 'lower'].forEach((bandKey) => {
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < visibleCandles.length; i++) {
          const val = fullBB[startIndex + i]?.[bandKey];
          if (val !== null && val !== undefined) {
            const x = i * stepX + stepX / 2;
            const y = priceToY(val);
            if (!started) { ctx.moveTo(x, y); started = true; }
            else ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
      });
      ctx.setLineDash([]);
    }

    // 8. Synchronized RSI(14) Sub-Panel
    if (showRsi) {
      const rsiTop = chartHeight + rsiGap;
      ctx.fillStyle = '#0a0e17';
      ctx.fillRect(0, rsiTop, chartWidth, rsiHeight);
      ctx.strokeStyle = '#1f293d';
      ctx.strokeRect(0, rsiTop, chartWidth, rsiHeight);

      const rsiToY = (r) => rsiTop + rsiHeight - (r / 100) * rsiHeight;

      // 70 / 30 reference levels
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.35)';
      ctx.beginPath();
      ctx.moveTo(0, rsiToY(70));
      ctx.lineTo(chartWidth, rsiToY(70));
      ctx.stroke();

      ctx.strokeStyle = 'rgba(16, 185, 129, 0.35)';
      ctx.beginPath();
      ctx.moveTo(0, rsiToY(30));
      ctx.lineTo(chartWidth, rsiToY(30));
      ctx.stroke();
      ctx.setLineDash([]);

      // RSI Line
      ctx.strokeStyle = '#a78bfa';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      let rsiStarted = false;
      for (let i = 0; i < visibleCandles.length; i++) {
        const val = fullRsi[startIndex + i];
        if (val !== null && val !== undefined) {
          const x = i * stepX + stepX / 2;
          const y = rsiToY(val);
          if (!rsiStarted) { ctx.moveTo(x, y); rsiStarted = true; }
          else ctx.lineTo(x, y);
        }
      }
      ctx.stroke();

      // Label
      const latestRsi = fullRsi[fullRsi.length - 1];
      ctx.fillStyle = '#a78bfa';
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.fillText(`RSI(14): ${latestRsi ? latestRsi.toFixed(1) : '--'}`, 8, rsiTop + 13);
      ctx.fillStyle = '#64748b';
      ctx.fillText('70', chartWidth + 6, rsiToY(70) + 3);
      ctx.fillText('30', chartWidth + 6, rsiToY(30) + 3);
    }

    // 9. Time Axis Labels
    ctx.fillStyle = '#64748b';
    ctx.font = '10px JetBrains Mono, monospace';
    const timeStep = Math.max(1, Math.floor(visibleCandles.length / 6));
    for (let i = 0; i < visibleCandles.length; i += timeStep) {
      const c = visibleCandles[i];
      const x = i * stepX + stepX / 2;
      const d = new Date(c.timestamp);
      const label = timeframe === '1D' || timeframe === '1W'
        ? d.toISOString().slice(5, 10)
        : d.toTimeString().slice(0, 5);
      ctx.fillText(label, x - 14, height - 6);
    }

    // 10. Interactive Crosshair
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < visibleCandles.length && mousePos) {
      const x = hoverIdx * stepX + stepX / 2;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;

      // Vertical line
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height - paddingBottom);
      ctx.stroke();

      // Horizontal line if inside main chart
      if (mousePos.y >= 0 && mousePos.y <= chartHeight) {
        ctx.beginPath();
        ctx.moveTo(0, mousePos.y);
        ctx.lineTo(chartWidth, mousePos.y);
        ctx.stroke();

        const hoverPrice = paddedMax - (mousePos.y / chartHeight) * paddedRange;
        ctx.fillStyle = '#334155';
        ctx.fillRect(chartWidth + 1, mousePos.y - 9, paddingRight - 2, 18);
        ctx.fillStyle = '#f8fafc';
        ctx.font = '10px JetBrains Mono, monospace';
        ctx.fillText(hoverPrice.toFixed(precision), chartWidth + 6, mousePos.y + 3);
      }
      ctx.setLineDash([]);
    }
  }, [candles, visibleCandles, overlays, analysis, hoverIdx, mousePos, startIndex, safeOffset, timeframe, sizeRev]);

  const handleTouchStart = (e) => {
    if (e.touches && e.touches.length === 1) {
      dragRef.current = { dragging: true, startX: e.touches[0].clientX, startOffset: safeOffset };
    }
  };

  const handleTouchMove = (e) => {
    const canvas = canvasRef.current;
    if (!canvas || !dragRef.current.dragging || !e.touches || e.touches.length !== 1) return;
    const rect = canvas.getBoundingClientRect();
    const chartW = rect.width - 72;
    const dx = e.touches[0].clientX - dragRef.current.startX;
    const barShift = Math.round(dx / Math.max(4, chartW / Math.max(1, visibleCandles.length)));
    setViewState(prev => ({
      ...prev,
      offset: Math.min(maxOffset, Math.max(0, dragRef.current.startOffset + barShift))
    }));
  };

  const handleTouchEnd = () => {
    dragRef.current.dragging = false;
  };

  const handleWheel = (e) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? 10 : -10;
    setViewState(prev => ({
      ...prev,
      count: Math.min(200, Math.max(20, prev.count + delta))
    }));
  };

  const handleMouseMove = (e) => {
    const canvas = canvasRef.current;
    if (!canvas || visibleCandles.length === 0) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setMousePos({ x, y });

    const chartW = rect.width - 72;
    if (x >= 0 && x <= chartW) {
      const idx = Math.floor((x / chartW) * visibleCandles.length);
      setHoverIdx(Math.min(visibleCandles.length - 1, Math.max(0, idx)));
    } else {
      setHoverIdx(null);
    }

    if (dragRef.current.dragging) {
      const dx = e.clientX - dragRef.current.startX;
      const barShift = Math.round(dx / Math.max(4, chartW / visibleCandles.length));
      setViewState(prev => ({
        ...prev,
        offset: Math.min(maxOffset, Math.max(0, dragRef.current.startOffset + barShift))
      }));
    }
  };

  const inspectedCandle = hoverIdx !== null && visibleCandles[hoverIdx]
    ? visibleCandles[hoverIdx]
    : visibleCandles[visibleCandles.length - 1];

  const prec = analysis?.precision ?? (inspectedCandle?.close > 500 ? 2 : inspectedCandle?.close < 5 ? 4 : 2);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* Top OHLCV Bar */}
      <div style={{ padding: '7px 16px', background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <h2 style={{ fontSize: '15px', fontWeight: 700, letterSpacing: '0.4px' }}>{symbol}</h2>
          <span style={{ fontSize: '11px', color: 'var(--accent-cyan)', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>{timeframe}</span>
          {inspectedCandle && (
            <div style={{ display: 'flex', gap: '10px', fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
              <span>O: <strong style={{ color: '#fff' }}>{inspectedCandle.open?.toFixed(prec)}</strong></span>
              <span>H: <strong style={{ color: '#fff' }}>{inspectedCandle.high?.toFixed(prec)}</strong></span>
              <span>L: <strong style={{ color: '#fff' }}>{inspectedCandle.low?.toFixed(prec)}</strong></span>
              <span>C: <strong style={{ color: inspectedCandle.close >= inspectedCandle.open ? '#10b981' : '#ef4444' }}>{inspectedCandle.close?.toFixed(prec)}</strong></span>
              <span>Vol: <strong style={{ color: '#cbd5e1' }}>{Math.round(inspectedCandle.volume || 0).toLocaleString()}</strong></span>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {safeOffset > 0 && (
            <button
              className="btn"
              style={{ padding: '2px 8px', fontSize: '10px' }}
              onClick={() => setViewState({ count: 90, offset: 0 })}
            >
              Reset View
            </button>
          )}
          <span className={dataMode === 'LIVE' ? 'badge badge-live' : 'badge badge-synthetic'}>
            <span className="pulse-dot"></span>
            {dataMode}
          </span>
        </div>
      </div>

      {/* Interactive Canvas */}
      <div style={{ flex: 1, position: 'relative', width: '100%', minHeight: 0 }}>
        <canvas
          ref={canvasRef}
          onWheel={handleWheel}
          onMouseDown={(e) => {
            dragRef.current = { dragging: true, startX: e.clientX, startOffset: safeOffset };
          }}
          onMouseUp={() => { dragRef.current.dragging = false; }}
          onMouseLeave={() => {
            dragRef.current.dragging = false;
            setHoverIdx(null);
          }}
          onMouseMove={handleMouseMove}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onDoubleClick={() => setViewState({ count: 90, offset: 0 })}
          style={{ width: '100%', height: '100%', display: 'block', cursor: 'crosshair', touchAction: 'none' }}
        />
      </div>
    </div>
  );
}
