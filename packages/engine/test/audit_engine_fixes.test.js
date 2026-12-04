import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SignalEngine,
  verifySignalChain,
  AlgoAnalyzer,
  analyzeBreakouts,
  calculateVWAP,
  getActiveKillzone,
  ReplayEngine,
  RiskEngine,
  calculateSupertrend,
  calculateOBV,
  calculateMFI,
  calculateCCI,
  calculateWilliamsR,
  calculateKeltnerChannels,
  calculateDonchianChannels,
  calculateHMA,
  calculateVWMA,
  calculateROC,
  calculateCMF,
  calculateParabolicSAR,
  calculateClassicPivots,
  detectOpeningGaps,
  extractSessionLevels,
  calculateMetrics
} from '../src/index.js';
import { evaluateConfluence } from '../src/confluence/Confluence.js';

test('SignalEngine hash chain links strictly to prior event hash and detects tampering', () => {
  const engine = new SignalEngine();
  const ev1 = engine.evaluate({
    symbol: 'BTCUSDT',
    timeframe: '5m',
    barCloseTime: 1000,
    evidenceList: [{ group: 'STRUCTURE', strength: 0.9, direction: 'bull', text: 'BOS' }],
    vetoes: []
  });
  const ev2 = engine.evaluate({
    symbol: 'BTCUSDT',
    timeframe: '5m',
    barCloseTime: 2000,
    evidenceList: [{ group: 'STRUCTURE', strength: 0.9, direction: 'bull', text: 'BOS2' }],
    vetoes: []
  });

  assert.notEqual(ev1.previousHash, ev1.eventHash);
  assert.equal(ev2.previousHash, ev1.eventHash);

  const validAudit = verifySignalChain([ev1, ev2]);
  assert.equal(validAudit.verified, true);
  assert.equal(validAudit.tamperDetected, false);

  const tampered = { ...ev1, score: 99.9 };
  const badAudit = verifySignalChain([tampered, ev2]);
  assert.equal(badAudit.verified, false);
  assert.equal(badAudit.tamperDetected, true);
});

test('Confluence aligns reasons/contradictions with winning bear direction and avoids conflicting inflation', () => {
  const cleanBull = evaluateConfluence([
    { group: 'STRUCTURE', direction: 'bull', strength: 0.9, text: 'Bull BOS' },
    { group: 'ZONES', direction: 'bull', strength: 0.85, text: 'Bull OB' },
    { group: 'MTF', direction: 'bull', strength: 0.85, text: 'HTF Up' }
  ]);
  const noisyConflicted = evaluateConfluence([
    { group: 'STRUCTURE', direction: 'bull', strength: 0.9, text: 'Bull BOS' },
    { group: 'STRUCTURE', direction: 'bear', strength: 0.9, text: 'Bear BOS' },
    { group: 'ZONES', direction: 'bull', strength: 0.85, text: 'Bull OB' },
    { group: 'ZONES', direction: 'bear', strength: 0.85, text: 'Bear OB' }
  ]);
  assert.ok(cleanBull.score > noisyConflicted.score);
  assert.equal(noisyConflicted.direction, 'neutral');

  const bearSetup = evaluateConfluence([
    { group: 'STRUCTURE', direction: 'bear', strength: 0.9, text: 'Bearish structure' },
    { group: 'ZONES', direction: 'bear', strength: 0.85, text: 'Bearish OB' },
    { group: 'MOMENTUM', direction: 'bull', strength: 0.5, text: 'Minor bounce' }
  ]);
  assert.equal(bearSetup.direction, 'bear');
  assert.ok(bearSetup.reasons.some(r => r.text === 'Bearish structure'));
  assert.ok(bearSetup.contradictions.some(c => c.text === 'Minor bounce'));
});

