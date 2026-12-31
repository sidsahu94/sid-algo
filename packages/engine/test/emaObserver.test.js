import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMAIndicatorService,
  CandleBehaviourAnalyzer,
  EMAProximityDetector,
  EMATouchDetector,
  EMARejectionDetector,
  EMACrossoverDetector,
  MagneticLineMonitor,
  FollowThroughAnalyzer,
  ATRAnalysisService,
  EMASlopeAnalyzer,
  RepeatedCrossingDetector,
  ConsolidationDetector,
  SidewaysMarketDetector,
  MarketRegimeManager,
  HistoricalValidationEngine
} from '../src/index.js';

function makeBar(ts, o, h, l, c, state = 'CLOSED') {
  return { symbol: 'XAUUSD', timeframe: '5m', timestamp: ts, closeTime: ts + 300000, open: o, high: h, low: l, close: c, volume: 100, state };
}

function makeFlatSeries(count, price = 2000, startTs = 1700000000000, stepMs = 300000) {
  const out = [];
  for (let i = 0; i < count; i++) {
    out.push(makeBar(startTs + i * stepMs, price, price + 1, price - 1, price));
  }
  return out;
}

function independentEmaReference(values, period) {
  if (values.length < period) return null;
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  let ema = sum / period;
  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
  }
  return ema;
}

test('EMAIndicatorService matches independent reference, blocks insufficient warmup, handles duplicates/out-of-order/gaps', () => {
  const svc = new EMAIndicatorService();

  // 1. Insufficient history for both 10 and 200 EMAs
  const tiny = makeFlatSeries(8, 2500);
  const resTiny = svc.calculate(tiny, { timeframe: '5m' });
  assert.equal(resTiny.ema10.available, false);
  assert.equal(resTiny.ema10.warmingUp, true);
  assert.equal(resTiny.ema200.available, false);
  assert.equal(resTiny.ema200.warmingUp, true);

  // 2. 100 bars: 10 EMA valid, 200 EMA MAGNETIC LINE still warming up
  const mid = makeFlatSeries(100, 2500);
  const resMid = svc.calculate(mid, { timeframe: '5m' });
  assert.equal(resMid.ema10.available, true);
  assert.equal(resMid.ema200.available, false);

  // 3. 210 bars with linear ramp -> compare against independent EMA reference + unsorted/duplicate/gap check
  const bars = [];
  const baseTs = 1700000000000;
  for (let i = 0; i < 210; i++) {
    const p = 2000 + i * 0.75;
    bars.push(makeBar(baseTs + i * 300000, p - 0.3, p + 1.2, p - 1.2, p));
  }
  // Inject out-of-order duplicate & missing candle gap at index 5
  const tampered = [bars[1], bars[0], bars[0], ...bars.slice(3)];
  const resFull = svc.calculate(tampered, { timeframe: '5m' });
  assert.equal(resFull.ema10.available, true);
  assert.equal(resFull.ema200.available, true);
  assert.equal(resFull.ema200.name, 'MAGNETIC LINE');
  assert.equal(resFull.ema10.color, '#ef4444');
  assert.equal(resFull.ema200.color, '#ffffff');
  assert.equal(resFull.diagnostics.duplicateCount, 1);
  assert.equal(resFull.diagnostics.outOfOrderCount, 1);
  assert.equal(resFull.diagnostics.gapCount, 1);

  const ref10 = independentEmaReference(resFull.candles.map(c => c.close), 10);
  const ref200 = independentEmaReference(resFull.candles.map(c => c.close), 200);
  assert.ok(Math.abs(resFull.ema10.value - ref10) < 1e-4);
  assert.ok(Math.abs(resFull.ema200.value - ref200) < 1e-4);

  // 4. Default period protection
  const prot = svc.calculate(bars, { ema10Period: 21, ema200Period: 50, allowPeriodCustomization: false });
  assert.equal(prot.ema10.period, 10);
  assert.equal(prot.ema200.period, 200);
  assert.equal(prot.modifiedConfig, false);
});

