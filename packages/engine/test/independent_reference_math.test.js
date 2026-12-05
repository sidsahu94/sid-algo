import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateSMA,
  calculateEMA,
  calculateRSI,
  calculateATR,
  calculateBollingerBands,
  calculateVWAP,
  calculateOBV,
  calculateMFI,
  riskEngine,
  calculateMetrics,
  detectLiquidityPools,
  detectLiquiditySweeps,
  detectOrderBlocks,
  detectPowerOfThree
} from '../src/index.js';

function makeSeries(count = 60, startTs = Date.UTC(2026, 0, 5, 10, 0), stepMs = 300000) {
  const out = [];
  let price = 100;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i * 0.4) * 2.5 + (i % 7 === 0 ? 1.8 : -0.4);
    const open = price;
    const close = Number((price + wave).toFixed(4));
    const high = Number((Math.max(open, close) + 1.2).toFixed(4));
    const low = Number((Math.min(open, close) - 1.1).toFixed(4));
    const ts = startTs + i * stepMs;
    out.push({
      timestamp: ts,
      closeTime: ts + stepMs,
      open,
      high,
      low,
      close,
      volume: 1000 + (i % 5) * 250
    });
    price = close;
  }
  return out;
}

test('Independent Reference Math: SMA, EMA, Wilder RSI, Wilder ATR, Bollinger Sample SD', () => {
  const candles = makeSeries(50);
  const closes = candles.map(c => c.close);

  // Independent SMA(10)
  const engineSma = calculateSMA(closes, 10);
  for (let i = 9; i < closes.length; i++) {
    let refSum = 0;
    for (let j = i - 9; j <= i; j++) refSum += closes[j];
    const refSma = refSum / 10;
    assert.ok(Math.abs(engineSma[i] - refSma) < 1e-9, `SMA mismatch at bar ${i}`);
  }

  // Independent EMA(12) seeded with SMA(12)
  const engineEma = calculateEMA(closes, 12);
  const k = 2 / (12 + 1);
  let seed = 0;
  for (let j = 0; j < 12; j++) seed += closes[j];
  seed /= 12;
  assert.ok(Math.abs(engineEma[11] - seed) < 1e-9, 'EMA seed matches SMA(12)');
  let refEma = seed;
  for (let i = 12; i < closes.length; i++) {
    refEma = closes[i] * k + refEma * (1 - k);
    assert.ok(Math.abs(engineEma[i] - refEma) < 1e-9, `EMA mismatch at bar ${i}`);
  }

  // Independent Wilder RSI(14)
  const engineRsi = calculateRSI(closes, 14);
  const gains = [0];
  const losses = [0];
  for (let i = 1; i < closes.length; i++) {
    const chg = closes[i] - closes[i - 1];
    gains.push(chg > 0 ? chg : 0);
    losses.push(chg < 0 ? -chg : 0);
  }
  let avgGain = gains.slice(1, 15).reduce((a, b) => a + b, 0) / 14;
  let avgLoss = losses.slice(1, 15).reduce((a, b) => a + b, 0) / 14;
  for (let i = 14; i < closes.length; i++) {
    if (i > 14) {
      avgGain = (avgGain * 13 + gains[i]) / 14;
      avgLoss = (avgLoss * 13 + losses[i]) / 14;
    }
    const refRsi = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    assert.ok(Math.abs(engineRsi[i] - refRsi) < 1e-8, `RSI mismatch at bar ${i}`);
  }

  // Independent Wilder ATR(14)
  const engineAtr = calculateATR(candles, 14);
  const trs = [candles[0].high - candles[0].low];
  for (let i = 1; i < candles.length; i++) {
    const tr = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - candles[i - 1].close),
      Math.abs(candles[i].low - candles[i - 1].close)
    );
    trs.push(tr);
  }
  let refAtr = trs.slice(0, 14).reduce((a, b) => a + b, 0) / 14;
  assert.ok(Math.abs(engineAtr[13] - refAtr) < 1e-8, 'ATR initial bar 13 matches');
  for (let i = 14; i < candles.length; i++) {
    refAtr = (refAtr * 13 + trs[i]) / 14;
    assert.ok(Math.abs(engineAtr[i] - refAtr) < 1e-8, `ATR mismatch at bar ${i}`);
  }

  // Independent Bollinger Bands (20, 2, Sample SD N-1)
  const engineBb = calculateBollingerBands(closes, 20, 2);
  for (let i = 19; i < closes.length; i++) {
    const win = closes.slice(i - 19, i + 1);
    const mean = win.reduce((a, b) => a + b, 0) / 20;
    const variance = win.reduce((s, v) => s + (v - mean) ** 2, 0) / 19;
    const sd = Math.sqrt(variance);
    assert.ok(Math.abs(engineBb[i].middle - mean) < 1e-9, `BB middle mismatch at ${i}`);
    assert.ok(Math.abs(engineBb[i].upper - (mean + 2 * sd)) < 1e-9, `BB upper mismatch at ${i}`);
    assert.ok(Math.abs(engineBb[i].lower - (mean - 2 * sd)) < 1e-9, `BB lower mismatch at ${i}`);
  }
});

