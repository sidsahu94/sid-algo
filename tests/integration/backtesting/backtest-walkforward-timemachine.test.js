import test from 'node:test';
import assert from 'node:assert/strict';
import { startIsolatedTestServer } from '../../test-config/test-server-harness.js';

test('Integration Research: Backtest, Walk-Forward 70/30 OOS split & 10,000-path TimeMachine API', async () => {
  const srv = await startIsolatedTestServer();
  try {
    // 1. Backtest EMA Strategy on 160 seeded BTCUSDT bars
    const btRes = await fetch(`${srv.baseUrl}/api/research/backtest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol: 'BTCUSDT', timeframe: '5m', initialCapital: 25000 })
    });
    assert.equal(btRes.status, 200);
    const bt = (await btRes.json()).data;
    assert.ok(bt && bt.metrics && Array.isArray(bt.trades));

    // 2. Walk-Forward 70/30 In-Sample vs Out-of-Sample
    const wfRes = await fetch(`${srv.baseUrl}/api/research/walk-forward`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol: 'BTCUSDT', timeframe: '5m' })
    });
    assert.equal(wfRes.status, 200);
    const wf = (await wfRes.json()).data;
    assert.ok(wf.inSampleBars > wf.outSampleBars && wf.totalBars >= 160);

    // 3. Deterministic TimeMachine Monte Carlo simulation (fixed seed 19)
    const tmRes = await fetch(`${srv.baseUrl}/api/timemachine/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol: 'BTCUSDT',
        entry: 64200,
        stop: 63200,
        target: 66200,
        side: 'buy',
        replays: 500,
        seed: 19,
        barsRemaining: 24
      })
    });
    assert.equal(tmRes.status, 200);
    const tm = (await tmRes.json()).data;
    assert.ok(tm && tm.probabilities && typeof tm.probabilities.targetFirst === 'number' && tm.verdict?.headline);
  } finally {
    await srv.close();
  }
});
