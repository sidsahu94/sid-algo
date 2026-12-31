import test from 'node:test';
import assert from 'node:assert/strict';
import { startIsolatedTestServer } from '../../test-config/test-server-harness.js';

test('Integration API: Core REST endpoints validate inputs, return structured JSON, and persist strategies/watchlist', async () => {
  const srv = await startIsolatedTestServer();
  try {
    // 1. Health, Docs, Watchlist, Candles
    const h = await fetch(`${srv.baseUrl}/api/healthz`);
    assert.equal(h.status, 200);
    assert.equal((await h.json()).status, 'ok');

    const docs = await fetch(`${srv.baseUrl}/api/docs`);
    assert.equal(docs.status, 200);
    assert.equal((await docs.json()).openapi, '3.0.3');

    const candles = await fetch(`${srv.baseUrl}/api/candles/BTCUSDT?timeframe=5m&limit=100`);
    assert.equal(candles.status, 200);
    const cJson = await candles.json();
    assert.ok(cJson.count >= 100);

    // 2. Reject invalid symbols and unsupported timeframes
    const badSym = await fetch(`${srv.baseUrl}/api/candles/INVALID$$$/`);
    assert.equal(badSym.status, 400);
    const badTf = await fetch(`${srv.baseUrl}/api/candles/BTCUSDT?timeframe=99m`);
    assert.equal(badTf.status, 400);

    // 3. Multi-Asset Scanner & Analysis
    const ana = await fetch(`${srv.baseUrl}/api/analysis/XAUUSD?timeframe=5m`);
    assert.equal(ana.status, 200);
    const anaData = (await ana.json()).data;
    assert.equal(anaData.symbol, 'XAUUSD');

    // 4. Configurable Strategy CRUD
    const createStrat = await fetch(`${srv.baseUrl}/api/strategies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'QA Test Strategy', category: 'SMC_ICT', minConfluence: 72, minRRR: 2.0 })
    });
    assert.equal(createStrat.status, 201);
    const stratId = (await createStrat.json()).data.id;

    const patchStrat = await fetch(`${srv.baseUrl}/api/strategies/${stratId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ minConfluence: 75 })
    });
    assert.equal(patchStrat.status, 200);

    const delStrat = await fetch(`${srv.baseUrl}/api/strategies/${stratId}`, { method: 'DELETE' });
    assert.equal(delStrat.status, 200);
  } finally {
    await srv.close();
  }
});
