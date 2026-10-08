/**
 * Change of Character (CHoCH) Engine
 * Section 6.2 Specification
 * Rules:
 * First close through the protected swing against the trend.
 * - Uptrend: Close below last confirmed HL -> Bearish CHoCH.
 * - Downtrend: Close above last confirmed LH -> Bullish CHoCH.
 */

export function detectCHoCH(candles, swings, trend = 'UPTREND') {
  if (!Array.isArray(candles) || !Array.isArray(swings) || swings.length === 0) return [];

  const chochEvents = [];
  const swingHighs = swings.filter(s => s.kind === 'SWING_HIGH').sort((a, b) => a.eventTime - b.eventTime);
  const swingLows = swings.filter(s => s.kind === 'SWING_LOW').sort((a, b) => a.eventTime - b.eventTime);

  for (let i = 0; i < candles.length; i++) {
    const candle = candles[i];

    // Bearish CHoCH: In Uptrend, close breaks below last known protected swing low
    if (trend === 'UPTREND') {
      const validLows = swingLows.filter(s => s.knownAt <= candle.timestamp);
      if (validLows.length > 0) {
        const protectedLow = validLows[validLows.length - 1];
        if (candle.close < protectedLow.price) {
          chochEvents.push({
            id: `choch_bear_${candle.timestamp}_${protectedLow.id}`,
            kind: 'CHOCH',
            direction: 'bear',
            timeframe: candle.timeframe || '1m',
            eventTime: candle.timestamp,
            knownAt: candle.closeTime || candle.timestamp + 60000,
            confirmedLater: false,
            price: candle.close,
            brokenSwingId: protectedLow.id,
            brokenLevel: protectedLow.price,
            strength: 0.85
          });
        }
      }
    }

    // Bullish CHoCH: In Downtrend, close breaks above last known protected swing high
    if (trend === 'DOWNTREND') {
      const validHighs = swingHighs.filter(s => s.knownAt <= candle.timestamp);
      if (validHighs.length > 0) {
        const protectedHigh = validHighs[validHighs.length - 1];
        if (candle.close > protectedHigh.price) {
          chochEvents.push({
            id: `choch_bull_${candle.timestamp}_${protectedHigh.id}`,
            kind: 'CHOCH',
            direction: 'bull',
            timeframe: candle.timeframe || '1m',
            eventTime: candle.timestamp,
            knownAt: candle.closeTime || candle.timestamp + 60000,
            confirmedLater: false,
            price: candle.close,
            brokenSwingId: protectedHigh.id,
            brokenLevel: protectedHigh.price,
            strength: 0.85
          });
        }
      }
    }
  }

  return chochEvents;
}
