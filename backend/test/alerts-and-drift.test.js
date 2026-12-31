import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { apiRouter } from '../src/routes/api.js';
import { db } from '../src/database/db.js';
import { AlertService } from '../src/services/AlertService.js';
import { CalendarService } from '../src/services/CalendarService.js';
import { DriftDetector } from '@trading-platform/engine';

test('AlertService evaluates rules, suppresses during blackouts, and enforces cooldowns', () => {
  const calendar = new CalendarService([
    {
      id: 'embargo-evt',
      event: 'CPI',
      currency: 'USD',
      impact: 'RED',
      scheduledTime: 1000000 + (5 * 60000) // In 5 mins -> active embargo
    }
  ]);

  const alertService = new AlertService(calendar);

  const rule1 = alertService.createRule({
    name: 'Overbought Sweep',
    symbol: 'EURUSD',
    conditions: [
      { field: 'confluenceScore', operator: '>=', value: 80 },
      { field: 'rsi', operator: '>=', value: 70 }
    ],
    logic: 'AND',
    cooldownMinutes: 10,
    muteDuringBlackout: true,
    template: 'Overbought alert on {{symbol}}: score={{confluenceScore}}'
  });

  // 1. Normal firing on matching conditions
  const fired1 = alertService.evaluate({
    symbol: 'EURUSD',
    timeframe: '1m',
    confluenceScore: 85,
    rsi: 72,
    timestamp: 100000
  });

  assert.equal(fired1.length, 1);
  assert.ok(fired1[0].message.includes('score=85'));

  // 2. Cooldown suppression: immediate second evaluation within 10 min cooldown should not fire
  const firedCooldown = alertService.evaluate({
    symbol: 'EURUSD',
    timeframe: '1m',
    confluenceScore: 88,
    rsi: 75,
    timestamp: 100000 + (2 * 60000)
  });
  assert.equal(firedCooldown.length, 0, 'Should be suppressed by cooldown');

  // 3. Blackout muting: USD pair evaluated during active CPI blackout window
  const ruleUsd = alertService.createRule({
    name: 'USD Breakout',
    symbol: 'USDJPY',
    conditions: [{ field: 'confluenceScore', operator: '>=', value: 70 }],
    muteDuringBlackout: true
  });

  const firedDuringBlackout = alertService.evaluate({
    symbol: 'USDJPY',
    confluenceScore: 75,
    timestamp: 1000000 // exactly within blackout of embargo-evt
  });
  assert.equal(firedDuringBlackout.length, 0, 'Should be muted by blackout');

  const deliveryLogs = alertService.getDeliveryLogs();
  assert.ok(deliveryLogs.some(l => l.status === 'MUTED_BLACKOUT'));

  // 4. Live-tick test execution (no hardcoded mock quote)
  const testNotif = alertService.testRule(rule1.id, { price: 1.085, confluenceScore: 85, rsi: 29.5, timestamp: Date.now() });
  assert.ok(testNotif.isTest);
  assert.ok(testNotif.message.includes('[TEST]'));
});

test('DriftDetector identifies forward performance drift and CUSUM change points', () => {
  // Baseline profitable backtest distribution: mean ~ +0.55 R per trade
  const backtestBaseline = [
    1.5, -1.0, 2.0, -1.0, 1.8, 2.5, -1.0, -1.0, 3.0, 1.2,
    -1.0, 2.1, -1.0, 1.5, 2.8, -1.0, -1.0, 1.9, 2.2, -1.0,
    1.4, -1.0, 2.6, -1.0, 1.7, 3.1, -1.0, -1.0, 1.6, 2.4
  ];

  // 1. Healthy forward sample matching baseline expectancy
  const healthyForward = [1.2, -1.0, 2.0, -1.0, 1.5, 2.2, -1.0, 1.8];
  const healthyAnalysis = DriftDetector.analyzeDrift(backtestBaseline, healthyForward);
  assert.equal(healthyAnalysis.driftDetected, false);
  assert.equal(healthyAnalysis.recommendation, 'ALLOW_TRADING');

  // 2. Severely degraded forward sample experiencing continuous alpha decay
  const degradedForward = [-1.0, -1.0, -1.0, -1.0, -1.0, 0.2, -1.0, -1.0, -1.0, -1.0, -1.0, -1.0];
  const degradedAnalysis = DriftDetector.analyzeDrift(backtestBaseline, degradedForward);
  assert.equal(degradedAnalysis.driftDetected, true);
  assert.ok(degradedAnalysis.statistics.pValue < 0.05);
  assert.ok(degradedAnalysis.statistics.cusumAlarmTriggered);
  assert.ok(degradedAnalysis.status.includes('ALPHA_DECAY') || degradedAnalysis.status.includes('DRIFT'));
});

test('Alerts and Drift REST API endpoints respond correctly', async () => {
  db.saveTick({ symbol: 'BTCUSDT', price: 65200, timestamp: Date.now() });
  const app = express();
  app.use(express.json());
  app.use('/api', apiRouter);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  try {
    // 1. GET /api/alerts/rules
    const rulesRes = await fetch(`http://localhost:${port}/api/alerts/rules`);
    assert.equal(rulesRes.status, 200);
    const rulesData = await rulesRes.json();
    assert.ok(Array.isArray(rulesData.data));
    assert.ok(rulesData.data.length > 0);

    // 2. POST /api/alerts/rules/:id/test
    const testRuleId = rulesData.data[0].id;
    const testRes = await fetch(`http://localhost:${port}/api/alerts/rules/${testRuleId}/test`, {
      method: 'POST'
    });
    assert.equal(testRes.status, 200);
    const testResult = await testRes.json();
    assert.ok(testResult.data.isTest);

    // 3. GET /api/alerts/notifications
    const notifRes = await fetch(`http://localhost:${port}/api/alerts/notifications`);
    assert.equal(notifRes.status, 200);
    const notifData = await notifRes.json();
    assert.ok(Array.isArray(notifData.data));
    assert.ok(notifData.data.length > 0);

    // 4. GET /api/research/drift
    const driftRes = await fetch(`http://localhost:${port}/api/research/drift`);
    assert.equal(driftRes.status, 200);
    const driftData = await driftRes.json();
    assert.ok(driftData.data.status);
    assert.ok(driftData.data.backtestBaseline);
    assert.ok(driftData.data.statistics);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
