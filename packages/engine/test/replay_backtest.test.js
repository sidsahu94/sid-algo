import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ReplayEngine,
  BacktestEngine,
  calculateMetrics,
  runMonteCarlo,
  runEventStudy
} from '../src/index.js';

test('ReplayEngine steps bar-by-bar and strictly isolates future bars in PITView', () => {
  const candles = [
    { timestamp: 1000, closeTime: 1060, open: 100, high: 102, low: 98, close: 101 },
    { timestamp: 1060, closeTime: 1120, open: 101, high: 105, low: 100, close: 104 },
    { timestamp: 1120, closeTime: 1180, open: 104, high: 106, low: 102, close: 105 }
  ];

  const replay = new ReplayEngine('BTCUSDT', '1m', candles);
  assert.equal(replay.visibleCandleCount, 1);
  assert.equal(replay.getCurrentView().length, 1);

  // Step forward
  const stepped = replay.stepForward();
  assert.equal(stepped, true);
  assert.equal(replay.visibleCandleCount, 2);
  assert.equal(replay.getCurrentView().length, 2);
  assert.equal(replay.getCurrentView().last().timestamp, 1060);

  // Future bar 1120 is strictly inaccessible
  assert.equal(replay.getCurrentView().bar(2), null);
});

test('ReplayEngine tracks manual trades with MAE and MFE on bar rollover', () => {
  const candles = [
    { timestamp: 1000, closeTime: 1060, open: 100, high: 102, low: 98, close: 101 },
    { timestamp: 1060, closeTime: 1120, open: 101, high: 106, low: 99, close: 105 }, // Hits TP (105)
    { timestamp: 1120, closeTime: 1180, open: 105, high: 107, low: 104, close: 106 }
  ];

  const replay = new ReplayEngine('BTCUSDT', '1m', candles);
  replay.placeOrder({
    direction: 'BUY',
    entry: 101,
    stopLoss: 95,
    takeProfit: 105,
    lots: 1.0
  });

  replay.stepForward(); // Advances to bar 1060, high hits 106 >= 105 (TP)
  assert.equal(replay.closedTrades.length, 1);
  const trade = replay.closedTrades[0];
  assert.equal(trade.result, 'WIN');
  assert.equal(trade.rMultiple, 0.67); // (105 - 101) / (101 - 95)
  assert.ok(trade.mfe >= 4); // Reached 105+
  assert.ok(trade.mae >= 1); // Dipped to 100/99
});

test('BacktestEngine executes event-driven strategy with next-bar-open fills and cost models', () => {
  const candles = Array.from({ length: 40 }, (_, i) => ({
    timestamp: i * 60000,
    closeTime: (i + 1) * 60000,
    open: 100 + i * 0.5,
    high: 102 + i * 0.5,
    low: 99 + i * 0.5,
    close: 101 + i * 0.5,
    volume: 100
  }));

  const backtest = new BacktestEngine({
    symbol: 'BTCUSDT',
    timeframe: '1m',
    candles,
    initialCapital: 10000,
    spreadPips: 1.0,
    commissionPerLot: 2.0
  });

  // Simple rule: Buy at bar 25, SL 2 pips below, TP 4 pips above
  const result = backtest.run((view) => {
    if (view.length === 25) {
      const current = view.last();
      return {
        signal: 'BUY',
        stopLoss: current.close - 2.0,
        takeProfit: current.close + 4.0,
        lots: 0.1
      };
    }
    return null;
  });

  assert.ok(result.trades.length >= 1);
  const firstTrade = result.trades[0];
  // Next bar open fill check: trade was triggered at bar index 24 (length 25), filled at bar 25!
  assert.equal(firstTrade.entryTime, 25 * 60000);
  assert.ok(firstTrade.commission > 0);
});

test('MonteCarlo simulation calculates drawdown percentiles across trade order permutations', () => {
  const mockTrades = [
    { pnl: 100 }, { pnl: -50 }, { pnl: 120 }, { pnl: -60 }, { pnl: 80 },
    { pnl: -40 }, { pnl: 150 }, { pnl: -80 }, { pnl: 90 }, { pnl: -30 }
  ];

  const mc = runMonteCarlo(mockTrades, 10000, 100);
  assert.equal(mc.iterations, 100);
  assert.ok(mc.drawdownPercentiles.p50 >= 0);
  assert.ok(mc.drawdownPercentiles.p95 >= mc.drawdownPercentiles.p5);
  assert.equal(mc.riskOfRuinPct, 0); // No ruin on this net-profitable sequence
});

