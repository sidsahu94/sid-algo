/**
 * Break of Structure (BOS) Engine
 * Rules:
 * 1. Candle body must close beyond the latest unbroken confirmed swing in trend direction.
 * 2. Each confirmed swing can only be broken once (no repeated firing on the same swing).
 * 3. Evaluates displacement: body >= 1.2 * ATR.
 */

import { calculateATR } from '../indicators/ATR.js';

export function detectBOS(candles, swings, trend = 'UPTREND', atrPeriod = 14) {
  if (!Array.isArray(candles) || !Array.isArray(swings) || swings.length === 0) return [];

  const atrSeries = calculateATR(candles, atrPeriod);
  const bosEvents = [];

  // Sort newest first to always test the most recent relevant swing first
  const swingHighs = swings.filter(s => s.kind === 'SWING_HIGH').sort((a, b) => b.eventTime - a.eventTime);
  const swingLows = swings.filter(s => s.kind === 'SWING_LOW').sort((a, b) => b.eventTime - a.eventTime);
  const brokenHighIds = new Set();
  const brokenLowIds = new Set();

  for (let i = 0; i < candles.length; i++) {
    const candle = candles[i];
    const atr = atrSeries[i] || (candle.high - candle.low);
    const body = Math.abs(candle.close - candle.open);
    const isBullCandle = candle.close > candle.open;
    const isBearCandle = candle.close < candle.open;

    if (trend === 'UPTREND' && isBullCandle) {
      for (const sh of swingHighs) {
        if (!brokenHighIds.has(sh.id) && sh.knownAt <= candle.timestamp && candle.close > sh.price) {
          brokenHighIds.add(sh.id);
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
            strength: hasDisplacement ? 0.9 : 0.65
          });
          break;
        }
      }
    }

    if (trend === 'DOWNTREND' && isBearCandle) {
      for (const sl of swingLows) {
        if (!brokenLowIds.has(sl.id) && sl.knownAt <= candle.timestamp && candle.close < sl.price) {
          brokenLowIds.add(sl.id);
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
            strength: hasDisplacement ? 0.9 : 0.65
          });
          break;
        }
      }
    }
  }

  return bosEvents;
}
