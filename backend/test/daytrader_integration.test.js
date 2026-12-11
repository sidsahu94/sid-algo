import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { apiRouter } from '../src/routes/api.js';
import { db } from '../src/database/db.js';
import { riskFirewall, paperBroker, executionController, journalService } from '../src/services/platformContainer.js';

test('RiskFirewall and PaperBroker enforce 11-gate rules, confirmation, and auto SL/TP logging', () => {
  const prevMode = executionController.getState().operatingMode;
  executionController.setOperatingMode('MANUAL', { actor: 'test' });
  try {
    // 1. Seed a live tick so mark pricing is realistic
    db.saveTick({ symbol: 'AAPL', price: 200, bid: 199.95, ask: 200.05, timestamp: Date.now(), feed: 'yahoo-finance', isSynthetic: false });

    // 2. Compute position size
    const sized = riskFirewall.sizeOrder({
      symbol: 'AAPL',
      side: 'BUY',
      entry: 200,
      stopLoss: 195,
      takeProfit: 210
    });
    assert.equal(sized.valid, true);
    assert.ok(sized.qty > 0);
    assert.ok(sized.maxLossUsd <= riskFirewall.getConfig().max_loss_per_trade_usd);

    // 3. Risk check should BLOCK an order with missing stop loss
    const blockedCheck = riskFirewall.checkOrder({
      symbol: 'AAPL',
      side: 'BUY',
      qty: 10,
      entryPrice: 200,
      stopLoss: null
    });
    assert.equal(blockedCheck.passed, false);
    assert.equal(blockedCheck.verdict, 'BLOCK');

    // 4. Risk check PASS on valid sized order
    const passCheck = riskFirewall.checkOrder({
      symbol: 'AAPL',
      side: 'BUY',
      qty: sized.qty,
      entryPrice: 200,
      stopLoss: 195,
      takeProfit: 210
    });
    assert.equal(passCheck.passed, true);
    assert.equal(passCheck.fingerprint.length, 16);

    // 5. PaperBroker refuses without confirmed: true
    assert.throws(() => {
      paperBroker.submitOrder({
        symbol: 'AAPL',
        side: 'BUY',
        qty: sized.qty,
        entryPrice: 200,
        stopLoss: 195,
        takeProfit: 210,
        confirmed: false
      });
    }, /confirmation/);

    // 6. PaperBroker fills with confirmed: true and triggers TP on live tick
    const beforeTradesCount = db.getTrades().length;
    const submitted = paperBroker.submitOrder({
      symbol: 'AAPL',
      side: 'BUY',
      qty: sized.qty,
      entryPrice: 200,
      stopLoss: 195,
      takeProfit: 210,
      confirmed: true
    });
    assert.equal(submitted.position.symbol, 'AAPL');
    assert.equal(paperBroker.getPortfolio().positions.length, 1);

    // Simulate price hitting Take Profit at 210.50
    paperBroker.onTick({ symbol: 'AAPL', price: 210.50, timestamp: Date.now() });
    assert.equal(paperBroker.getPortfolio().positions.length, 0);

    // Trade should be auto-logged into Journal with positive profit
    const afterTrades = db.getTrades();
    assert.equal(afterTrades.length, beforeTradesCount + 1);
    const closedTrade = afterTrades[afterTrades.length - 1];
    assert.equal(closedTrade.symbol, 'AAPL');
    assert.ok(closedTrade.pnl > 0);
    assert.ok(closedTrade.quality);
  } finally {
    executionController.setOperatingMode(prevMode, { actor: 'test_restore' });
  }
});

test('Scanner, TimeMachine, Analysis, Signals, and Risk API endpoints respond accurately', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', apiRouter);

  // Seed deterministic synthetic candles directly into db so API test needs zero internet
  const start = Date.now() - 80 * 300000;
  let price = 150;
  for (let i = 0; i < 80; i++) {
    price += Math.sin(i * 0.3) * 1.2 + 0.1;
    db.saveCandle({
      symbol: 'TESTSYM',
      timeframe: '5m',
      timestamp: start + i * 300000,
      closeTime: start + (i + 1) * 300000,
      open: Number((price - 0.3).toFixed(2)),
      high: Number((price + 0.8).toFixed(2)),
      low: Number((price - 0.8).toFixed(2)),
      close: Number(price.toFixed(2)),
      volume: 1200 + i * 15,
      state: 'CLOSED',
      isSynthetic: true
    });
  }

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  try {
    // 1. Live analysis endpoint
    const analysisRes = await fetch(`http://localhost:${port}/api/analysis/TESTSYM?timeframe=5m`);
    assert.equal(analysisRes.status, 200);
    const analysisData = await analysisRes.json();
    assert.equal(analysisData.data.symbol, 'TESTSYM');
    assert.ok(analysisData.data.signal);

    // 2. Signals ledger endpoint returns non-empty array after analysis
    const sigRes = await fetch(`http://localhost:${port}/api/signals`);
    assert.equal(sigRes.status, 200);
    const sigData = await sigRes.json();
    assert.ok(Array.isArray(sigData.data));
    assert.ok(sigData.data.some(s => s.symbol === 'TESTSYM'));

    // 3. Time Machine endpoint
    const lastPrice = analysisData.data.currentPrice;
    const tmRes = await fetch(`http://localhost:${port}/api/timemachine/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol: 'TESTSYM',
        side: 'buy',
        entry: lastPrice,
        stop: Number((lastPrice - 2).toFixed(2)),
        target: Number((lastPrice + 4).toFixed(2)),
        replays: 500
      })
    });
    assert.equal(tmRes.status, 200);
    const tmJson = await tmRes.json();
    assert.equal(tmJson.data.meta.replays, 500);
    assert.ok(tmJson.data.verdict.headline);

    // 4. Risk Size & Portfolio endpoint
    const portRes = await fetch(`http://localhost:${port}/api/paper/portfolio`);
    assert.equal(portRes.status, 200);

    // 5. Execution Rules NYSE session-state endpoint
    const ssRes = await fetch(`http://localhost:${port}/api/risk/session-state`);
    assert.equal(ssRes.status, 200);
    const ssJson = await ssRes.json();
    assert.ok(ssJson.data);
    assert.equal(typeof ssJson.data.isOpen, 'boolean');
    assert.equal(typeof ssJson.data.inEntryWindow, 'boolean');
    assert.equal(typeof ssJson.data.nyDate, 'string');
    assert.ok(ssJson.data.nyTimeHHMM >= 0);

    // 6. Batch execution rule evaluation endpoint (intra-batch duplicate detection)
    const batchRes = await fetch(`http://localhost:${port}/api/risk/check-batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orders: [
          { symbol: 'BTCUSDT', side: 'BUY', qty: 0.05, entryPrice: 50000, stopLoss: 49000, takeProfit: 52500 },
          { symbol: 'BTCUSDT', side: 'BUY', qty: 0.05, entryPrice: 50000, stopLoss: 49000, takeProfit: 52500 }
        ]
      })
    });
    assert.equal(batchRes.status, 200);
    const batchJson = await batchRes.json();
    assert.equal(batchJson.data.results.length, 2);
    assert.equal(batchJson.data.results[0].allowed, true);
    assert.equal(batchJson.data.results[1].allowed, false);
    assert.equal(batchJson.data.results[1].reasonCode, 'BATCH_DUPLICATE_SYMBOL');
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});
