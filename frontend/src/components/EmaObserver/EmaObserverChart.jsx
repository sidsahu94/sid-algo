import React, { useRef, useEffect, useState, useMemo } from 'react';
import { getSymbolSpec, TIMEFRAME_MS } from '@trading-platform/shared';

function markerColor(evt) {
  if (!evt) return '#94a3b8';
  if (evt.state === 'FAILED' || evt.state === 'INVALIDATED') return '#f59e0b';
  if (evt.category === 'MAGNETIC_LINE') return '#38bdf8';
  if (evt.rejectionDirection === 'BULLISH' || evt.eventType?.includes('BULLISH') || evt.eventType?.includes('ABOVE')) return '#20c997';
  if (evt.rejectionDirection === 'BEARISH' || evt.eventType?.includes('BEARISH') || evt.eventType?.includes('BELOW')) return '#ef4444';
  return '#d6b46a';
}

function markerGlyph(evt) {
  if (!evt) return '•';
  if (evt.state === 'FAILED' || evt.state === 'INVALIDATED') return 'X';
  if (evt.eventType?.includes('REJECTION')) return evt.rejectionDirection === 'BEARISH' ? '▼' : '▲';
  if (evt.eventType?.includes('CROSS')) return '◆';
  if (evt.eventType?.includes('TOUCH')) return '◎';
  return '•';
}