test('CandleBehaviourAnalyzer detects Engulfing, Hammer, Shooting Star, Strong & Indecision mathematically', () => {
  const analyzer = new CandleBehaviourAnalyzer();
  const prevBear = makeBar(1000, 105, 106, 100, 101);
  const bullEngulf = makeBar(2000, 100, 108, 99.5, 107);
  const hammer = makeBar(3000, 103, 104, 95, 103.8);
  const shootingStar = makeBar(4000, 101, 110, 100, 100.3);
  const indecision = makeBar(5000, 100, 105, 95, 100.2);

  const bEng = analyzer.analyze([prevBear, bullEngulf], 1);
  assert.ok(bEng.patterns.includes('BULLISH_ENGULFING'));
  assert.equal(bEng.direction, 'BULLISH');

  const bearEng = analyzer.analyze([bullEngulf, makeBar(2500, 107.5, 108, 99, 99.5)], 1);
  assert.ok(bearEng.patterns.includes('BEARISH_ENGULFING'));

  const hamRes = analyzer.analyze([prevBear, hammer], 1);
  assert.ok(hamRes.patterns.includes('HAMMER'));
  assert.equal(hamRes.rejectionBias, 'BULLISH_REJECTION');

  const starRes = analyzer.analyze([bullEngulf, shootingStar], 1);
  assert.ok(starRes.patterns.includes('SHOOTING_STAR'));
  assert.equal(starRes.rejectionBias, 'BEARISH_REJECTION');

  const indRes = analyzer.analyze([indecision], 0);
  assert.ok(indRes.patterns.includes('INDECISION_CANDLE'));
});

