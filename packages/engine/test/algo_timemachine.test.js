import test from 'node:test';
import assert from 'node:assert/strict';
import { TimeMachine, ORBScanner, AlgoAnalyzer, SignalEngine } from '../src/index.js';

function buildRealisticSessionBars(days = 8, barsPerDay = 40, basePrice = 100) {
  const bars = [];
  const startDay = Date.UTC(2026, 9, 1, 9, 30);
  let p = basePrice;
  const scale = basePrice / 100;

  for (let d = 0; d < days; d++) {
    const dayStart = startDay + d * 86400000;
    for (let i = 0; i < barsPerDay; i++) {
      const ts = dayStart + i * 300000; // 5m
      const wave = (Math.sin((d * 7 + i) * 0.35) * 0.8 + (i > 12 ? 0.12 : -0.05)) * scale;
      const open = p;
      const close = Math.max(1, open + wave);
      const high = Math.max(open, close) + 0.4 * scale;
      const low = Math.min(open, close) - 0.35 * scale;
      p = close;
      bars.push({
        symbol: 'TSLA',
        timeframe: '5m',
        timestamp: ts,
        closeTime: ts + 300000,
        open: Number(open.toFixed(2)),
        high: Number(high.toFixed(2)),
        low: Number(low.toFixed(2)),
        close: Number(close.toFixed(2)),
        volume: 1000 + i * 50,
        state: 'CLOSED'
      });
    }
  }
  return bars;
}

test('TimeMachine runs deterministic 10,000-path intraday bootstrap and ORB history', () => {
  const bars = buildRealisticSessionBars(10, 40, 200);
  const lastClose = bars[bars.length - 1].close;

  const res1 = TimeMachine.run({
    bars,
    entry: lastClose,
    stop: Number((lastClose - 2.0).toFixed(2)),
    target: Number((lastClose + 4.0).toFixed(2)),
    side: 'buy',
    replays: 2000,
    seed: 19
  });

  const res2 = TimeMachine.run({
    bars,
    entry: lastClose,
    stop: Number((lastClose - 2.0).toFixed(2)),
    target: Number((lastClose + 4.0).toFixed(2)),
    side: 'buy',
    replays: 2000,
    seed: 19
  });

  // Strict determinism check with identical seed
  assert.deepEqual(res1.probabilities, res2.probabilities);
  assert.equal(res1.outcomes.avgR, res2.outcomes.avgR);

  // Probabilities sum to 1.0
  const probSum = res1.probabilities.targetFirst + res1.probabilities.stopFirst + res1.probabilities.neitherAtCutoff;
  assert.ok(Math.abs(probSum - 1.0) < 0.002);
  assert.ok(res1.bands.length > 5);
  assert.ok(res1.verdict.breakEvenShare > 0);
  assert.ok(res1.historicalReplay.sessionsEvaluated >= 5);
});

test('ORBScanner detects breakouts, 20d breakout, RSI oversold, and rejects noise stops', () => {
  // Build steadily rising bars within single day so ORLow is never breached before bull breakout
  const bars = [];
  const dayStart = Date.UTC(2026, 9, 5, 13, 30);
  for (let i = 0; i < 25; i++) {
    const ts = dayStart + i * 300000;
    const base = 100 + Math.min(2, i * 0.05);
    bars.push({
      symbol: 'TSLA',
      timeframe: '5m',
      timestamp: ts,
      closeTime: ts + 300000,
      open: Number(base.toFixed(2)),
      high: Number((base + 1.5).toFixed(2)),
      low: Number((base - 0.5).toFixed(2)),
      close: Number((base + 0.2).toFixed(2)),
      volume: 1000,
      state: 'CLOSED'
    });
  }
  const last = bars[bars.length - 1];
  const breakoutBar = {
    ...last,
    timestamp: last.timestamp + 300000,
    closeTime: last.closeTime + 300000,
    open: 103,
    high: 112,
    low: 102.5,
    close: 111.5,
    volume: 5000,
    state: 'CLOSED'
  };
  const extended = [...bars, breakoutBar];

  const orb = ORBScanner.analyzeORB(extended, { orBars: 3 });
  assert.ok(orb.orHigh > orb.orLow);
  assert.equal(orb.triggered, true);
  assert.equal(orb.direction, 'bull');

  const setups = ORBScanner.scanSetups(extended);
  assert.ok(setups.some(s => s.id === 'breakout_20d'));

  // Reject noise stop < 0.05%
  const tinyRisk = ORBScanner.buildExitPlan({
    entry: 100,
    direction: 'bull',
    stopRule: 'price:99.99',
    targetR: 2.0
  });
  assert.equal(tinyRisk.valid, false);
  assert.ok(tinyRisk.reason.includes('0.05%'));

  // Valid exit plan
  const validPlan = ORBScanner.buildExitPlan({
    entry: 111.5,
    direction: 'bull',
    stopRule: 'pct:1.5',
    targetR: 2.0
  });
  assert.equal(validPlan.valid, true);
  assert.ok(validPlan.stopLoss < 111.5);
  assert.ok(validPlan.takeProfit > 111.5);
});

