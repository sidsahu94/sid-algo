import React, { useRef, useEffect } from 'react';
import { calculateEMA, calculateBollingerBands } from '@trading-platform/engine';

export function Chart({ symbol, timeframe, candles, overlays, dataMode }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !candles || candles.length === 0) return;

    const ctx = canvas.getContext('2d');
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;

    // Handle high DPI
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    // Clear background
    ctx.fillStyle = '#0a0e17';
    ctx.fillRect(0, 0, width, height);

    const paddingRight = 65;
    const paddingBottom = 30;
    const chartWidth = width - paddingRight;
    const chartHeight = height - paddingBottom;

    // Calculate price bounds
    let minPrice = Infinity;
    let maxPrice = -Infinity;
    for (const c of candles) {
      if (c.low < minPrice) minPrice = c.low;
      if (c.high > maxPrice) maxPrice = c.high;
    }

    // Add padding to price range
    const priceRange = maxPrice - minPrice || 1;
    const paddedMin = minPrice - priceRange * 0.05;
    const paddedMax = maxPrice + priceRange * 0.05;
    const paddedRange = paddedMax - paddedMin;

    const priceToY = (p) => chartHeight - ((p - paddedMin) / paddedRange) * chartHeight;

    // Draw grid lines
    ctx.strokeStyle = '#161e2e';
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
      ctx.font = '11px JetBrains Mono';
      ctx.fillText(priceVal.toFixed(2), chartWidth + 6, y + 4);
    }

    // Candle layout
    const visibleCount = candles.length;
    const candleWidth = Math.max(3, (chartWidth / visibleCount) * 0.75);
    const stepX = chartWidth / visibleCount;

    // Draw Candles & Volume
    candles.forEach((c, i) => {
      const x = i * stepX + stepX / 2;
      const isUp = c.close >= c.open;
      const candleColor = isUp ? '#10b981' : '#ef4444';

      // 1. Wick
      ctx.strokeStyle = candleColor;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, priceToY(c.high));
      ctx.lineTo(x, priceToY(c.low));
      ctx.stroke();

      // 2. Body
      const yOpen = priceToY(c.open);
      const yClose = priceToY(c.close);
      const top = Math.min(yOpen, yClose);
      const bodyHeight = Math.max(2, Math.abs(yClose - yOpen));

      ctx.fillStyle = candleColor;
      ctx.fillRect(x - candleWidth / 2, top, candleWidth, bodyHeight);
    });

    // Draw Overlays
    const closes = candles.map(c => c.close);

    // EMA Overlay (20)
    if (overlays.ema) {
      const emaValues = calculateEMA(closes, 20);
      ctx.strokeStyle = '#06b6d4'; // Cyan
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      let started = false;

      for (let i = 0; i < emaValues.length; i++) {
        if (emaValues[i] !== null) {
          const x = i * stepX + stepX / 2;
          const y = priceToY(emaValues[i]);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
      }
      ctx.stroke();
    }

    // Bollinger Overlay
    if (overlays.bollinger) {
      const bb = calculateBollingerBands(closes, 20, 2);
      ctx.strokeStyle = 'rgba(139, 92, 246, 0.6)'; // Violet
      ctx.setLineDash([4, 4]);

      // Upper band
      ctx.beginPath();
      let upperStarted = false;
      for (let i = 0; i < bb.length; i++) {
        if (bb[i].upper !== null) {
          const x = i * stepX + stepX / 2;
          const y = priceToY(bb[i].upper);
          if (!upperStarted) { ctx.moveTo(x, y); upperStarted = true; }
          else ctx.lineTo(x, y);
        }
      }
      ctx.stroke();

      // Lower band
      ctx.beginPath();
      let lowerStarted = false;
      for (let i = 0; i < bb.length; i++) {
        if (bb[i].lower !== null) {
          const x = i * stepX + stepX / 2;
          const y = priceToY(bb[i].lower);
          if (!lowerStarted) { ctx.moveTo(x, y); lowerStarted = true; }
          else ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

  }, [candles, overlays]);

  const lastCandle = candles[candles.length - 1];

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* Top Chart Header Toolbar */}
      <div style={{ padding: '10px 16px', background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <h2 style={{ fontSize: '16px', fontWeight: 700, letterSpacing: '0.5px' }}>{symbol}</h2>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{timeframe}</span>
          {lastCandle && (
            <div style={{ display: 'flex', gap: '10px', fontSize: '12px', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
              <span>O: <strong style={{ color: '#fff' }}>{lastCandle.open}</strong></span>
              <span>H: <strong style={{ color: '#fff' }}>{lastCandle.high}</strong></span>
              <span>L: <strong style={{ color: '#fff' }}>{lastCandle.low}</strong></span>
              <span>C: <strong style={{ color: lastCandle.close >= lastCandle.open ? '#10b981' : '#ef4444' }}>{lastCandle.close}</strong></span>
            </div>
          )}
        </div>

        {/* Provenance Badge */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span className={dataMode === 'LIVE' ? 'badge badge-live' : 'badge badge-synthetic'}>
            <span className="pulse-dot"></span>
            {dataMode || 'SYNTHETIC'}
          </span>
        </div>
      </div>

      {/* Interactive Chart Canvas */}
      <div style={{ flex: 1, position: 'relative', width: '100%', minHeight: 0 }}>
        <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
      </div>
    </div>
  );
}
