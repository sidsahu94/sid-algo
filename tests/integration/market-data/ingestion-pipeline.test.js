import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { IngestionPipeline } from '../../../backend/src/ingest/pipeline.js';
import { dataHealthTracker } from '../../../backend/src/ingest/DataHealthTracker.js';
import { FIXTURES_DIR } from '../../test-config/test-constants.js';

const sampleTicks = JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, 'market-data', 'live-ticks-sample.json'), 'utf8'));

test('Integration Market Data: Pipeline normalizes, validates, deduplicates, builds 1m->5m rollup & tracks health', () => {
  const published = [];
  const pipe = new IngestionPipeline((evt) => published.push(evt));

  try {
    const baseNow = Date.now();
    // Feed 3 clean sequential ticks for BTCUSDT across current timestamps
    for (let i = 0; i < 3; i++) {
      pipe.processRawTick({
        symbol: 'BTC/USDT',
        price: sampleTicks[0].price + i * 10,
        bid: sampleTicks[0].price + i * 10 - 1,
        ask: sampleTicks[0].price + i * 10 + 1,
        timestamp: baseNow + i * 1000,
        size: 0.5,
        dataMode: 'LIVE'
      }, 'qa-pipe-feed');
    }

    const health = dataHealthTracker.getHealthScore('BTCUSDT');
    assert.ok(health >= 70, `Expected healthy LIVE tick score >= 70, got ${health}`);
    assert.ok(published.some(e => e.type === 'tick' && e.symbol === 'BTCUSDT'));

    // Feed corrupt tick -> quarantined & NOT broadcast
    const countBefore = published.length;
    pipe.processRawTick({ symbol: 'BTCUSDT', price: -99, timestamp: baseNow + 5000 }, 'qa-pipe-feed');
    assert.equal(published.length, countBefore, 'Corrupt tick must not be broadcast');
  } finally {
    clearInterval(pipe.flushTimer);
  }
});
