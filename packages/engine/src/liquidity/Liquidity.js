/**
 * Liquidity Engine
 * Identifies likely liquidity pools (Equal Highs, Equal Lows, Round Numbers).
 * Enforces probabilistic wording per Principle P6 and Section 6.3.
 */

import { calculateATR } from '../indicators/ATR.js';

export function detectLiquidityPools(candles, swings, atrToleranceMult = 0.2) {
  if (!Array.isArray(candles) || !Array.isArray(swings) || swings.length === 0) return [];

  const atrSeries = calculateATR(candles, 14);
  const latestATR = atrSeries[atrSeries.length - 1] || 1.0;
  const tolerance = latestATR * atrToleranceMult;

  const swingHighs = swings.filter(s => s.kind === 'SWING_HIGH');
  const swingLows = swings.filter(s => s.kind === 'SWING_LOW');

  const pools = [];

  // 1. Equal Highs (EQH) -> Potential Buy-Side Liquidity Pool
  for (let i = 0; i < swingHighs.length; i++) {
    for (let j = i + 1; j < swingHighs.length; j++) {
      const sh1 = swingHighs[i];
      const sh2 = swingHighs[j];

      if (Math.abs(sh1.price - sh2.price) <= tolerance) {
        const poolPrice = (sh1.price + sh2.price) / 2;
        pools.push({
          id: `eqh_${sh1.id}_${sh2.id}`,
          kind: 'BUY_SIDE_LIQUIDITY',
          type: 'EQUAL_HIGHS',
          label: 'Estimated buy-side liquidity area (EQH)',
          price: Number(poolPrice.toFixed(4)),
          swings: [sh1.id, sh2.id],
          eventTime: Math.max(sh1.eventTime, sh2.eventTime),
          knownAt: Math.max(sh1.knownAt, sh2.knownAt),
          state: 'UNTAPPED'
        });
      }
    }
  }

  // 2. Equal Lows (EQL) -> Potential Sell-Side Liquidity Pool
  for (let i = 0; i < swingLows.length; i++) {
    for (let j = i + 1; j < swingLows.length; j++) {
      const sl1 = swingLows[i];
      const sl2 = swingLows[j];

      if (Math.abs(sl1.price - sl2.price) <= tolerance) {
        const poolPrice = (sl1.price + sl2.price) / 2;
        pools.push({
          id: `eql_${sl1.id}_${sl2.id}`,
          kind: 'SELL_SIDE_LIQUIDITY',
          type: 'EQUAL_LOWS',
          label: 'Estimated sell-side liquidity area (EQL)',
          price: Number(poolPrice.toFixed(4)),
          swings: [sl1.id, sl2.id],
          eventTime: Math.max(sl1.eventTime, sl2.eventTime),
          knownAt: Math.max(sl1.knownAt, sl2.knownAt),
          state: 'UNTAPPED'
        });
      }
    }
  }

  return pools;
}
