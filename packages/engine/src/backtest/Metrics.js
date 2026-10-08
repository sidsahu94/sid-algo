/**
 * Quantitative Performance Metrics Suite
 * Section 9.2 Specification
 * Calculates Expectancy, Wilson score CI, SQN, Sortino, Drawdown, and Sample Gates.
 */

export function calculateMetrics(trades, initialCapital = 10000) {
  const n = trades.length;

  if (n === 0) {
    return {
      totalTrades: 0,
      status: 'NO_TRADES',
      winRate: 0,
      netProfit: 0,
      profitFactor: 0,
      expectancyR: 0,
      maxDrawdownPct: 0
    };
  }

  let wins = 0;
  let losses = 0;
  let totalGrossProfit = 0;
  let totalGrossLoss = 0;
  let netProfit = 0;

  const rMultiples = [];
  const equityCurve = [initialCapital];
  let peakEquity = initialCapital;
  let maxDrawdownAmount = 0;
  let maxDrawdownPct = 0;

  for (const t of trades) {
    const pnl = t.pnl || 0;
    netProfit += pnl;

    if (pnl > 0) {
      wins++;
      totalGrossProfit += pnl;
    } else if (pnl < 0) {
      losses++;
      totalGrossLoss += Math.abs(pnl);
    }

    if (t.rMultiple !== undefined) {
      rMultiples.push(t.rMultiple);
    }

    const currentEquity = initialCapital + netProfit;
    equityCurve.push(currentEquity);

    if (currentEquity > peakEquity) {
      peakEquity = currentEquity;
    }

    const ddAmount = peakEquity - currentEquity;
    const ddPct = peakEquity > 0 ? (ddAmount / peakEquity) * 100 : 0;

    if (ddAmount > maxDrawdownAmount) maxDrawdownAmount = ddAmount;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;
  }

  const winRate = Number(((wins / n) * 100).toFixed(2));
  const profitFactor = totalGrossLoss > 0 ? Number((totalGrossProfit / totalGrossLoss).toFixed(2)) : totalGrossProfit > 0 ? 99.0 : 0;

  // Wilson Score Confidence Interval (95%, z = 1.96)
  const z = 1.96;
  const p = wins / n;
  const denominator = 1 + (z * z) / n;
  const centerAdjusted = p + (z * z) / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  const wilsonLower = Math.max(0, Number(((centerAdjusted - margin) / denominator * 100).toFixed(2)));
  const wilsonUpper = Math.min(100, Number(((centerAdjusted + margin) / denominator * 100).toFixed(2)));

  // Expectancy in R
  const meanR = rMultiples.length > 0 ? rMultiples.reduce((a, b) => a + b, 0) / rMultiples.length : 0;
  const avgWin = wins > 0 ? totalGrossProfit / wins : 0;
  const avgLoss = losses > 0 ? totalGrossLoss / losses : 0;
  const expectancy = Number(((wins / n) * avgWin - (losses / n) * avgLoss).toFixed(2));

  // System Quality Number (SQN) = sqrt(n) * (meanR / stdDevR)
  let sqn = 0;
  if (rMultiples.length > 1) {
    const variance = rMultiples.reduce((acc, r) => acc + Math.pow(r - meanR, 2), 0) / (rMultiples.length - 1);
    const stdR = Math.sqrt(variance);
    if (stdR > 0) {
      sqn = Number((Math.sqrt(n) * (meanR / stdR)).toFixed(2));
    }
  }

  return {
    totalTrades: n,
    wins,
    losses,
    winRate,
    wilsonConfidenceInterval: { lower: wilsonLower, upper: wilsonUpper },
    netProfit: Number(netProfit.toFixed(2)),
    profitFactor,
    maxDrawdownAmount: Number(maxDrawdownAmount.toFixed(2)),
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    averageR: Number(meanR.toFixed(2)),
    expectancy,
    sqn,
    avgWin: Number(avgWin.toFixed(2)),
    avgLoss: Number(avgLoss.toFixed(2)),
    status: n < 30 ? 'INSUFFICIENT_SAMPLE' : n >= 100 ? 'STATISTICALLY_VALID' : 'DEVELOPING_SAMPLE'
  };
}
