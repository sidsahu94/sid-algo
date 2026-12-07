import React, { useRef, useEffect, useState, useMemo } from 'react';
import { calculateEMA, calculateBollingerBands, calculateRSI } from '@trading-platform/engine';
import { getSymbolSpec } from '@trading-platform/shared';

export function Chart({ symbol, timeframe, candles = [], overlays = {}, analysis = null, dataMode = 'LIVE', dataHealth = 100, chartPrefs = {}, activePositions = [], pendingOrders = [], tradeMarkers = [] }) {
  const bullColor = chartPrefs.bullColor || '#10b981';
  const bearColor = chartPrefs.bearColor || '#ef4444';
  const showVolume = chartPrefs.showVolume !== false;
  const showGrid = chartPrefs.showGrid !== false;
  const baseCanvasRef = useRef(null);
  const overlayCanvasRef = useRef(null);
  const [viewState, setViewState] = useState({ count: 90, offset: 0 });
  const [hoverState, setHoverState] = useState({ idx: null, pos: null });
  const [sizeRev, setSizeRev] = useState(0);
  const [chartType, setChartType] = useState('CANDLES'); // CANDLES | HEIKIN_ASHI | LINE
  const [drawMode, setDrawMode] = useState(false);
  const [drawnLines, setDrawnLines] = useState({}); // { [symbol]: [price, ...] }

  const dragRef = useRef({ dragging: false, startX: 0, startOffset: 0, pinchDist: null, startCount: 90 });
  const rafRef = useRef(null);

  const specPrecision = getSymbolSpec(symbol || '')?.pricePrecision ?? 2;

  // Reset pan when symbol/timeframe changes
  useEffect(() => {
    setViewState({ count: 90, offset: 0 });
    setHoverState({ idx: null, pos: null });
  }, [symbol, timeframe]);

  // ResizeObserver for crisp High-DPI scaling across orientation & desktop resize
  useEffect(() => {
    const canvas = baseCanvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setSizeRev((v) => v + 1));
    ro.observe(canvas);
    return () => ro.disconnect();
  }, []);

  // BUG-01 fix: Native non-passive wheel zoom listener
  useEffect(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const onWheelNative = (e) => {
      e.preventDefault();
      const delta = e.deltaY > 0 ? 10 : -10;
      setViewState((prev) => ({
        ...prev,
        count: Math.min(200, Math.max(20, prev.count + delta))
      }));
    };
    canvas.addEventListener('wheel', onWheelNative, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheelNative);
  }, []);

  const totalLen = candles.length;
  const visibleCount = Math.min(totalLen, Math.max(20, viewState.count));
  const maxOffset = Math.max(0, totalLen - visibleCount);
  const safeOffset = Math.min(maxOffset, Math.max(0, viewState.offset));
  const startIndex = Math.max(0, totalLen - visibleCount - safeOffset);
  const visibleCandles = useMemo(() => {
    const raw = candles.slice(startIndex, startIndex + visibleCount);
    if (chartType !== 'HEIKIN_ASHI' || raw.length === 0) return raw;
    const ha = [];
    for (let i = 0; i < raw.length; i++) {
      const c = raw[i];
      const haClose = (c.open + c.high + c.low + c.close) / 4;
      const haOpen = i === 0 ? (c.open + c.close) / 2 : (ha[i - 1].open + ha[i - 1].close) / 2;
      ha.push({
        ...c,
        open: haOpen,
        close: haClose,
        high: Math.max(c.high, haOpen, haClose),
        low: Math.min(c.low, haOpen, haClose)
      });
    }
    return ha;
  }, [candles, startIndex, visibleCount, chartType]);

  // BUG-15 fix: Memoize expensive indicators separately from crosshair movement
  const showRsi = Boolean(overlays.rsi);
  const indicatorsMemo = useMemo(() => {
    if (candles.length === 0) return { ema20: [], ema50: [], bb: [], rsi: [] };
    const closes = candles.map((c) => c.close);
    return {
      ema20: overlays.ema ? calculateEMA(closes, 20) : [],
      ema50: overlays.ema ? calculateEMA(closes, Math.min(50, closes.length)) : [],
      bb: overlays.bollinger ? calculateBollingerBands(closes, 20, 2) : [],
      rsi: showRsi ? calculateRSI(closes, 14) : []
    };
  }, [candles, overlays.ema, overlays.bollinger, showRsi]);

  // Guard stale analysis from another symbol/timeframe
  const scopedAnalysis = (analysis && analysis.symbol === symbol && analysis.timeframe === timeframe) ? analysis : null;
  const precision = scopedAnalysis?.precision ?? specPrecision;

  // Shared geometry calculation helper
  const geometry = useMemo(() => {
    if (visibleCandles.length === 0) return null;
    let minPrice = Infinity;
    let maxPrice = -Infinity;
    let maxVol = 0;
    for (let i = 0; i < visibleCandles.length; i++) {
      const c = visibleCandles[i];
      if (c.low < minPrice) minPrice = c.low;
      if (c.high > maxPrice) maxPrice = c.high;
      if ((c.volume || 0) > maxVol) maxVol = c.volume || 0;
    }

    const plan = scopedAnalysis?.signal?.tradePlan;
    if (overlays.plan && plan && plan.valid && safeOffset === 0) {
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
    return { paddedMin, paddedMax, paddedRange: paddedMax - paddedMin, maxVol };
  }, [visibleCandles, scopedAnalysis, overlays.plan, safeOffset]);

  // 1. Base Canvas Draw (candles, zones, S/R, indicators) — NEVER runs on mousemove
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
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#070a10';
    ctx.fillRect(0, 0, width, height);

    if (!geometry || visibleCandles.length === 0) return;

    const paddingRight = 76;
    const paddingBottom = 26;
    const chartWidth = width - paddingRight;
    const rsiHeight = showRsi ? Math.min(110, Math.floor(height * 0.22)) : 0;
    const rsiGap = showRsi ? 12 : 0;
    const chartHeight = Math.max(120, height - paddingBottom - rsiHeight - rsiGap);

    const { paddedMin, paddedMax, paddedRange, maxVol } = geometry;
    const priceToY = (p) => chartHeight - ((p - paddedMin) / paddedRange) * chartHeight;
    const stepX = chartWidth / visibleCandles.length;
    const candleWidth = Math.max(2, stepX * 0.7);

    // Price grid
    if (showGrid) {
      ctx.strokeStyle = '#131926';
      ctx.lineWidth = 1;
      for (let i = 0; i <= 5; i++) {
        const y = (chartHeight / 5) * i;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(chartWidth, y);
        ctx.stroke();

        const priceVal = paddedMax - (paddedRange / 5) * i;
        const clampedLabelY = Math.max(12, Math.min(chartHeight - 4, y + 4));
        ctx.fillStyle = '#64748b';
        ctx.font = '11px JetBrains Mono, monospace';
        ctx.fillText(priceVal.toFixed(precision), chartWidth + 6, clampedLabelY);
      }
    }

    // Track left-aligned label Y positions deterministically (bounded search prevents infinite oscillation freeze!)
    const usedLeftLabelY = [];
    const reserveLeftY = (desiredY) => {
      const base = Math.max(12, Math.min(chartHeight - 6, desiredY));
      for (let step = 0; step < 18; step++) {
        const offset = step === 0 ? 0 : (step % 2 === 1 ? Math.ceil(step / 2) * 13 : -Math.ceil(step / 2) * 13);
        const candidate = Math.max(12, Math.min(chartHeight - 6, base + offset));
        if (!usedLeftLabelY.some(prev => Math.abs(prev - candidate) < 13)) {
          usedLeftLabelY.push(candidate);
          return candidate;
        }
      }
      return base;
    };

    // Custom User Drawn Horizontal Levels
    const symLines = drawnLines[symbol] || [];
    for (const lvl of symLines) {
      const y = priceToY(lvl);
      if (y < 0 || y > chartHeight) continue;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 3]);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(chartWidth, y);
      ctx.stroke();
      ctx.setLineDash([]);
      const ly = reserveLeftY(y - 3);
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 9px JetBrains Mono, monospace';
      ctx.fillText(`USER ${lvl.toFixed(precision)}`, 6, ly);
    }

    // Support & Resistance Lines
    if (overlays.sr !== false && scopedAnalysis?.structure?.srLevels) {
      ctx.setLineDash([2, 4]);
      for (const sr of scopedAnalysis.structure.srLevels) {
        const y = priceToY(sr.level);
        if (y < 0 || y > chartHeight) continue;
        ctx.strokeStyle = sr.type === 'RESISTANCE' ? 'rgba(248, 113, 113, 0.35)' : 'rgba(52, 211, 153, 0.35)';
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(chartWidth, y);
        ctx.stroke();
        ctx.fillStyle = sr.type === 'RESISTANCE' ? '#f87171' : '#34d399';
        ctx.font = '9px JetBrains Mono, monospace';
        const ly = reserveLeftY(y - 3);
        ctx.fillText(`${sr.type === 'RESISTANCE' ? 'R' : 'S'} ${sr.level.toFixed(precision)}`, 6, ly);
      }
      ctx.setLineDash([]);
    }

    // SMC Zones
    if (overlays.smc && scopedAnalysis?.smc) {
      for (const ob of scopedAnalysis.smc.orderBlocks || []) {
        const zHigh = ob.zone?.high ?? ob.high;
        const zLow = ob.zone?.low ?? ob.low;
        if (zHigh == null || zLow == null) continue;
        const yTop = Math.max(0, Math.min(chartHeight, priceToY(zHigh)));
        const yBot = Math.max(0, Math.min(chartHeight, priceToY(zLow)));
        const isBull = ob.direction === 'bull' || ob.type === 'BULLISH_OB';
        ctx.fillStyle = isBull ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)';
        ctx.fillRect(0, yTop, chartWidth, Math.max(3, yBot - yTop));
        ctx.strokeStyle = isBull ? 'rgba(16, 185, 129, 0.45)' : 'rgba(239, 68, 68, 0.45)';
        ctx.strokeRect(0, yTop, chartWidth, Math.max(3, yBot - yTop));
        ctx.fillStyle = isBull ? '#34d399' : '#f87171';
        ctx.font = '9px Inter, sans-serif';
        const ly = reserveLeftY(yTop + 11);
        ctx.fillText(`${isBull ? 'Bull OB' : 'Bear OB'} [${ob.state}]`, 8, ly);
      }

      for (const fvg of scopedAnalysis.smc.fvgs || []) {
        const fTop = fvg.zone?.high ?? fvg.top;
        const fBot = fvg.zone?.low ?? fvg.bottom;
        if (fTop == null || fBot == null) continue;
        const yTop = Math.max(0, Math.min(chartHeight, priceToY(fTop)));
        const yBot = Math.max(0, Math.min(chartHeight, priceToY(fBot)));
        const isBull = fvg.direction === 'bull';
        ctx.fillStyle = isBull ? 'rgba(6, 182, 212, 0.10)' : 'rgba(139, 92, 246, 0.10)';
        ctx.fillRect(chartWidth * 0.35, yTop, chartWidth * 0.65, Math.max(2, yBot - yTop));
      }

      ctx.setLineDash([3, 4]);
      for (const pool of scopedAnalysis.smc.liquidityPools || []) {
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

    // ORB Zone (clamped safely to chartHeight so tint remains visible when zoomed)
    const orb = scopedAnalysis?.dayTrader?.orb;
    if (overlays.orb && orb && orb.orHigh != null && orb.orLow != null) {
      const yOrH = priceToY(orb.orHigh);
      const yOrL = priceToY(orb.orLow);
      const clampTop = Math.max(0, Math.min(chartHeight, yOrH));
      const clampBot = Math.max(0, Math.min(chartHeight, yOrL));
      if (clampBot > clampTop) {
        ctx.fillStyle = 'rgba(245, 158, 11, 0.05)';
        ctx.fillRect(0, clampTop, chartWidth, clampBot - clampTop);
      }
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.7)';
      ctx.beginPath();
      if (yOrH >= 0 && yOrH <= chartHeight) { ctx.moveTo(0, yOrH); ctx.lineTo(chartWidth, yOrH); }
      if (yOrL >= 0 && yOrL <= chartHeight) { ctx.moveTo(0, yOrL); ctx.lineTo(chartWidth, yOrL); }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Trade Plan Box
    const plan = scopedAnalysis?.signal?.tradePlan;
    if (overlays.plan && plan && plan.valid) {
      const yEntry = priceToY(plan.entry);
      const ySL = priceToY(plan.stopLoss);
      const yTP = priceToY(plan.takeProfit);
      const zoneLeft = chartWidth * 0.72;
      const zoneW = chartWidth - zoneLeft;

      ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
      ctx.fillRect(zoneLeft, Math.min(yEntry, yTP), zoneW, Math.abs(yTP - yEntry));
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

    // Active Live Paper Positions & Pending Orders Lines
    const symPositions = (activePositions || []).filter(p => p.symbol === symbol);
    for (const pos of symPositions) {
      const drawPosLine = (price, color, label) => {
        if (!Number.isFinite(Number(price))) return;
        const y = priceToY(Number(price));
        if (y < 0 || y > chartHeight) return;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(chartWidth, y);
        ctx.stroke();
        const ly = reserveLeftY(y - 3);
        ctx.fillStyle = color;
        ctx.font = 'bold 9px JetBrains Mono, monospace';
        ctx.fillText(label, 6, ly);
      };
      drawPosLine(pos.entryPrice, '#38bdf8', `POS ${pos.side} @ ${Number(pos.entryPrice).toFixed(precision)}`);
      if (pos.stopLoss) drawPosLine(pos.stopLoss, '#f87171', `POS SL ${Number(pos.stopLoss).toFixed(precision)}`);
      if (pos.takeProfit) drawPosLine(pos.takeProfit, '#34d399', `POS TP ${Number(pos.takeProfit).toFixed(precision)}`);
    }

    const symOrders = (pendingOrders || []).filter(o => o.symbol === symbol);
    for (const ord of symOrders) {
      const trig = Number(ord.triggerPrice || ord.limitPrice);
      if (!Number.isFinite(trig)) continue;
      const y = priceToY(trig);
      if (y < 0 || y > chartHeight) continue;
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = '#fbbf24';
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(chartWidth, y);
      ctx.stroke();
      ctx.setLineDash([]);
      const ly = reserveLeftY(y - 3);
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 9px JetBrains Mono, monospace';
      ctx.fillText(`${ord.orderType} ${ord.side} @ ${trig.toFixed(precision)}`, 6, ly);
    }

    // Historical Closed Trade Entry/Exit Markers
    for (const tm of (tradeMarkers || [])) {
      if (tm.entryTime && Number.isFinite(Number(tm.entryPrice))) {
        const idx = visibleCandles.findIndex((c) => c.timestamp >= tm.entryTime);
        if (idx >= 0) {
          const x = idx * stepX + stepX / 2;
          const y = priceToY(Number(tm.entryPrice));
          ctx.fillStyle = tm.side === 'BUY' ? '#10b981' : '#ef4444';
          ctx.font = 'bold 11px JetBrains Mono, monospace';
          ctx.fillText(tm.side === 'BUY' ? '▲' : '▼', x - 4, Math.min(chartHeight - 4, y + (tm.side === 'BUY' ? 12 : -4)));
        }
      }
      if (tm.exitTime && Number.isFinite(Number(tm.exitPrice))) {
        const idx = visibleCandles.findIndex((c) => c.timestamp >= tm.exitTime);
        if (idx >= 0) {
          const x = idx * stepX + stepX / 2;
          const y = priceToY(Number(tm.exitPrice));
          ctx.fillStyle = (tm.pnl || 0) >= 0 ? '#34d399' : '#f87171';
          ctx.font = 'bold 10px JetBrains Mono, monospace';
          ctx.fillText('✕', x - 4, Math.max(10, y - 4));
        }
      }
    }

    // Volume Bars
    if (showVolume && maxVol > 0) {
      const volMaxH = chartHeight * 0.16;
      visibleCandles.forEach((c, i) => {
        const x = i * stepX + stepX / 2;
        const h = ((c.volume || 0) / maxVol) * volMaxH;
        const isUp = c.close >= c.open;
        ctx.fillStyle = isUp ? `${bullColor}38` : `${bearColor}38`;
        ctx.fillRect(x - candleWidth / 2, chartHeight - h, candleWidth, h);
      });
    }

    // Candlesticks or Continuous Line Mode
    if (chartType === 'LINE') {
      ctx.strokeStyle = '#06b6d4';
      ctx.lineWidth = 2;
      ctx.beginPath();
      visibleCandles.forEach((c, i) => {
        const x = i * stepX + stepX / 2;
        const y = priceToY(c.close);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    } else {
      visibleCandles.forEach((c, i) => {
        const x = i * stepX + stepX / 2;
        const isUp = c.close >= c.open;
        const color = isUp ? bullColor : bearColor;

        ctx.strokeStyle = color;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(x, priceToY(c.high));
        ctx.lineTo(x, priceToY(c.low));
        ctx.stroke();

        const yOpen = priceToY(c.open);
        const yClose = priceToY(c.close);
        const top = Math.min(yOpen, yClose);
        ctx.fillStyle = color;
        ctx.fillRect(x - candleWidth / 2, top, candleWidth, Math.max(1.5, Math.abs(yClose - yOpen)));
      });
    }

    // EMA & Bollinger Overlays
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
      drawSeries(indicatorsMemo.ema20, '#06b6d4');
      drawSeries(indicatorsMemo.ema50, '#f59e0b', [4, 3]);
    }

    if (overlays.bollinger) {
      ctx.strokeStyle = 'rgba(139, 92, 246, 0.65)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ['upper', 'lower'].forEach((bandKey) => {
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < visibleCandles.length; i++) {
          const val = indicatorsMemo.bb[startIndex + i]?.[bandKey];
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

    // RSI Sub-Panel
    if (showRsi) {
      const rsiTop = chartHeight + rsiGap;
      ctx.fillStyle = '#0a0e17';
      ctx.fillRect(0, rsiTop, chartWidth, rsiHeight);
      ctx.strokeStyle = '#1f293d';
      ctx.strokeRect(0, rsiTop, chartWidth, rsiHeight);

      const rsiToY = (r) => rsiTop + rsiHeight - (r / 100) * rsiHeight;
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.35)';
      ctx.beginPath(); ctx.moveTo(0, rsiToY(70)); ctx.lineTo(chartWidth, rsiToY(70)); ctx.stroke();
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.35)';
      ctx.beginPath(); ctx.moveTo(0, rsiToY(30)); ctx.lineTo(chartWidth, rsiToY(30)); ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = '#a78bfa';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      let rsiStarted = false;
      for (let i = 0; i < visibleCandles.length; i++) {
        const val = indicatorsMemo.rsi[startIndex + i];
        if (val !== null && val !== undefined) {
          const x = i * stepX + stepX / 2;
          const y = rsiToY(val);
          if (!rsiStarted) { ctx.moveTo(x, y); rsiStarted = true; }
          else ctx.lineTo(x, y);
        }
      }
      ctx.stroke();

      const latestRsi = indicatorsMemo.rsi[indicatorsMemo.rsi.length - 1];
      ctx.fillStyle = '#a78bfa';
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.fillText(`RSI(14): ${latestRsi ? latestRsi.toFixed(1) : '--'}`, 8, rsiTop + 13);
      ctx.fillStyle = '#64748b';
      ctx.fillText('70', chartWidth + 6, rsiToY(70) + 3);
      ctx.fillText('30', chartWidth + 6, rsiToY(30) + 3);
    }

    // Time Axis Labels (clamped strictly inside chartWidth bounds)
    ctx.fillStyle = '#64748b';
    ctx.font = '10px JetBrains Mono, monospace';
    const timeStep = Math.max(1, Math.floor(visibleCandles.length / 6));
    for (let i = 0; i < visibleCandles.length; i += timeStep) {
      const c = visibleCandles[i];
      if (!Number.isFinite(c.timestamp)) continue;
      const x = i * stepX + stepX / 2;
      const d = new Date(c.timestamp);
      const label = timeframe === '1D' || timeframe === '1W'
        ? d.toISOString().slice(5, 10)
        : d.toTimeString().slice(0, 5);
      const clampedX = Math.max(4, Math.min(chartWidth - 36, x - 14));
      ctx.fillText(label, clampedX, height - 6);
    }
  }, [visibleCandles, indicatorsMemo, scopedAnalysis, overlays, showRsi, geometry, precision, startIndex, timeframe, sizeRev, chartType, drawnLines, symbol, activePositions, pendingOrders]);

  // 2. Fast Overlay Crosshair Canvas (runs cleanly inside requestAnimationFrame without re-drawing candles)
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

    if (!geometry || visibleCandles.length === 0 || hoverState.idx === null || !hoverState.pos) return;

    const paddingRight = 76;
    const paddingBottom = 26;
    const chartWidth = width - paddingRight;
    const rsiHeight = showRsi ? Math.min(110, Math.floor(height * 0.22)) : 0;
    const rsiGap = showRsi ? 12 : 0;
    const chartHeight = Math.max(120, height - paddingBottom - rsiHeight - rsiGap);
    const stepX = chartWidth / visibleCandles.length;

    const x = hoverState.idx * stepX + stepX / 2;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height - paddingBottom);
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
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.fillText(hoverPrice.toFixed(precision), chartWidth + 6, hoverState.pos.y + 3);
    }
    ctx.setLineDash([]);
  }, [hoverState, geometry, visibleCandles.length, showRsi, precision, sizeRev]);

  // Pointer & Multi-Touch (Pan + 2-Finger Pinch-to-Zoom) with rAF throttling
  const handleMouseMove = (e) => {
    const canvas = overlayCanvasRef.current;
    if (!canvas || visibleCandles.length === 0) return;
    const clientX = e.clientX;
    const clientY = e.clientY;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);

    rafRef.current = requestAnimationFrame(() => {
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const chartW = rect.width - 76;
      const nextIdx = (x >= 0 && x <= chartW)
        ? Math.min(visibleCandles.length - 1, Math.max(0, Math.floor((x / chartW) * visibleCandles.length)))
        : null;

      setHoverState({ idx: nextIdx, pos: { x, y } });

      if (dragRef.current.dragging) {
        const dx = clientX - dragRef.current.startX;
        const barShift = Math.round(dx / Math.max(4, chartW / visibleCandles.length));
        setViewState((prev) => ({
          ...prev,
          offset: Math.min(maxOffset, Math.max(0, dragRef.current.startOffset + barShift))
        }));
      }
    });
  };

  const handleTouchStart = (e) => {
    if (!e.touches) return;
    if (e.touches.length === 2) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      dragRef.current = { ...dragRef.current, dragging: false, pinchDist: dist, startCount: viewState.count };
    } else if (e.touches.length === 1) {
      dragRef.current = {
        dragging: true,
        startX: e.touches[0].clientX,
        startOffset: safeOffset,
        pinchDist: null,
        startCount: viewState.count
      };
    }
  };

  const handleTouchMove = (e) => {
    const canvas = overlayCanvasRef.current;
    if (!canvas || !e.touches) return;
    if (e.touches.length === 2 && dragRef.current.pinchDist) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      const scale = dragRef.current.pinchDist / Math.max(10, dist);
      const nextCount = Math.min(200, Math.max(20, Math.round(dragRef.current.startCount * scale)));
      setViewState((prev) => ({ ...prev, count: nextCount }));
      return;
    }

    if (dragRef.current.dragging && e.touches.length === 1) {
      const clientX = e.touches[0].clientX;
      const rect = canvas.getBoundingClientRect();
      const chartW = rect.width - 76;
      const dx = clientX - dragRef.current.startX;
      const barShift = Math.round(dx / Math.max(4, chartW / Math.max(1, visibleCandles.length)));
      setViewState((prev) => ({
        ...prev,
        offset: Math.min(maxOffset, Math.max(0, dragRef.current.startOffset + barShift))
      }));
    }
  };

  const handleTouchEnd = () => {
    dragRef.current.dragging = false;
    dragRef.current.pinchDist = null;
  };

  const inspectedCandle = hoverState.idx !== null && visibleCandles[hoverState.idx]
    ? visibleCandles[hoverState.idx]
    : visibleCandles[visibleCandles.length - 1];

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* Top OHLCV Bar */}
      <div style={{ padding: '7px 14px', background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <h2 style={{ fontSize: '15px', fontWeight: 700, letterSpacing: '0.4px' }}>{symbol}</h2>
          <span style={{ fontSize: '11px', color: 'var(--accent-cyan)', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>{timeframe}</span>
          {inspectedCandle && (
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)', flexWrap: 'wrap' }}>
              <span>O: <strong style={{ color: '#fff' }}>{inspectedCandle.open?.toFixed(precision)}</strong></span>
              <span>H: <strong style={{ color: '#fff' }}>{inspectedCandle.high?.toFixed(precision)}</strong></span>
              <span>L: <strong style={{ color: '#fff' }}>{inspectedCandle.low?.toFixed(precision)}</strong></span>
              <span>C: <strong style={{ color: inspectedCandle.close >= inspectedCandle.open ? bullColor : bearColor }}>{inspectedCandle.close?.toFixed(precision)}</strong></span>
              <span>Vol: <strong style={{ color: '#cbd5e1' }}>{Math.round(inspectedCandle.volume || 0).toLocaleString()}</strong></span>
              <span style={{ fontSize: '9px', padding: '1px 5px', borderRadius: '3px', background: inspectedCandle.state === 'FORMING' ? 'rgba(6,182,212,0.16)' : 'rgba(148,163,184,0.14)', color: inspectedCandle.state === 'FORMING' ? '#22d3ee' : 'var(--text-muted)' }}>
                {inspectedCandle.state === 'FORMING' ? 'FORMING BAR' : 'CLOSED'} · {new Date(inspectedCandle.timestamp).toISOString().slice(11, 16)}Z
              </span>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          <select
            aria-label="Chart mode"
            value={chartType}
            onChange={(e) => setChartType(e.target.value)}
            style={{ padding: '2px 6px', fontSize: '10px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}
          >
            <option value="CANDLES">Candles</option>
            <option value="HEIKIN_ASHI">Heikin Ashi</option>
            <option value="LINE">Line</option>
          </select>
          <button
            className="btn"
            style={{ padding: '2px 7px', fontSize: '10px', borderColor: drawMode ? 'var(--accent-cyan)' : undefined, color: drawMode ? 'var(--accent-cyan)' : undefined }}
            onClick={() => setDrawMode(!drawMode)}
            title="Click on chart to place horizontal level"
          >
            {drawMode ? '✓ Drawing H-Line' : '+ H-Line'}
          </button>
          {(drawnLines[symbol]?.length || 0) > 0 && (
            <button
              className="btn"
              style={{ padding: '2px 6px', fontSize: '10px', color: '#f87171' }}
              onClick={() => setDrawnLines(prev => ({ ...prev, [symbol]: [] }))}
            >
              Clear Lines
            </button>
          )}
          {safeOffset > 0 && (
            <button
              className="btn"
              style={{ padding: '2px 8px', fontSize: '10px' }}
              onClick={() => setViewState({ count: 90, offset: 0 })}
            >
              Reset View
            </button>
          )}
          {(() => {
            const isHealthyLive = dataMode === 'LIVE' && (dataHealth == null || dataHealth >= 60);
            const badgeLabel = dataMode === 'LIVE' && dataHealth != null && dataHealth < 60 ? 'STALE' : dataMode;
            return (
              <span className={isHealthyLive ? 'badge badge-live' : 'badge badge-synthetic'}>
                <span className="pulse-dot"></span>
                {badgeLabel}
              </span>
            );
          })()}
        </div>
      </div>

      {/* Stacked Dual Canvas Container (Base Chart + Overlay Crosshair) */}
      <div style={{ flex: 1, position: 'relative', width: '100%', minHeight: 0 }}>
        {visibleCandles.length === 0 && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '10px', zIndex: 2, color: 'var(--text-muted)', fontSize: '12px' }}>
            <div className="skeleton" style={{ width: '60%', height: '140px' }} />
            <span>Loading {symbol} ({timeframe}) market bars...</span>
          </div>
        )}
        <canvas
          ref={baseCanvasRef}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }}
        />
        <canvas
          ref={overlayCanvasRef}
          onMouseDown={(e) => {
            if (drawMode && geometry && overlayCanvasRef.current) {
              const rect = overlayCanvasRef.current.getBoundingClientRect();
              const y = e.clientY - rect.top;
              const rsiH = showRsi ? Math.min(110, Math.floor(rect.height * 0.22)) : 0;
              const chartH = Math.max(120, rect.height - 26 - rsiH - (showRsi ? 12 : 0));
              if (y >= 0 && y <= chartH) {
                const priceAtClick = geometry.paddedMax - (y / chartH) * geometry.paddedRange;
                setDrawnLines(prev => ({ ...prev, [symbol]: [...(prev[symbol] || []), priceAtClick] }));
                setDrawMode(false);
                return;
              }
            }
            dragRef.current = { ...dragRef.current, dragging: true, startX: e.clientX, startOffset: safeOffset };
          }}
          onMouseUp={() => { dragRef.current.dragging = false; }}
          onMouseLeave={() => {
            dragRef.current.dragging = false;
            setHoverState({ idx: null, pos: null });
          }}
          onMouseMove={handleMouseMove}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onDoubleClick={() => setViewState({ count: 90, offset: 0 })}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block', cursor: 'crosshair', touchAction: 'none' }}
        />
      </div>
    </div>
  );
}
