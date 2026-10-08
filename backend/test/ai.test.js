import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { apiRouter } from '../src/routes/api.js';
import { AiService } from '../src/services/AiService.js';
import { CalendarService } from '../src/services/CalendarService.js';
import { MacroService } from '../src/services/MacroService.js';

test('AiService enforces numeric verification and adversarial setup challenges', () => {
  const calendar = new CalendarService([
    {
      id: 'nfp-evt',
      event: 'Non-Farm Payrolls',
      currency: 'USD',
      impact: 'RED',
      scheduledTime: Date.now() + (5 * 60000) // 5m away -> active embargo
    }
  ]);
  const macro = new MacroService();
  const ai = new AiService({ calendarService: calendar, macroService: macro });

  // 1. Numeric verification pass
  const groundedPass = ai.verifyNumericGrounding('Current price is 65000 and win rate is 55.5%', [65000, 55.5]);
  assert.equal(groundedPass.passed, true);

  const hallucinatedFail = ai.verifyNumericGrounding('Current price is 99999 and win rate is 98.4%', [65000, 55.5]);
  assert.equal(hallucinatedFail.passed, false);
  assert.ok(hallucinatedFail.ungroundedNumbers.includes(99999));

  // 2. Pre-trade challenger against poor RRR and active news embargo
  const challenged = ai.challengeSetup({
    symbol: 'XAUUSD',
    side: 'BUY',
    entryPrice: 2350,
    stopLoss: 2345,
    takeProfit: 2352, // RRR = 2/5 = 0.4 (< 1.5)
    confluenceScore: 65
  });

  assert.equal(challenged.verdict, 'REJECT_SETUP');
  assert.ok(challenged.objections.some(o => o.category === 'POOR_RRR'));
  assert.ok(challenged.objections.some(o => o.category === 'NEWS_BLACKOUT'));

  // 3. Signal Explainer
  const explanation = ai.explainSignal({
    id: 'SIG-101',
    symbol: 'BTCUSDT',
    direction: 'BULLISH',
    score: 82,
    hash: 'abc123hash',
    previousHash: 'prev456hash',
    evidence: [{ group: 'STRUCTURE', score: 85 }, { group: 'LIQUIDITY', score: 90 }]
  });
  assert.ok(explanation.breakdown || explanation.explanation);
  assert.ok(explanation.vetoesVerified.length > 0);

  // 4. Post-Mortem Interviewer
  const postMortem = ai.conductPostMortem({
    id: 12,
    symbol: 'EURUSD',
    pnl: -150,
    rMultiple: -1.0,
    slMoved: true,
    mistakes: ['MOVED_SL']
  });
  assert.equal(postMortem.result, 'LOSS');
  assert.ok(postMortem.reflectionQuestions.length >= 3);
});

test('AI Layer REST API endpoints respond correctly', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', apiRouter);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  // 1. POST /api/ai/challenge-setup
  const chalRes = await fetch(`http://localhost:${port}/api/ai/challenge-setup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      symbol: 'BTCUSDT',
      side: 'BUY',
      entryPrice: 65000,
      stopLoss: 64000,
      takeProfit: 67500, // RRR = 2.5
      confluenceScore: 80
    })
  });
  assert.equal(chalRes.status, 200);
  const chalData = await chalRes.json();
  assert.equal(chalData.data.symbol, 'BTCUSDT');
  assert.equal(chalData.data.rrr, 2.5);

  // 2. POST /api/ai/explain-signal
  const expRes = await fetch(`http://localhost:${port}/api/ai/explain-signal`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: 'SIG-200',
      symbol: 'ETHUSDT',
      direction: 'BULLISH',
      score: 85,
      hash: 'sha256hash'
    })
  });
  assert.equal(expRes.status, 200);
  const expData = await expRes.json();
  assert.equal(expData.data.signalId, 'SIG-200');

  // 3. POST /api/ai/post-mortem
  const pmRes = await fetch(`http://localhost:${port}/api/ai/post-mortem`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: 5,
      symbol: 'GBPUSD',
      pnl: 300,
      rMultiple: 2.0
    })
  });
  assert.equal(pmRes.status, 200);
  const pmData = await pmRes.json();
  assert.equal(pmData.data.result, 'PROFIT');

  // 4. POST /api/ai/chat
  const chatRes = await fetch(`http://localhost:${port}/api/ai/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: 'What is the current market state and posture?',
      symbol: 'BTCUSDT'
    })
  });
  assert.equal(chatRes.status, 200);
  const chatData = await chatRes.json();
  assert.equal(chatData.data.verified, true);

  await new Promise((resolve) => server.close(resolve));
});
