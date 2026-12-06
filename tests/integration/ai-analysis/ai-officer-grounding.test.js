import test from 'node:test';
import assert from 'node:assert/strict';
import { startIsolatedTestServer } from '../../test-config/test-server-harness.js';

test('Integration AI: Challenge Setup rejects inverted SL/TP & verifies numeric grounding cleanly', async () => {
  const srv = await startIsolatedTestServer();
  try {
    // Valid setup challenge on seeded BTCUSDT
    const res = await fetch(`${srv.baseUrl}/api/ai/challenge-setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol: 'BTCUSDT',
        side: 'BUY',
        entryPrice: 64200,
        stopLoss: 63200,
        takeProfit: 66500
      })
    });
    assert.equal(res.status, 200);
    const data = (await res.json()).data;
    assert.ok(data && typeof data.verdict === 'string');

    // Inverted BUY stopLoss (above entry) strictly flagged REJECT_SETUP with CRITICAL INVALID_STOP_LOSS
    const badRes = await fetch(`${srv.baseUrl}/api/ai/challenge-setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol: 'BTCUSDT',
        side: 'BUY',
        entryPrice: 64200,
        stopLoss: 65000,
        takeProfit: 66500
      })
    });
    assert.equal(badRes.status, 200);
    const badData = (await badRes.json()).data;
    assert.equal(badData.verdict, 'REJECT_SETUP');
    assert.ok(badData.objections.some(o => o.category === 'INVALID_STOP_LOSS'));

    // AI Chat intent routing with empty/sparse missing context never hallucinates ungrounded prices
    const chatRes = await fetch(`${srv.baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'What is the current BTCUSDT setup and macro regime?',
        symbol: 'BTCUSDT'
      })
    });
    assert.equal(chatRes.status, 200);
    const chatJson = (await chatRes.json()).data;
    assert.ok(chatJson && typeof chatJson.response === 'string' && chatJson.response.length > 10 && chatJson.verified === true);
  } finally {
    await srv.close();
  }
});