test('EMAProximity, EMATouch, EMARejection (Bull/Bear/Weak/Forming), EMACrossover (Cross/Sustained/Failed) & FollowThrough', () => {
  const prox = new EMAProximityDetector();
  const touch = new EMATouchDetector();
  const rej = new EMARejectionDetector();
  const cross = new EMACrossoverDetector();
  const ft = new FollowThroughAnalyzer();

  // Approach without touching
  const proxEvt = prox.evaluate({
    candle: makeBar(2000, 1003, 1004, 1001.2, 1001.3),
    prevCandle: makeBar(1000, 1005, 1006, 1004, 1004.5),
    price: 1001.3,
    emaValue: 1000,
    emaPrevValue: 1000,
    label: '10 EMA',
    config: { proximityPct: 0.25, touchTolerancePct: 0.03 }
  });
  assert.equal(proxEvt.eventType, 'APPROACHING_10_EMA');
  assert.equal(proxEvt.state, 'DETECTED');

  // Exact EMA touch (forming vs closed)
  const touchClosed = touch.evaluate({
    candle: makeBar(2000, 1002, 1002.5, 999.8, 1001.5, 'CLOSED'),
    price: 1001.5,
    emaValue: 1000,
    label: '10 EMA'
  });
  assert.equal(touchClosed.eventType, 'TOUCHING_10_EMA');
  assert.equal(touchClosed.state, 'CONFIRMED');

  const touchForming = touch.evaluate({
    candle: makeBar(2000, 1002, 1002.5, 999.8, 1001.5, 'FORMING'),
    price: 1001.5,
    emaValue: 1000,
    label: '10 EMA'
  });
  assert.equal(touchForming.state, 'FORMING');

  // Bullish & Bearish & Weak rejection
  const bullRejForming = rej.evaluate({
    candles: [makeBar(1000, 1004, 1005, 1001, 1002), makeBar(2000, 1001, 1003, 995, 1002.8, 'FORMING')],
    emaValue: 1000,
    emaName: '10 EMA'
  });
  assert.equal(bullRejForming.eventType, 'BULLISH_REJECTION_10_EMA');
  assert.equal(bullRejForming.classification, 'POTENTIAL_BULLISH_REJECTION');
  assert.equal(bullRejForming.state, 'FORMING');

  const bullRejClosed = rej.evaluate({
    candles: [makeBar(1000, 1004, 1005, 1001, 1002), makeBar(2000, 1001, 1003, 995, 1002.8, 'CLOSED')],
    emaValue: 1000,
    emaName: '10 EMA'
  });
  assert.equal(bullRejClosed.classification, 'CONFIRMED_BULLISH_REJECTION');
  assert.equal(bullRejClosed.state, 'CONFIRMED');

  const bearRejClosed = rej.evaluate({
    candles: [makeBar(1000, 996, 999, 995, 998), makeBar(2000, 999, 1005, 997, 997.2, 'CLOSED')],
    emaValue: 1000,
    emaName: '10 EMA'
  });
  assert.equal(bearRejClosed.eventType, 'BEARISH_REJECTION_10_EMA');
  assert.equal(bearRejClosed.classification, 'CONFIRMED_BEARISH_REJECTION');

  const weakRej = rej.evaluate({
    candles: [makeBar(1000, 1002, 1003, 1000, 1001), makeBar(2000, 1002.5, 1004, 999.9, 1002.0, 'CLOSED')],
    emaValue: 1000,
    emaName: '10 EMA'
  });
  assert.equal(weakRej.classification, 'WEAK_REJECTION');

  // Crossover, Sustained (requires 2 bars!), Failed breakout
  const emaArr = [1000, 1000, 1000, 1000];
  const crossUp = cross.evaluate({
    candles: [makeBar(1000, 997, 999, 996, 998), makeBar(2000, 998, 1003, 997.5, 1002, 'CLOSED')],
    emaSeries: [1000, 1000],
    emaName: '10 EMA'
  });
  assert.ok(crossUp.some(e => e.eventType === 'CROSS_ABOVE_10_EMA' && e.state === 'CONFIRMED'));

  const notYetSustained = cross.evaluate({
    candles: [makeBar(1000, 997, 999, 996, 998), makeBar(2000, 998, 1003, 997, 1002, 'CLOSED')],
    emaSeries: [1000, 1000],
    emaName: '10 EMA',
    config: { sustainedConfirmBars: 2 }
  });
  assert.equal(notYetSustained.some(e => e.eventType === 'SUSTAINED_ABOVE_10_EMA'), false);

  const sustainedAbove = cross.evaluate({
    candles: [
      makeBar(1000, 997, 999, 996, 998),
      makeBar(2000, 998, 1003, 997, 1002),
      makeBar(3000, 1002, 1005, 1001, 1004, 'CLOSED')
    ],
    emaSeries: emaArr,
    emaName: '10 EMA',
    config: { sustainedConfirmBars: 2 }
  });
  assert.ok(sustainedAbove.some(e => e.eventType === 'SUSTAINED_ABOVE_10_EMA' && e.state === 'CONFIRMED'));

  const failedBreakout = cross.evaluate({
    candles: [
      makeBar(1000, 997, 999, 996, 998),
      makeBar(2000, 998, 1003, 997, 1002),
      makeBar(3000, 1002, 1002.5, 996, 997, 'CLOSED')
    ],
    emaSeries: emaArr,
    emaName: '10 EMA'
  });
  assert.ok(failedBreakout.some(e => e.eventType === 'FAILED_TO_SUSTAIN_ABOVE_10_EMA' && e.state === 'FAILED'));

  // Follow-Through confirmation & invalidation
  const ftConf = ft.evaluatePending({
    parentEvent: { id: 'p1', category: '10EMA', eventType: 'BULLISH_REJECTION_10_EMA', rejectionDirection: 'BULLISH', invalidationLevel: 995, continuationLevel: 1003 },
    closedCandle: makeBar(3000, 1002.8, 1006, 1002, 1005, 'CLOSED'),
    emaValue: 1000,
    barsElapsed: 1
  });
  assert.equal(ftConf.eventType, 'FOLLOW_THROUGH_CONFIRMED');
  assert.equal(ftConf.state, 'CONFIRMED');

  const ftInv = ft.evaluatePending({
    parentEvent: { id: 'p1', category: '10EMA', eventType: 'BULLISH_REJECTION_10_EMA', rejectionDirection: 'BULLISH', invalidationLevel: 995, continuationLevel: 1003 },
    closedCandle: makeBar(3000, 1001, 1002, 993, 994, 'CLOSED'),
    emaValue: 1000,
    barsElapsed: 1
  });
  assert.equal(ftInv.eventType, 'FAILED_REJECTION');
  assert.equal(ftInv.state, 'INVALIDATED');
});

