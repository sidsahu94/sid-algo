import test from 'node:test';
import assert from 'node:assert/strict';
import { EmaMarketObserverService } from '../src/services/emaObserver/EmaMarketObserverService.js';

function makeBar(symbol, timeframe, ts, o, h, l, c, state = 'CLOSED') {
  const stepMs = timeframe === '1m' ? 60000 : (timeframe === '1H' ? 3600000 : 300000);
  return { symbol, timeframe, timestamp: ts, closeTime: ts + stepMs, open: o, high: h, low: l, close: c, volume: 50, state };
}

function buildWarmSeries(symbol, timeframe, count = 210, basePrice = 3800) {
  const stepMs = timeframe === '1m' ? 60000 : (timeframe === '1H' ? 3600000 : 300000);
  const baseTs = 1700000000000;
  const out = [];
  for (let i = 0; i < count; i++) {
    out.push(makeBar(symbol, timeframe, baseTs + i * stepMs, basePrice, basePrice + 2, basePrice - 2, basePrice));
  }
  return out;
}

test('EmaMarketObserverService: lifecycle FORMING->CONFIRMED, duplicate suppression, multi-TF isolation, stale gate & zero trade calls', async () => {
  const broadcasts = [];
  const svc = new EmaMarketObserverService({
    db: null,
    providerRegistry: null,
    dataHealthTracker: null,
    broadcast: (evt) => broadcasts.push(evt)
  });

  // Configure to monitor ONLY 5m and 1H on XAUUSD (15m must NOT emit alerts!)
  svc.configService.updateConfig({
    instruments: ['XAUUSD'],
    timeframes: ['5m', '1H'],
    proximityPct: 0.25,
    touchTolerancePct: 0.03,
    rejectionWickRatio: 1.5,
    cooldownSeconds: 60,
    channels: { inApp: true, browser: false, sound: true }
  });

  const bars5m = buildWarmSeries('XAUUSD', '5m', 205, 3800);
  const lastTs = bars5m[bars5m.length - 1].timestamp + 300000;

  // 1. Forming candle bullish rejection around 10 EMA / MAGNETIC LINE (3800)
  const formingBar = makeBar('XAUUSD', '5m', lastTs, 3802, 3806, 3788, 3805, 'FORMING');
  const resForming = svc.evaluateSymbolTimeframe('XAUUSD', '5m', {
    bars: [...bars5m, formingBar],
    livePrice: 3805,
    feedStatusOverride: 'LIVE'
  });

  const formingRejection = resForming.emittedEvents.find(e => e.eventType === 'BULLISH_REJECTION_10_EMA');
  assert.ok(formingRejection, 'Should detect forming bullish rejection around 10 EMA');
  assert.equal(formingRejection.state, 'FORMING');
  assert.equal(formingRejection.candleStatus, 'FORMING');
  assert.equal(formingRejection.strategyOwner, 'SHUBHAM GADEKAR');
  assert.equal(formingRejection.strategyName, '10 EMA REJECTION + 200 EMA MAGNETIC LINE');

  // Verify notification tracked separately with DISPATCHED_WS then explicit ACK -> DELIVERED_CLIENT
  const notif = resForming.notifications.find(n => n.eventId === formingRejection.id);
  assert.ok(notif);
  assert.equal(notif.deliveryStatus, 'DISPATCHED_WS');
  svc.notifier.acknowledgeDelivery(notif.id);
  assert.equal(notif.deliveryStatus, 'DELIVERED_CLIENT');

  // 2. Duplicate suppression: re-evaluating same FORMING candle/event must NOT duplicate alert
  const resDup = svc.evaluateSymbolTimeframe('XAUUSD', '5m', {
    bars: [...bars5m, formingBar],
    livePrice: 3805.2,
    feedStatusOverride: 'LIVE'
  });
  assert.equal(resDup.emittedEvents.some(e => e.eventType === 'BULLISH_REJECTION_10_EMA'), false);

  // 3. Same candle CLOSES -> upgrades to CONFIRMED and links parentEventId
  const closedBar = makeBar('XAUUSD', '5m', lastTs, 3802, 3806, 3788, 3805.5, 'CLOSED');
  const resClosed = svc.evaluateSymbolTimeframe('XAUUSD', '5m', {
    bars: [...bars5m, closedBar],
    livePrice: 3805.5,
    feedStatusOverride: 'LIVE'
  });
  const confirmedRejection = resClosed.emittedEvents.find(e => e.eventType === 'BULLISH_REJECTION_10_EMA');
  assert.ok(confirmedRejection, 'Closing bar must promote rejection to CONFIRMED');
  assert.equal(confirmedRejection.state, 'CONFIRMED');
  assert.equal(confirmedRejection.candleStatus, 'CLOSED');
  assert.equal(confirmedRejection.parentEventId, formingRejection.id);

  // 4. Stale/disconnected feed suspension guard
  const nextTs = lastTs + 300000;
  const staleBar = makeBar('XAUUSD', '5m', nextTs, 3805, 3810, 3790, 3808, 'CLOSED');
  const resStale = svc.evaluateSymbolTimeframe('XAUUSD', '5m', {
    bars: [...bars5m, closedBar, staleBar],
    livePrice: 3808,
    feedStatusOverride: 'STALE'
  });
  assert.equal(resStale.emittedEvents.length, 0, 'Stale feed must suspend new alert emission');
  assert.equal(resStale.snapshot.feedHealth.status, 'STALE');

  // 5. Timeframe isolation: onTick must NOT trigger alerts for unselected 15m timeframe
  assert.equal(svc.configService.getConfig().timeframes.includes('15m'), false);
  const alerts15m = svc.lifecycle.queryEvents({ symbol: 'XAUUSD', timeframe: '15m' });
  assert.equal(alerts15m.length, 0);

  // 6. Strict zero BUY/SELL recommendation audit across all alerts & notifications
  for (const evt of svc.lifecycle.queryEvents({ limit: 100 })) {
    const serialized = JSON.stringify(evt);
    assert.equal(/\bBUY NOW\b|\bSELL NOW\b|\bTAKE PROFIT\b|\bSTOP LOSS\b/i.test(serialized), false);
  }
});

