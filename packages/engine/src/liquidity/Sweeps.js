/**
 * Liquidity Sweep / Grab / Stop-Hunt Engine
 * Section 6.3 Specification
 * Quantifies wick rejection, penetration depth, and returns 0-100 probabilistic score.
 */

import { calculateATR } from '../indicators/ATR.js';

export function detectLiquiditySweeps(candles, swings, atrPeriod = 14) {
  if (!Array.isArray(candles) || !Array.isArray(swings) || swings.length === 0) return [];

  const atrSeries = calculateATR(candles, atrPeriod);
  const sweeps = [];

  const swingHighs = swings.filter(s => s.kind === 'SWING_HIGH');
  const swingLows = swings.filter(s => s.kind === 'SWING_LOW');
  const sweptHighIds = new Set();
  const sweptLowIds = new Set();

  for (let i = 0; i < candles.length; i++) {
    const candle = candles[i];
    const atr = atrSeries[i] || (candle.high - candle.low) || 1.0;
    const body = Math.abs(candle.close - candle.open);
    const upperWick = candle.high - Math.max(candle.open, candle.close);
    const lowerWick = Math.min(candle.open, candle.close) - candle.low;

    // 1. Bearish Sweep of Buy-Side Liquidity (Stop hunt above swing high; single sweep per swing pool)
    for (const sh of swingHighs) {
      if (sweptHighIds.has(sh.id)) continue;
      if (sh.knownAt <= candle.timestamp && candle.high > sh.price && candle.close < sh.price) {
        sweptHighIds.add(sh.id);
        const penetration = candle.high - sh.price;
        const penetrationATR = penetration / atr;
        const wickRatio = body > 0 ? upperWick / body : 2.0;

        // Calculate 0-100 score
        let score = 50;
        if (wickRatio >= 2.0) score += 20;
        else if (wickRatio >= 1.0) score += 10;
        if (penetrationATR >= 0.2 && penetrationATR <= 1.5) score += 15;
        if (candle.close < candle.open) score += 10; // Red rejection bar

        score = Math.min(95, score); // Capped below 100 to avoid false certainty

        sweeps.push({
          id: `sweep_buyside_${candle.timestamp}_${sh.id}`,
          kind: 'LIQUIDITY_SWEEP',
          direction: 'bear',
          label: `Potential buy-side liquidity sweep (${score}/100)`,
          timeframe: candle.timeframe || '1m',
          eventTime: candle.timestamp,
          knownAt: candle.closeTime || candle.timestamp + 60000,
          confirmedLater: false,
          sweptLevel: sh.price,
          targetSwingId: sh.id,
          score,
          components: {
            penetrationATR: Number(penetrationATR.toFixed(2)),
            wickRatio: Number(wickRatio.toFixed(2)),
            rejectedBackInside: true
          }
        });
      }
    }

    // 2. Bullish Sweep of Sell-Side Liquidity (Stop hunt below swing low; single sweep per swing pool)
    for (const sl of swingLows) {
      if (sweptLowIds.has(sl.id)) continue;
      if (sl.knownAt <= candle.timestamp && candle.low < sl.price && candle.close > sl.price) {
        sweptLowIds.add(sl.id);
        const penetration = sl.price - candle.low;
        const penetrationATR = penetration / atr;
        const wickRatio = body > 0 ? lowerWick / body : 2.0;

        let score = 50;
        if (wickRatio >= 2.0) score += 20;
        else if (wickRatio >= 1.0) score += 10;
        if (penetrationATR >= 0.2 && penetrationATR <= 1.5) score += 15;
        if (candle.close > candle.open) score += 10; // Green rejection bar

        score = Math.min(95, score);

        sweeps.push({
          id: `sweep_sellside_${candle.timestamp}_${sl.id}`,
          kind: 'LIQUIDITY_SWEEP',
          direction: 'bull',
          label: `Potential sell-side liquidity sweep (${score}/100)`,
          timeframe: candle.timeframe || '1m',
          eventTime: candle.timestamp,
          knownAt: candle.closeTime || candle.timestamp + 60000,
          confirmedLater: false,
          sweptLevel: sl.price,
          targetSwingId: sl.id,
          score,
          components: {
            penetrationATR: Number(penetrationATR.toFixed(2)),
            wickRatio: Number(wickRatio.toFixed(2)),
            rejectedBackInside: true
          }
        });
      }
    }
  }

  return sweeps;
}
