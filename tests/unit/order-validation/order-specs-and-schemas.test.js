import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getSymbolSpec, SYMBOL_SPECS, validateTick, validateCandle, TIMEFRAME_MS } from '@trading-platform/shared';
import { IngestionValidator } from '../../../backend/src/ingest/Validator.js';
import { FIXTURES_DIR } from '../../test-config/test-constants.js';

const malformed = JSON.parse(
  fs.readFileSync(path.join(FIXTURES_DIR, 'malformed-data', 'corrupt-inputs.json'), 'utf8')
);

test('Order Specs & Schemas: Distinct specifications enforced across Forex, Metals, Crypto, Equities', () => {
  assert.equal(SYMBOL_SPECS.XAUUSD.contractSize, 100);
  assert.equal(SYMBOL_SPECS.EURUSD.contractSize, 100000);
  assert.equal(SYMBOL_SPECS.GBPUSD.pricePrecision, 5);
  assert.equal(SYMBOL_SPECS.BTCUSDT.contractSize, 1);
  assert.equal(getSymbolSpec('SOLUSDT').assetClass, 'CRYPTO');
  assert.ok(TIMEFRAME_MS['5m'] === 300000 && TIMEFRAME_MS['1H'] === 3600000);
});

test('Order & Market Schemas: Reject malformed ticks and out-of-bounds candles without corrupting validator', () => {
  const validator = new IngestionValidator(60000);
  const now = 1768380000000;

  assert.throws(() => validateTick(malformed.negativePriceTick), /ValidationError|positive/);
  assert.throws(() => validateTick(malformed.invertedSpreadTick), /ValidationError|inverted/);
  assert.equal(validator.validateTick({ symbol: 'BTCUSDT', price: NaN, timestamp: now }, now).valid, false);
  assert.equal(validator.validateTick(malformed.invertedSpreadTick, now).valid, false);

  assert.throws(() => validateCandle(malformed.highLessThanLowCandle), /ValidationError|less than low/);
  assert.equal(validator.validateCandle(malformed.openOutOfBoundsCandle, now).valid, false);
  assert.equal(validator.validateCandle(malformed.negativeVolumeCandle, now).valid, false);
  assert.equal(validator.validateCandle(malformed.futureDriftCandle, now).valid, false);
});
