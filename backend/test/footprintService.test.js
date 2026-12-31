import test from 'node:test';
import assert from 'node:assert/strict';
import { FootprintService } from '../src/services/FootprintService.js';

test('FootprintService aggregates real trade flow into Bid/Ask clusters, POC, Delta, CVD, and diagonal imbalances', async () => {
  const svc = new FootprintService({
    fetchFn: async () => ({ ok: false })
  });
  const baseTs = 1734000000000;

  // Bar 1: Heavy ask lifting at 90100 with low bid at 90090 -> diagonal buy imbalance
  svc.onTick({ symbol: 'BTCUSDT', price: 90090, size: 1.0, side: 'SELL', tradeId: 't1', timestamp: baseTs + 1000, feed: 'bybit-spot', priceSide: 'last', isSynthetic: false });
  svc.onTick({ symbol: 'BTCUSDT', price: 90100, size: 6.0, side: 'BUY', tradeId: 't2', timestamp: baseTs + 2000, feed: 'bybit-spot', priceSide: 'last', isSynthetic: false });
  svc.onTick({ symbol: 'BTCUSDT', price: 90100, size: 4.0, side: 'BUY', tradeId: 't3', timestamp: baseTs + 3000, feed: 'bybit-spot', priceSide: 'last', isSynthetic: false });
  // Duplicate tradeId should be ignored cleanly
  svc.onTick({ symbol: 'BTCUSDT', price: 90100, size: 50.0, side: 'BUY', tradeId: 't3', timestamp: baseTs + 3500, feed: 'bybit-spot', priceSide: 'last', isSynthetic: false });

  // Synthetic tick must be rejected cleanly
  svc.onTick({ symbol: 'BTCUSDT', price: 90200, size: 100.0, side: 'BUY', tradeId: 'syn1', timestamp: baseTs + 4000, isSynthetic: true });

  const fp = await svc.getFootprint('BTCUSDT', '5m', 10);
  assert.equal(fp.available, true);
  assert.equal(fp.mode, 'REAL_VOLUME');
  assert.equal(fp.bars.length, 1);
  assert.equal(fp.bars[0].totalAskVol, 10);
  assert.equal(fp.bars[0].totalBidVol, 1);
  assert.equal(fp.bars[0].delta, 9);
  assert.equal(fp.bars[0].cvd, 9);
  assert.ok(fp.bars[0].levels.some((l) => l.buyImbalance));

  const empty = await svc.getFootprint('EURUSD', '5m', 10);
  assert.equal(empty.available, false);
  assert.equal(empty.mode, 'UNAVAILABLE');
});
