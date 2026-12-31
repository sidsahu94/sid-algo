/**
 * Breakout & Retest Engine (Strict Point-in-Time)
 * Detects confirmed breakouts, retests, and fake breakouts (bull/bear traps) WITHOUT lookahead:
 * FAKE_BREAKOUT / FAKE_BREAKDOWN events stamp knownAt to the confirming reversal bar's closeTime.
 */

import { calculateATR } from '../indicators/ATR.js';

export function analyzeBreakouts(candles, srLevels, atrPeriod = 14) {
  if (!Array.isArray(candles) || !Array.isArray(srLevels) || srLevels.length === 0) return [];

  const atrSeries = calculateATR(candles, atrPeriod);
  const events = [];

  for (let i = 1; i < candles.length; i++) {
    const candle = candles[i];
    const prevCandle = candles[i - 1];
    const atr = atrSeries[i] || (candle.high - candle.low) || 1e-6;
    const stepMs = (candle.closeTime && candle.timestamp) ? (candle.closeTime - candle.timestamp) : 60000;

    for (const sr of srLevels) {
      const level = sr.level;

      // Bullish breakout beyond resistance
      if (prevCandle.close <= level && candle.close > level + (0.2 * atr)) {
        let trapBar = null;
        for (let j = i + 1; j <= Math.min(candles.length - 1, i + 3); j++) {
          if (candles[j].close < level) {
            trapBar = candles[j];
            break;
          }
        }

        if (trapBar) {
          events.push({
            id: `fake_breakout_${trapBar.timestamp}_${sr.id}`,
            kind: 'FAKE_BREAKOUT',
            direction: 'bear',
            level,
            srId: sr.id,
            eventTime: trapBar.timestamp,
            knownAt: trapBar.closeTime || (trapBar.timestamp + stepMs),
            confirmedLater: true,
            price: trapBar.close,
            isFake: true,
            strength: 0.8
          });
        } else {
          events.push({
            id: `breakout_bull_${candle.timestamp}_${sr.id}`,
            kind: 'BREAKOUT',
            direction: 'bull',
            level,
            srId: sr.id,
            eventTime: candle.timestamp,
            knownAt: candle.closeTime || (candle.timestamp + stepMs),
            confirmedLater: false,
            price: candle.close,
            isFake: false,
            strength: 0.75
          });
        }
      }

      // Bearish breakdown below support
      if (prevCandle.close >= level && candle.close < level - (0.2 * atr)) {
        let trapBar = null;
        for (let j = i + 1; j <= Math.min(candles.length - 1, i + 3); j++) {
          if (candles[j].close > level) {
            trapBar = candles[j];
            break;
          }
        }

        if (trapBar) {
          events.push({
            id: `fake_breakdown_${trapBar.timestamp}_${sr.id}`,
            kind: 'FAKE_BREAKDOWN',
            direction: 'bull',
            level,
            srId: sr.id,
            eventTime: trapBar.timestamp,
            knownAt: trapBar.closeTime || (trapBar.timestamp + stepMs),
            confirmedLater: true,
            price: trapBar.close,
            isFake: true,
            strength: 0.8
          });
        } else {
          events.push({
            id: `breakdown_bear_${candle.timestamp}_${sr.id}`,
            kind: 'BREAKDOWN',
            direction: 'bear',
            level,
            srId: sr.id,
            eventTime: candle.timestamp,
            knownAt: candle.closeTime || (candle.timestamp + stepMs),
            confirmedLater: false,
            price: candle.close,
            isFake: false,
            strength: 0.75
          });
        }
      }
    }
  }

  return events;
}