test('MagneticLineMonitor calculates distances, ticks, movement towards & away, and 200 EMA events', () => {
  const monitor = new MagneticLineMonitor();
  const baseTs = 1700000000000;
  const candles = makeFlatSeries(205, 3800, baseTs);
  const ema200Series = candles.map((_, i) => (i >= 199 ? 3800 : null));

  // Move price steadily TOWARDS 3800 from 3840 -> 3825 -> 3810 -> 3803
  candles[201].close = 3840;
  candles[202].close = 3825;
  candles[203].close = 3815;
  candles[204] = makeBar(baseTs + 204 * 300000, 3812, 3813, 3802, 3803, 'CLOSED');

  const resTowards = monitor.evaluate({
    symbol: 'XAUUSD',
    candles,
    ema200Series,
    price: 3803,
    config: { proximityPct: 0.20, touchTolerancePct: 0.03, magneticLookbackBars: 3, magneticMoveDeltaPct: 0.05 }
  });
  assert.equal(resTowards.available, true);
  assert.equal(resTowards.name, 'MAGNETIC LINE');
  assert.equal(resTowards.distance.absDistance, 3);
  assert.equal(resTowards.distance.tickDistance, 300); // XAUUSD tickSize = 0.01 -> 3.00 / 0.01 = 300 ticks
  assert.equal(resTowards.distance.movementDirection, 'TOWARDS_MAGNETIC_LINE');
  assert.ok(resTowards.events.some(e => e.eventType === 'MAGNETIC_LINE_MOVING_TOWARDS'));
  assert.ok(resTowards.events.some(e => e.eventType === 'MAGNETIC_LINE_APPROACH'));

  // Move price AWAY from 3800 (3802 -> 3830)
  candles[201].close = 3802;
  candles[202].close = 3810;
  candles[203].close = 3820;
  candles[204] = makeBar(baseTs + 204 * 300000, 3820, 3835, 3819, 3832, 'CLOSED');
  const resAway = monitor.evaluate({
    symbol: 'XAUUSD',
    candles,
    ema200Series,
    price: 3832,
    config: { magneticLookbackBars: 3, magneticMoveDeltaPct: 0.05 }
  });
  assert.equal(resAway.distance.movementDirection, 'AWAY_FROM_MAGNETIC_LINE');
  assert.ok(resAway.events.some(e => e.eventType === 'MAGNETIC_LINE_MOVING_AWAY'));
});

