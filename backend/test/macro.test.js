import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { apiRouter } from '../src/routes/api.js';
import { MacroService } from '../src/services/MacroService.js';
import { CalendarService } from '../src/services/CalendarService.js';

test('MacroService computes rolling correlations, regimes, and ratios accurately', () => {
  const service = new MacroService();

  // 1. Check FRED series retrieval
  const realYields = service.getSeries('DFII10');
  assert.ok(realYields);
  assert.equal(realYields.seriesId, 'DFII10');
  assert.ok(realYields.data.length > 100);

  // 2. Rolling correlation with p-value and stability
  const seriesA = [100, 102, 101, 103, 105, 107, 106, 108, 110, 112, 115, 114, 116, 118, 120, 122, 125, 124, 127, 130];
  const seriesB = [50, 51, 50.5, 51.5, 52.5, 53.5, 53, 54, 55, 56, 57.5, 57, 58, 59, 60, 61, 62.5, 62, 63.5, 65];

  const corr = service.calculateRollingCorrelation(seriesA, seriesB, 10);
  assert.ok(corr.correlation > 0.8, 'Expected strong positive correlation');
  assert.ok(corr.pValue <= 0.05, 'Correlation should be statistically significant');
  assert.ok(corr.stabilityStdDev >= 0, 'Stability metric should be non-negative');

  // 3. Macro regime classification
  const tailwind = service.classifyGoldRegime(-0.15, -1.2, 0.03);
  assert.equal(tailwind.regime, 'REAL_YIELDS_FALLING_DOLLAR_FALLING');
  assert.equal(tailwind.bias, 'BULLISH');

  const headwind = service.classifyGoldRegime(0.20, 1.5, -0.04);
  assert.equal(headwind.regime, 'REAL_YIELDS_RISING_DOLLAR_RISING');
  assert.equal(headwind.bias, 'BEARISH');

  const decoupling = service.classifyGoldRegime(0.10, 0.8, 0.08);
  assert.equal(decoupling.regime, 'RISK_OFF_FLIGHT_TO_SAFETY');
  assert.equal(decoupling.bias, 'BULLISH');

  // 4. Gold/Silver ratio
  const ratioResult = service.calculateGoldSilverRatio(2400, 30, [75, 78, 80, 82, 85, 80, 79]);
  assert.equal(ratioResult.ratio, 80);
  assert.ok(ratioResult.zScore !== undefined);

  // 5. COT report
  const cot = service.getCot('088691');
  assert.ok(cot);
  assert.equal(cot.market, 'Gold COMEX');
  assert.ok(cot.managedMoney.net > 0);
});

test('CalendarService triggers pre-event embargo blackouts and warning banners', () => {
  const now = Date.now();
  const calendar = new CalendarService([
    {
      id: 'test-nfp',
      event: 'Non-Farm Payrolls',
      currency: 'USD',
      impact: 'RED',
      scheduledTime: now + (10 * 60000) // 10 minutes away
    },
    {
      id: 'test-cpi',
      event: 'CPI',
      currency: 'EUR',
      impact: 'YELLOW',
      scheduledTime: now + (5 * 60000)
    }
  ]);

  // USD should be under active embargo (10m < 15m blackout)
  const usdEmbargo = calendar.checkEmbargo(now, 'USD');
  assert.equal(usdEmbargo.active, true);
  assert.equal(usdEmbargo.restriction, 'NO_NEW_SIGNALS');
  assert.ok(usdEmbargo.banner.includes('Non-Farm Payrolls'));
  assert.ok(usdEmbargo.banner.includes('in 10 minutes'));

  // EUR is YELLOW so no blackout embargo
  const eurEmbargo = calendar.checkEmbargo(now, 'EUR');
  assert.equal(eurEmbargo.active, false);

  // Beyond blackout window (e.g. 30 mins before)
  const pastEmbargo = calendar.checkEmbargo(now - (30 * 60000), 'USD');
  assert.equal(pastEmbargo.active, false);
});

test('Macro and Calendar REST API endpoints respond correctly', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', apiRouter);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  // 1. GET /api/macro/xauusd-dashboard
  const dashRes = await fetch(`http://localhost:${port}/api/macro/xauusd-dashboard?goldPrice=2380&silverPrice=29.2`);
  assert.equal(dashRes.status, 200);
  const dashData = await dashRes.json();
  assert.equal(dashData.data.symbol, 'XAUUSD');
  assert.ok(dashData.data.macroRegime);
  assert.ok(dashData.data.keyDrivers.realYield10Y);

  // 2. GET /api/macro/correlations
  const corrRes = await fetch(`http://localhost:${port}/api/macro/correlations`);
  assert.equal(corrRes.status, 200);
  const corrData = await corrRes.json();
  assert.ok(corrData.data.xauusd_vs_real_yields);

  // 3. GET /api/macro/DFII10
  const seriesRes = await fetch(`http://localhost:${port}/api/macro/DFII10`);
  assert.equal(seriesRes.status, 200);
  const seriesData = await seriesRes.json();
  assert.equal(seriesData.data.seriesId, 'DFII10');

  // 4. GET /api/cot/088691
  const cotRes = await fetch(`http://localhost:${port}/api/cot/088691`);
  assert.equal(cotRes.status, 200);
  const cotData = await cotRes.json();
  assert.equal(cotData.data.market, 'Gold COMEX');

  // 5. GET /api/economic-calendar
  const calRes = await fetch(`http://localhost:${port}/api/economic-calendar?currency=USD`);
  assert.equal(calRes.status, 200);
  const calData = await calRes.json();
  assert.ok(Array.isArray(calData.data));

  // 6. GET /api/economic-calendar/embargo
  const embRes = await fetch(`http://localhost:${port}/api/economic-calendar/embargo?currency=USD`);
  assert.equal(embRes.status, 200);
  const embData = await embRes.json();
  assert.ok(embData.data);

  await new Promise((resolve) => server.close(resolve));
});
