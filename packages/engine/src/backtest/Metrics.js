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

    if (t.rMultiple !== null && t.rMultiple !== undefined && Number.isFinite(Number(t.rMultiple))) {
      rMultiples.push(Number(t.rMultiple));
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

  // Trade Return Distribution -> Sharpe, Sortino, Calmar, Recovery Factor, and Historical 95% VaR
  const returnsPct = [];
  for (let i = 1; i < equityCurve.length; i++) {
    const prev = equityCurve[i - 1];
    if (prev > 0) returnsPct.push((equityCurve[i] - prev) / prev);
  }

  // Annualisation must reflect the strategy's actual trade cadence, not an
  // assumed one-trade-per-day. When trades carry timestamps we derive the
  // real number of trades per year from the first entry to the last exit;
  // otherwise we fall back to a daily (252) convention explicitly.
  const timedTrades = trades.filter(
    (t) => Number.isFinite(t.entryTime) && Number.isFinite(t.exitTime)
  );
  let annualizationTradesPerYear = 252;
  let annualizationSource = 'ASSUMED_DAILY';
  if (timedTrades.length >= 2) {
    const firstEntry = Math.min(...timedTrades.map((t) => t.entryTime));
    const lastExit = Math.max(...timedTrades.map((t) => t.exitTime));
    const spanYears = (lastExit - firstEntry) / (365.25 * 24 * 60 * 60 * 1000);
    if (Number.isFinite(spanYears) && spanYears > 0) {
      annualizationTradesPerYear = Math.min(1e6, Math.max(1, timedTrades.length / spanYears));
      annualizationSource = 'TRADE_TIMESTAMPS';
    }
  }
  const annualizationFactor = Math.sqrt(annualizationTradesPerYear);

  let sharpeRatio = 0;
  let sortinoRatio = 0;
  let sharpePerTrade = 0;
  let sortinoPerTrade = 0;
  let var95Pct = 0;
  if (returnsPct.length > 1) {
    const meanRet = returnsPct.reduce((a, b) => a + b, 0) / returnsPct.length;
    const stdAll = Math.sqrt(returnsPct.reduce((a, r) => a + Math.pow(r - meanRet, 2), 0) / (returnsPct.length - 1));
    const downside = returnsPct.filter(r => r < 0);
    const downDev = downside.length > 0
      ? Math.sqrt(downside.reduce((a, r) => a + r * r, 0) / returnsPct.length)
      : 0;
    if (stdAll > 0) {
      sharpePerTrade = meanRet / stdAll;
      sharpeRatio = Number((sharpePerTrade * annualizationFactor).toFixed(2));
    }
    if (downDev > 0) {
      sortinoPerTrade = meanRet / downDev;
      sortinoRatio = Number((sortinoPerTrade * annualizationFactor).toFixed(2));
    } else if (meanRet > 0) {
      sortinoRatio = 9.99;
    }

    const sortedRets = [...returnsPct].sort((a, b) => a - b);
    const varIdx = Math.max(0, Math.floor(0.05 * sortedRets.length));
    var95Pct = Number((Math.abs(Math.min(0, sortedRets[varIdx])) * 100).toFixed(2));
  }

  const totalReturnPct = initialCapital > 0 ? (netProfit / initialCapital) * 100 : 0;
  const calmarRatio = maxDrawdownPct > 0 ? Number((totalReturnPct / maxDrawdownPct).toFixed(2)) : (netProfit > 0 ? 9.99 : 0);
  const recoveryFactor = maxDrawdownAmount > 0 ? Number((netProfit / maxDrawdownAmount).toFixed(2)) : (netProfit > 0 ? 9.99 : 0);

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
    sharpeRatio,
    sortinoRatio,
    sharpePerTrade: Number(sharpePerTrade.toFixed(4)),
    sortinoPerTrade: Number(sortinoPerTrade.toFixed(4)),
    annualizationTradesPerYear: Number(annualizationTradesPerYear.toFixed(2)),
    annualizationSource,
    calmarRatio,
    recoveryFactor,
    var95Pct,
    avgWin: Number(avgWin.toFixed(2)),
    avgLoss: Number(avgLoss.toFixed(2)),
    status: n < 30 ? 'INSUFFICIENT_SAMPLE' : n >= 100 ? 'STATISTICALLY_VALID' : 'DEVELOPING_SAMPLE'
  };
}
