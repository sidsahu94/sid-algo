import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTick, normalizeCandle } from '../src/ingest/Normalizer.js';
import { IngestionValidator } from '../src/ingest/Validator.js';
import { Sequencer } from '../src/ingest/Sequencer.js';
import { CandleBuilder } from '../src/ingest/CandleBuilder.js';
import { DataHealthTracker } from '../src/ingest/DataHealthTracker.js';

test('Normalizer formats symbol, precision, and default sides', () => {
  const raw = { symbol: 'btcusdt', price: '68500.1234', timestamp: 1700000000000 };
  const tick = normalizeTick(raw, 'binance-spot');
  assert.equal(tick.symbol, 'BTCUSDT');
  assert.equal(tick.price, 68500.12); // formatted to 2 decimals
  assert.equal(tick.feed, 'binance-spot');
});

test('Validator quarantines invalid prices and out-of-bounds bars', () => {
  const validator = new IngestionValidator(60000);
  const corruptCandle = {
    symbol: 'BTCUSDT',
    timestamp: 1700000000000,
    open: 100,
    high: 90, // high < low
    low: 95,
    close: 92
  };
  const result = validator.validateCandle(corruptCandle);
  assert.equal(result.valid, false);
});

test('Sequencer de-duplicates identical ticks', () => {
  const sequencer = new Sequencer();
  const tick = { feed: 'binance', symbol: 'BTCUSDT', timestamp: 1700000000000, price: 68000 };
  const first = sequencer.processTick(tick);
  assert.equal(first.accepted, true);

  const duplicate = sequencer.processTick(tick);
  assert.equal(duplicate.accepted, false);
  assert.equal(duplicate.reason, 'DUPLICATE');
});

test('CandleBuilder aggregates ticks and closes at minute mark', () => {
  let closedBar = null;
  const builder = new CandleBuilder(
    (closed) => { closedBar = closed; },
    () => {}
  );

  // First minute ticks
  builder.processTick({ feed: 'demo', symbol: 'ETHUSDT', price: 2500, timestamp: 60000, size: 2 });
  builder.processTick({ feed: 'demo', symbol: 'ETHUSDT', price: 2550, timestamp: 65000, size: 1 });
  builder.processTick({ feed: 'demo', symbol: 'ETHUSDT', price: 2480, timestamp: 70000, size: 1 });

  // Tick from next minute triggers close
  builder.processTick({ feed: 'demo', symbol: 'ETHUSDT', price: 2520, timestamp: 120000, size: 1 });

  assert.ok(closedBar !== null);
  assert.equal(closedBar.timestamp, 60000);
  assert.equal(closedBar.open, 2500);
  assert.equal(closedBar.high, 2550);
  assert.equal(closedBar.low, 2480);
  assert.equal(closedBar.close, 2480);
  assert.equal(closedBar.volume, 4);
});

test('DataHealthTracker tracks freshness and scores healthy data', () => {
  const tracker = new DataHealthTracker();
  tracker.recordTick('BTCUSDT', Date.now(), Date.now());
  const score = tracker.getHealthScore('BTCUSDT');
  assert.equal(score, 100);
});
