import React, { useRef, useEffect, useState, useMemo } from 'react';
import { calculateEMA, calculateBollingerBands, calculateRSI, calculateKeltnerChannels } from '@trading-platform/engine';
import { getSymbolSpec, TIMEFRAME_MS } from '@trading-platform/shared';
import { Icon } from '../Shell/Icons.jsx';

const CHART_LINES_STORE = 'sid_algo_drawings_v1';

function loadPersistedDrawings() {
  try {
    const raw = localStorage.getItem(CHART_LINES_STORE);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {}
  return {};
}

export function Chart({ symbol, timeframe, candles = [], overlays = {}, analysis = null, dataMode = 'LIVE', dataHealth = 100, chartPrefs = {}, activePositions = [], pendingOrders = [], tradeMarkers = [], compactToolbar = false, kronosForecast = null, footprintData = null }) {
  const bullColor = chartPrefs.bullColor || '#20C997';
  const bearColor = chartPrefs.bearColor || '#E56B72';
  const showVolume = chartPrefs.showVolume !== false;
  const showGrid = chartPrefs.showGrid !== false;
  const containerRef = useRef(null);
  const baseCanvasRef = useRef(null);
  const overlayCanvasRef = useRef(null);
  const [viewState, setViewState] = useState({ count: 90, offset: 0 });
  const [hoverState, setHoverState] = useState({ idx: null, pos: null });
  const [sizeRev, setSizeRev] = useState(0);
  const [chartType, setChartType] = useState('CANDLES'); // CANDLES | HEIKIN_ASHI | BAR | LINE | AREA
  const [drawTool, setDrawTool] = useState('NONE'); // NONE | HLINE | VLINE | TRENDLINE | FIB | FIB_EXT | RECT | TEXT
  const [textDraft, setTextDraft] = useState('Key Level');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pendingAnchor, setPendingAnchor] = useState(null);
  const [drawnLines, setDrawnLines] = useState(loadPersistedDrawings);
  const [clockTick, setClockTick] = useState(0);

  const dragRef = useRef({ dragging: false, startX: 0, startOffset: 0, pinchDist: null, startCount: 90 });
  const rafRef = useRef(null);

  const specPrecision = getSymbolSpec(symbol || '')?.pricePrecision ?? 2;

  useEffect(() => {
    try {
      localStorage.setItem(CHART_LINES_STORE, JSON.stringify(drawnLines));
    } catch {}
  }, [drawnLines]);

  // Reset pan when symbol/timeframe changes
  useEffect(() => {
    setViewState({ count: 90, offset: 0 });
    setHoverState({ idx: null, pos: null });
    setPendingAnchor(null);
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
  const activeKronosBars = useMemo(() => (
    overlays.kronos &&
    safeOffset === 0 &&
    kronosForecast?.symbol === symbol &&
    kronosForecast?.timeframe === timeframe &&
    Array.isArray(kronosForecast.forecast)
      ? kronosForecast.forecast.slice(0, 24)
      : []
  ), [overlays.kronos, safeOffset, kronosForecast, symbol, timeframe]);
  const rightPadSlots = safeOffset === 0 ? 1.8 + activeKronosBars.length : 0;

  // 1-second candle bar close countdown when viewing live right edge
  useEffect(() => {
    if (safeOffset !== 0) return undefined;
    const t = setInterval(() => setClockTick((v) => (v + 1) % 60), 1000);
    return () => clearInterval(t);
  }, [safeOffset]);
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
    if (candles.length === 0) return { ema10: [], ema20: [], ema50: [], ema200: [], bb: [], keltner: [], rsi: [] };
    const closes = candles.map((c) => c.close);
    return {
      ema10: overlays.ema ? calculateEMA(closes, 10) : [],
      ema20: overlays.ema ? calculateEMA(closes, 20) : [],
      ema50: overlays.ema ? calculateEMA(closes, Math.min(50, closes.length)) : [],
      ema200: overlays.ema ? calculateEMA(closes, Math.min(200, closes.length)) : [],
      bb: overlays.bollinger ? calculateBollingerBands(closes, 20, 2) : [],
      keltner: overlays.keltner ? calculateKeltnerChannels(candles, 20, 10, 1.5) : [],
      rsi: showRsi ? calculateRSI(closes, 14) : []
    };
  }, [candles, overlays.ema, overlays.bollinger, overlays.keltner, showRsi]);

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

    if (activeKronosBars.length > 0) {
      for (let i = 0; i < activeKronosBars.length; i++) {
        const kb = activeKronosBars[i];
        if (Number.isFinite(kb.low) && kb.low < minPrice) minPrice = kb.low;
        if (Number.isFinite(kb.high) && kb.high > maxPrice) maxPrice = kb.high;
      }
    }

    const priceRange = maxPrice - minPrice || 1;
    const paddedMin = minPrice - priceRange * 0.08;
    const paddedMax = maxPrice + priceRange * 0.08;
    return { paddedMin, paddedMax, paddedRange: paddedMax - paddedMin, maxVol };
  }, [visibleCandles, scopedAnalysis, overlays.plan, safeOffset, activeKronosBars]);

  // 1. Base Canvas Draw (candles, zones, S/R, indicators): never runs on mousemove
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

    const rootStyles = typeof document !== 'undefined' ? getComputedStyle(document.documentElement) : null;
    const themeCanvasBg = rootStyles?.getPropertyValue('--bg-canvas')?.trim() || '#070A0F';
    const themeSubBg = rootStyles?.getPropertyValue('--bg-secondary')?.trim() || '#141A23';
    const themeGridColor = rootStyles?.getPropertyValue('--border-color')?.trim() || '#1E2A38';
    const themeMutedColor = rootStyles?.getPropertyValue('--text-muted')?.trim() || '#788695';
    const themeEma200 = rootStyles?.getPropertyValue('--ema200-text')?.trim() || '#FFFFFF';

    ctx.fillStyle = themeCanvasBg;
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
    const stepX = chartWidth / Math.max(1, visibleCandles.length + rightPadSlots);
    const candleWidth = Math.max(2, stepX * 0.7);

    // Price grid
    if (showGrid) {
      ctx.strokeStyle = themeGridColor;
      ctx.lineWidth = 1;
      for (let i = 0; i <= 5; i++) {
        const y = (chartHeight / 5) * i;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(chartWidth, y);
        ctx.stroke();

        const priceVal = paddedMax - (paddedRange / 5) * i;
        const clampedLabelY = Math.max(12, Math.min(chartHeight - 4, y + 4));
        ctx.fillStyle = themeMutedColor;
        ctx.font = '11px IBM Plex Mono, monospace';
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

    // Custom User Drawings (H-Line, Trendline, Fibonacci Retracement, Zone Rectangle)
    const timeToX = (ts) => {
      if (!Number.isFinite(ts) || visibleCandles.length < 2) return chartWidth * 0.5;
      const firstTs = visibleCandles[0].timestamp;
      const lastTs = visibleCandles[visibleCandles.length - 1].timestamp;
      if (lastTs <= firstTs) return chartWidth * 0.5;
      const ratio = (ts - firstTs) / (lastTs - firstTs);
      return ratio * ((visibleCandles.length - 1) * stepX) + stepX / 2;
    };

    const symDrawings = Array.isArray(drawnLines[symbol]) ? drawnLines[symbol] : [];
    for (const item of symDrawings) {
      const obj = typeof item === 'number' ? { type: 'HLINE', p1: item } : item;
      if (!obj || !Number.isFinite(obj.p1)) continue;
      if (obj.type === 'HLINE') {
        const y = priceToY(obj.p1);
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
        ctx.font = 'bold 9px IBM Plex Mono, monospace';
        ctx.fillText(`H ${obj.p1.toFixed(precision)}`, 6, ly);
      } else if (obj.type === 'VLINE' && Number.isFinite(obj.t1)) {
        const xv = timeToX(obj.t1);
        if (xv >= 0 && xv <= chartWidth) {
          ctx.strokeStyle = 'rgba(185, 195, 204, 0.55)';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(xv, 0);
          ctx.lineTo(xv, chartHeight);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      } else if (obj.type === 'TEXT' && Number.isFinite(obj.p1) && obj.label) {
        const xt = Math.max(8, Math.min(chartWidth - 80, timeToX(obj.t1)));
        const yt = Math.max(14, Math.min(chartHeight - 8, priceToY(obj.p1)));
        ctx.font = 'bold 10px IBM Plex Sans, sans-serif';
        const tw = Math.min(180, ctx.measureText(obj.label).width + 10);
        ctx.fillStyle = 'rgba(29, 35, 42, 0.9)';
        ctx.fillRect(xt - 4, yt - 12, tw, 16);
        ctx.strokeStyle = '#d6b46a';
        ctx.strokeRect(xt - 4, yt - 12, tw, 16);
        ctx.fillStyle = '#f3f5f7';
        ctx.fillText(String(obj.label).slice(0, 28), xt + 1, yt - 1);
      } else if (obj.type === 'FIB_EXT' && Number.isFinite(obj.p2)) {
        const span = Math.abs(obj.p2 - obj.p1);
        const dir = obj.p2 >= obj.p1 ? 1 : -1;
        if (span > 0) {
          const extRatios = [1.0, 1.272, 1.618, 2.0];
          const xLeft = Math.max(0, Math.min(timeToX(obj.t1), timeToX(obj.t2)));
          const xRight = Math.min(chartWidth, Math.max(timeToX(obj.t1), timeToX(obj.t2), xLeft + 90));
          ctx.font = '9px IBM Plex Mono, monospace';
          for (const ratio of extRatios) {
            const lvlPrice = obj.p1 + dir * span * ratio;
            const y = priceToY(lvlPrice);
            if (y < 0 || y > chartHeight) continue;
            ctx.strokeStyle = ratio === 1.618 ? '#20C9A6' : 'rgba(214, 180, 106, 0.65)';
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.moveTo(xLeft, y);
            ctx.lineTo(xRight, y);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = '#20C9A6';
            ctx.fillText(`Ext ${ratio} (${lvlPrice.toFixed(precision)})`, xLeft + 4, Math.max(10, y - 2));
          }
        }
      } else if (obj.type === 'TRENDLINE' && Number.isFinite(obj.p2)) {
        const x1 = timeToX(obj.t1);
        const y1 = priceToY(obj.p1);
        const x2 = timeToX(obj.t2);
        const y2 = priceToY(obj.p2);
        ctx.strokeStyle = '#d6b46a';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      } else if (obj.type === 'RECT' && Number.isFinite(obj.p2)) {
        const x1 = timeToX(obj.t1);
        const y1 = priceToY(obj.p1);
        const x2 = timeToX(obj.t2);
        const y2 = priceToY(obj.p2);
        const rx = Math.min(x1, x2);
        const ry = Math.min(y1, y2);
        const rw = Math.max(4, Math.abs(x2 - x1));
        const rh = Math.max(4, Math.abs(y2 - y1));
        ctx.fillStyle = 'rgba(32, 201, 166, 0.12)';
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeStyle = 'rgba(32, 201, 166, 0.7)';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(rx, ry, rw, rh);
      } else if (obj.type === 'FIB' && Number.isFinite(obj.p2)) {
        const high = Math.max(obj.p1, obj.p2);
        const low = Math.min(obj.p1, obj.p2);
        const span = high - low;
        if (span > 0) {
          const levels = [0, 0.382, 0.5, 0.618, 1];
          const xLeft = Math.max(0, Math.min(timeToX(obj.t1), timeToX(obj.t2)));
          const xRight = Math.min(chartWidth, Math.max(timeToX(obj.t1), timeToX(obj.t2), xLeft + 80));
          ctx.font = '9px IBM Plex Mono, monospace';
          for (const ratio of levels) {
            const lvlPrice = high - span * ratio;
            const y = priceToY(lvlPrice);
            if (y < 0 || y > chartHeight) continue;
            ctx.strokeStyle = ratio === 0.618 ? '#d6b46a' : 'rgba(56, 189, 248, 0.55)';
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.moveTo(xLeft, y);
            ctx.lineTo(xRight, y);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = '#d6b46a';
            ctx.fillText(`${(ratio * 100).toFixed(1)}% (${lvlPrice.toFixed(precision)})`, xLeft + 4, Math.max(10, y - 2));
          }
        }
      }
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
        ctx.font = '9px IBM Plex Mono, monospace';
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
        ctx.font = '9px IBM Plex Sans, sans-serif';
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
        ctx.fillStyle = isBull ? 'rgba(32, 201, 166, 0.10)' : 'rgba(90, 130, 158, 0.12)';
        ctx.fillRect(chartWidth * 0.35, yTop, chartWidth * 0.65, Math.max(2, yBot - yTop));
        const ce = fvg.consequentEncroachment ?? (fTop + fBot) / 2;
        const yCe = priceToY(ce);
        if (yCe >= 0 && yCe <= chartHeight) {
          ctx.strokeStyle = isBull ? 'rgba(32, 201, 166, 0.45)' : 'rgba(214, 180, 106, 0.45)';
          ctx.setLineDash([2, 3]);
          ctx.beginPath();
          ctx.moveTo(chartWidth * 0.35, yCe);
          ctx.lineTo(chartWidth, yCe);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      // BOS & CHoCH structure transition markers when supplied by structure engine
      const structEvents = [
        ...(scopedAnalysis.structure?.bos || []),
        ...(scopedAnalysis.structure?.choch || []),
        ...(scopedAnalysis.smc?.structureEvents || [])
      ].slice(-6);
      for (const ev of structEvents) {
        const lvl = ev.level ?? ev.price;
        if (!Number.isFinite(lvl)) continue;
        const yEv = priceToY(lvl);
        if (yEv < 4 || yEv > chartHeight - 4) continue;
        const isChoch = String(ev.type || '').includes('CHOCH');
        const isBullEv = ev.direction === 'BULLISH' || ev.direction === 'bull' || ev.bias === 'BULLISH';
        const col = isChoch ? '#D6B46A' : (isBullEv ? '#20C997' : '#F06464');
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([5, 3]);
        ctx.beginPath();
        ctx.moveTo(chartWidth * 0.55, yEv);
        ctx.lineTo(chartWidth, yEv);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = col;
        ctx.font = 'bold 9px IBM Plex Mono, monospace';
        ctx.fillText(isChoch ? 'CHoCH' : 'BOS', chartWidth * 0.55 + 4, Math.max(10, yEv - 3));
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
        ctx.font = '9px IBM Plex Mono, monospace';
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
        ctx.font = 'bold 10px IBM Plex Mono, monospace';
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
        ctx.font = 'bold 9px IBM Plex Mono, monospace';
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
      ctx.font = 'bold 9px IBM Plex Mono, monospace';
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
          ctx.font = 'bold 11px IBM Plex Mono, monospace';
          ctx.fillText(tm.side === 'BUY' ? '▲' : '▼', x - 4, Math.min(chartHeight - 4, y + (tm.side === 'BUY' ? 12 : -4)));
        }
      }
      if (tm.exitTime && Number.isFinite(Number(tm.exitPrice))) {
        const idx = visibleCandles.findIndex((c) => c.timestamp >= tm.exitTime);
        if (idx >= 0) {
          const x = idx * stepX + stepX / 2;
          const y = Math.max(10, Math.min(chartHeight - 8, priceToY(Number(tm.exitPrice))));
          ctx.strokeStyle = (tm.pnl || 0) >= 0 ? '#20C997' : '#F06464';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(x - 3.5, y - 3.5);
          ctx.lineTo(x + 3.5, y + 3.5);
          ctx.moveTo(x + 3.5, y - 3.5);
          ctx.lineTo(x - 3.5, y + 3.5);
          ctx.stroke();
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

    // Candlesticks, OHLC Bars, Area, or Continuous Line Mode
    if (chartType === 'LINE' || chartType === 'AREA') {
      ctx.strokeStyle = '#20C9A6';
      ctx.lineWidth = 2;
      ctx.beginPath();
      visibleCandles.forEach((c, i) => {
        const x = i * stepX + stepX / 2;
        const y = priceToY(c.close);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      if (chartType === 'AREA' && visibleCandles.length > 1) {
        const lastX = (visibleCandles.length - 1) * stepX + stepX / 2;
        const firstX = stepX / 2;
        ctx.lineTo(lastX, chartHeight);
        ctx.lineTo(firstX, chartHeight);
        ctx.closePath();
        const grad = ctx.createLinearGradient(0, 0, 0, chartHeight);
        grad.addColorStop(0, 'rgba(32, 201, 166, 0.28)');
        grad.addColorStop(1, 'rgba(32, 201, 166, 0.01)');
        ctx.fillStyle = grad;
        ctx.fill();
      }
    } else if (chartType === 'BAR') {
      const tickArm = Math.max(2, candleWidth * 0.45);
      visibleCandles.forEach((c, i) => {
        const x = i * stepX + stepX / 2;
        const isUp = c.close >= c.open;
        ctx.strokeStyle = isUp ? bullColor : bearColor;
        ctx.lineWidth = 1.5;
        const yH = priceToY(c.high);
        const yL = priceToY(c.low);
        const yO = priceToY(c.open);
        const yC = priceToY(c.close);
        ctx.beginPath();
        ctx.moveTo(x, yH);
        ctx.lineTo(x, yL);
        ctx.moveTo(x - tickArm, yO);
        ctx.lineTo(x, yO);
        ctx.moveTo(x, yC);
        ctx.lineTo(x + tickArm, yC);
        ctx.stroke();
      });
    } else {
      // Render smooth connecting close-line behind thin/zero-range bars so flat quotes never appear as detached dots
      let hasFlatBars = false;
      for (let i = 0; i < visibleCandles.length; i++) {
        if (visibleCandles[i].high === visibleCandles[i].low) {
          hasFlatBars = true;
          break;
        }
      }
      if (hasFlatBars && visibleCandles.length > 1) {
        ctx.strokeStyle = 'rgba(32, 201, 166, 0.35)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        visibleCandles.forEach((c, i) => {
          const x = i * stepX + stepX / 2;
          const y = priceToY(c.close);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
      }
      visibleCandles.forEach((c, i) => {
        const x = i * stepX + stepX / 2;
        const isUp = c.close >= c.open;
        const color = isUp ? bullColor : bearColor;

        ctx.strokeStyle = color;
        ctx.lineWidth = 1.3;
        const yH = priceToY(c.high);
        const yL = priceToY(c.low);
        ctx.beginPath();
        ctx.moveTo(x, yH);
        ctx.lineTo(x, yL);
        ctx.stroke();

        const yOpen = priceToY(c.open);
        const yClose = priceToY(c.close);
        const rawH = Math.abs(yClose - yOpen);
        const bodyH = Math.max(2, rawH);
        const top = rawH < 2 ? Math.min(yOpen, yClose) - 1 : Math.min(yOpen, yClose);
        ctx.fillStyle = color;
        ctx.fillRect(x - candleWidth / 2, top, candleWidth, bodyH);
      });
    }

    // EMA & Bollinger Overlays (10 EMA fast execution ribbon + 200 EMA Magnetic Line)
    if (overlays.ema) {
      const drawSeries = (arr, color, lineWidth = 1.5, dash = [], tag = null) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = lineWidth;
        ctx.setLineDash(dash);
        ctx.beginPath();
        let started = false;
        let lastX = null;
        let lastY = null;
        for (let i = 0; i < visibleCandles.length; i++) {
          const val = arr[startIndex + i];
          if (val !== null && val !== undefined) {
            const x = i * stepX + stepX / 2;
            const y = priceToY(val);
            if (!started) { ctx.moveTo(x, y); started = true; }
            else ctx.lineTo(x, y);
            lastX = x;
            lastY = y;
          }
        }
        ctx.stroke();
        ctx.setLineDash([]);
        if (tag && lastX != null && lastY != null && lastY > 10 && lastY < chartHeight - 8) {
          ctx.font = 'bold 9px IBM Plex Mono, monospace';
          const tw = ctx.measureText(tag).width;
          const tx = Math.min(chartWidth - tw - 6, lastX + 6);
          const ty = lastY - 3;
          ctx.fillStyle = themeCanvasBg;
          ctx.fillRect(tx - 2, ty - 9, tw + 4, 12);
          ctx.fillStyle = color;
          ctx.fillText(tag, tx, ty);
        }
      };
      drawSeries(indicatorsMemo.ema20, 'rgba(6, 182, 212, 0.45)', 1.1, [2, 3]);
      drawSeries(indicatorsMemo.ema50, 'rgba(214, 180, 106, 0.45)', 1.1, [4, 4]);
      drawSeries(indicatorsMemo.ema200, themeEma200, 2.2, [], 'MAGNETIC LINE');
      drawSeries(indicatorsMemo.ema10, '#EF4444', 1.7, [], '10 EMA');
    }

    if (overlays.bollinger) {
      ctx.strokeStyle = 'rgba(90, 130, 158, 0.72)';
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

    if (overlays.keltner) {
      ctx.strokeStyle = 'rgba(214, 180, 106, 0.72)';
      ctx.lineWidth = 1.1;
      ctx.setLineDash([2, 3]);
      ['upper', 'lower'].forEach((bandKey) => {
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < visibleCandles.length; i++) {
          const val = indicatorsMemo.keltner[startIndex + i]?.[bandKey];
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

    // Real-Time Live Last/Bid Price Guide & Y-Axis Highlight Pill
    const liveCandle = visibleCandles[visibleCandles.length - 1];
    if (liveCandle && Number.isFinite(liveCandle.close)) {
      const yLive = priceToY(liveCandle.close);
      if (yLive >= 4 && yLive <= chartHeight - 4) {
        const isLiveUp = liveCandle.close >= liveCandle.open;
        const liveColor = isLiveUp ? bullColor : bearColor;
        ctx.save();
        ctx.strokeStyle = liveColor;
        ctx.globalAlpha = 0.75;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(0, yLive);
        ctx.lineTo(chartWidth, yLive);
        ctx.stroke();
        ctx.setLineDash([]);

        // Highlight latest price dot at rightmost bar
        const liveX = (visibleCandles.length - 1) * stepX + stepX / 2;
        ctx.fillStyle = liveColor;
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.arc(liveX, yLive, 3, 0, Math.PI * 2);
        ctx.fill();

        // Crisp Y-Axis Price Pill + Bar Close Countdown (TradingView / KLineChart parity)
        const tfMs = TIMEFRAME_MS[timeframe] || 300000;
        const barCloseAt = liveCandle.closeTime || (liveCandle.timestamp + tfMs);
        const remSec = safeOffset === 0 && Number.isFinite(barCloseAt)
          ? Math.max(0, Math.floor((barCloseAt - Date.now()) / 1000))
          : null;
        const countdownLabel = remSec !== null && remSec < 86400
          ? (remSec >= 3600
              ? `${String(Math.floor(remSec / 3600)).padStart(2, '0')}:${String(Math.floor((remSec % 3600) / 60)).padStart(2, '0')}:${String(remSec % 60).padStart(2, '0')}`
              : `${String(Math.floor(remSec / 60)).padStart(2, '0')}:${String(remSec % 60).padStart(2, '0')}`)
          : null;

        const pillH = countdownLabel ? 28 : 18;
        const pillTop = Math.max(0, Math.min(chartHeight - pillH, yLive - (countdownLabel ? 11 : 9)));
        ctx.fillStyle = liveColor;
        ctx.fillRect(chartWidth + 1, pillTop, paddingRight - 2, pillH);
        ctx.fillStyle = '#0b1120';
        ctx.font = 'bold 10px IBM Plex Mono, monospace';
        ctx.fillText(liveCandle.close.toFixed(precision), chartWidth + 6, pillTop + 12);
        if (countdownLabel) {
          ctx.font = '600 9px IBM Plex Mono, monospace';
          ctx.fillText(countdownLabel, chartWidth + 6, pillTop + 23);
        }
        ctx.restore();
      }
    }

    // Live Footprint Orderflow Clusters (Bid x Ask per price level, POC & bar delta)
    if (overlays.footprint && footprintData?.available && footprintData?.symbol === symbol && footprintData?.timeframe === timeframe && Array.isArray(footprintData.bars)) {
      const fpByTs = new Map(footprintData.bars.map((b) => [b.timestamp, b]));
      visibleCandles.forEach((c, i) => {
        const fb = fpByTs.get(c.timestamp);
        if (!fb || !Array.isArray(fb.levels) || fb.levels.length === 0) return;
        const barCenterX = i * stepX + stepX / 2;
        const barW = Math.max(4, stepX - 2);
        const leftX = barCenterX - barW / 2;
        const nextRowPx = fb.bucketStep > 0 ? Math.max(4, Math.abs(priceToY(c.high) - priceToY(c.high - fb.bucketStep))) : 8;
        const rowH = Math.min(14, Math.max(3, nextRowPx - 1));

        for (const lvl of fb.levels) {
          const y = priceToY(lvl.price);
          if (y < 2 || y > chartHeight - 2) continue;
          const intensity = fb.maxLevelVol > 0 ? Math.min(0.65, 0.15 + (lvl.totalVol / fb.maxLevelVol) * 0.5) : 0.2;
          const isDomAsk = lvl.askVol >= lvl.bidVol;
          ctx.fillStyle = isDomAsk
            ? `rgba(34, 168, 126, ${intensity.toFixed(2)})`
            : `rgba(217, 91, 91, ${intensity.toFixed(2)})`;
          ctx.fillRect(leftX, y - rowH / 2, barW, rowH);

          if (Math.abs(lvl.price - fb.pocPrice) < (fb.bucketStep * 0.45)) {
            ctx.strokeStyle = '#D6B46A';
            ctx.lineWidth = 1;
            ctx.strokeRect(leftX, y - rowH / 2, barW, rowH);
          }

          if (stepX >= 42 && rowH >= 8) {
            ctx.font = '600 8px IBM Plex Mono, monospace';
            const fmtV = (v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : (v >= 10 ? Math.round(v) : v.toFixed(1)));
            const txt = `${fmtV(lvl.bidVol)}x${fmtV(lvl.askVol)}`;
            ctx.fillStyle = (lvl.buyImbalance || lvl.sellImbalance) ? '#D6B46A' : '#F3F5F7';
            ctx.fillText(txt, leftX + 2, y + 2.5, Math.max(10, barW - 4));
          }
        }

        if (stepX >= 28) {
          const dVal = fb.delta >= 0 ? `+${fb.delta >= 10 ? Math.round(fb.delta) : fb.delta.toFixed(1)}` : `${fb.delta <= -10 ? Math.round(fb.delta) : fb.delta.toFixed(1)}`;
          ctx.font = 'bold 8px IBM Plex Mono, monospace';
          ctx.fillStyle = fb.delta >= 0 ? '#22A87E' : '#D95B5B';
          ctx.fillText(dVal, leftX + 1, Math.min(chartHeight - 4, priceToY(c.low) + 11), barW);
        }
      });
    }

    // RSI Sub-Panel
    if (showRsi) {
      const rsiTop = chartHeight + rsiGap;
      ctx.fillStyle = themeSubBg;
      ctx.fillRect(0, rsiTop, chartWidth, rsiHeight);
      ctx.strokeStyle = themeGridColor;
      ctx.strokeRect(0, rsiTop, chartWidth, rsiHeight);

      const rsiToY = (r) => rsiTop + rsiHeight - (r / 100) * rsiHeight;
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(217, 91, 91, 0.35)';
      ctx.beginPath(); ctx.moveTo(0, rsiToY(70)); ctx.lineTo(chartWidth, rsiToY(70)); ctx.stroke();
      ctx.strokeStyle = 'rgba(34, 168, 126, 0.35)';
      ctx.beginPath(); ctx.moveTo(0, rsiToY(30)); ctx.lineTo(chartWidth, rsiToY(30)); ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = '#5A829E';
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
      ctx.fillStyle = '#5A829E';
      ctx.font = '10px IBM Plex Mono, monospace';
      ctx.fillText(`RSI(14): ${latestRsi ? latestRsi.toFixed(1) : '--'}`, 8, rsiTop + 13);
      ctx.fillStyle = '#64748b';
      ctx.fillText('70', chartWidth + 6, rsiToY(70) + 3);
      ctx.fillText('30', chartWidth + 6, rsiToY(30) + 3);
    }

    // Kronos Foundation Model Forecast Bars Overlay (future projection zone right of live candles)
    if (activeKronosBars.length > 0) {
      const dividerX = visibleCandles.length * stepX;
      ctx.save();
      ctx.strokeStyle = 'rgba(214, 180, 106, 0.55)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(dividerX, 0);
      ctx.lineTo(dividerX, chartHeight);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = 'rgba(214, 180, 106, 0.9)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      const lastLive = visibleCandles[visibleCandles.length - 1];
      if (lastLive && Number.isFinite(lastLive.close)) {
        ctx.moveTo((visibleCandles.length - 1) * stepX + stepX / 2, priceToY(lastLive.close));
      }
      activeKronosBars.forEach((kb, idx) => {
        const x = (visibleCandles.length + idx) * stepX + stepX / 2;
        const yC = priceToY(kb.close);
        if (idx === 0 && !lastLive) ctx.moveTo(x, yC);
        else ctx.lineTo(x, yC);
      });
      ctx.stroke();
      ctx.setLineDash([]);

      activeKronosBars.forEach((kb, idx) => {
        const x = (visibleCandles.length + idx) * stepX + stepX / 2;
        const isUp = kb.close >= kb.open;
        const strokeClr = isUp ? 'rgba(32, 201, 166, 0.85)' : 'rgba(240, 100, 100, 0.85)';
        const fillClr = isUp ? 'rgba(32, 201, 166, 0.24)' : 'rgba(240, 100, 100, 0.24)';

        ctx.strokeStyle = strokeClr;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(x, priceToY(kb.high));
        ctx.lineTo(x, priceToY(kb.low));
        ctx.stroke();

        const yO = priceToY(kb.open);
        const yC = priceToY(kb.close);
        const top = Math.min(yO, yC);
        const bodyH = Math.max(2, Math.abs(yC - yO));
        ctx.fillStyle = fillClr;
        ctx.fillRect(x - candleWidth / 2, top, candleWidth, bodyH);
        ctx.strokeRect(x - candleWidth / 2, top, candleWidth, bodyH);
      });

      ctx.fillStyle = '#d6b46a';
      ctx.font = 'bold 10px IBM Plex Mono, monospace';
      ctx.fillText(`KRONOS (${activeKronosBars.length}B)`, Math.min(chartWidth - 92, dividerX + 6), 14);
      ctx.restore();
    }

    // Time Axis Labels (width-aware spacing prevents overlapping timestamps on 375px mobile viewports)
    ctx.fillStyle = themeMutedColor;
    ctx.font = '10px IBM Plex Mono, monospace';
    const maxLabels = Math.max(3, Math.floor(chartWidth / 64));
    const timeStep = Math.max(1, Math.floor(visibleCandles.length / maxLabels));
    let lastDrawnLabelX = -100;
    for (let i = 0; i < visibleCandles.length; i += timeStep) {
      const c = visibleCandles[i];
      if (!Number.isFinite(c.timestamp)) continue;
      const x = i * stepX + stepX / 2;
      const d = new Date(c.timestamp);
      const label = timeframe === '1D' || timeframe === '1W'
        ? d.toISOString().slice(5, 10)
        : d.toTimeString().slice(0, 5);
      const clampedX = Math.max(4, Math.min(chartWidth - 36, x - 14));
      if (clampedX - lastDrawnLabelX < 46) continue;
      lastDrawnLabelX = clampedX;
      ctx.fillText(label, clampedX, height - 6);
    }
  }, [visibleCandles, indicatorsMemo, scopedAnalysis, overlays, showRsi, geometry, precision, startIndex, timeframe, sizeRev, chartType, drawnLines, symbol, activePositions, pendingOrders, rightPadSlots, safeOffset, activeKronosBars, footprintData]);

  // 2. Fast Overlay Crosshair + Countdown Pill Canvas (avoids redrawing heavy base candles every 1s)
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

    const paddingRight = 76;
    const paddingBottom = 26;
    const chartWidth = width - paddingRight;
    const rsiHeight = showRsi ? Math.min(110, Math.floor(height * 0.22)) : 0;
    const rsiGap = showRsi ? 12 : 0;
    const chartHeight = Math.max(120, height - paddingBottom - rsiHeight - rsiGap);
    const stepX = chartWidth / Math.max(1, visibleCandles.length + rightPadSlots);

    const liveCandle = visibleCandles[visibleCandles.length - 1];
    if (liveCandle && Number.isFinite(liveCandle.close) && geometry.paddedRange > 0) {
      const yLive = chartHeight - ((liveCandle.close - geometry.paddedMin) / geometry.paddedRange) * chartHeight;
      if (yLive >= 4 && yLive <= chartHeight - 4) {
        const tfMs = TIMEFRAME_MS[timeframe] || 300000;
        const barCloseAt = liveCandle.closeTime || (liveCandle.timestamp + tfMs);
        const remSec = safeOffset === 0 && Number.isFinite(barCloseAt)
          ? Math.max(0, Math.floor((barCloseAt - Date.now()) / 1000))
          : null;
        if (remSec !== null && remSec < 86400) {
          const isUp = liveCandle.close >= liveCandle.open;
          const liveColor = isUp ? '#20c997' : '#f06464';
          const countdownLabel = remSec >= 3600
            ? `${String(Math.floor(remSec / 3600)).padStart(2, '0')}:${String(Math.floor((remSec % 3600) / 60)).padStart(2, '0')}:${String(remSec % 60).padStart(2, '0')}`
            : `${String(Math.floor(remSec / 60)).padStart(2, '0')}:${String(remSec % 60).padStart(2, '0')}`;
          const pillH = 28;
          const pillTop = Math.max(0, Math.min(chartHeight - pillH, yLive - 11));
          ctx.fillStyle = liveColor;
          ctx.fillRect(chartWidth + 1, pillTop, paddingRight - 2, pillH);
          ctx.fillStyle = '#0b1120';
          ctx.font = 'bold 10px IBM Plex Mono, monospace';
          ctx.fillText(liveCandle.close.toFixed(precision), chartWidth + 6, pillTop + 12);
          ctx.font = '600 9px IBM Plex Mono, monospace';
          ctx.fillText(countdownLabel, chartWidth + 6, pillTop + 23);
        }
      }
    }

    if (hoverState.idx === null || !hoverState.pos) return;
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
      ctx.font = '10px IBM Plex Mono, monospace';
      ctx.fillText(hoverPrice.toFixed(precision), chartWidth + 6, hoverState.pos.y + 3);
    }
    ctx.setLineDash([]);
  }, [hoverState, geometry, visibleCandles, showRsi, precision, timeframe, sizeRev, rightPadSlots, safeOffset, clockTick]);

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
      const stepXHover = chartW / Math.max(1, visibleCandles.length + rightPadSlots);
      const nextIdx = (x >= 0 && x <= chartW)
        ? Math.min(visibleCandles.length - 1, Math.max(0, Math.floor(x / stepXHover)))
        : null;

      setHoverState({ idx: nextIdx, pos: { x, y } });

      if (dragRef.current.dragging) {
        const dx = clientX - dragRef.current.startX;
        const barShift = Math.round(dx / Math.max(4, stepXHover));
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
    <div
      ref={containerRef}
      style={isFullscreen
        ? { position: 'fixed', inset: 0, zIndex: 8500, background: 'var(--bg-canvas)', display: 'flex', flexDirection: 'column' }
        : { position: 'relative', width: '100%', height: '100%', display: 'flex', flexDirection: 'column' }
      }
    >
      {/* Top OHLCV Bar */}
      <div style={{ padding: '7px 14px', background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <h2 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--accent-sky)' }}>{symbol}</h2>
          <span className="mono" style={{ fontSize: '11px', color: 'var(--accent-cyan)', fontFamily: 'var(--font-mono)', fontWeight: 600 }}>{timeframe}</span>
          {inspectedCandle && (
            <div className="mono" style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '11px', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)', flexWrap: 'wrap' }}>
              <span>O: <strong style={{ color: 'var(--text-main)', fontWeight: 600 }}>{inspectedCandle.open?.toFixed(precision)}</strong></span>
              <span>H: <strong style={{ color: 'var(--text-main)', fontWeight: 600 }}>{inspectedCandle.high?.toFixed(precision)}</strong></span>
              <span>L: <strong style={{ color: 'var(--text-main)', fontWeight: 600 }}>{inspectedCandle.low?.toFixed(precision)}</strong></span>
              <span>C: <strong style={{ color: inspectedCandle.close >= inspectedCandle.open ? bullColor : bearColor, fontWeight: 600 }}>{inspectedCandle.close >= inspectedCandle.open ? '▲ ' : '▼ '}{inspectedCandle.close?.toFixed(precision)}</strong></span>
              <span>Vol: <strong style={{ color: 'var(--accent-silver)', fontWeight: 600 }}>{Math.round(inspectedCandle.volume || 0).toLocaleString()}</strong></span>
              <span style={{ fontSize: '10px', padding: '1px 6px', borderRadius: '2px', background: inspectedCandle.state === 'FORMING' ? 'rgba(0, 201, 135, 0.14)' : 'rgba(135, 147, 162, 0.14)', color: inspectedCandle.state === 'FORMING' ? 'var(--accent-cyan)' : 'var(--neutral-500)' }}>
                {inspectedCandle.state === 'FORMING' ? 'FORMING BAR' : 'CLOSED'} · {inspectedCandle.feed || analysis?.dataSource || 'feed'} · {new Date(inspectedCandle.timestamp).toISOString().slice(11, 16)}Z
              </span>
              {overlays.ema !== false && (
                <span className="hide-on-mobile" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '10px' }}>
                  <span style={{ color: '#EF4444', fontWeight: 600 }}>● 10 EMA</span>
                  <span style={{ color: 'var(--ema200-text)', fontWeight: 600 }}>● MAGNETIC LINE (200)</span>
                </span>
              )}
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
            <option value="BAR">OHLC Bars</option>
            <option value="LINE">Line</option>
            <option value="AREA">Area</option>
          </select>
          <select
            aria-label="Drawing tool"
            className="chart-mobile-draw-select"
            value={drawTool}
            onChange={(e) => { setDrawTool(e.target.value); setPendingAnchor(null); }}
            style={{ padding: '2px 6px', fontSize: '10px', background: drawTool !== 'NONE' ? 'rgba(32,201,166,0.16)' : 'var(--bg-card)', color: drawTool !== 'NONE' ? 'var(--accent-cyan)' : 'var(--text-main)', border: `1px solid ${drawTool !== 'NONE' ? 'var(--accent-cyan)' : 'var(--border-color)'}`, borderRadius: '4px' }}
            title="Click on chart to place H-Line, Trendline, Fibonacci or Rectangle (persisted per symbol)"
          >
            <option value="NONE">Draw Tool</option>
            <option value="HLINE">+ H-Line</option>
            <option value="VLINE">+ V-Line</option>
            <option value="TRENDLINE">+ Trendline (2 clicks)</option>
            <option value="FIB">+ Fib Retrace (2 clicks)</option>
            <option value="FIB_EXT">+ Fib Extension (2 clicks)</option>
            <option value="RECT">+ Price Zone (2 clicks)</option>
            <option value="TEXT">+ Text Note</option>
          </select>
          {drawTool === 'TEXT' && (
            <input
              aria-label="Chart annotation text"
              name="chart-annotation"
              autoComplete="off"
              value={textDraft}
              onChange={(e) => setTextDraft(e.target.value)}
              placeholder="Annotation…"
              style={{ padding: '2px 6px', width: '92px', fontSize: '10px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--accent-gold)', borderRadius: '3px' }}
            />
          )}
          <button
            type="button"
            className="btn"
            style={{ padding: '2px 6px', fontSize: '10px', borderColor: isFullscreen ? 'var(--accent-cyan)' : undefined }}
            onClick={() => {
              const next = !isFullscreen;
              setIsFullscreen(next);
              if (next && containerRef.current?.requestFullscreen) {
                containerRef.current.requestFullscreen().catch(() => {});
              } else if (!next && document.fullscreenElement && document.exitFullscreen) {
                document.exitFullscreen().catch(() => {});
              }
              setTimeout(() => setSizeRev((v) => v + 1), 80);
            }}
            title="Expand chart to full screen"
          >
            {isFullscreen ? 'Exit Full' : 'Full Screen'}
          </button>
          {pendingAnchor && (
            <span style={{ fontSize: '10px', color: 'var(--accent-gold)', fontFamily: 'var(--font-mono)' }}>Click 2nd point…</span>
          )}
          {(drawnLines[symbol]?.length || 0) > 0 && (
            <button
              className="btn"
              style={{ padding: '2px 6px', fontSize: '10px', color: '#f87171' }}
              onClick={() => { setDrawnLines(prev => ({ ...prev, [symbol]: [] })); setPendingAnchor(null); }}
            >
              Clear Drawings
            </button>
          )}
          <button
            className="btn"
            style={{ padding: '2px 6px', fontSize: '10px' }}
            onClick={() => {
              const canvas = baseCanvasRef.current;
              if (!canvas) return;
              const a = document.createElement('a');
              a.download = `${symbol}_${timeframe}_chart.png`;
              a.href = canvas.toDataURL('image/png');
              a.click();
            }}
            title="Export chart snapshot as PNG"
          >
            PNG
          </button>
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

      {/* Stacked Dual Canvas Container with Docked Left Drawing Rail on Desktop */}
      <div className="chart-workspace-body">
        <aside className="chart-draw-rail" aria-label="Chart drawing tools">
          {[
            { id: 'NONE', icon: 'crosshair', title: 'Crosshair / Pan' },
            { id: 'HLINE', icon: 'hline', title: 'Horizontal Line' },
            { id: 'VLINE', icon: 'vline', title: 'Vertical Line' },
            { id: 'TRENDLINE', icon: 'trend', title: 'Trendline (2 clicks)' },
            { id: 'FIB', icon: 'fib', title: 'Fibonacci Retracement (2 clicks)' },
            { id: 'RECT', icon: 'rect', title: 'Price Zone Box (2 clicks)' },
            { id: 'TEXT', icon: 'type', title: 'Text Annotation' }
          ].map((tool) => (
            <button
              key={tool.id}
              type="button"
              className={`chart-draw-btn${drawTool === tool.id ? ' active' : ''}`}
              title={tool.title}
              aria-label={tool.title}
              aria-pressed={drawTool === tool.id}
              onClick={() => { setDrawTool(tool.id); setPendingAnchor(null); }}
            >
              <Icon name={tool.icon} size={15} />
            </button>
          ))}
          <button
            type="button"
            className={`chart-draw-btn${drawTool === 'FIB_EXT' ? ' active' : ''}`}
            title="Fibonacci Extension (2 clicks)"
            aria-label="Fibonacci Extension"
            aria-pressed={drawTool === 'FIB_EXT'}
            onClick={() => { setDrawTool('FIB_EXT'); setPendingAnchor(null); }}
          >
            <span style={{ fontSize: '9px', fontFamily: 'var(--font-mono)' }}>EXT</span>
          </button>
          {(drawnLines[symbol]?.length || 0) > 0 && (
            <button
              type="button"
              className="chart-draw-btn"
              style={{ color: 'var(--accent-red)', marginTop: 'auto' }}
              title="Clear all drawings on symbol"
              aria-label="Clear drawings"
              onClick={() => { setDrawnLines(prev => ({ ...prev, [symbol]: [] })); setPendingAnchor(null); }}
            >
              <Icon name="trash" size={14} />
            </button>
          )}
        </aside>
        <div style={{ flex: 1, position: 'relative', width: '100%', minHeight: 0 }}>
        {visibleCandles.length === 0 && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '10px', zIndex: 2, color: 'var(--text-muted)', fontSize: '12px', padding: '16px', textAlign: 'center' }}>
            <div className="skeleton" style={{ width: '60%', height: '140px' }} />
            <span>
              {dataMode === 'OFFLINE' || dataMode === 'STALE'
                ? `${symbol} (${timeframe}) feed currently unavailable or disconnected.`
                : `Waiting for verified ${symbol} (${timeframe}) OHLCV bars...`}
            </span>
          </div>
        )}
        <canvas
          ref={baseCanvasRef}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }}
        />
        <canvas
          ref={overlayCanvasRef}
          onMouseDown={(e) => {
            if (drawTool !== 'NONE' && geometry && overlayCanvasRef.current && visibleCandles.length > 0) {
              const rect = overlayCanvasRef.current.getBoundingClientRect();
              const x = e.clientX - rect.left;
              const y = e.clientY - rect.top;
              const chartW = rect.width - 76;
              const rsiH = showRsi ? Math.min(110, Math.floor(rect.height * 0.22)) : 0;
              const chartH = Math.max(120, rect.height - 26 - rsiH - (showRsi ? 12 : 0));
              if (y >= 0 && y <= chartH && x >= 0 && x <= chartW) {
                const priceAtClick = geometry.paddedMax - (y / chartH) * geometry.paddedRange;
                const stepXClick = chartW / Math.max(1, visibleCandles.length + rightPadSlots);
                const barIdx = Math.min(visibleCandles.length - 1, Math.max(0, Math.floor(x / stepXClick)));
                const tsAtClick = visibleCandles[barIdx]?.timestamp || Date.now();
                if (drawTool === 'HLINE' || drawTool === 'VLINE' || drawTool === 'TEXT') {
                  setDrawnLines(prev => ({
                    ...prev,
                    [symbol]: [
                      ...(prev[symbol] || []),
                      { type: drawTool, p1: priceAtClick, t1: tsAtClick, ...(drawTool === 'TEXT' ? { label: textDraft.trim() || 'Note' } : {}) }
                    ]
                  }));
                  setDrawTool('NONE');
                  setPendingAnchor(null);
                  return;
                }
                if (!pendingAnchor) {
                  setPendingAnchor({ price: priceAtClick, timestamp: tsAtClick });
                  return;
                }
                setDrawnLines(prev => ({
                  ...prev,
                  [symbol]: [
                    ...(prev[symbol] || []),
                    { type: drawTool, p1: pendingAnchor.price, t1: pendingAnchor.timestamp, p2: priceAtClick, t2: tsAtClick }
                  ]
                }));
                setPendingAnchor(null);
                setDrawTool('NONE');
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
    </div>
  );
}
