import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCandle, validateTick, validateFeature, validateSignal, ValidationError } from '../src/schemas.js';

test('validateCandle accepts valid candle and rejects corrupt prices', () => {
  const valid = {
    timestamp: 1700000000000,
    open: 100.5,
    high: 102.0,
    low: 99.8,
    close: 101.2,
    volume: 1540
  };
  assert.equal(validateCandle(valid), true);

  // Inverted high and low
  assert.throws(() => {
    validateCandle({ ...valid, high: 95.0, low: 100.0 });
  }, ValidationError);

  // Open outside [low, high]
  assert.throws(() => {
    validateCandle({ ...valid, open: 105.0 });
  }, ValidationError);

  // NaN close
  assert.throws(() => {
    validateCandle({ ...valid, close: NaN });
  }, ValidationError);
});

test('validateTick rejects negative price or inverted spread', () => {
  assert.equal(validateTick({ symbol: 'BTCUSDT', price: 65000, timestamp: 1700000000000 }), true);

  // Inverted quotes
  assert.throws(() => {
    validateTick({ symbol: 'EURUSD', price: 1.08, timestamp: 1700000000000, bid: 1.09, ask: 1.07 });
  }, ValidationError);
});
