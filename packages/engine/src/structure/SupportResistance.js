/**
 * Support & Resistance Engine
 * Groups swing levels using price tolerance clustering weighted by touches, recency, and reaction.
 * Section 6.5 Specification
 */

export function detectSupportResistance(swings, tolerancePct = 0.003) {
  if (!Array.isArray(swings) || swings.length === 0) return [];

  const clusters = [];

  for (const swing of swings) {
    let matchedCluster = null;

    for (const cluster of clusters) {
      const avgPrice = cluster.totalPrice / cluster.touches;
      const diffPct = Math.abs(swing.price - avgPrice) / avgPrice;

      if (diffPct <= tolerancePct) {
        matchedCluster = cluster;
        break;
      }
    }

    if (matchedCluster) {
      matchedCluster.touches += 1;
      matchedCluster.totalPrice += swing.price;
      matchedCluster.prices.push(swing.price);
      matchedCluster.lastSeen = Math.max(matchedCluster.lastSeen, swing.eventTime);
      matchedCluster.kinds.push(swing.kind);
    } else {
      clusters.push({
        id: `sr_${swing.id}`,
        touches: 1,
        totalPrice: swing.price,
        prices: [swing.price],
        firstSeen: swing.eventTime,
        lastSeen: swing.eventTime,
        kinds: [swing.kind]
      });
    }
  }

  return clusters.map(cluster => {
    const level = cluster.totalPrice / cluster.touches;
    let strength = 'Weak';
    let score = cluster.touches;

    if (cluster.touches >= 4) {
      strength = 'Very Strong';
    } else if (cluster.touches === 3) {
      strength = 'Strong';
    } else if (cluster.touches === 2) {
      strength = 'Moderate';
    }

    // Determine predominantly support vs resistance
    const highs = cluster.kinds.filter(k => k === 'SWING_HIGH').length;
    const lows = cluster.kinds.filter(k => k === 'SWING_LOW').length;
    const type = highs > lows ? 'RESISTANCE' : lows > highs ? 'SUPPORT' : 'FLIP_ZONE';

    return {
      id: cluster.id,
      level: Number(level.toFixed(4)),
      type,
      touches: cluster.touches,
      strength,
      firstSeen: cluster.firstSeen,
      lastSeen: cluster.lastSeen
    };
  });
}
