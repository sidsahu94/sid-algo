/**
 * Deterministic Monte Carlo Simulation Engine (Mulberry32 seeded PRNG)
 * Evaluates sequence risk, drawdown percentiles, and risk of ruin over trade reshuffles.
 */

function createMulberry32(seed = 42) {
  let a = (Number(seed) || 42) >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function runMonteCarlo(trades, initialCapital = 10000, iterations = 500, seed = 42) {
  if (!Array.isArray(trades) || trades.length < 5) {
    return {
      status: 'INSUFFICIENT_SAMPLE',
      iterations: 0,
      drawdownPercentiles: { p5: 0, p50: 0, p95: 0 },
      riskOfRuinPct: 0
    };
  }

  const rand = createMulberry32(seed);
  const pnlList = trades.map(t => Number(t.pnl || 0));
  const maxDrawdowns = [];
  const finalBalances = [];
  let ruinCount = 0;
  const ruinThreshold = initialCapital * 0.5;

  for (let iter = 0; iter < iterations; iter++) {
    const shuffled = [...pnlList];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    let equity = initialCapital;
    let peak = initialCapital;
    let maxDD = 0;
    let ruined = false;

    for (const pnl of shuffled) {
      equity += pnl;
      if (equity > peak) peak = equity;
      const dd = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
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
    seed,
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
    const riskPerTrade = Number(options.riskPerTradeUsd || 100);
    const formattedTrades = trades.map(t => (typeof t === 'number' ? { pnl: t * riskPerTrade } : t));
    const result = runMonteCarlo(
      formattedTrades,
      options.initialCapital || 10000,
      options.iterations || 1000,
      options.seed || 42
    );
    return {
      iterations: result.iterations,
      riskOfRuin: result.riskOfRuinPct,
      medianMaxDrawdown: result.drawdownPercentiles.p50,
      percentile95MaxDrawdown: result.drawdownPercentiles.p95
    };
  }
};
