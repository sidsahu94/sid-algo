import test from 'node:test';
import assert from 'node:assert/strict';
import { startIsolatedTestServer } from '../../test-config/test-server-harness.js';

test('Integration Auth: Operator bearer token protects mutating routes & rejects unauthorized calls', async () => {
  const secret = 'qa_bearer_secret_98765';
  const srv = await startIsolatedTestServer({ authToken: secret });
  try {
    // Unauthenticated read allowed on healthz & execution/state
    const stateRes = await fetch(`${srv.baseUrl}/api/execution/state`);
    assert.equal(stateRes.status, 200);

    // Unauthenticated mutation blocked with 401 UNAUTHORIZED
    const unauthMode = await fetch(`${srv.baseUrl}/api/execution/mode`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operatingMode: 'MANUAL' })
    });
    assert.equal(unauthMode.status, 401);

    const wrongToken = await fetch(`${srv.baseUrl}/api/paper/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer wrong_token' },
      body: JSON.stringify({ symbol: 'BTCUSDT', side: 'BUY', qty: 0.1, confirmed: true })
    });
    assert.equal(wrongToken.status, 401);

    // Valid Bearer or X-API-Key succeeds
    const validBearer = await fetch(`${srv.baseUrl}/api/execution/mode`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
      body: JSON.stringify({ operatingMode: 'MANUAL' })
    });
    assert.equal(validBearer.status, 200);
    assert.equal((await validBearer.json()).data.operatingMode, 'MANUAL');

    const validHeaderKey = await fetch(`${srv.baseUrl}/api/execution/mode`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': secret },
      body: JSON.stringify({ operatingMode: 'AUTOMATED' })
    });
    assert.equal(validHeaderKey.status, 200);
    assert.equal((await validHeaderKey.json()).data.operatingMode, 'AUTOMATED');
  } finally {
    await srv.close();
  }
});