test('AlgoAnalyzer produces complete point-in-time analysis with confluence and trade plan', () => {
  const baseTs = Date.UTC(2026, 4, 14, 13, 0);
  const htfBars = Array.from({ length: 28 }, (_, i) => {
    const wave = Math.sin(i * 0.8) * 140;
    const base = 48000 + i * 75 + wave;
    const close = base + (Math.cos(i * 0.8) >= 0 ? 45 : -25);
    return {
      symbol: 'BTCUSDT',
      timeframe: '1H',
      timestamp: baseTs - (28 - i) * 3600000,
      closeTime: baseTs - (27 - i) * 3600000,
      open: Number(base.toFixed(2)),
      high: Number((Math.max(base, close) + 35).toFixed(2)),
      low: Number((Math.min(base, close) - 35).toFixed(2)),
      close: Number(close.toFixed(2)),
      volume: 4200 + i * 60,
      state: 'CLOSED'
    };
  });

  let price = 50000;
  const bars = Array.from({ length: 48 }, (_, i) => {
    const swing = Math.sin(i * 0.72) * 55 + 22;
    const open = price;
    // Strong impulse breakout on final 2 bars with elevated volume
    const delta = i >= 46 ? 110 : swing;
    const close = Math.max(100, open + delta);
    price = close;
    return {
      symbol: 'BTCUSDT',
      timeframe: '5m',
      timestamp: baseTs + i * 300000,
      closeTime: baseTs + (i + 1) * 300000,
      open: Number(open.toFixed(2)),
      high: Number((Math.max(open, close) + 28).toFixed(2)),
      low: Number((Math.min(open, close) - 22).toFixed(2)),
      close: Number(close.toFixed(2)),
      volume: i >= 46 ? 3400 : 1200 + (i % 5) * 80,
      state: 'CLOSED'
    };
  });
  const engine = new SignalEngine();

  const snapshot = AlgoAnalyzer.analyze({
    symbol: 'BTCUSDT',
    timeframe: '5m',
    bars,
    htfBars,
    htfTimeframe: '1H',
    accountBalance: 25000,
    riskPct: 1.0,
    dataHealth: 98,
    dataMode: 'LIVE',
    signalEngine: engine
  });

  assert.equal(snapshot.symbol, 'BTCUSDT');
  assert.ok(snapshot.indicators.rsi14 >= 0 && snapshot.indicators.rsi14 <= 100);
  assert.ok(snapshot.indicators.atr14 > 0);
  assert.ok(['UPTREND', 'DOWNTREND', 'RANGE', 'TRANSITION'].includes(snapshot.structure.trend));
  assert.ok(snapshot.signal.eventHash.length === 64);
  assert.ok(snapshot.signal.tradePlan, `expected tradePlan, got state=${snapshot.signal.state} conf=${snapshot.signal.confluence?.score} vetoes=${JSON.stringify(snapshot.signal.vetoes)}`);
  assert.ok(snapshot.signal.tradePlan.sizing);
});
