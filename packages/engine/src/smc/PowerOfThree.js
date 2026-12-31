/**
 * Power of 3 (PO3 / AMD) Session Hypothesis Detector
 * Accumulation (Asia) -> Manipulation (London Judas Swing) -> Distribution (NY Expansion)
 * Section 6.4 Specification
 */

export function detectPowerOfThree(candles) {
  if (!Array.isArray(candles) || candles.length === 0) return null;

  // Segment candles by day and session
  let asiaHigh = -Infinity;
  let asiaLow = Infinity;
  let hasAsiaBars = false;

  const currentDay = new Date(candles[candles.length - 1].timestamp).toISOString().slice(0, 10);

  for (const c of candles) {
    const d = new Date(c.timestamp);
    if (d.toISOString().slice(0, 10) !== currentDay) continue;

    const hour = d.getUTCHours();
    if (hour >= 0 && hour < 7) {
      hasAsiaBars = true;
      if (c.high > asiaHigh) asiaHigh = c.high;
      if (c.low < asiaLow) asiaLow = c.low;
    }
  }

  if (!hasAsiaBars || asiaHigh === -Infinity || asiaLow === Infinity) return null;

  // Check London bars for Manipulation / Judas Swing
  let judasSwing = null;
  for (const c of candles) {
    const d = new Date(c.timestamp);
    if (d.toISOString().slice(0, 10) !== currentDay) continue;
    const hour = d.getUTCHours();

    if (hour >= 7 && hour < 10) {
      if (c.high > asiaHigh && c.close < asiaHigh) {
        judasSwing = {
          type: 'BULL_TRAP_JUDAS_SWING',
          direction: 'bear',
          sweptLevel: asiaHigh,
          timestamp: c.timestamp,
          label: 'Potential London Judas swing sweeping Asian high'
        };
      } else if (c.low < asiaLow && c.close > asiaLow) {
        judasSwing = {
          type: 'BEAR_TRAP_JUDAS_SWING',
          direction: 'bull',
          sweptLevel: asiaLow,
          timestamp: c.timestamp,
          label: 'Potential London Judas swing sweeping Asian low'
        };
      }
    }
  }

  return {
    asianRange: { high: asiaHigh, low: asiaLow, range: asiaHigh - asiaLow },
    judasSwing,
    state: judasSwing ? 'MANIPULATION_DETECTED' : 'ACCUMULATION_MONITORING'
  };
}