test('SidewaysMarketDetector & MarketRegimeManager: flat EMA, crossings, consolidation, ATR contraction, false-sideways guard & hysteresis', () => {
  const swDetector = new SidewaysMarketDetector();
  const regimeMgr = new MarketRegimeManager();
  const emaSvc = new EMAIndicatorService();
  const baseTs = 1700000000000;

  // 1. Insufficient data (< ATR period + baseline) -> must NOT force a regime
  const shortBars = makeFlatSeries(15, 3800, baseTs);
  const shortClass = swDetector.classify(shortBars, shortBars.map(() => 3800));
  assert.equal(shortClass.regime, 'INSUFFICIENT_DATA');

  // 2. Build 40 bars transitioning from volatile wide directional bars into tight oscillating sideways range (flat EMA, contracted ATR, repeated crossings, high bar overlap)
  const sidewaysBars = [];
  for (let i = 0; i < 25; i++) {
    const p = 3760 + i * 1.8;
    sidewaysBars.push(makeBar(baseTs + i * 300000, p - 4, p + 8, p - 8, p + 3));
  }
  for (let i = 25; i < 45; i++) {
    const osc = (i % 2 === 0 ? 1 : -1) * 1.1;
    const p = 3805 + osc;
    sidewaysBars.push(makeBar(baseTs + i * 300000, 3805 - osc * 0.5, 3806.5, 3803.5, p));
  }
  const emaRes = emaSvc.calculate(sidewaysBars, { timeframe: '5m' });
  const swClass = swDetector.classify(emaRes.candles, emaRes.ema10.series);
  assert.equal(swClass.slopeMetrics.isFlat, true);
  assert.equal(swClass.crossingMetrics.frequentCrossings, true);
  assert.equal(swClass.consolidationMetrics.isConsolidating, true);
  assert.equal(swClass.atrMetrics.volatilityContraction, true);
  assert.equal(swClass.regime, 'SIDEWAYS');
  assert.ok(swClass.evidenceScore >= 75);

  // 3. False sideways prevention: single strong trend move with flat crossing disabled must NOT mark SIDEWAYS
  const trendBars = [];
  for (let i = 0; i < 45; i++) {
    const p = 3700 + i * 4.5;
    trendBars.push(makeBar(baseTs + i * 300000, p - 2, p + 5, p - 3, p + 3));
  }
  const emaTrend = emaSvc.calculate(trendBars, { timeframe: '5m' });
  const trendClass = swDetector.classify(emaTrend.candles, emaTrend.ema10.series);
  assert.notEqual(trendClass.regime, 'SIDEWAYS');

  // 4. Regime Hysteresis: entering SIDEWAYS, then single expansion candle does NOT immediately flip to DIRECTIONAL
  const st0 = regimeMgr.update({ symbol: 'XAUUSD', timeframe: '5m', classification: swClass, candleTimestamp: 1000, isClosedCandle: true, config: { regimeConfirmCandles: 2, regimeExitConfirmCandles: 2 } });
  assert.equal(st0.currentRegime, 'SIDEWAYS');

  const stOneSpike = regimeMgr.update({ symbol: 'XAUUSD', timeframe: '5m', classification: { ...trendClass, regime: 'DIRECTIONAL' }, candleTimestamp: 2000, isClosedCandle: true, config: { regimeConfirmCandles: 2, regimeExitConfirmCandles: 2 } });
  assert.equal(stOneSpike.currentRegime, 'SIDEWAYS', 'Single candle must not break SIDEWAYS hysteresis');

  const stExitConfirm = regimeMgr.update({ symbol: 'XAUUSD', timeframe: '5m', classification: { ...trendClass, regime: 'DIRECTIONAL' }, candleTimestamp: 3000, isClosedCandle: true, config: { regimeConfirmCandles: 2, regimeExitConfirmCandles: 2 } });
  assert.equal(stExitConfirm.regimeChanged, true);
  assert.notEqual(stExitConfirm.currentRegime, 'SIDEWAYS');
});

test('HistoricalValidationEngine runs deterministic zero-lookahead walk-forward backtest without profit claims', () => {
  const validator = new HistoricalValidationEngine();
  const baseTs = 1700000000000;
  const bars = [];
  // Mix 30 volatile trending + 25 compressed oscillating sideways + 25 breakout directional bars
  for (let i = 0; i < 80; i++) {
    let close;
    let spread;
    if (i < 30) {
      close = 3740 + i * 2.1;
      spread = 5.5;
    } else if (i < 55) {
      close = 3803 + ((i % 2 === 0) ? 1.2 : -1.2);
      spread = 1.8;
    } else {
      close = 3803 + (i - 55) * 3.0;
      spread = 6.0;
    }
    bars.push(makeBar(baseTs + i * 300000, close - spread * 0.2, close + spread, close - spread, close));
  }

  const report = validator.run({ symbol: 'XAUUSD', timeframe: '5m', bars, walkForwardSplitPct: 0.7 });
  assert.equal(report.symbol, 'XAUUSD');
  assert.equal(report.barsEvaluated, 65);
  assert.ok(report.regimes.sidewaysBars > 0);
  assert.ok(report.filtering.alertsBeforeFiltering >= report.filtering.alertsAfterFiltering);
  assert.equal(report.profit, undefined);
  assert.equal(report.winRate, undefined);
});
