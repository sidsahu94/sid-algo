import test from 'node:test';
import assert from 'node:assert/strict';
import { getSymbolSpec } from '@trading-platform/shared';
import { BacktestEngine, calculateMetrics } from '@trading-platform/engine';
import { getQuoteToUsdRate } from '../../../backend/src/services/RiskFirewallService.js';

test('Financial Calc: Long and short PnL with contractSize & JPY quote-to-USD conversion', () => {
  const xau = getSymbolSpec('XAUUSD');
  assert.equal(xau.contractSize, 100);
  // BUY 0.25 XAUUSD from 2740.00 -> 2760.00 = +$20 * 0.25 * 100 = +$500.00
  const xauPnl = (2760.0 - 2740.0) * 0.25 * xau.contractSize * getQuoteToUsdRate(xau, 2760.0);
  assert.equal(Number(xauPnl.toFixed(2)), 500.0);

  const usdjpy = getSymbolSpec('USDJPY');
  assert.equal(usdjpy.contractSize, 100000);
  assert.equal(usdjpy.quoteCurrency, 'JPY');
  // SELL 0.10 USDJPY from 150.00 -> 149.00 = +1.00 JPY * 0.10 * 100,000 / 149.00 = $67.11
  const jpyRate = getQuoteToUsdRate(usdjpy, 149.0);
  assert.ok(Math.abs(jpyRate - 1 / 149.0) < 1e-9);
  const jpyPnl = (150.0 - 149.0) * 0.1 * usdjpy.contractSize * jpyRate;
  assert.equal(Number(jpyPnl.toFixed(2)), 67.11);
});

test('Financial Calc: BacktestEngine spread, slippage, and asset-class commissions', () => {
  const bars = [];
  const start = Date.UTC(2026, 0, 14, 9, 0);
  for (let i = 0; i < 45; i++) {
    bars.push({
      timestamp: start + i * 300000,
      closeTime: start + (i + 1) * 300000,
      open: 100 + i * 0.2,
      high: 102 + i * 0.2,
      low: 99 + i * 0.2,
      close: 101 + i * 0.2,
      volume: 1000
    });
  }

  // 1) FX / CFD commission model ($5 per lot)
  const btCrypto = new BacktestEngine({
    symbol: 'BTCUSDT',
    timeframe: '5m',
    candles: bars,
    initialCapital: 25000,
    spreadPips: 1.0,
    commissionPerLot: 5.0,
    slippagePips: 0.5
  });
  const resCrypto = btCrypto.run((view) => {
    if (view.length === 22) {
      const c = view.last();
      return { signal: 'BUY', stopLoss: c.close - 3, takeProfit: c.close + 4, lots: 2.0 };
    }
    return null;
  });
  assert.ok(resCrypto.trades.length >= 1);
  assert.equal(resCrypto.trades[0].commission, 10.0); // 2.0 * $5.00

  // 2) Equity commission model ($0.005/share min $0.50)
  const btEq = new BacktestEngine({
    symbol: 'AAPL',
    timeframe: '5m',
    candles: bars,
    initialCapital: 25000,
    spreadPips: 0,
    commissionPerLot: 5.0,
    slippagePips: 0
  });
  const resEq = btEq.run((view) => {
    if (view.length === 22) {
      const c = view.last();
      return { signal: 'BUY', stopLoss: c.close - 3, takeProfit: c.close + 4, lots: 200 };
    }
    return null;
  });
  assert.ok(resEq.trades.length >= 1);
  assert.equal(resEq.trades[0].commission, 1.0); // 200 shares * $0.005 = $1.00
});

test('Financial Calc: calculateMetrics handles empty, winning, losing, and drawdown sequences', () => {
  const empty = calculateMetrics([], 25000);
  assert.equal(empty.totalTrades, 0);
  assert.equal(empty.status, 'NO_TRADES');

  const mixed = calculateMetrics([
    { pnl: 400, rMultiple: 2.0 },
    { pnl: -200, rMultiple: -1.0 },
    { pnl: -100, rMultiple: -0.5 },
    { pnl: 900, rMultiple: 4.5 }
  ], 10000);
  assert.equal(mixed.totalTrades, 4);
  assert.equal(mixed.wins, 2);
  assert.equal(mixed.losses, 2);
  assert.equal(mixed.winRate, 50);
  assert.equal(mixed.netProfit, 1000);
  assert.equal(mixed.profitFactor, Number((1300 / 300).toFixed(2)));
  assert.equal(mixed.maxDrawdownAmount, 300);
  assert.equal(mixed.maxDrawdownPct, Number(((300 / 10400) * 100).toFixed(2)));
  assert.equal(mixed.averageR, 1.25);
});
