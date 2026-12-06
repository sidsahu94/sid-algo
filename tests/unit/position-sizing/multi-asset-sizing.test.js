import test from 'node:test';
import assert from 'node:assert/strict';
import { riskEngine } from '@trading-platform/engine';

test('Position Sizing: Exact lot calculation & quote conversions across supported asset classes', () => {
  const cases = [
    // balance $10,000, risk 1% ($100), XAUUSD stop $2.00 ($200/lot) -> 0.50 lots
    { symbol: 'XAUUSD', balance: 10000, riskPct: 1, entry: 2740, stopLoss: 2738, takeProfit: 2746, expectedLots: 0.50, expectedRisk: 100 },
    // balance $25,000, risk 1% ($250), XAGUSD (5000 oz contract) stop $0.50 ($2,500/lot) -> 0.10 lots
    { symbol: 'XAGUSD', balance: 25000, riskPct: 1, entry: 31.50, stopLoss: 31.00, takeProfit: 32.75, expectedLots: 0.10, expectedRisk: 250 },
    // balance $20,000, risk 1% ($200), EURUSD stop 0.0020 (20 pips, $200/lot) -> 1.00 lot
    { symbol: 'EURUSD', balance: 20000, riskPct: 1, entry: 1.0842, stopLoss: 1.0822, takeProfit: 1.0902, expectedLots: 1.00, expectedRisk: 200 },
    // balance $10,000, risk 1% ($100), GBPUSD stop 0.0050 ($500/lot) -> 0.20 lots
    { symbol: 'GBPUSD', balance: 10000, riskPct: 1, entry: 1.2695, stopLoss: 1.2645, takeProfit: 1.2795, expectedLots: 0.20, expectedRisk: 100 },
    // balance $10,000, risk 1% ($100), BTCUSDT stop $500 -> 0.20 lots
    { symbol: 'BTCUSDT', balance: 10000, riskPct: 1, entry: 64200, stopLoss: 63700, takeProfit: 65700, expectedLots: 0.20, expectedRisk: 100 },
    // balance $10,000, risk 1% ($100), SOLUSDT stop $2.00 -> 50 units (lotStep 0.01)
    { symbol: 'SOLUSDT', balance: 10000, riskPct: 1, entry: 148.5, stopLoss: 146.5, takeProfit: 154.5, expectedLots: 50, expectedRisk: 100 },
    // USDJPY: balance $15,000, risk 1% ($150), entry 150.00, stop 149.50 -> 0.45 lots (~$150 risk)
    { symbol: 'USDJPY', balance: 15000, riskPct: 1, entry: 150.0, stopLoss: 149.5, takeProfit: 151.5, expectedLots: 0.45, expectedRisk: 150 }
  ];

  for (const c of cases) {
    const res = riskEngine.calculatePositionSize(c);
    assert.equal(res.rejected, false, `${c.symbol} should size cleanly: ${res.reason}`);
    assert.ok(Math.abs(res.lots - c.expectedLots) < 1e-6, `${c.symbol} expected lots ${c.expectedLots}, got ${res.lots}`);
    assert.ok(Math.abs(res.actualRisk - c.expectedRisk) < 0.05, `${c.symbol} expected risk $${c.expectedRisk}, got $${res.actualRisk}`);
  }
});

test('Position Sizing: Enforces minLot budget gate & downward rounding safety', () => {
  const minLotBlocked = riskEngine.calculatePositionSize({
    balance: 100, riskPct: 1.0, entry: 2740, stopLoss: 2730, takeProfit: 2770, symbol: 'XAUUSD'
  });
  assert.equal(minLotBlocked.rejected, true);
  assert.equal(minLotBlocked.reason, 'MIN_LOT_EXCEEDS_RISK_BUDGET');

  assert.throws(
    () => riskEngine.calculatePositionSize({ balance: 10000, riskPct: 1, entry: 100, stopLoss: 100, symbol: 'AAPL' }),
    /Stop loss distance cannot be zero/
  );
});
