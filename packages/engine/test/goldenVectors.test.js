import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { calculateSMA, calculateEMA, calculateRSI } from '../src/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test('Indicators agree with golden vectors fixtures', () => {
  const fixturePath = path.join(__dirname, 'fixtures', 'goldenVectors.json');
  const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  const series = fixture.series;

  // SMA(5)
  const sma = calculateSMA(series, 5);
  assert.ok(Math.abs(sma[4] - fixture.expected.sma5.idx4) < 1e-4);
  assert.ok(Math.abs(sma[5] - fixture.expected.sma5.idx5) < 1e-4);
  assert.ok(Math.abs(sma[29] - fixture.expected.sma5.idx29) < 1e-4);

  // EMA(5)
  const ema = calculateEMA(series, 5);
  assert.ok(Math.abs(ema[4] - fixture.expected.ema5.idx4) < 1e-4);
  assert.ok(Math.abs(ema[5] - fixture.expected.ema5.idx5) < 1e-4);
  assert.ok(Math.abs(ema[29] - fixture.expected.ema5.idx29) < 1e-4);

  // RSI(14)
  const rsi = calculateRSI(series, 14);
  assert.equal(rsi[13], null);
  assert.ok(rsi[14] > 60); // Uptrend in series
  assert.ok(rsi[29] < 45); // Subsequent downtrend
});
