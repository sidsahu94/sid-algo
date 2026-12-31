import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import WebSocket from 'ws';
import { AlertService } from '../../backend/src/services/AlertService.js';
import { CalendarService } from '../../backend/src/services/CalendarService.js';
import { startIsolatedTestServer } from '../test-config/test-server-harness.js';
import { FIXTURES_DIR, REPORTS_DIR, ROOT_DIR } from '../test-config/test-constants.js';

const malformed = JSON.parse(
  fs.readFileSync(path.join(FIXTURES_DIR, 'malformed-data', 'corrupt-inputs.json'), 'utf8')
);

test('Security: Rejects XSS, SQLi, path traversal, oversized inputs, and verifies security headers', async () => {
  const srv = await startIsolatedTestServer({ authToken: 'qa_sec_tok_123' });
  try {
    const xssRes = await fetch(`${srv.baseUrl}/api/analysis/${encodeURIComponent(malformed.xssString)}`);
    assert.equal(xssRes.status, 400);

    const sqliRes = await fetch(`${srv.baseUrl}/api/candles/${encodeURIComponent(malformed.sqlInjectionString)}`);
    assert.equal(sqliRes.status, 400);

    const travRes = await fetch(`${srv.baseUrl}/api/candles/${encodeURIComponent(malformed.pathTraversalString)}`);
    assert.equal(travRes.status, 400);

    // Security headers check
    const h = await fetch(`${srv.baseUrl}/api/healthz`);
    assert.equal(h.headers.get('x-powered-by'), null, 'x-powered-by must be disabled');
    assert.equal(h.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(h.headers.get('x-frame-options'), 'SAMEORIGIN');

    // Secret never leaked in execution/state or error responses
    const errRes = await fetch(`${srv.baseUrl}/api/paper/orders`, { method: 'POST' });
    const errText = await errRes.text();
    assert.equal(errText.includes('qa_sec_tok_123'), false, 'Secrets must never appear in error payloads');
  } finally {
    await srv.close();
  }
});

test('Security: SSRF firewall blocks private, IPv6, mapped & CGNAT metadata webhook URLs in AlertService', () => {
  const alerts = new AlertService(new CalendarService([]));
  const ssrfUrls = [
    'http://127.0.0.1:8080/internal',
    'http://localhost/admin',
    'https://[::1]/hook',
    'https://[::ffff:127.0.0.1]/hook',
    'https://100.64.0.1/cgnat',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.5/hook',
    'http://192.168.1.1/hook',
    'file:///etc/passwd'
  ];
  for (const webhookUrl of ssrfUrls) {
    assert.throws(() => alerts.createRule({ name: 'SSRF Test', webhookUrl }), /Blocked unsafe|public HTTP|HTTPS|IPv6|private/);
  }
});

test('Security: WS rejects query-string token, accepts header/subprotocol/HttpOnly cookie, & redacts alert webhooks', async () => {
  const prevWsAuth = process.env.REQUIRE_WS_AUTH;
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.REQUIRE_WS_AUTH = 'true';
  process.env.NODE_ENV = 'production';
  const srv = await startIsolatedTestServer({ authToken: 'ws_secret_777' });

  try {
    // 1. Sensitive & compute endpoints require auth when API_AUTH_TOKEN is configured
    const unauthPort = await fetch(`${srv.baseUrl}/api/paper/portfolio`);
    assert.equal(unauthPort.status, 401);
    assert.equal((await fetch(`${srv.baseUrl}/api/docs`)).status, 401);
    assert.equal((await fetch(`${srv.baseUrl}/api/system/checklist`)).status, 401);
    assert.equal((await fetch(`${srv.baseUrl}/api/ai/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"message":"hi"}' })).status, 401);
    assert.equal((await fetch(`${srv.baseUrl}/api/research/backtest`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"symbol":"BTCUSDT"}' })).status, 401);

    // 2. Reject unauthenticated WS handshake AND reject insecure ?token= query-string auth
    await assert.rejects(async () => {
      await new Promise((res, rej) => {
        const badWs = new WebSocket(srv.wsUrl);
        badWs.once('open', () => { badWs.close(); res(); });
        badWs.once('error', rej);
      });
    });

    await assert.rejects(async () => {
      await new Promise((res, rej) => {
        const queryWs = new WebSocket(`${srv.wsUrl}?token=ws_secret_777`);
        queryWs.once('open', () => { queryWs.close(); res(); });
        queryWs.once('error', rej);
      });
    }, 'Query-string ?token= must be rejected to keep credentials out of access logs');

    // 3. Accept authorized WS via Sec-WebSocket-Protocol subprotocol
    await new Promise((res, rej) => {
      const okWs = new WebSocket(srv.wsUrl, ['sid-terminal-v1', 'token.ws_secret_777']);
      okWs.once('open', () => { okWs.close(); res(); });
      okWs.once('error', rej);
    });

    // 4. HttpOnly Cookie Login Flow grants portfolio + WS access
    const loginRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'ws_secret_777' })
    });
    assert.equal(loginRes.status, 200);
    const cookieHeader = loginRes.headers.get('set-cookie');
    assert.ok(cookieHeader && cookieHeader.includes('HttpOnly'), 'Must issue HttpOnly session cookie');
    const cookiePair = cookieHeader.split(';')[0];

    const authPort = await fetch(`${srv.baseUrl}/api/paper/portfolio`, { headers: { Cookie: cookiePair } });
    assert.equal(authPort.status, 200);

    await new Promise((res, rej) => {
      const cookieWs = new WebSocket(srv.wsUrl, { headers: { Cookie: cookiePair } });
      cookieWs.once('open', () => { cookieWs.close(); res(); });
      cookieWs.once('error', rej);
    });

    // 5. Webhook secret redaction on GET /api/alerts/rules (auth required)
    await fetch(`${srv.baseUrl}/api/alerts/rules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookiePair },
      body: JSON.stringify({ name: 'Discord Hook', symbol: 'BTCUSDT', webhookUrl: 'https://discord.com/api/webhooks/123/secret_xyz' })
    });
    const unauthRulesRes = await fetch(`${srv.baseUrl}/api/alerts/rules`);
    assert.equal(unauthRulesRes.status, 401);
    const rulesJson = await (await fetch(`${srv.baseUrl}/api/alerts/rules`, { headers: { Cookie: cookiePair } })).json();
    const hookRule = rulesJson.data.find(r => r.name === 'Discord Hook');
    assert.equal(hookRule.webhookUrl, undefined, 'Raw webhook secret must never be returned by GET /api/alerts/rules');
    assert.equal(hookRule.webhookConfigured, true);

    // Production codebase export locked with 403
    const cb = await fetch(`${srv.baseUrl}/api/codebase.md`, {
      headers: { Authorization: 'Bearer ws_secret_777' }
    });
    assert.equal(cb.status, 403);

    // 6. Brute-force lockout after 5 failed /api/auth/login attempts -> 429 AUTH_LOCKED
    for (let i = 0; i < 5; i++) {
      const failRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: `wrong_pass_${i}` })
      });
      assert.equal(failRes.status, 401);
    }
    const lockedRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'ws_secret_777' })
    });
    assert.equal(lockedRes.status, 429);
  } finally {
    if (prevWsAuth !== undefined) process.env.REQUIRE_WS_AUTH = prevWsAuth;
    else delete process.env.REQUIRE_WS_AUTH;
    if (prevNodeEnv !== undefined) process.env.NODE_ENV = prevNodeEnv;
    else delete process.env.NODE_ENV;
    await srv.close();
  }
});

test('Security: Dependency vulnerability audit (npm audit --omit=dev) contains 0 critical vulnerabilities', () => {
  let raw = '';
  try {
    raw = execSync('npm audit --omit=dev --json', { cwd: ROOT_DIR, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    raw = err.stdout || '{}';
  }
  const parsed = JSON.parse(raw || '{}');
  const vulns = parsed?.metadata?.vulnerabilities || { critical: 0, high: 0, moderate: 0, low: 0, total: 0 };

  const secDir = path.join(REPORTS_DIR, 'security');
  fs.mkdirSync(secDir, { recursive: true });
  fs.writeFileSync(path.join(secDir, 'npm-audit.json'), JSON.stringify({
    timestamp: new Date().toISOString(),
    vulnerabilities: vulns
  }, null, 2));

  assert.equal(vulns.critical || 0, 0, `Critical production vulnerabilities detected: ${vulns.critical}`);
});
