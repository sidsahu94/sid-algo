/**
 * Candle Behaviour Analyzer
 * Strictly mathematical OHLC structure metrics, candlestick pattern classification,
 * and neutral observation summaries (zero trade recommendations).
 */

export function analyzeCandleStructure(candle) {
  if (!candle || !Number.isFinite(candle.open) || !Number.isFinite(candle.high) || !Number.isFinite(candle.low) || !Number.isFinite(candle.close)) {
    return null;
  }
  const open = Number(candle.open);
  const high = Number(candle.high);
  const low = Number(candle.low);
  const close = Number(candle.close);
  const totalRange = Math.max(0, high - low);
  const bodySize = Math.abs(close - open);
  const upperWick = Math.max(0, high - Math.max(open, close));
  const lowerWick = Math.max(0, Math.min(open, close) - low);

  const direction = close > open ? 'BULLISH' : (close < open ? 'BEARISH' : 'NEUTRAL');
  const bodyToRangeRatio = totalRange > 0 ? bodySize / totalRange : 0;
  const safeBody = Math.max(bodySize, totalRange * 0.01, 1e-12);
  const upperWickToBodyRatio = totalRange > 0 ? upperWick / safeBody : 0;
  const lowerWickToBodyRatio = totalRange > 0 ? lowerWick / safeBody : 0;
  const dominantWick = Math.max(upperWick, lowerWick);
  const wickToBodyRatio = totalRange > 0 ? dominantWick / safeBody : 0;
  const closingPosition = totalRange > 0 ? (close - low) / totalRange : 0.5;
  const isForming = candle.state === 'FORMING';

  return {
    open,
    high,
    low,
    close,
    bodySize: Number(bodySize.toFixed(6)),
    upperWick: Number(upperWick.toFixed(6)),
    lowerWick: Number(lowerWick.toFixed(6)),
    totalRange: Number(totalRange.toFixed(6)),
    direction,
    bodyToRangeRatio: Number(bodyToRangeRatio.toFixed(4)),
    upperWickToBodyRatio: Number(upperWickToBodyRatio.toFixed(4)),
    lowerWickToBodyRatio: Number(lowerWickToBodyRatio.toFixed(4)),
    wickToBodyRatio: Number(wickToBodyRatio.toFixed(4)),
    closingPosition: Number(closingPosition.toFixed(4)),
    isForming,
    candleStatus: isForming ? 'FORMING' : 'CLOSED',
    timestamp: candle.timestamp,
    closeTime: candle.closeTime || null
  };
}

export function classifyCandleBehaviour(candles, index = -1, config = {}) {
  if (!Array.isArray(candles) || candles.length === 0) return null;
  const idx = index < 0 ? candles.length + index : index;
  if (idx < 0 || idx >= candles.length) return null;

  const curr = candles[idx];
  const prev = idx > 0 ? candles[idx - 1] : null;
  const structure = analyzeCandleStructure(curr);
  if (!structure) return null;

  const wickRatioMin = Number(config.rejectionWickRatio) || 1.5;
  const { totalRange, bodySize, upperWick, lowerWick, direction, bodyToRangeRatio, closingPosition } = structure;
  const patterns = [];

  if (totalRange > 0) {
    // 1. Bullish Engulfing
    if (prev && prev.close < prev.open && curr.close > curr.open && curr.open <= prev.close && curr.close >= prev.open && bodySize > 0) {
      patterns.push('BULLISH_ENGULFING');
    }
    // 2. Bearish Engulfing
    if (prev && prev.close > prev.open && curr.close < curr.open && curr.open >= prev.close && curr.close <= prev.open && bodySize > 0) {
      patterns.push('BEARISH_ENGULFING');
    }
    // 3. Hammer (pronounced lower wick, closing in upper part of range)
    const refBody = Math.max(bodySize, totalRange * 0.05);
    if (lowerWick >= wickRatioMin * refBody && upperWick <= totalRange * 0.22 && lowerWick >= totalRange * 0.42 && closingPosition >= 0.58) {
      patterns.push('HAMMER');
    }
    // 4. Shooting Star (pronounced upper wick, closing in lower part of range)
    if (upperWick >= wickRatioMin * refBody && lowerWick <= totalRange * 0.22 && upperWick >= totalRange * 0.42 && closingPosition <= 0.42) {
      patterns.push('SHOOTING_STAR');
    }
    // 5. Strong Bullish / Strong Bearish expansion bars
    if (direction === 'BULLISH' && bodyToRangeRatio >= 0.70 && closingPosition >= 0.75) {
      patterns.push('STRONG_BULLISH_CANDLE');
    } else if (direction === 'BEARISH' && bodyToRangeRatio >= 0.70 && closingPosition <= 0.25) {
      patterns.push('STRONG_BEARISH_CANDLE');
    }
    // 6. Indecision candle (narrow body vs total range)
    if (bodyToRangeRatio <= 0.15) {
      patterns.push('INDECISION_CANDLE');
    }
  } else {
    patterns.push('FLAT_BAR');
  }

  const primaryPattern = patterns[0] || (direction === 'BULLISH' ? 'BULLISH_BAR' : (direction === 'BEARISH' ? 'BEARISH_BAR' : 'NEUTRAL_BAR'));

  // Quantitative rejection strength score (0-100): solely measures wick proportion + closing recovery
  let rejectionBias = 'NONE';
  let rejectionStrength = 0;
  if (totalRange > 0) {
    const lowerRatio = lowerWick / totalRange;
    const upperRatio = upperWick / totalRange;
    if (lowerRatio >= 0.35 && closingPosition >= 0.55 && lowerRatio >= upperRatio * 1.35) {
      rejectionBias = 'BULLISH_REJECTION';
      rejectionStrength = Math.min(100, Math.round((lowerRatio * 65 + closingPosition * 35)));
    } else if (upperRatio >= 0.35 && closingPosition <= 0.45 && upperRatio >= lowerRatio * 1.35) {
      rejectionBias = 'BEARISH_REJECTION';
      rejectionStrength = Math.min(100, Math.round((upperRatio * 65 + (1 - closingPosition) * 35)));
    }
  }

  return {
    ...structure,
    patterns,
    primaryPattern,
    rejectionBias,
    rejectionStrength
  };
}

export class CandleBehaviourAnalyzer {
  analyzeStructure(candle) {
    return analyzeCandleStructure(candle);
  }

  analyze(candles, index = -1, config = {}) {
    return classifyCandleBehaviour(candles, index, config);
  }
}