test('AlgoAnalyzer enforces abstention on veto and incorporates MTF weight-12 alignment', () => {
  const start = Date.UTC(2026, 5, 1, 10, 0);
  const bars = Array.from({ length: 45 }, (_, i) => ({
    timestamp: start + i * 300000,
    closeTime: start + (i + 1) * 300000,
    open: 100 + i * 0.4,
    high: 101 + i * 0.4,
    low: 99.5 + i * 0.4,
    close: 100.8 + i * 0.4,
    volume: 1000,
    state: 'CLOSED'
  }));
  const htfStart = start - 26 * 3600000;
  const htfBars = Array.from({ length: 30 }, (_, i) => ({
    timestamp: htfStart + i * 3600000,
    closeTime: htfStart + (i + 1) * 3600000,
    open: 90 + i * 0.9,
    high: 91 + i * 0.9,
    low: 89 + i * 0.9,
    close: 90.8 + i * 0.9,
    volume: 5000,
    state: 'CLOSED'
  }));

  const vetoed = AlgoAnalyzer.analyze({
    symbol: 'AAPL',
    timeframe: '5m',
    bars,
    htfBars,
    vetoes: ['NEWS_WINDOW']
  });
  assert.equal(vetoed.signal.state, 'NO_TRADE');
  assert.equal(vetoed.signal.tradePlan, null);

  const liveMtf = AlgoAnalyzer.analyze({
    symbol: 'AAPL',
    timeframe: '5m',
    bars,
    htfBars,
    htfTimeframe: '1H',
    dataHealth: 100,
    dataMode: 'LIVE'
  });
  assert.equal(liveMtf.htfBias.bias, 'bull');
});

test('Breakout knownAt avoids lookahead, VWAP resets across months, Killzones prioritize London Open', () => {
  const candles = [
    { timestamp: 1000, closeTime: 2000, open: 99, high: 100, low: 98, close: 99 },
    { timestamp: 2000, closeTime: 3000, open: 99, high: 106, low: 99, close: 105 }, // break above 100
    { timestamp: 3000, closeTime: 4000, open: 105, high: 105, low: 97, close: 98 }  // trap closes below 100 at bar 2!
  ];
  const events = analyzeBreakouts(candles, [{ id: 'sr1', level: 100 }], 2);
  const trap = events.find(e => e.kind === 'FAKE_BREAKOUT');
  assert.ok(trap);
  assert.equal(trap.knownAt, 4000); // Known ONLY when bar 2 closes, not at bar 1!

  // Same day of month across two different months must reset VWAP
  const may5 = Date.UTC(2026, 4, 5, 10, 0);
  const jun5 = Date.UTC(2026, 5, 5, 10, 0);
  const vwap = calculateVWAP([
    { timestamp: may5, open: 100, high: 102, low: 98, close: 100, volume: 100 },
    { timestamp: jun5, open: 200, high: 202, low: 198, close: 200, volume: 100 }
  ]);
  assert.equal(vwap[1].vwap, 200);

  // 07:30 UTC must report LONDON_OPEN (not shadowed by ASIA)
  const londonMorning = Date.UTC(2026, 9, 8, 7, 30);
  assert.equal(getActiveKillzone(londonMorning).id, 'LONDON_OPEN');
});

test('ReplayEngine stepBackward rolls back closed trades and balance accurately', () => {
  const candles = [
    { timestamp: 1000, closeTime: 2000, open: 100, high: 102, low: 98, close: 101 },
    { timestamp: 2000, closeTime: 3000, open: 101, high: 110, low: 99, close: 108 }
  ];
  const re = new ReplayEngine('BTCUSDT', '5m', candles, 10000);
  re.placeOrder({ direction: 'BUY', entry: 101, stopLoss: 95, takeProfit: 108, lots: 1 });
  re.stepForward();
  assert.equal(re.closedTrades.length, 1);
  assert.ok(re.balance > 10000);

  re.stepBackward();
  assert.equal(re.closedTrades.length, 0);
  assert.equal(re.balance, 10000);
});