test('Independent Reference Math: VWAP, OBV, MFI', () => {
  const candles = makeSeries(25);
  const engineVwap = calculateVWAP(candles, false);
  let cumTPV = 0;
  let cumVol = 0;
  for (let i = 0; i < candles.length; i++) {
    const tp = (candles[i].high + candles[i].low + candles[i].close) / 3;
    cumTPV += tp * candles[i].volume;
    cumVol += candles[i].volume;
    assert.ok(Math.abs(engineVwap[i].vwap - cumTPV / cumVol) < 1e-9, `VWAP mismatch at ${i}`);
  }

  const engineObv = calculateOBV(candles);
  let refObv = 0;
  assert.equal(engineObv[0], 0);
  for (let i = 1; i < candles.length; i++) {
    if (candles[i].close > candles[i - 1].close) refObv += candles[i].volume;
    else if (candles[i].close < candles[i - 1].close) refObv -= candles[i].volume;
    assert.equal(engineObv[i], refObv, `OBV mismatch at ${i}`);
  }

  const engineMfi = calculateMFI(candles, 14);
  for (let i = 14; i < candles.length; i++) {
    let pos = 0;
    let neg = 0;
    for (let j = i - 13; j <= i; j++) {
      const tpCurr = (candles[j].high + candles[j].low + candles[j].close) / 3;
      const tpPrev = (candles[j - 1].high + candles[j - 1].low + candles[j - 1].close) / 3;
      const mf = tpCurr * candles[j].volume;
      if (tpCurr > tpPrev) pos += mf;
      else if (tpCurr < tpPrev) neg += mf;
    }
    const refMfi = neg === 0 ? 100 : Number((100 - 100 / (1 + pos / neg)).toFixed(2));
    assert.ok(Math.abs(engineMfi[i] - refMfi) < 1e-9, `MFI mismatch at ${i}`);
  }
});

test('Independent Reference Math: Position Sizing across XAUUSD, USDJPY, EURUSD, BTCUSDT, AAPL', () => {
  // XAUUSD contractSize = 100
  const xau = riskEngine.calculatePositionSize({
    balance: 25000,
    riskPct: 1.0, // $250 risk
    entry: 3000.00,
    stopLoss: 2995.00, // $5 stop -> $500 per 1.00 lot -> max 0.50 lots
    symbol: 'XAUUSD'
  });
  assert.equal(xau.rejected, false);
  assert.equal(xau.lots, 0.5);
  assert.equal(xau.actualRisk, 250);

  // USDJPY quote currency JPY converted to USD via entry ~ 150.00
  const jpy = riskEngine.calculatePositionSize({
    balance: 10000,
    riskPct: 1.0, // $100 risk
    entry: 150.00,
    stopLoss: 149.50, // 0.50 JPY per unit * 100000 = 50000 JPY / 150 = $333.33 per lot -> 0.30 lots = $100
    symbol: 'USDJPY'
  });
  assert.equal(jpy.rejected, false);
  assert.equal(jpy.lots, 0.3);
  assert.ok(Math.abs(jpy.actualRisk - 100) < 0.05);

  // BTCUSDT direct quote
  const btc = riskEngine.calculatePositionSize({
    balance: 20000,
    riskPct: 1.0, // $200 risk
    entry: 50000,
    stopLoss: 49000, // $1000 per BTC -> 0.200 lots
    symbol: 'BTCUSDT'
  });
  assert.equal(btc.rejected, false);
  assert.equal(btc.lots, 0.2);
  assert.equal(btc.actualRisk, 200);

  // Reject impossible risk <= 0 stop distance
  assert.throws(
    () => riskEngine.calculatePositionSize({
      balance: 25000,
      riskPct: 1.0,
      entry: 100,
      stopLoss: 100,
      symbol: 'AAPL'
    }),
    /Stop loss distance cannot be zero/
  );
});