test('ConceptEdgeLab computes forward returns and evaluates edge significance', () => {
  const candles = Array.from({ length: 50 }, (_, i) => ({
    timestamp: i * 60000,
    open: 100 + (i % 5),
    high: 102 + (i % 5),
    low: 99 + (i % 5),
    close: 101 + (i % 5),
    volume: 100
  }));

  const events = [
    { id: 'ev1', direction: 'bull', knownAt: 5 * 60000 },
    { id: 'ev2', direction: 'bull', knownAt: 15 * 60000 }
  ];

  const study = runEventStudy(candles, events);
  assert.equal(study.n, 2);
  assert.ok(study.horizons && study.horizons[1] && study.horizons[5] && study.horizons[10]);
  assert.ok(study.conclusion.includes('Insufficient sample')); // n=2 < 30
});

test('BacktestEngine & ReplayEngine enforce cross-JPY quoteToUsdRate conversion and throw when missing', () => {
  const jpyCandles = Array.from({ length: 35 }, (_, i) => ({
    timestamp: i * 300000,
    closeTime: (i + 1) * 300000,
    open: 162.0 + i * 0.1,
    high: 162.2 + i * 0.1,
    low: 161.9 + i * 0.1,
    close: 162.1 + i * 0.1,
    volume: 100
  }));

  // 1. Missing quoteToUsdRate on cross-JPY (EURJPY) throws explicit error on exit
  const btMissing = new BacktestEngine({ symbol: 'EURJPY', timeframe: '5m', candles: jpyCandles, initialCapital: 10000 });
  assert.throws(() => {
    btMissing.run((view) => view.length === 25 ? { signal: 'BUY', stopLoss: 160.0, takeProfit: 164.8, lots: 0.1 } : null);
  }, /MISSING_QUOTE_TO_USD_RATE/);

  // 2. Explicit quoteToUsdRate converts JPY quote points properly (~1/150 vs unscaled 1.0)
  const btConverted = new BacktestEngine({ symbol: 'EURJPY', timeframe: '5m', candles: jpyCandles, initialCapital: 10000, quoteToUsdRate: 1 / 150 });
  const btRes = btConverted.run((view) => view.length === 25 ? { signal: 'BUY', stopLoss: 160.0, takeProfit: 164.8, lots: 0.1 } : null);
  assert.equal(btRes.trades.length, 1);
  assert.ok(btRes.trades[0].pnl > 0 && btRes.trades[0].pnl < 100, `Converted JPY trade PnL must be USD-scaled (~$20), got ${btRes.trades[0].pnl}`);

  // 3. ReplayEngine missing quoteToUsdRate throws & converted succeeds
  const rpMissing = new ReplayEngine('EURJPY', '5m', jpyCandles, 10000);
  rpMissing.placeOrder({ direction: 'BUY', lots: 0.1, stopLoss: 160.0, takeProfit: 162.6 });
  assert.throws(() => {
    for (let i = 0; i < 10; i++) rpMissing.stepForward();
  }, /MISSING_QUOTE_TO_USD_RATE/);

  const rpConverted = new ReplayEngine('EURJPY', '5m', jpyCandles, 10000, 1 / 150);
  rpConverted.placeOrder({ direction: 'BUY', lots: 0.1, stopLoss: 160.0, takeProfit: 162.6 });
  for (let i = 0; i < 10; i++) rpConverted.stepForward();
  assert.equal(rpConverted.closedTrades.length, 1);
  assert.ok(rpConverted.closedTrades[0].pnl > 0 && rpConverted.closedTrades[0].pnl < 100);
});

test('BacktestEngine returns equityCurve and applies fundingRateBpsPerDay across multi-day holds', () => {
  const dayBars = Array.from({ length: 30 }, (_, i) => ({
    timestamp: Date.UTC(2026, 2, 1) + i * 86400000,
    closeTime: Date.UTC(2026, 2, 1) + (i + 1) * 86400000,
    open: 50000 + i * 250,
    high: 50300 + i * 250,
    low: 49900 + i * 250,
    close: 50200 + i * 250,
    volume: 500
  }));

  const btNoFunding = new BacktestEngine({ symbol: 'BTCUSDT', timeframe: '1D', candles: dayBars, initialCapital: 25000, fundingRateBpsPerDay: 0 });
  const resNoFund = btNoFunding.run((view) => view.length === 22 ? { signal: 'BUY', stopLoss: 48000, takeProfit: 56500, lots: 0.1 } : null);

  const btWithFunding = new BacktestEngine({ symbol: 'BTCUSDT', timeframe: '1D', candles: dayBars, initialCapital: 25000, fundingRateBpsPerDay: 10 });
  const resWithFund = btWithFunding.run((view) => view.length === 22 ? { signal: 'BUY', stopLoss: 48000, takeProfit: 56500, lots: 0.1 } : null);

  assert.ok(Array.isArray(resWithFund.equityCurve) && resWithFund.equityCurve.length >= 2);
  assert.equal(resWithFund.trades.length, 1);
  assert.ok(resWithFund.trades[0].fundingCost > 0);
  assert.ok(resWithFund.finalBalance < resNoFund.finalBalance);
});
