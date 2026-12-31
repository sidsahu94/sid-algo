/**
 * Premium / Discount & Fibonacci OTE Engine
 * Section 6.4 Specification
 * Calculates 50% Equilibrium, Premium & Discount zones, and Optimal Trade Entry (OTE 0.62 - 0.79).
 */

export function calculateDealingRange(swingLow, swingHigh) {
  if (!swingLow || !swingHigh || swingHigh.price <= swingLow.price) return null;

  const low = swingLow.price;
  const high = swingHigh.price;
  const range = high - low;
  const equilibrium = low + (range * 0.5);

  // Fibonacci Retracements
  const fibs = {
    '0.0': high,
    '0.236': high - (range * 0.236),
    '0.382': high - (range * 0.382),
    '0.5': equilibrium,
    '0.618': high - (range * 0.618),
    '0.705': high - (range * 0.705), // OTE midpoint
    '0.786': high - (range * 0.786),
    '1.0': low
  };

  // Extensions
  const extensions = {
    '1.272': high + (range * 0.272),
    '1.618': high + (range * 0.618),
    '2.0': high + range
  };

  return {
    high,
    low,
    range,
    equilibrium: Number(equilibrium.toFixed(4)),
    premiumZone: { min: equilibrium, max: high },
    discountZone: { min: low, max: equilibrium },
    oteZone: {
      min: Number((high - range * 0.786).toFixed(4)),
      max: Number((high - range * 0.618).toFixed(4)),
      sweetSpot: Number((high - range * 0.705).toFixed(4))
    },
    fibs,
    extensions
  };
}

/**
 * Classifies whether a price sits in Premium, Discount, or Equilibrium.
 * @param {number} price
 * @param {object} dealingRange
 * @returns {'PREMIUM' | 'DISCOUNT' | 'EQUILIBRIUM'}
 */
export function classifyPriceZone(price, dealingRange) {
  if (!dealingRange) return 'EQUILIBRIUM';
  if (price > dealingRange.equilibrium) return 'PREMIUM';
  if (price < dealingRange.equilibrium) return 'DISCOUNT';
  return 'EQUILIBRIUM';
}