test('RiskEngine normalizes non-USD quote currency sizing (USDJPY)', () => {
  const re = new RiskEngine();
  const sizing = re.calculatePositionSize({
    balance: 10000,
    riskPct: 1.0, // $100 max loss
    entry: 150.0,
    stopLoss: 149.0, // 1.0 JPY distance (~$666.67 per 1.0 standard lot)
    takeProfit: 152.0,
    symbol: 'USDJPY'
  });
  assert.equal(sizing.rejected, false);
  // $100 / $666.67 per lot = ~0.15 lots (vs 0.001 under naive USD error!)
  assert.ok(sizing.lots >= 0.14 && sizing.lots <= 0.16);
});

test('ExtendedIndicators & Institutional Metrics compute Supertrend, MFI, CCI, PDH/PDL, Sortino, Calmar & VaR', () => {
  const baseTs = Date.UTC(2026, 4, 10, 10, 0);
  const bars = Array.from({ length: 40 }, (_, i) => ({
    timestamp: baseTs + i * 3600000,
    open: 100 + i * 0.5,
    high: 102 + i * 0.5,
    low: 99 + i * 0.5,
    close: 101 + i * 0.5,
    volume: 1000 + i * 25
  }));

  const st = calculateSupertrend(bars, 10, 3.0);
  const obv = calculateOBV(bars);
  const mfi = calculateMFI(bars, 14);
  const cci = calculateCCI(bars, 20);
  const wr = calculateWilliamsR(bars, 14);
  const kc = calculateKeltnerChannels(bars, 20, 2);
  const dc = calculateDonchianChannels(bars, 20);
  const levels = extractSessionLevels(bars);

  assert.equal(st[bars.length - 1].direction, 'bull');
  assert.ok(obv[bars.length - 1] > 0);
  assert.ok(mfi[bars.length - 1] >= 0 && mfi[bars.length - 1] <= 100);
  assert.ok(cci[bars.length - 1] > 0);
  assert.ok(wr[bars.length - 1] <= 0 && wr[bars.length - 1] >= -100);
  assert.ok(kc[bars.length - 1].upper > kc[bars.length - 1].lower);
  assert.ok(dc[bars.length - 1].upper > dc[bars.length - 1].lower);
  assert.ok(levels.pdh > levels.pdl);

  const metrics = calculateMetrics([
    { pnl: 300, rMultiple: 2.0 },
    { pnl: -150, rMultiple: -1.0 },
    { pnl: 450, rMultiple: 3.0 },
    { pnl: -100, rMultiple: -0.67 },
    { pnl: 250, rMultiple: 1.67 }
  ], 10000);

  assert.ok(metrics.sortinoRatio > 0);
  assert.ok(metrics.sharpeRatio > 0);
  assert.ok(metrics.calmarRatio > 0);
  assert.ok(metrics.sqn > 0);
  assert.ok(metrics.var95Pct >= 0);

  // Extended indicators (HMA, VWMA, ROC, CMF, Parabolic SAR, Classic Pivots & NDOG/NWOG)
  const hma = calculateHMA(bars.map(b => b.close), 16);
  const vwma = calculateVWMA(bars, 20);
  const roc = calculateROC(bars.map(b => b.close), 12);
  const cmf = calculateCMF(bars, 20);
  const sar = calculateParabolicSAR(bars);
  const pivots = calculateClassicPivots(levels);
  assert.ok(hma[bars.length - 1] > 0);
  assert.ok(vwma[bars.length - 1] > 0);
  assert.ok(roc[bars.length - 1] > 0);
  assert.ok(cmf[bars.length - 1] != null);
  assert.equal(sar[bars.length - 1].direction, 'bull');
  assert.ok(pivots.r1 > pivots.pp && pivots.pp > pivots.s1);

  const gapBars = [
    { timestamp: Date.UTC(2026, 4, 1, 23, 0), open: 100, high: 101, low: 99, close: 100 },
    { timestamp: Date.UTC(2026, 4, 4, 1, 0), open: 103, high: 104, low: 102, close: 103 }
  ];
  const og = detectOpeningGaps(gapBars);
  assert.ok(og.ndog && og.nwog);
  assert.equal(og.nwog.ce, 101.5);
});
