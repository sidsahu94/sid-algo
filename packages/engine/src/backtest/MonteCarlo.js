/**
 * Monte Carlo Simulation Engine
 * Section 9.3 Specification
 * Evaluates sequence risk, drawdown percentiles, and risk of ruin over trade reshuffles.
 */

export function runMonteCarlo(trades, initialCapital = 10000, iterations = 500) {
  if (!Array.isArray(trades) || trades.length < 5) {
    return {
      status: 'INSUFFICIENT_SAMPLE',
      iterations: 0,
      drawdownPercentiles: { p5: 0, p50: 0, p95: 0 },
      riskOfRuinPct: 0
    };
  }

  const pnlList = trades.map(t => t.pnl);
  const maxDrawdowns = [];
  const finalBalances = [];
  let ruinCount = 0;
  const ruinThreshold = initialCapital * 0.5; // 50% account loss considered ruin

  for (let iter = 0; iter < iterations; iter++) {
    // Reshuffle trade order
    const shuffled = [...pnlList];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    let equity = initialCapital;
    let peak = initialCapital;
    let maxDD = 0;
    let ruined = false;

    for (const pnl of shuffled) {
      equity += pnl;
      if (equity > peak) peak = equity;

      const dd = ((peak - equity) / peak) * 100;
      if (dd > maxDD) maxDD = dd;

      if (equity <= ruinThreshold) ruined = true;
    }

    if (ruined) ruinCount++;
    maxDrawdowns.push(maxDD);
    finalBalances.push(equity);
  }

  maxDrawdowns.sort((a, b) => a - b);
  finalBalances.sort((a, b) => a - b);

  const p5DD = Number(maxDrawdowns[Math.floor(iterations * 0.05)].toFixed(2));
  const p50DD = Number(maxDrawdowns[Math.floor(iterations * 0.50)].toFixed(2));
  const p95DD = Number(maxDrawdowns[Math.floor(iterations * 0.95)].toFixed(2));

  return {
    iterations,
    sampleSize: trades.length,
    drawdownPercentiles: {
      p5: p5DD,
      p50: p50DD,
      p95: p95DD
    },
    medianFinalBalance: Number(finalBalances[Math.floor(iterations * 0.50)].toFixed(2)),
    riskOfRuinPct: Number(((ruinCount / iterations) * 100).toFixed(2))
  };
}

export const MonteCarloSimulator = {
  runSimulation(trades, options = {}) {
    const formattedTrades = trades.map(t => (typeof t === 'number' ? { pnl: t * 100 } : t));
    const result = runMonteCarlo(formattedTrades, options.initialCapital || 10000, options.iterations || 1000);
    return {
      iterations: result.iterations,
      riskOfRuin: result.riskOfRuinPct,
      medianMaxDrawdown: result.drawdownPercentiles.p50,
      percentile95MaxDrawdown: result.drawdownPercentiles.p95
    };
  }
};

