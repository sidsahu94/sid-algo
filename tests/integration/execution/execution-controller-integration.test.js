import test from 'node:test';
import assert from 'node:assert/strict';
import { startIsolatedTestServer } from '../../test-config/test-server-harness.js';

test('Integration Execution: Two-Mode controller gates orders in ANALYSIS_ONLY and blocks LIVE without credentials', async () => {
  const srv = await startIsolatedTestServer();
  try {
    // 1. Default AUTOMATED / PAPER
    const init = await (await fetch(`${srv.baseUrl}/api/execution/state`)).json();
    assert.equal(init.data.operatingMode, 'AUTOMATED');
    assert.equal(init.data.environment, 'PAPER');
    assert.equal(init.data.liveAuthorized, false);

    // 2. Switch to ANALYSIS_ONLY -> rejects manual paper order with 403
    const mRes = await fetch(`${srv.baseUrl}/api/execution/mode`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operatingMode: 'ANALYSIS_ONLY' })
    });
    assert.equal(mRes.status, 200);

    const blockedOrder = await fetch(`${srv.baseUrl}/api/paper/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol: 'BTCUSDT', side: 'BUY', qty: 0.05, entryPrice: 64200, stopLoss: 63200, takeProfit: 66200, confirmed: true
      })
    });
    assert.equal(blockedOrder.status, 403);
    assert.equal((await blockedOrder.json()).error.code, 'MODE_ANALYSIS_ONLY');

    // 3. Switch to LIVE without broker keys -> strictly blocked with 403
    const liveAttempt = await fetch(`${srv.baseUrl}/api/execution/environment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ environment: 'LIVE', confirmLiveAuthorization: true })
    });
    assert.equal(liveAttempt.status, 403);
    assert.equal((await liveAttempt.json()).error.code, 'LIVE_BROKER_UNCONFIGURED');

    // Verify environment remained PAPER cleanly
    const after = await (await fetch(`${srv.baseUrl}/api/execution/state`)).json();
    assert.equal(after.data.environment, 'PAPER');
  } finally {
    await srv.close();
  }
});