test('EmaObserver REST API integration endpoints: status, config, candles, alerts, detail, ack & evaluate', async () => {
  const http = await import('node:http');
  const express = (await import('express')).default;
  const { apiRouter } = await import('../src/routes/api.js');
  const { db } = await import('../src/database/db.js');

  const app = express();
  app.use(express.json());
  app.use('/api', apiRouter);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const baseUrl = `http://localhost:${server.address().port}`;
  const headers = { 'Content-Type': 'application/json' };

  try {
    // Seed 220 valid bars + LIVE tick for XAUUSD 5m in isolated test server DB
    const bars = buildWarmSeries('XAUUSD', '5m', 220, 3800);
    bars[219] = makeBar('XAUUSD', '5m', bars[219].timestamp, 3802, 3807, 3785, 3806, 'CLOSED');
    db.replaceCandles('XAUUSD', '5m', bars);
    db.saveTick({ symbol: 'XAUUSD', price: 3806, timestamp: Date.now(), feed: 'swissquote-bbo', dataMode: 'LIVE', isSynthetic: false });

    const stRes = await fetch(`${baseUrl}/api/ema-observer/status`, { headers });
    assert.equal(stRes.status, 200);
    const stJson = await stRes.json();
    assert.equal(stJson.data.strategyOwner, 'SHUBHAM GADEKAR');
    assert.equal(stJson.data.strategyName, '10 EMA REJECTION + 200 EMA MAGNETIC LINE');

    // Update configuration (protecting 10 / 200 unless unlocked)
    const cfgRes = await fetch(`${baseUrl}/api/ema-observer/config`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        instruments: ['XAUUSD', 'BTCUSDT'],
        timeframes: ['5m', '1H'],
        ema10Period: 21, // protected!
        cooldownSeconds: 30
      })
    });
    assert.equal(cfgRes.status, 200);
    const cfgJson = await cfgRes.json();
    assert.equal(cfgJson.data.ema10Period, 10);
    assert.equal(cfgJson.data.modifiedConfig, false);
    assert.deepEqual(cfgJson.data.timeframes, ['5m', '1H']);

    // Manual snapshot evaluate + chart bundle
    const evalRes = await fetch(`${baseUrl}/api/ema-observer/evaluate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ symbol: 'XAUUSD', timeframe: '5m' })
    });
    assert.equal(evalRes.status, 200);
    const evalJson = await evalRes.json();
    assert.equal(evalJson.data.snapshot.ema10.period, 10);
    assert.equal(evalJson.data.snapshot.ema200.name, 'MAGNETIC LINE');

    const chartRes = await fetch(`${baseUrl}/api/ema-observer/candles/XAUUSD?timeframe=5m&limit=220`, { headers });
    assert.equal(chartRes.status, 200);
    const chartJson = await chartRes.json();
    assert.equal(chartJson.data.candles.length, 220);
    assert.equal(chartJson.data.ema10Series.length, 220);
    assert.equal(chartJson.data.ema200Series.length, 220);

    const alertsRes = await fetch(`${baseUrl}/api/ema-observer/alerts?symbol=XAUUSD&timeframe=5m`, { headers });
    assert.equal(alertsRes.status, 200);
    const alertsJson = await alertsRes.json();
    assert.ok(Array.isArray(alertsJson.data.events));

    // Regime & Walk-Forward Validation endpoints
    const regRes = await fetch(`${baseUrl}/api/ema-observer/regime/XAUUSD?timeframe=5m`, { headers });
    assert.equal(regRes.status, 200);
    const regJson = await regRes.json();
    assert.ok(['SIDEWAYS', 'TRANSITIONING', 'DIRECTIONAL', 'INSUFFICIENT_DATA'].includes(regJson.data.marketRegime.currentRegime));

    const valRes = await fetch(`${baseUrl}/api/ema-observer/validate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ symbol: 'XAUUSD', timeframe: '5m' })
    });
    assert.equal(valRes.status, 200);
    const valJson = await valRes.json();
    assert.ok(valJson.data.filtering.alertsBeforeFiltering >= valJson.data.filtering.alertsAfterFiltering);

    const valGetRes = await fetch(`${baseUrl}/api/ema-observer/validate?symbol=XAUUSD&timeframe=5m`);
    assert.equal(valGetRes.status, 200);
    const valGetJson = await valGetRes.json();
    assert.equal(valGetJson.data.symbol, 'XAUUSD');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('SmartAlertFilter, InteractionLifecycleManager, AlertCooldownManager & Magnetic Line Independence', async () => {
  const { SmartAlertFilter } = await import('../src/services/emaObserver/SmartAlertFilter.js');
  const filter = new SmartAlertFilter();

  // 1. In SIDEWAYS: repetitive 10 EMA touch & weak rejection MUST be suppressed with explicit reason
  const supTouch = filter.evaluate({
    symbol: 'XAUUSD',
    timeframe: '5m',
    rawEvent: { category: '10EMA', eventType: 'TOUCHING_10_EMA', state: 'CONFIRMED' },
    regime: 'SIDEWAYS',
    candleBehaviour: { rejectionStrength: 20 },
    price: 3800,
    ema10: 3800,
    ema200: 3780,
    atr: 2.5,
    candleTimestamp: 1000,
    barIndex: 50,
    isClosedCandle: true,
    config: { cooldownCandlesSideways10Ema: 3, minSidewaysRejectionStrength: 55 }
  });
  assert.equal(supTouch.action, 'SUPPRESS');
  assert.equal(supTouch.deliveryState, 'SUPPRESSED');
  assert.equal(supTouch.suppressionReason, 'SIDEWAYS_REPETITIVE_TOUCH_SUPPRESSED');

  // 2. Strong rejection in SIDEWAYS MUST remain DELIVERED
  const strongRej = filter.evaluate({
    symbol: 'XAUUSD',
    timeframe: '5m',
    rawEvent: { category: '10EMA', eventType: 'BULLISH_REJECTION_10_EMA', classification: 'CONFIRMED_BULLISH_REJECTION', state: 'CONFIRMED' },
    regime: 'SIDEWAYS',
    candleBehaviour: { rejectionStrength: 82 },
    price: 3801,
    ema10: 3800,
    ema200: 3780,
    atr: 2.5,
    candleTimestamp: 2000,
    barIndex: 51,
    isClosedCandle: true,
    config: { minSidewaysRejectionStrength: 55 }
  });
  assert.equal(strongRej.action, 'DELIVER');
  assert.equal(strongRej.deliveryState, 'DELIVERED');

  // 3. MAGNETIC LINE Independence: 200 EMA rejection & touch in SIDEWAYS MUST NOT be suppressed by 10 EMA filter!
  const magRej = filter.evaluate({
    symbol: 'XAUUSD',
    timeframe: '5m',
    rawEvent: { category: 'MAGNETIC_LINE', eventType: 'MAGNETIC_LINE_BULLISH_REJECTION', classification: 'CONFIRMED_BULLISH_REJECTION', state: 'CONFIRMED' },
    regime: 'SIDEWAYS',
    candleBehaviour: { rejectionStrength: 78 },
    price: 3781,
    ema10: 3800,
    ema200: 3780,
    atr: 2.5,
    candleTimestamp: 2000,
    barIndex: 51,
    isClosedCandle: true
  });
  assert.equal(magRej.action, 'DELIVER');
  assert.equal(magRej.sidewaysFilterStatus, 'INDEPENDENT_MAGNETIC_MONITORING');

  // 4. Interaction Deduplication (ONE CONTINUOUS INTERACTION = ONE ALERT) + Fresh Retest Rearm after Zone Exit
  const firstTouch = filter.evaluate({
    symbol: 'BTCUSDT',
    timeframe: '15m',
    rawEvent: { category: '10EMA', eventType: 'TOUCHING_10_EMA', state: 'CONFIRMED' },
    regime: 'DIRECTIONAL',
    price: 50000,
    ema10: 50000,
    ema200: 49500,
    atr: 120,
    candleTimestamp: 10000,
    barIndex: 60,
    isClosedCandle: true,
    config: { cooldownCandles10Ema: 1, rearmDistancePct: 0.4, rearmMinCandles: 2 }
  });
  assert.equal(firstTouch.action, 'DELIVER');

  // Second touch while lingering near EMA -> blocked as SAME_CONTINUOUS_INTERACTION (DUPLICATE)
  const dupTouch = filter.evaluate({
    symbol: 'BTCUSDT',
    timeframe: '15m',
    rawEvent: { category: '10EMA', eventType: 'TOUCHING_10_EMA', state: 'CONFIRMED' },
    regime: 'DIRECTIONAL',
    price: 50020,
    ema10: 50000,
    ema200: 49500,
    atr: 120,
    candleTimestamp: 10900,
    barIndex: 62,
    isClosedCandle: true,
    config: { cooldownCandles10Ema: 1, rearmDistancePct: 0.4, rearmMinCandles: 2 }
  });
  assert.equal(dupTouch.action, 'DUPLICATE');
  assert.equal(dupTouch.suppressionReason, 'SAME_CONTINUOUS_INTERACTION');

  // Price exits zone (>= 0.4% and >= ATR*0.75) for 2 closed bars -> EXITED_ZONE -> REARMED & eligibleForFreshRetest!
  filter.interactionManager.updateZoneSeparation({
    symbol: 'BTCUSDT', timeframe: '15m', emaType: '10_EMA', price: 50400, emaValue: 50000, atr: 120, candleTimestamp: 11800, isClosedCandle: true,
    config: { rearmDistancePct: 0.4, rearmAtrMultiple: 0.75, rearmMinCandles: 2 }
  });
  const rearmedState = filter.interactionManager.updateZoneSeparation({
    symbol: 'BTCUSDT', timeframe: '15m', emaType: '10_EMA', price: 50450, emaValue: 50000, atr: 120, candleTimestamp: 12700, isClosedCandle: true,
    config: { rearmDistancePct: 0.4, rearmAtrMultiple: 0.75, rearmMinCandles: 2 }
  });
  assert.equal(rearmedState.lifecycleState, 'REARMED');
  assert.equal(rearmedState.eligibleForFreshRetest, true);

  // Returns for Fresh Retest -> allowed & DELIVERED!
  const freshRetest = filter.evaluate({
    symbol: 'BTCUSDT',
    timeframe: '15m',
    rawEvent: { category: '10EMA', eventType: 'FRESH_RETEST_10_EMA', state: 'CONFIRMED' },
    regime: 'DIRECTIONAL',
    price: 50005,
    ema10: 50000,
    ema200: 49500,
    atr: 120,
    candleTimestamp: 13600,
    barIndex: 66,
    isClosedCandle: true,
    config: { cooldownCandles10Ema: 1 }
  });
  assert.equal(freshRetest.action, 'DELIVER');

  // 5. MAGNETIC_LINE_MOVING_AWAY delivers once after TOUCH and suppresses duplicate consecutive MOVED_AWAY
  const magTouch = filter.evaluate({
    symbol: 'ETHUSDT',
    timeframe: '1H',
    rawEvent: { category: 'MAGNETIC_LINE', eventType: 'MAGNETIC_LINE_TOUCH', state: 'CONFIRMED' },
    regime: 'DIRECTIONAL',
    price: 3000,
    ema10: 3010,
    ema200: 3000,
    atr: 25,
    candleTimestamp: 20000,
    barIndex: 80,
    isClosedCandle: true,
    config: { cooldownCandlesMagneticLine: 1 }
  });
  assert.equal(magTouch.action, 'DELIVER');

  const magAwayFirst = filter.evaluate({
    symbol: 'ETHUSDT',
    timeframe: '1H',
    rawEvent: { category: 'MAGNETIC_LINE', eventType: 'MAGNETIC_LINE_MOVING_AWAY', state: 'CONFIRMED' },
    regime: 'DIRECTIONAL',
    price: 3045,
    ema10: 3020,
    ema200: 3000,
    atr: 25,
    candleTimestamp: 23600,
    barIndex: 82,
    isClosedCandle: true,
    config: { cooldownCandlesMagneticLine: 1 }
  });
  assert.equal(magAwayFirst.action, 'DELIVER');

  const magAwayDup = filter.evaluate({
    symbol: 'ETHUSDT',
    timeframe: '1H',
    rawEvent: { category: 'MAGNETIC_LINE', eventType: 'MAGNETIC_LINE_MOVING_AWAY', state: 'CONFIRMED' },
    regime: 'DIRECTIONAL',
    price: 3060,
    ema10: 3030,
    ema200: 3000,
    atr: 25,
    candleTimestamp: 27200,
    barIndex: 84,
    isClosedCandle: true,
    config: { cooldownCandlesMagneticLine: 1 }
  });
  assert.notEqual(magAwayDup.action, 'DELIVER');

  // 6. _isEventTypeEnabled honors enableMagneticCrossover and enableRegimeChangeAlerts
  const { EmaMarketObserverService: Svc } = await import('../src/services/emaObserver/EmaMarketObserverService.js');
  const toggleSvc = new Svc({ db: null, providerRegistry: null, dataHealthTracker: null });
  toggleSvc.configService.updateConfig({ enableMagneticCrossover: false, enableRegimeChangeAlerts: false });
  let cfgOff = toggleSvc.configService.getConfig();
  assert.equal(toggleSvc._isEventTypeEnabled('EMA10_CROSSED_ABOVE_MAGNETIC_LINE', cfgOff), false);
  assert.equal(toggleSvc._isEventTypeEnabled('EMA10_CROSSED_BELOW_MAGNETIC_LINE', cfgOff), false);
  assert.equal(toggleSvc._isEventTypeEnabled('REGIME_CHANGED', cfgOff), false);
  toggleSvc.configService.updateConfig({ enableMagneticCrossover: true, enableRegimeChangeAlerts: true });
  let cfgOn = toggleSvc.configService.getConfig();
  assert.equal(toggleSvc._isEventTypeEnabled('EMA10_CROSSED_ABOVE_MAGNETIC_LINE', cfgOn), true);
  assert.equal(toggleSvc._isEventTypeEnabled('REGIME_CHANGED', cfgOn), true);
});
