/**
 * Swings Engine
 * Detects fractal pivots and multi-degree swings with strict dual timestamps.
 * Section 6.1 Specification
 */

/**
 * Detects fractal swing highs and lows with configurable left and right bar windows.
 * @param {Array<object>} candles
 * @param {number} [leftBars=2]
 * @param {number} [rightBars=2]
 * @returns {Array<object>} Detected swing features
 */
export function detectFractalSwings(candles, leftBars = 2, rightBars = 2) {
  if (!Array.isArray(candles) || candles.length < leftBars + rightBars + 1) return [];

  const swings = [];
  const n = candles.length;

  for (let i = leftBars; i < n - rightBars; i++) {
    const current = candles[i];
    let isSwingHigh = true;
    let isSwingLow = true;

    // Check left bars
    for (let l = 1; l <= leftBars; l++) {
      if (candles[i - l].high >= current.high) isSwingHigh = false;
      if (candles[i - l].low <= current.low) isSwingLow = false;
    }

    // Check right bars
    for (let r = 1; r <= rightBars; r++) {
      if (candles[i + r].high > current.high) isSwingHigh = false;
      if (candles[i + r].low < current.low) isSwingLow = false;
    }

    const eventTime = current.timestamp;
    const knownAtBar = candles[i + rightBars];
    const knownAt = knownAtBar.closeTime !== undefined ? knownAtBar.closeTime : knownAtBar.timestamp;

    if (isSwingHigh) {
      swings.push({
        id: `swing_high_${current.timestamp}`,
        kind: 'SWING_HIGH',
        direction: 'bear', // Opposing resistance / sell-side
        timeframe: current.timeframe || '1m',
        eventTime,
        knownAt,
        confirmedLater: knownAt > eventTime,
        price: current.high,
        zone: { high: current.high, low: Math.max(current.open, current.close) },
        strength: 1.0,
        state: 'ACTIVE',
        barIndex: i
      });
    }

    if (isSwingLow) {
      swings.push({
        id: `swing_low_${current.timestamp}`,
        kind: 'SWING_LOW',
        direction: 'bull', // Opposing support / buy-side
        timeframe: current.timeframe || '1m',
        eventTime,
        knownAt,
        confirmedLater: knownAt > eventTime,
        price: current.low,
        zone: { high: Math.min(current.open, current.close), low: current.low },
        strength: 1.0,
        state: 'ACTIVE',
        barIndex: i
      });
    }
  }

  return swings;
}
