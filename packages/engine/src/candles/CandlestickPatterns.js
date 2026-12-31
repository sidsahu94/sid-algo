/**
 * Candlestick Pattern Engine
 * Section 6.9 Specification
 * Detects classic single and multi-candle formations in contextual price structure.
 */

import { calculateATR } from '../indicators/ATR.js';

export function detectCandlestickPatterns(candles, atrPeriod = 14) {
  if (!Array.isArray(candles) || candles.length < 2) return [];

  const atrSeries = calculateATR(candles, atrPeriod);
  const patterns = [];

  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const prev = candles[i - 1];
    const atr = atrSeries[i] || (c.high - c.low) || 1.0;
    const body = Math.abs(c.close - c.open);
    const range = c.high - c.low;
    const upperWick = c.high - Math.max(c.open, c.close);
    const lowerWick = Math.min(c.open, c.close) - c.low;
    const isBull = c.close >= c.open;

    // 1. Doji: Body < 10% of total range
    if (range > 0 && (body / range) <= 0.1) {
      patterns.push({
        pattern: 'DOJI',
        direction: 'neutral',
        strength: 0.5,
        timestamp: c.timestamp,
        context: 'indecision'
      });
    }

    // 2. Hammer: Lower wick >= 2 * body, small upper wick, preceded by downtrend
    if (lowerWick >= 2 * body && upperWick <= Math.max(0.5 * body, 0.1 * range) && prev.close < prev.open) {
      patterns.push({
        pattern: 'HAMMER',
        direction: 'bull',
        strength: 0.7,
        timestamp: c.timestamp,
        context: 'bullish_reversal_attempt'
      });
    }

    // 3. Shooting Star: Upper wick >= 2 * body, small lower wick, preceded by uptrend
    if (upperWick >= 2 * body && lowerWick <= Math.max(0.5 * body, 0.1 * range) && prev.close > prev.open) {
      patterns.push({
        pattern: 'SHOOTING_STAR',
        direction: 'bear',
        strength: 0.7,
        timestamp: c.timestamp,
        context: 'bearish_reversal_attempt'
      });
    }

    // 4. Bullish Engulfing: Prior candle red, current candle green and completely engulfs prior body
    if (prev.close < prev.open && isBull && c.open <= prev.close && c.close >= prev.open) {
      patterns.push({
        pattern: 'BULLISH_ENGULFING',
        direction: 'bull',
        strength: 0.8,
        timestamp: c.timestamp,
        context: 'bullish_expansion'
      });
    }

    // 5. Bearish Engulfing: Prior candle green, current candle red and engulfs prior body
    if (prev.close > prev.open && !isBull && c.open >= prev.close && c.close <= prev.open) {
      patterns.push({
        pattern: 'BEARISH_ENGULFING',
        direction: 'bear',
        strength: 0.8,
        timestamp: c.timestamp,
        context: 'bearish_expansion'
      });
    }

    // 6. Marubozu: Body >= 85% of entire candle range
    if (range > 0 && (body / range) >= 0.85) {
      patterns.push({
        pattern: isBull ? 'BULLISH_MARUBOZU' : 'BEARISH_MARUBOZU',
        direction: isBull ? 'bull' : 'bear',
        strength: 0.85,
        timestamp: c.timestamp,
        context: 'strong_momentum_drive'
      });
    }
  }

  return patterns;
}
