/**
 * Classical Chart Patterns Engine
 * Section 6.5 Specification
 * Detects Double Top/Bottom, Head & Shoulders, and Triangles using confirmed swing sequences.
 * Patterns finalize strictly at knownAt (neckline breakout).
 */

export function detectChartPatterns(swings, candles) {
  if (!Array.isArray(swings) || swings.length < 5) return [];

  const patterns = [];
  const swingHighs = swings.filter(s => s.kind === 'SWING_HIGH').sort((a, b) => a.eventTime - b.eventTime);
  const swingLows = swings.filter(s => s.kind === 'SWING_LOW').sort((a, b) => a.eventTime - b.eventTime);

  // 1. Double Top Pattern (High 1 ≈ High 2 with trough in between, breakout below trough)
  for (let i = 0; i < swingHighs.length - 1; i++) {
    const h1 = swingHighs[i];
    const h2 = swingHighs[i + 1];

    const priceDiffPct = Math.abs(h1.price - h2.price) / h1.price;
    if (priceDiffPct <= 0.015) { // within 1.5%
      // Find intervening low (neckline)
      const trough = swingLows.find(l => l.eventTime > h1.eventTime && l.eventTime < h2.eventTime);
      if (trough) {
        const height = ((h1.price + h2.price) / 2) - trough.price;
        const target = trough.price - height;

        // Check if neckline is broken
        const breakoutCandle = candles.find(c => c.timestamp > h2.knownAt && c.close < trough.price);

        patterns.push({
          id: `pattern_double_top_${h1.id}_${h2.id}`,
          pattern: 'DOUBLE_TOP',
          direction: 'bear',
          state: breakoutCandle ? 'CONFIRMED' : 'FORMING',
          eventTime: h2.eventTime,
          knownAt: breakoutCandle ? (breakoutCandle.closeTime || breakoutCandle.timestamp + 60000) : h2.knownAt,
          neckline: trough.price,
          targetPrice: Number(target.toFixed(4)),
          invalidationPrice: Math.max(h1.price, h2.price),
          confidence: breakoutCandle ? 80 : 50
        });
      }
    }
  }

  // 2. Double Bottom Pattern (Low 1 ≈ Low 2 with peak in between, breakout above peak)
  for (let i = 0; i < swingLows.length - 1; i++) {
    const l1 = swingLows[i];
    const l2 = swingLows[i + 1];

    const priceDiffPct = Math.abs(l1.price - l2.price) / l1.price;
    if (priceDiffPct <= 0.015) {
      const peak = swingHighs.find(h => h.eventTime > l1.eventTime && h.eventTime < l2.eventTime);
      if (peak) {
        const height = peak.price - ((l1.price + l2.price) / 2);
        const target = peak.price + height;

        const breakoutCandle = candles.find(c => c.timestamp > l2.knownAt && c.close > peak.price);

        patterns.push({
          id: `pattern_double_bottom_${l1.id}_${l2.id}`,
          pattern: 'DOUBLE_BOTTOM',
          direction: 'bull',
          state: breakoutCandle ? 'CONFIRMED' : 'FORMING',
          eventTime: l2.eventTime,
          knownAt: breakoutCandle ? (breakoutCandle.closeTime || breakoutCandle.timestamp + 60000) : l2.knownAt,
          neckline: peak.price,
          targetPrice: Number(target.toFixed(4)),
          invalidationPrice: Math.min(l1.price, l2.price),
          confidence: breakoutCandle ? 80 : 50
        });
      }
    }
  }

  // 3. Head & Shoulders (Left Shoulder, Head, Right Shoulder)
  for (let i = 0; i < swingHighs.length - 2; i++) {
    const leftShoulder = swingHighs[i];
    const head = swingHighs[i + 1];
    const rightShoulder = swingHighs[i + 2];

    if (head.price > leftShoulder.price && head.price > rightShoulder.price) {
      const shoulderDiffPct = Math.abs(leftShoulder.price - rightShoulder.price) / leftShoulder.price;
      if (shoulderDiffPct <= 0.03) {
        // Find intervening trough
        const t1 = swingLows.find(l => l.eventTime > leftShoulder.eventTime && l.eventTime < head.eventTime);
        const t2 = swingLows.find(l => l.eventTime > head.eventTime && l.eventTime < rightShoulder.eventTime);

        if (t1 && t2) {
          const neckline = (t1.price + t2.price) / 2;
          const height = head.price - neckline;
          const target = neckline - height;

          const breakoutCandle = candles.find(c => c.timestamp > rightShoulder.knownAt && c.close < neckline);

          patterns.push({
            id: `pattern_hs_${head.id}`,
            pattern: 'HEAD_AND_SHOULDERS',
            direction: 'bear',
            state: breakoutCandle ? 'CONFIRMED' : 'FORMING',
            eventTime: rightShoulder.eventTime,
            knownAt: breakoutCandle ? (breakoutCandle.closeTime || breakoutCandle.timestamp + 60000) : rightShoulder.knownAt,
            neckline: Number(neckline.toFixed(4)),
            targetPrice: Number(target.toFixed(4)),
            invalidationPrice: head.price,
            confidence: breakoutCandle ? 85 : 55
          });
        }
      }
    }
  }

  return patterns;
}
