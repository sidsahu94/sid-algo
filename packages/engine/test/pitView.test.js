import test from 'node:test';
import assert from 'node:assert/strict';
import { PITView, MarketClock } from '../src/index.js';

test('PITView isolates bars strictly up to asOf without lookahead', () => {
  const bars = [
    { timestamp: 1000, closeTime: 1060, open: 10, high: 12, low: 9, close: 11 },
    { timestamp: 1060, closeTime: 1120, open: 11, high: 13, low: 10, close: 12 },
    { timestamp: 1120, closeTime: 1180, open: 12, high: 14, low: 11, close: 13 },
    { timestamp: 1180, closeTime: 1240, open: 13, high: 15, low: 12, close: 14 }
  ];

  const viewAt1120 = new PITView(bars, 1120);
  assert.equal(viewAt1120.length, 2);
  assert.equal(viewAt1120.last().closeTime, 1120);
  assert.equal(viewAt1120.last().close, 12);

  // Test immutability
  assert.throws(() => {
    viewAt1120.last().close = 999;
  }, TypeError);
});

test('Future perturbation test: mutating bars after asOf leaves PITView identical', () => {
  const originalBars = [
    { timestamp: 1000, closeTime: 1060, close: 10 },
    { timestamp: 1060, closeTime: 1120, close: 12 },
    { timestamp: 1120, closeTime: 1180, close: 15 }
  ];

  const view1 = new PITView(originalBars, 1120);

  // Mutate future bar completely
  const perturbedBars = [
    { timestamp: 1000, closeTime: 1060, close: 10 },
    { timestamp: 1060, closeTime: 1120, close: 12 },
    { timestamp: 1120, closeTime: 1180, close: 9999999 } // future altered
  ];

  const view2 = new PITView(perturbedBars, 1120);

  assert.equal(view1.length, view2.length);
  assert.equal(view1.last().close, view2.last().close);
});

test('MTF leak prevention: getHTFClosedBar returns only closed HTF candle', () => {
  const htfBars = [
    { timestamp: 1000, closeTime: 1240, open: 10, close: 15 },
    { timestamp: 1240, closeTime: 1480, open: 15, close: 20 }
  ];

  // Evaluating at 1180 (HTF bar 1 is forming, closes at 1240)
  const viewAt1180 = new PITView([], 1180);
  assert.equal(viewAt1180.getHTFClosedBar(htfBars), null);

  // Evaluating at 1240 (HTF bar 1 has closed)
  const viewAt1240 = new PITView([], 1240);
  const htfClosed = viewAt1240.getHTFClosedBar(htfBars);
  assert.ok(htfClosed !== null);
  assert.equal(htfClosed.closeTime, 1240);
});
