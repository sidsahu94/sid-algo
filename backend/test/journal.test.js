import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { apiRouter } from '../src/routes/api.js';
import { JournalService, MISTAKES_TAXONOMY } from '../src/services/JournalService.js';
import { db } from '../src/database/db.js';

test('JournalService classifies 2x2 skill-vs-luck matrix and calculates mistake impact', () => {
  const service = new JournalService(db);

  // 1. Deserved Win: High quality setup & execution, positive result
  const deservedWin = service.evaluateTradeQuality({
    rrr: 2.5,
    confluenceScore: 85,
    planFollowed: true,
    slMoved: false,
    mistakes: [],
    pnl: 250,
    rMultiple: 2.5
  });
  assert.equal(deservedWin.quadrant, 'DESERVED_WIN');
  assert.equal(deservedWin.processGrade, 'GOOD_PROCESS');

  // 2. Bad Beat: High quality setup & execution, negative result (variance)
  const badBeat = service.evaluateTradeQuality({
    rrr: 2.0,
    confluenceScore: 80,
    planFollowed: true,
    slMoved: false,
    mistakes: [],
    pnl: -100,
    rMultiple: -1.0
  });
  assert.equal(badBeat.quadrant, 'BAD_BEAT');
  assert.equal(badBeat.processGrade, 'GOOD_PROCESS');

  // 3. Lucky Win: Bad execution (moved stop, mistakes), profitable result
  const luckyWin = service.evaluateTradeQuality({
    rrr: 1.0,
    confluenceScore: 50,
    planFollowed: false,
    slMoved: true,
    mistakes: ['CHASED_MARKET', 'MOVED_SL'],
    pnl: 150,
    rMultiple: 1.0
  });
  assert.equal(luckyWin.quadrant, 'LUCKY_WIN');
  assert.equal(luckyWin.processGrade, 'POOR_PROCESS');

  // 4. Deserved Loss: Bad execution and negative result
  const deservedLoss = service.evaluateTradeQuality({
    rrr: 1.2,
    confluenceScore: 40,
    planFollowed: false,
    slRemoved: true,
    mistakes: ['REVENGE_TRADE', 'OVERLEVERAGED'],
    pnl: -300,
    rMultiple: -3.0
  });
  assert.equal(deservedLoss.quadrant, 'DESERVED_LOSS');
  assert.equal(deservedLoss.processGrade, 'POOR_PROCESS');

  // 5. Behavioral Analytics (Streak and Revenge Trading)
  const tradeHistory = [
    {
      id: 1,
      symbol: 'XAUUSD',
      pnl: -100,
      rMultiple: -1.0,
      lots: 0.1,
      timestamp: 1000000,
      closedAt: 1005000,
      mistakes: ['CHASED_MARKET']
    },
    {
      id: 2,
      symbol: 'XAUUSD',
      pnl: -200,
      rMultiple: -1.5,
      lots: 0.2, // Doubled lot size within 5 mins of loss -> Revenge Trade
      timestamp: 1008000,
      closedAt: 1012000,
      mistakes: ['REVENGE_TRADE', 'OVERLEVERAGED']
    },
    {
      id: 3,
      symbol: 'XAUUSD',
      pnl: -100,
      rMultiple: -1.0,
      lots: 0.1,
      timestamp: 1020000,
      closedAt: 1025000,
      mistakes: ['IGNORED_TREND']
    },
    {
      id: 4,
      symbol: 'EURUSD',
      pnl: 300,
      rMultiple: 3.0,
      lots: 0.1,
      timestamp: 1040000,
      closedAt: 1050000,
      mistakes: []
    }
  ];

  const analytics = service.getAnalytics(tradeHistory);
  assert.equal(analytics.totalTrades, 4);
  assert.equal(analytics.winRate, 25.0);
  assert.ok(analytics.behavioralAlerts.some(a => a.type === 'REVENGE_TRADING_DETECTED'));
  assert.ok(analytics.behavioralAlerts.some(a => a.type === 'TILT_WARNING_LOSS_STREAK'));
  assert.ok(analytics.topMistakes.length > 0);

  // CSV and JSON export
  const csv = service.exportTrades(tradeHistory, 'csv');
  assert.ok(csv.includes('id,symbol,side'));
  assert.ok(csv.includes('XAUUSD'));
});

test('Journal REST API endpoints operate accurately with full lifecycle', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', apiRouter);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  // 1. Create trade via POST /api/trades
  const createRes = await fetch(`http://localhost:${port}/api/trades`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      symbol: 'BTCUSDT',
      side: 'BUY',
      entryPrice: 65000,
      stopLoss: 64500,
      takeProfit: 66500,
      lots: 0.5,
      pnl: 750,
      rMultiple: 3.0,
      confluenceScore: 80,
      planFollowed: true,
      mistakes: []
    })
  });
  assert.equal(createRes.status, 201);
  const created = await createRes.json();
  const tradeId = created.data.id;
  assert.ok(tradeId);
  assert.equal(created.data.quality.quadrant, 'DESERVED_WIN');

  // 2. Fetch trade via GET /api/trades/:id
  const getRes = await fetch(`http://localhost:${port}/api/trades/${tradeId}`);
  assert.equal(getRes.status, 200);
  const fetched = await getRes.json();
  assert.equal(fetched.data.symbol, 'BTCUSDT');

  // 3. Attach chart screenshot via POST /api/trades/:id/attachments
  const attachRes = await fetch(`http://localhost:${port}/api/trades/${tradeId}/attachments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename: 'entry_breakout_m5.png',
      url: 'https://charts.internal/snapshots/123.png'
    })
  });
  assert.equal(attachRes.status, 201);
  const attached = await attachRes.json();
  assert.equal(attached.data.attachments.length, 1);
  assert.equal(attached.data.attachments[0].filename, 'entry_breakout_m5.png');

  // 4. Update trade via PUT /api/trades/:id
  const updateRes = await fetch(`http://localhost:${port}/api/trades/${tradeId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      notes: 'Clean execution after London open sweep.'
    })
  });
  assert.equal(updateRes.status, 200);
  const updated = await updateRes.json();
  assert.equal(updated.data.notes, 'Clean execution after London open sweep.');

  // 5. Fetch journal analytics via GET /api/analytics/journal
  const analyticsRes = await fetch(`http://localhost:${port}/api/analytics/journal`);
  assert.equal(analyticsRes.status, 200);
  const analyticsData = await analyticsRes.json();
  assert.ok(analyticsData.data.totalTrades >= 1);
  assert.ok(Array.isArray(analyticsData.mistakesTaxonomy));

  // 6. Export trades via GET /api/trades/export?format=csv
  const exportRes = await fetch(`http://localhost:${port}/api/trades/export?format=csv`);
  assert.equal(exportRes.status, 200);
  const csvText = await exportRes.text();
  assert.ok(csvText.includes('BTCUSDT'));

  await new Promise((resolve) => server.close(resolve));
});