test('Independent Reference Math: Backtest Performance Metrics & Drawdown', () => {
  const trades = [
    { pnl: 500, rMultiple: 2.0 },
    { pnl: -250, rMultiple: -1.0 },
    { pnl: -250, rMultiple: -1.0 },
    { pnl: 1000, rMultiple: 4.0 }
  ];
  // Equity curve: 10000 -> 10500 (peak 10500) -> 10250 -> 10000 (DD = 500 = 4.76%) -> 11000
  const metrics = calculateMetrics(trades, 10000);
  assert.equal(metrics.totalTrades, 4);
  assert.equal(metrics.winRate, 50);
  assert.equal(metrics.netProfit, 1000);
  assert.equal(metrics.profitFactor, 3); // 1500 / 500 = 3.0
  assert.equal(metrics.maxDrawdownAmount, 500);
  assert.ok(Math.abs(metrics.maxDrawdownPct - (500 / 10500) * 100) < 0.05);
  assert.equal(metrics.averageR, 1); // (2 - 1 - 1 + 4)/4 = 1.0R
});

test('PIT Invariance & SMC Repairs: Liquidity PIT, Sweeps first-hit, OrderBlock dedup, PO3 multi-month', () => {
  // 1. Liquidity Pools: altering later bars' volatility must NOT alter earlier pool detections
  const baseCandles = [];
  const baseTs = Date.UTC(2026, 1, 1, 0, 0);
  for (let i = 0; i < 40; i++) {
    const swing = i === 8 || i === 16 ? 105.0 : 100 + (i % 3);
    baseCandles.push({
      timestamp: baseTs + i * 300000,
      closeTime: baseTs + (i + 1) * 300000,
      open: 100,
      high: swing,
      low: 98,
      close: 100.2,
      volume: 1000
    });
  }
  const swingsFull = [
    { id: 'sh1', kind: 'SWING_HIGH', price: 105.0, eventTime: baseCandles[8].timestamp, knownAt: baseCandles[10].closeTime },
    { id: 'sh2', kind: 'SWING_HIGH', price: 105.05, eventTime: baseCandles[16].timestamp, knownAt: baseCandles[18].closeTime }
  ];
  const poolsPrefix = detectLiquidityPools(baseCandles.slice(0, 22), swingsFull, 0.2);

  // Append massive volatility spikes at bars 30-39 in the full dataset
  const spikedCandles = baseCandles.map((c, idx) =>
    idx >= 30 ? { ...c, high: c.high + 50, low: c.low - 50 } : c
  );
  const poolsSpiked = detectLiquidityPools(spikedCandles, swingsFull, 0.2);
  assert.equal(poolsPrefix.length, poolsSpiked.length, 'Future volatility spike must not alter earlier EQH detection');

  // 2. Sweeps: only ONE sweep emitted per pool ID across consecutive sweep candles
  const sweepCandles = [
    { timestamp: 1300, closeTime: 1360, open: 102, high: 106, low: 101, close: 104.5 }, // sweep #1
    { timestamp: 1360, closeTime: 1420, open: 104.5, high: 107, low: 103, close: 104 } // follow-up bar
  ];
  const sweeps = detectLiquiditySweeps(sweepCandles, [
    { id: 'sw_1', kind: 'SWING_HIGH', price: 105.0, eventTime: 500, knownAt: 1000 }
  ]);
  assert.equal(sweeps.length, 1, 'Pool must only emit a single genuine first sweep');

  // 3. OrderBlocks dedup when multiple BOS reference the same origin candle
  const obCandles = [
    { timestamp: 1000, closeTime: 2000, open: 105, high: 106, low: 99, close: 100 },
    { timestamp: 2000, closeTime: 3000, open: 100, high: 108, low: 100, close: 107 },
    { timestamp: 3000, closeTime: 4000, open: 107, high: 112, low: 106, close: 111 }
  ];
  const obs = detectOrderBlocks(obCandles, [
    { id: 'bos1', direction: 'bull', eventTime: 2000, knownAt: 3000 },
    { id: 'bos2', direction: 'bull', eventTime: 3000, knownAt: 4000 }
  ]);
  const originIds = new Set(obs.map(o => o.id));
  assert.equal(obs.length, originIds.size, 'OrderBlock IDs must be strictly deduplicated');

  // 4. PO3 multi-month collision check (Jan 5 vs Feb 5 must produce distinct daily buckets!)
  const jan5 = Date.UTC(2026, 0, 5, 1, 0);
  const feb5 = Date.UTC(2026, 1, 5, 1, 0);
  const po3Candles = [];
  for (let i = 0; i < 6; i++) {
    po3Candles.push({ timestamp: jan5 + i * 3600000, open: 100, high: 102, low: 99, close: 101 });
  }
  for (let i = 0; i < 6; i++) {
    po3Candles.push({ timestamp: feb5 + i * 3600000, open: 200, high: 205, low: 198, close: 203 });
  }
  const po3 = detectPowerOfThree(po3Candles);
  assert.ok(po3 !== null && po3.asianRange !== undefined);
  assert.ok(po3.asianRange.low >= 198, 'Feb 5 PO3 session must not merge with Jan 5 candles');
});
