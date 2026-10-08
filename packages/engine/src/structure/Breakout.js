/**
 * Breakout & Retest Engine
 * Detects confirmed breakouts, retests, and fake breakouts (bull/bear traps).
 * Section 6.8 Specification
 */

import { calculateATR } from '../indicators/ATR.js';

export function analyzeBreakouts(candles, srLevels, atrPeriod = 14) {
  if (!Array.isArray(candles) || !Array.isArray(srLevels) || srLevels.length === 0) return [];

  const atrSeries = calculateATR(candles, atrPeriod);
  const events = [];

  for (let i = 1; i < candles.length; i++) {
    const candle = candles[i];
    const prevCandle = candles[i - 1];
    const atr = atrSeries[i] || (candle.high - candle.low);

    for (const sr of srLevels) {
      const level = sr.level;

      // Bullish Breakout above Resistance: previous close below or at level, current body closes beyond level by >= 0.2 ATR
      if (prevCandle.close <= level && candle.close > level + (0.2 * atr)) {
        // Check next few bars if available to verify if it was a Fake Breakout
        let isFakeBreakout = false;
        for (let j = i + 1; j <= Math.min(candles.length - 1, i + 3); j++) {
          if (candles[j].close < level) {
            isFakeBreakout = true;
            break;
          }
        }

        events.push({
          id: `breakout_bull_${candle.timestamp}_${sr.id}`,
          kind: isFakeBreakout ? 'FAKE_BREAKOUT' : 'BREAKOUT',
          direction: isFakeBreakout ? 'bear' : 'bull',
          level,
          srId: sr.id,
          eventTime: candle.timestamp,
          knownAt: candle.closeTime || candle.timestamp + 60000,
          confirmedLater: false,
          price: candle.close,
          isFake: isFakeBreakout,
          strength: isFakeBreakout ? 0.8 : 0.75
        });
      }

      // Bearish Breakdown below Support: previous close above or at level, current body closes below level by >= 0.2 ATR
      if (prevCandle.close >= level && candle.close < level - (0.2 * atr)) {
        let isFakeBreakout = false;
        for (let j = i + 1; j <= Math.min(candles.length - 1, i + 3); j++) {
          if (candles[j].close > level) {
            isFakeBreakout = true;
            break;
          }
        }

        events.push({
          id: `breakdown_bear_${candle.timestamp}_${sr.id}`,
          kind: isFakeBreakout ? 'FAKE_BREAKDOWN' : 'BREAKDOWN',
          direction: isFakeBreakout ? 'bull' : 'bear',
          level,
          srId: sr.id,
          eventTime: candle.timestamp,
          knownAt: candle.closeTime || candle.timestamp + 60000,
          confirmedLater: false,
          price: candle.close,
          isFake: isFakeBreakout,
          strength: isFakeBreakout ? 0.8 : 0.75
        });
      }
    }
  }

  return events;
}
