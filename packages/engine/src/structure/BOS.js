/**
 * Break of Structure (BOS) Engine
 * Section 6.2 Specification
 * Rules:
 * 1. Candle body must close beyond the last confirmed swing in the trend direction.
 * 2. Wick-only break is classified as a sweep candidate, never a BOS.
 * 3. Evaluates displacement: body >= k * ATR.
 */

import { calculateATR } from '../indicators/ATR.js';

export function detectBOS(candles, swings, trend = 'UPTREND', atrPeriod = 14) {
  if (!Array.isArray(candles) || !Array.isArray(swings) || swings.length === 0) return [];

  const atrSeries = calculateATR(candles, atrPeriod);
  const bosEvents = [];

  const swingHighs = swings.filter(s => s.kind === 'SWING_HIGH').sort((a, b) => a.eventTime - b.eventTime);
  const swingLows = swings.filter(s => s.kind === 'SWING_LOW').sort((a, b) => a.eventTime - b.eventTime);

  for (let i = 0; i < candles.length; i++) {
    const candle = candles[i];
    const atr = atrSeries[i] || (candle.high - candle.low);
    const body = Math.abs(candle.close - candle.open);
    const isBullCandle = candle.close > candle.open;
    const isBearCandle = candle.close < candle.open;

    // Bullish BOS in Uptrend: body closes above prior swing high that was ALREADY known at candle close
    if (trend === 'UPTREND' && isBullCandle) {
      for (const sh of swingHighs) {
        if (sh.knownAt <= candle.timestamp && candle.close > sh.price) {
          // Check displacement
          const hasDisplacement = body >= 1.2 * atr;
          bosEvents.push({
            id: `bos_bull_${candle.timestamp}_${sh.id}`,
            kind: 'BOS',
            direction: 'bull',
            timeframe: candle.timeframe || '1m',
            eventTime: candle.timestamp,
            knownAt: candle.closeTime || candle.timestamp + 60000,
            confirmedLater: false,
            price: candle.close,
            brokenSwingId: sh.id,
            brokenLevel: sh.price,
            hasDisplacement,
            strength: hasDisplacement ? 0.9 : 0.6
          });
          break; // break once satisfied for latest relevant swing
        }
      }
    }

    // Bearish BOS in Downtrend: body closes below prior swing low
    if (trend === 'DOWNTREND' && isBearCandle) {
      for (const sl of swingLows) {
        if (sl.knownAt <= candle.timestamp && candle.close < sl.price) {
          const hasDisplacement = body >= 1.2 * atr;
          bosEvents.push({
            id: `bos_bear_${candle.timestamp}_${sl.id}`,
            kind: 'BOS',
            direction: 'bear',
            timeframe: candle.timeframe || '1m',
            eventTime: candle.timestamp,
            knownAt: candle.closeTime || candle.timestamp + 60000,
            confirmedLater: false,
            price: candle.close,
            brokenSwingId: sl.id,
            brokenLevel: sl.price,
            hasDisplacement,
            strength: hasDisplacement ? 0.9 : 0.6
          });
          break;
        }
      }
    }
  }

  return bosEvents;
}
