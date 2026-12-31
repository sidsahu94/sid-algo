/**
 * Smart Money Technique (SMT) Divergence Detector
 * Strictly Point-in-Time: aligns closed bars by timestamp before comparing swing extremes.
 */

export function detectSMTDivergence(primaryCandles, correlatedCandles, { lookback = 20, inverse = false } = {}) {
  if (!Array.isArray(primaryCandles) || !Array.isArray(correlatedCandles)) return [];
  if (primaryCandles.length < lookback || correlatedCandles.length < lookback) return [];

  const corrByTs = new Map(correlatedCandles.map(c => [c.timestamp, c]));
  const alignedPrimary = [];
  const alignedCorr = [];
  for (const p of primaryCandles) {
    const c = corrByTs.get(p.timestamp);
    if (c) {
      alignedPrimary.push(p);
      alignedCorr.push(c);
    }
  }

  const n = alignedPrimary.length;
  if (n < lookback) return [];

  const half = Math.floor(lookback / 2);
  const slice1P = alignedPrimary.slice(n - lookback, n - half);
  const slice2P = alignedPrimary.slice(n - half);
  const slice1C = alignedCorr.slice(n - lookback, n - half);
  const slice2C = alignedCorr.slice(n - half);

  const maxHigh = arr => Math.max(...arr.map(x => x.high));
  const minLow = arr => Math.min(...arr.map(x => x.low));

  const pH1 = maxHigh(slice1P);
  const pH2 = maxHigh(slice2P);
  const pL1 = minLow(slice1P);
  const pL2 = minLow(slice2P);

  const cH1 = maxHigh(slice1C);
  const cH2 = maxHigh(slice2C);
  const cL1 = minLow(slice1C);
  const cL2 = minLow(slice2C);

  const knownAt = alignedPrimary[n - 1].closeTime || alignedPrimary[n - 1].timestamp;
  const divergences = [];

  if (!inverse) {
    if (pH2 > pH1 && cH2 < cH1) {
      divergences.push({
        kind: 'SMT_DIVERGENCE',
        direction: 'bear',
        reason: 'Primary printed Higher High while correlated pair failed with Lower High',
        knownAt
      });
    }
    if (pL2 < pL1 && cL2 > cL1) {
      divergences.push({
        kind: 'SMT_DIVERGENCE',
        direction: 'bull',
        reason: 'Primary printed Lower Low while correlated pair held Higher Low',
        knownAt
      });
    }
  } else {
    if (pH2 > pH1 && cL2 > cL1) {
      divergences.push({
        kind: 'SMT_DIVERGENCE',
        direction: 'bear',
        reason: 'Primary printed Higher High while inverse pair failed to confirm Lower Low',
        knownAt
      });
    }
    if (pL2 < pL1 && cH2 < cH1) {
      divergences.push({
        kind: 'SMT_DIVERGENCE',
        direction: 'bull',
        reason: 'Primary printed Lower Low while inverse pair failed to confirm Higher High',
        knownAt
      });
    }
  }

  return divergences;
}