export function EmaObserverChart({
  symbol,
  timeframe,
  candles = [],
  ema10Series = [],
  ema200Series = [],
  markers = [],
  snapshot = null,
  ema200WarmingUp = false,
  barsCount = 0,
  selectedMarkerId = null,
  onSelectMarker
}) {
  const baseCanvasRef = useRef(null);
  const overlayCanvasRef = useRef(null);
  const [viewState, setViewState] = useState({ count: 95, offset: 0 });
  const [hoverState, setHoverState] = useState({ idx: null, pos: null });
  const [sizeRev, setSizeRev] = useState(0);
  const [clockTick, setClockTick] = useState(0);
  const dragRef = useRef({ dragging: false, startX: 0, startOffset: 0, pinchDist: null, startCount: 95 });
  const rafRef = useRef(null);

  const precision = getSymbolSpec(symbol || '')?.pricePrecision ?? 2;

  useEffect(() => {
    setViewState({ count: 95, offset: 0 });
    setHoverState({ idx: null, pos: null });
  }, [symbol, timeframe]);

  useEffect(() => {
    const canvas = baseCanvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => setSizeRev((v) => v + 1));
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return undefined;
    const onWheelNative = (e) => {
      e.preventDefault();
      const delta = e.deltaY > 0 ? 10 : -10;
      setViewState((prev) => ({
        ...prev,
        count: Math.min(260, Math.max(20, prev.count + delta))
      }));
    };
    canvas.addEventListener('wheel', onWheelNative, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheelNative);
  }, []);

  const totalLen = candles.length;
  const visibleCount = Math.min(totalLen, Math.max(20, viewState.count));
  const maxOffset = Math.max(0, totalLen - visibleCount);
  const safeOffset = Math.min(maxOffset, Math.max(0, viewState.offset));
  const rightPadSlots = safeOffset === 0 ? 2 : 0;
  const startIndex = Math.max(0, totalLen - visibleCount - safeOffset);

  useEffect(() => {
    if (safeOffset !== 0) return undefined;
    const t = setInterval(() => setClockTick((v) => (v + 1) % 60), 1000);
    return () => clearInterval(t);
  }, [safeOffset]);

  const visibleCandles = useMemo(
    () => candles.slice(startIndex, startIndex + visibleCount),
    [candles, startIndex, visibleCount]
  );
  const visibleEma10 = useMemo(
    () => ema10Series.slice(startIndex, startIndex + visibleCount),
    [ema10Series, startIndex, visibleCount]
  );
  const visibleEma200 = useMemo(
    () => ema200Series.slice(startIndex, startIndex + visibleCount),
    [ema200Series, startIndex, visibleCount]
  );

  // Exact timestamp-matched marker lookup map
  const markerByBarIdx = useMemo(() => {
    const map = new Map();
    if (visibleCandles.length === 0 || !Array.isArray(markers)) return map;
    const tsToIdx = new Map(visibleCandles.map((c, idx) => [c.timestamp, idx]));
    for (const m of markers) {
      const idx = tsToIdx.get(m.candleOpenTimestamp);
      if (idx === undefined) continue;
      if (!map.has(idx)) map.set(idx, []);
      map.get(idx).push(m);
    }
    return map;
  }, [visibleCandles, markers]);

  const geometry = useMemo(() => {
    if (visibleCandles.length === 0) return null;
    let minPrice = Infinity;
    let maxPrice = -Infinity;
    for (let i = 0; i < visibleCandles.length; i++) {
      const c = visibleCandles[i];
      if (c.low < minPrice) minPrice = c.low;
      if (c.high > maxPrice) maxPrice = c.high;
      const e10 = visibleEma10[i];
      const e200 = visibleEma200[i];
      if (Number.isFinite(e10)) {
        if (e10 < minPrice) minPrice = e10;
        if (e10 > maxPrice) maxPrice = e10;
      }
      if (Number.isFinite(e200)) {
        if (e200 < minPrice) minPrice = e200;
        if (e200 > maxPrice) maxPrice = e200;
      }
    }
    const range = maxPrice - minPrice || 1;
    const paddedMin = minPrice - range * 0.08;
    const paddedMax = maxPrice + range * 0.08;
    return { paddedMin, paddedMax, paddedRange: paddedMax - paddedMin };
  }, [visibleCandles, visibleEma10, visibleEma200]);

  useEffect(() => {
    const canvas = baseCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width <= 0 || height <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    const rootStyles = typeof document !== 'undefined' ? getComputedStyle(document.documentElement) : null;
    const themeCanvasBg = rootStyles?.getPropertyValue('--bg-canvas')?.trim() || '#070A0F';
    const themeGridColor = rootStyles?.getPropertyValue('--border-color')?.trim() || '#1E2A38';
    const themeMutedColor = rootStyles?.getPropertyValue('--text-muted')?.trim() || '#788695';
    const themeEma200 = rootStyles?.getPropertyValue('--ema200-text')?.trim() || '#FFFFFF';

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = themeCanvasBg;
    ctx.fillRect(0, 0, width, height);

    if (!geometry || visibleCandles.length === 0) return;

    const paddingRight = 78;
    const paddingBottom = 26;
    const chartWidth = width - paddingRight;
    const chartHeight = Math.max(140, height - paddingBottom);
    const { paddedMin, paddedMax, paddedRange } = geometry;
    const priceToY = (p) => chartHeight - ((p - paddedMin) / paddedRange) * chartHeight;
    const stepX = chartWidth / Math.max(1, visibleCandles.length + rightPadSlots);
    const candleWidth = Math.max(2, stepX * 0.68);

    // Subtle institutional grid
    ctx.strokeStyle = themeGridColor;
    ctx.lineWidth = 1;
    ctx.font = '10px IBM Plex Mono, monospace';
    for (let i = 0; i <= 5; i++) {
      const y = (chartHeight / 5) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(chartWidth, y);
      ctx.stroke();
      const val = paddedMax - (paddedRange / 5) * i;
      ctx.fillStyle = themeMutedColor;
      ctx.fillText(val.toFixed(precision), chartWidth + 6, Math.max(11, Math.min(chartHeight - 4, y + 3)));
    }

    // Candlesticks
    for (let i = 0; i < visibleCandles.length; i++) {
      const c = visibleCandles[i];
      const x = i * stepX + stepX / 2;
      const isUp = c.close >= c.open;
      const color = isUp ? '#20c997' : '#f06464';
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(x, priceToY(c.high));
      ctx.lineTo(x, priceToY(c.low));
      ctx.stroke();

      const yO = priceToY(c.open);
      const yC = priceToY(c.close);
      const rawH = Math.abs(yC - yO);
      const bodyH = Math.max(2, rawH);
      const top = rawH < 2 ? Math.min(yO, yC) - 1 : Math.min(yO, yC);
      ctx.fillStyle = color;
      ctx.fillRect(x - candleWidth / 2, top, candleWidth, bodyH);
    }

    // 200 EMA: High-Contrast MAGNETIC LINE (#FFFFFF dark mode / #10151B light mode)
    ctx.strokeStyle = themeEma200;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    let started200 = false;
    let last200X = null;
    let last200Y = null;
    for (let i = 0; i < visibleCandles.length; i++) {
      const v = visibleEma200[i];
      if (!Number.isFinite(v)) continue;
      const x = i * stepX + stepX / 2;
      const y = priceToY(v);
      if (!started200) { ctx.moveTo(x, y); started200 = true; } else { ctx.lineTo(x, y); }
      last200X = x;
      last200Y = y;
    }
    ctx.stroke();
    if (last200X != null && last200Y != null && last200Y > 12 && last200Y < chartHeight - 8) {
      ctx.font = 'bold 9px IBM Plex Mono, monospace';
      const magLabel = 'MAGNETIC LINE';
      const tw = ctx.measureText(magLabel).width;
      const tx = Math.min(chartWidth - tw - 8, last200X + 4);
      ctx.fillStyle = themeCanvasBg;
      ctx.fillRect(tx - 2, last200Y - 12, tw + 4, 11);
      ctx.fillStyle = themeEma200;
      ctx.fillText(magLabel, tx, last200Y - 4);
    }

    // 10 EMA: Crisp Crimson-Amber Official 10 EMA
    ctx.strokeStyle = '#EF4444';
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    let started10 = false;
    let last10X = null;
    let last10Y = null;
    for (let i = 0; i < visibleCandles.length; i++) {
      const v = visibleEma10[i];
      if (!Number.isFinite(v)) continue;
      const x = i * stepX + stepX / 2;
      const y = priceToY(v);
      if (!started10) { ctx.moveTo(x, y); started10 = true; } else { ctx.lineTo(x, y); }
      last10X = x;
      last10Y = y;
    }
    ctx.stroke();
    if (last10X != null && last10Y != null && last10Y > 12 && last10Y < chartHeight - 8) {
      ctx.fillStyle = '#EF4444';
      ctx.font = 'bold 9px IBM Plex Mono, monospace';
      ctx.fillText('10 EMA', Math.min(chartWidth - 44, last10X + 4), last10Y + 10);
    }

    // Exact Timestamp-Anchored Alert Markers
    for (const [idx, list] of markerByBarIdx.entries()) {
      const bar = visibleCandles[idx];
      const x = idx * stepX + stepX / 2;
      list.slice(0, 2).forEach((evt, mIdx) => {
        const isBull = evt.rejectionDirection === 'BULLISH' || evt.eventType?.includes('ABOVE') || evt.eventType?.includes('BULLISH');
        const baseY = isBull ? priceToY(bar.low) + 14 + mIdx * 14 : priceToY(bar.high) - 12 - mIdx * 14;
        const clampedY = Math.max(12, Math.min(chartHeight - 10, baseY));
        const col = markerColor(evt);
        const isSel = selectedMarkerId === evt.id;

        ctx.save();
        ctx.fillStyle = col;
        ctx.strokeStyle = isSel ? '#EAE6DC' : '#0b1120';
        ctx.lineWidth = isSel ? 2 : 1;
        ctx.beginPath();
        ctx.arc(x, clampedY, isSel ? 7 : 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#0b1120';
        ctx.font = 'bold 8px IBM Plex Sans, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(markerGlyph(evt), x, clampedY + 0.5);
        ctx.restore();
      });
    }

    // Live Price Guide + Y-Axis Pill & Countdown
    const liveCandle = visibleCandles[visibleCandles.length - 1];
    if (liveCandle && Number.isFinite(liveCandle.close)) {
      const yLive = priceToY(liveCandle.close);
      if (yLive >= 4 && yLive <= chartHeight - 4) {
        const isUp = liveCandle.close >= liveCandle.open;
        const liveCol = isUp ? '#20c997' : '#f06464';
        ctx.save();
        ctx.strokeStyle = liveCol;
        ctx.globalAlpha = 0.75;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(0, yLive);
        ctx.lineTo(chartWidth, yLive);
        ctx.stroke();
        ctx.setLineDash([]);

        const tfMs = TIMEFRAME_MS[timeframe] || 300000;
        const closeAt = liveCandle.closeTime || (liveCandle.timestamp + tfMs);
        const remSec = safeOffset === 0 ? Math.max(0, Math.floor((closeAt - Date.now()) / 1000)) : null;
        const cd = remSec !== null && remSec < 86400
          ? (remSec >= 3600
              ? `${String(Math.floor(remSec / 3600)).padStart(2, '0')}:${String(Math.floor((remSec % 3600) / 60)).padStart(2, '0')}:${String(remSec % 60).padStart(2, '0')}`
              : `${String(Math.floor(remSec / 60)).padStart(2, '0')}:${String(remSec % 60).padStart(2, '0')}`)
          : null;

        const pillH = cd ? 28 : 18;
        const pillTop = Math.max(0, Math.min(chartHeight - pillH, yLive - (cd ? 11 : 9)));
        ctx.globalAlpha = 1;
        ctx.fillStyle = liveCol;
        ctx.fillRect(chartWidth + 1, pillTop, paddingRight - 2, pillH);
        ctx.fillStyle = '#0b1120';
        ctx.font = 'bold 10px IBM Plex Mono, monospace';
        ctx.fillText(liveCandle.close.toFixed(precision), chartWidth + 5, pillTop + 12);
        if (cd) {
          ctx.font = '600 9px IBM Plex Mono, monospace';
          ctx.fillText(cd, chartWidth + 5, pillTop + 23);
        }
        ctx.restore();
      }
    }

    // Time Axis (width-aware minimum pixel spacing so 375px mobile labels never collide)
    ctx.fillStyle = '#64748b';
    ctx.font = '10px IBM Plex Mono, monospace';
    const maxLabels = Math.max(3, Math.floor(chartWidth / 64));
    const timeStep = Math.max(1, Math.floor(visibleCandles.length / maxLabels));
    let lastDrawnLabelX = -100;
    for (let i = 0; i < visibleCandles.length; i += timeStep) {
      const c = visibleCandles[i];
      const x = Math.max(4, Math.min(chartWidth - 36, i * stepX + stepX / 2 - 14));
      if (x - lastDrawnLabelX < 46) continue;
      lastDrawnLabelX = x;
      const d = new Date(c.timestamp);
      const label = (timeframe === '1D' || timeframe === '4H')
        ? d.toISOString().slice(5, 10)
        : d.toISOString().slice(11, 16);
      ctx.fillText(label, x, height - 6);
    }
  }, [visibleCandles, visibleEma10, visibleEma200, markerByBarIdx, geometry, precision, timeframe, sizeRev, rightPadSlots, safeOffset, selectedMarkerId]);

  // Crosshair + Live Y-Axis Countdown Pill Overlay (avoids redrawing full base candle canvas every second)
  useEffect(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width <= 0 || height <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    if (!geometry || visibleCandles.length === 0) return;

    const paddingRight = 78;
    const paddingBottom = 26;
    const chartWidth = width - paddingRight;
    const chartHeight = Math.max(140, height - paddingBottom);
    const stepX = chartWidth / Math.max(1, visibleCandles.length + rightPadSlots);

    const liveCandle = visibleCandles[visibleCandles.length - 1];
    if (liveCandle && Number.isFinite(liveCandle.close) && geometry.paddedRange > 0) {
      const yLive = chartHeight - ((liveCandle.close - geometry.paddedMin) / geometry.paddedRange) * chartHeight;
      if (yLive >= 4 && yLive <= chartHeight - 4) {
        const tfMs = TIMEFRAME_MS[timeframe] || 300000;
        const closeAt = liveCandle.closeTime || (liveCandle.timestamp + tfMs);
        const remSec = safeOffset === 0 ? Math.max(0, Math.floor((closeAt - Date.now()) / 1000)) : null;
        if (remSec !== null && remSec < 86400) {
          const isUp = liveCandle.close >= liveCandle.open;
          const liveCol = isUp ? '#20c997' : '#f06464';
          const cd = remSec >= 3600
            ? `${String(Math.floor(remSec / 3600)).padStart(2, '0')}:${String(Math.floor((remSec % 3600) / 60)).padStart(2, '0')}:${String(remSec % 60).padStart(2, '0')}`
            : `${String(Math.floor(remSec / 60)).padStart(2, '0')}:${String(remSec % 60).padStart(2, '0')}`;
          const pillH = 28;
          const pillTop = Math.max(0, Math.min(chartHeight - pillH, yLive - 11));
          ctx.fillStyle = liveCol;
          ctx.fillRect(chartWidth + 1, pillTop, paddingRight - 2, pillH);
          ctx.fillStyle = '#0b1120';
          ctx.font = 'bold 10px IBM Plex Mono, monospace';
          ctx.fillText(liveCandle.close.toFixed(precision), chartWidth + 5, pillTop + 12);
          ctx.font = '600 9px IBM Plex Mono, monospace';
          ctx.fillText(cd, chartWidth + 5, pillTop + 23);
        }
      }
    }

    if (hoverState.idx === null || !hoverState.pos) return;
    const x = hoverState.idx * stepX + stepX / 2;

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, chartHeight);
    ctx.stroke();

    if (hoverState.pos.y >= 0 && hoverState.pos.y <= chartHeight) {
      ctx.beginPath();
      ctx.moveTo(0, hoverState.pos.y);
      ctx.lineTo(chartWidth, hoverState.pos.y);
      ctx.stroke();
      const hoverPrice = geometry.paddedMax - (hoverState.pos.y / chartHeight) * geometry.paddedRange;
      ctx.fillStyle = '#334155';
      ctx.fillRect(chartWidth + 1, hoverState.pos.y - 9, paddingRight - 2, 18);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '10px IBM Plex Mono, monospace';
      ctx.fillText(hoverPrice.toFixed(precision), chartWidth + 5, hoverState.pos.y + 3);
    }
    ctx.setLineDash([]);
  }, [hoverState, geometry, visibleCandles, precision, timeframe, sizeRev, rightPadSlots, safeOffset, clockTick]);

  const inspectedIdx = hoverState.idx !== null ? hoverState.idx : Math.max(0, visibleCandles.length - 1);
  const inspectedCandle = visibleCandles[inspectedIdx];
  const inspectedEma10 = visibleEma10[inspectedIdx];
  const inspectedEma200 = visibleEma200[inspectedIdx];

  const handleMouseMove = (e) => {
    const canvas = overlayCanvasRef.current;
    if (!canvas || visibleCandles.length === 0) return;
    const cx = e.clientX;
    const cy = e.clientY;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      const rect = canvas.getBoundingClientRect();
      const x = cx - rect.left;
      const y = cy - rect.top;
      const chartW = rect.width - 78;
      const stepX = chartW / Math.max(1, visibleCandles.length + rightPadSlots);
      const nextIdx = (x >= 0 && x <= chartW)
        ? Math.min(visibleCandles.length - 1, Math.max(0, Math.floor(x / stepX)))
        : null;
      setHoverState({ idx: nextIdx, pos: { x, y } });
      if (dragRef.current.dragging) {
        const dx = cx - dragRef.current.startX;
        const shift = Math.round(dx / Math.max(4, stepX));
        setViewState((prev) => ({
          ...prev,
          offset: Math.min(maxOffset, Math.max(0, dragRef.current.startOffset + shift))
        }));
      }
    });
  };

  const handleTouchStart = (e) => {
    if (e.touches.length === 1) {
      dragRef.current = { ...dragRef.current, dragging: true, startX: e.touches[0].clientX, startOffset: safeOffset, pinchDist: null };
    } else if (e.touches.length === 2) {
      const dist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      dragRef.current = { ...dragRef.current, dragging: false, pinchDist: dist, startCount: viewState.count };
    }
  };

  const handleTouchMove = (e) => {
    const canvas = overlayCanvasRef.current;
    if (!canvas || visibleCandles.length === 0) return;
    if (e.touches.length === 1 && dragRef.current.dragging) {
      const rect = canvas.getBoundingClientRect();
      const chartW = rect.width - 78;
      const stepX = chartW / Math.max(1, visibleCandles.length + rightPadSlots);
      const dx = e.touches[0].clientX - dragRef.current.startX;
      const shift = Math.round(dx / Math.max(4, stepX));
      setViewState((prev) => ({
        ...prev,
        offset: Math.min(maxOffset, Math.max(0, dragRef.current.startOffset + shift))
      }));
    } else if (e.touches.length === 2 && dragRef.current.pinchDist) {
      const dist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      const scale = dragRef.current.pinchDist / Math.max(10, dist);
      setViewState((prev) => ({
        ...prev,
        count: Math.min(260, Math.max(20, Math.round(dragRef.current.startCount * scale)))
      }));
    }
  };

  const handleClick = (e) => {
    const canvas = overlayCanvasRef.current;
    if (!canvas || visibleCandles.length === 0 || !onSelectMarker) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const chartW = rect.width - 78;
    const stepX = chartW / Math.max(1, visibleCandles.length + rightPadSlots);
    const barIdx = Math.min(visibleCandles.length - 1, Math.max(0, Math.floor(x / stepX)));
    const barMarkers = markerByBarIdx.get(barIdx);
    if (barMarkers && barMarkers.length > 0) {
      onSelectMarker(barMarkers[0]);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--bg-canvas)', borderRadius: '4px', border: '1px solid var(--border-color)', overflow: 'hidden' }}>
      {/* Live Readout + EMA Legend Strip */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', padding: '7px 12px', background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)' }}>
        <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', fontSize: '11px', fontFamily: 'var(--font-mono)' }}>
          <strong style={{ color: 'var(--text-main)', fontSize: '13px' }}>{symbol} {timeframe}</strong>
          {inspectedCandle && (
            <>
              <span>O: <strong style={{ color: 'var(--text-main)' }}>{inspectedCandle.open?.toFixed(precision)}</strong></span>
              <span>H: <strong style={{ color: 'var(--text-main)' }}>{inspectedCandle.high?.toFixed(precision)}</strong></span>
              <span>L: <strong style={{ color: 'var(--text-main)' }}>{inspectedCandle.low?.toFixed(precision)}</strong></span>
              <span>C: <strong style={{ color: inspectedCandle.close >= inspectedCandle.open ? '#20c997' : '#f06464' }}>{inspectedCandle.close?.toFixed(precision)}</strong></span>
              <span style={{ fontSize: '9px', padding: '1px 5px', borderRadius: '3px', background: inspectedCandle.state === 'FORMING' ? 'rgba(6,182,212,0.16)' : 'rgba(148,163,184,0.14)', color: inspectedCandle.state === 'FORMING' ? '#22d3ee' : 'var(--text-muted)' }}>
                {inspectedCandle.state}
              </span>
            </>
          )}
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#ef4444', fontWeight: 700 }}>
            <span style={{ width: '10px', height: '2px', background: '#ef4444', display: 'inline-block' }} />
            10 EMA: {Number.isFinite(inspectedEma10) ? inspectedEma10.toFixed(precision) : 'Warming up'}
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: 'var(--ema200-text)', fontWeight: 700 }}>
            <span style={{ width: '10px', height: '2px', background: 'var(--ema200-text)', display: 'inline-block' }} />
            MAGNETIC LINE (200 EMA): {Number.isFinite(inspectedEma200) ? inspectedEma200.toFixed(precision) : `Warming up (${barsCount}/200)`}
          </span>
          {snapshot?.emaRelationship?.available && (
            <span style={{ fontSize: '10px', color: 'var(--accent-gold)', fontWeight: 600 }}>
              Stack: {snapshot.emaRelationship.spreadPct >= 0 ? `+${snapshot.emaRelationship.spreadPct}%` : `${snapshot.emaRelationship.spreadPct}%`} ({snapshot.emaRelationship.trendSpreadDirection})
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
          <button type="button" className="btn" style={{ padding: '2px 7px', fontSize: '11px' }} onClick={() => setViewState((p) => ({ ...p, count: Math.max(20, p.count - 15) }))} title="Zoom in">+</button>
          <button type="button" className="btn" style={{ padding: '2px 7px', fontSize: '11px' }} onClick={() => setViewState((p) => ({ ...p, count: Math.min(260, p.count + 15) }))} title="Zoom out">-</button>
          {safeOffset > 0 && (
            <button type="button" className="btn" style={{ padding: '2px 7px', fontSize: '10px' }} onClick={() => setViewState({ count: 95, offset: 0 })}>Reset</button>
          )}
        </div>
      </div>

      {ema200WarmingUp && (
        <div style={{ padding: '4px 12px', fontSize: '11px', background: 'rgba(245, 158, 11, 0.10)', color: '#fbbf24', borderBottom: '1px solid rgba(245, 158, 11, 0.25)' }}>
          200 EMA MAGNETIC LINE warming up: {barsCount}/200 valid candles loaded. Incomplete 200 EMA values are suppressed until full history exists.
        </div>
      )}

      {/* Dual Canvas Stack */}
      <div style={{ flex: 1, position: 'relative', minHeight: '360px' }}>
        {visibleCandles.length === 0 && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '12px' }}>
            Loading genuine OHLCV candles for {symbol} ({timeframe})...
          </div>
        )}
        <canvas ref={baseCanvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }} />
        <canvas
          ref={overlayCanvasRef}
          onMouseDown={(e) => { dragRef.current = { ...dragRef.current, dragging: true, startX: e.clientX, startOffset: safeOffset }; }}
          onMouseUp={() => { dragRef.current.dragging = false; }}
          onMouseLeave={() => { dragRef.current.dragging = false; setHoverState({ idx: null, pos: null }); }}
          onMouseMove={handleMouseMove}
          onClick={handleClick}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={() => { dragRef.current.dragging = false; dragRef.current.pinchDist = null; }}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block', cursor: 'crosshair', touchAction: 'none' }}
        />
      </div>
    </div>
  );
}
