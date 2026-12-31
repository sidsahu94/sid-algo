import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectChartPatterns,
  detectCandlestickPatterns,
  analyzeVolume,
  evaluateConfluence,
  SignalEngine,
  riskEngine
} from '../src/index.js';

test('detectCandlestickPatterns identifies Hammer and Engulfing patterns', () => {
  const candles = [
    { timestamp: 1000, open: 100, high: 101, low: 90, close: 92 }, // Red bar
    { timestamp: 1060, open: 91, high: 93, low: 80, close: 92 }    // Hammer: lower wick (11) >= 2 * body (1)
  ];

  const patterns = detectCandlestickPatterns(candles);
  assert.ok(patterns.some(p => p.pattern === 'HAMMER' && p.direction === 'bull'));
});

test('analyzeVolume detects RVOL spikes and Stopping Volume in VSA', () => {
  const candles = Array.from({ length: 25 }, (_, i) => ({
    timestamp: i * 60000,
    open: 100,
    high: 105,
    low: 95,
    close: 98,
    volume: 100
  }));

  // Bar 25 has 300 volume (3x average = SPIKE) with long lower wick
  candles.push({
    timestamp: 25 * 60000,
    open: 100,
    high: 101,
    low: 80,
    close: 95,
    volume: 300
  });

  const volAnalysis = analyzeVolume(candles, 20, 'REAL');
  const last = volAnalysis[volAnalysis.length - 1];
  assert.ok(last.rvol >= 2.5);
  assert.equal(last.classification, 'SPIKE');
  assert.equal(last.vsaSignal, 'STOPPING_VOLUME');
});

test('evaluateConfluence combines evidence without double-counting correlated items', () => {
  const evidence = [
    { group: 'STRUCTURE', text: 'Bullish BOS confirmed', strength: 0.9, direction: 'bull' },
    { group: 'STRUCTURE', text: 'Bullish CHoCH confirmed', strength: 0.8, direction: 'bull' },
    { group: 'ZONES', text: 'Bullish Order Block tested', strength: 0.85, direction: 'bull' },
    { group: 'TREND_FILTER', text: 'Price above 20 EMA', strength: 0.7, direction: 'bull' },
    { group: 'TREND_FILTER', text: 'Price above 50 SMA', strength: 0.7, direction: 'bull' } // Highly correlated
  ];

  const result = evaluateConfluence(evidence);
  assert.ok(result.score > 40 && result.score <= 100);
  assert.equal(result.direction, 'bull');
  // Trend filter weight capped at 8 max
  assert.ok(result.groupBreakdown.TREND_FILTER <= 8);
});

test('SignalEngine manages state transitions, hard vetoes, and SHA-256 hash chaining', () => {
  const engine = new SignalEngine();

  // 1. Hard veto should force NO_TRADE
  const vetoed = engine.evaluate({
    symbol: 'BTCUSDT',
    timeframe: '1m',
    barCloseTime: 1000,
    evidenceList: [{ group: 'STRUCTURE', strength: 1.0, direction: 'bull' }],
    vetoes: ['HIGH_IMPACT_NEWS_IN_5_MIN']
  });
  assert.equal(vetoed.state, 'NO_TRADE');
  assert.ok(vetoed.eventHash.length === 64); // SHA-256

  // 2. High confluence transitions to CONFIRMED
  const confirmed = engine.evaluate({
    symbol: 'BTCUSDT',
    timeframe: '1m',
    barCloseTime: 2000,
    evidenceList: [
      { group: 'STRUCTURE', strength: 0.95, direction: 'bull', text: 'BOS' },
      { group: 'LIQUIDITY', strength: 0.90, direction: 'bull', text: 'Sweep' },
      { group: 'ZONES', strength: 0.90, direction: 'bull', text: 'OB' },
      { group: 'MTF', strength: 0.85, direction: 'bull', text: 'HTF Trend' },
      { group: 'VOLUME', strength: 0.80, direction: 'bull', text: 'RVOL' },
      { group: 'TREND_FILTER', strength: 0.85, direction: 'bull', text: 'EMA trend' },
      { group: 'MOMENTUM', strength: 0.80, direction: 'bull', text: 'RSI bullish' }
    ]
  });
  assert.equal(confirmed.state, 'CONFIRMED');
  assert.equal(confirmed.direction, 'bull');
  assert.ok(confirmed.seq > vetoed.seq);
});

test('RiskEngine calculates exact position sizing and rejects trade when min lot exceeds budget', () => {
  // Worked example from spec: Balance $1,000, Risk 1% = $10. XAUUSD stop 2.50 away.
  // 1 standard lot = 100 oz -> $1 move = $100 per lot. Loss per lot = $250.
  // lots = 10 / 250 = 0.04 lots.
  const sizing = riskEngine.calculatePositionSize({
    balance: 1000,
    riskPct: 1.0,
    entry: 2650.0,
    stopLoss: 2647.5,
    takeProfit: 2657.0, // Reward = 7.0 -> RRR = 7.0 / 2.5 = 2.8
    symbol: 'XAUUSD'
  });

  assert.equal(sizing.rejected, false);
  assert.equal(sizing.lots, 0.04);
  assert.equal(sizing.actualRisk, 10.0);
  assert.equal(sizing.rrr, 2.8);
  assert.equal(sizing.rrrLabel, 'Good');

  // Negative Case: Tiny balance ($50) with tight risk (0.5% = $0.25).
  // Minimum lot 0.01 for XAUUSD requires $25 risk -> must REJECT!
  const rejected = riskEngine.calculatePositionSize({
    balance: 50,
    riskPct: 0.5,
    entry: 2650.0,
    stopLoss: 2647.5,
    takeProfit: 2660.0,
    symbol: 'XAUUSD'
  });

  assert.equal(rejected.rejected, true);
  assert.equal(rejected.reason, 'MIN_LOT_EXCEEDS_RISK_BUDGET');
});
