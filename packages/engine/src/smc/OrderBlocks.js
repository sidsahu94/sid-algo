/**
 * Order Block & Breaker Block Engine
 * Section 6.4 Specification
 * Identifies origin candles before displacement breaks structure and tracks mitigation lifecycle.
 */

export function detectOrderBlocks(candles, bosEvents) {
  if (!Array.isArray(candles) || !Array.isArray(bosEvents) || bosEvents.length === 0) return [];

  const orderBlocks = [];
  const seenIds = new Set();

  for (const bos of bosEvents) {
    // Find candle index where BOS occurred
    const bosIdx = candles.findIndex(c => c.timestamp === bos.eventTime);
    if (bosIdx < 2) continue;

    if (bos.direction === 'bull') {
      // Look back for the last bearish (red) candle before the upward displacement
      for (let j = bosIdx - 1; j >= Math.max(0, bosIdx - 6); j--) {
        const c = candles[j];
        if (c.close < c.open) {
          const obId = `ob_bull_${c.timestamp}`;
          if (seenIds.has(obId)) break;
          seenIds.add(obId);
          const meanThreshold = (c.high + c.low) / 2;
          orderBlocks.push({
            id: obId,
            kind: 'ORDER_BLOCK',
            direction: 'bull',
            timeframe: c.timeframe || '1m',
            eventTime: c.timestamp,
            knownAt: bos.knownAt, // Only known when BOS displaces
            confirmedLater: true,
            originCandle: { open: c.open, high: c.high, low: c.low, close: c.close },
            zone: { high: c.high, low: c.low },
            meanThreshold,
            invalidationPrice: c.low,
            state: 'FRESH', // FRESH, TESTED, MITIGATED, INVALIDATED
            bosId: bos.id
          });
          break;
        }
      }
    } else if (bos.direction === 'bear') {
      // Look back for the last bullish (green) candle before downward displacement
      for (let j = bosIdx - 1; j >= Math.max(0, bosIdx - 6); j--) {
        const c = candles[j];
        if (c.close > c.open) {
          const obId = `ob_bear_${c.timestamp}`;
          if (seenIds.has(obId)) break;
          seenIds.add(obId);
          const meanThreshold = (c.high + c.low) / 2;
          orderBlocks.push({
            id: obId,
            kind: 'ORDER_BLOCK',
            direction: 'bear',
            timeframe: c.timeframe || '1m',
            eventTime: c.timestamp,
            knownAt: bos.knownAt,
            confirmedLater: true,
            originCandle: { open: c.open, high: c.high, low: c.low, close: c.close },
            zone: { high: c.high, low: c.low },
            meanThreshold,
            invalidationPrice: c.high,
            state: 'FRESH',
            bosId: bos.id
          });
          break;
        }
      }
    }
  }

  // Track lifecycle states across subsequent candles
  for (const ob of orderBlocks) {
    const startIdx = candles.findIndex(c => c.timestamp >= ob.knownAt);
    if (startIdx === -1) continue;

    for (let i = startIdx; i < candles.length; i++) {
      const c = candles[i];

      if (ob.direction === 'bull') {
        if (c.close < ob.zone.low) {
          ob.state = 'INVALIDATED';
          ob.isBreaker = true; // Flips to Bearish Breaker Block
          break;
        } else if (c.low <= ob.meanThreshold) {
          ob.state = 'MITIGATED';
        } else if (c.low <= ob.zone.high && ob.state === 'FRESH') {
          ob.state = 'TESTED';
        }
      } else if (ob.direction === 'bear') {
        if (c.close > ob.zone.high) {
          ob.state = 'INVALIDATED';
          ob.isBreaker = true; // Flips to Bullish Breaker Block
          break;
        } else if (c.high >= ob.meanThreshold) {
          ob.state = 'MITIGATED';
        } else if (c.high >= ob.zone.low && ob.state === 'FRESH') {
          ob.state = 'TESTED';
        }
      }
    }
  }

  return orderBlocks;
}
