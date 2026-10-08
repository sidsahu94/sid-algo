/**
 * Event-Driven Point-In-Time Backtesting Engine
 * Section 9.1 Specification
 * Executes strategies strictly bar-by-bar with next-bar-open fills and realistic cost modeling.
 */

import { PITView } from '../pit/PITView.js';
import { calculateMetrics } from './Metrics.js';
import { getSymbolSpec } from '@trading-platform/shared';

export class BacktestEngine {
  constructor({
    symbol,
    timeframe,
    candles,
    initialCapital = 10000,
    spreadPips = 1.0,
    commissionPerLot = 5.0,
    slippagePips = 0.5
  }) {
    this.symbol = symbol;
    this.timeframe = timeframe;
    this.spec = getSymbolSpec(symbol);
    this.candles = [...candles].sort((a, b) => a.timestamp - b.timestamp);
    this.initialCapital = initialCapital;
    this.spread = spreadPips * this.spec.pipSize;
    this.commissionPerLot = commissionPerLot;
    this.slippage = slippagePips * this.spec.pipSize;

    this.trades = [];
    this.ambiguousTradesCount = 0;
  }

  /**
   * Runs the backtest with a given strategy callback.
   * @param {(view: PITView) => { signal: 'BUY'|'SELL'|'HOLD', stopLoss?: number, takeProfit?: number, lots?: number }|null} strategyFn
   * @returns {object} Completed trades and quantitative performance metrics
   */
  run(strategyFn) {
    let openPosition = null;
    let pendingOrder = null;
    let balance = this.initialCapital;

    for (let i = 20; i < this.candles.length; i++) {
      const currentBar = this.candles[i];
      const asOf = currentBar.closeTime || currentBar.timestamp + 60000;
      const view = new PITView(this.candles.slice(0, i + 1), asOf);

      // 1. Process Pending Order generated on PREVIOUS bar (fills at NEXT bar OPEN)
      if (pendingOrder) {
        const isLong = pendingOrder.direction === 'BUY';
        // Apply spread and slippage to entry
        const effectiveEntry = isLong
          ? currentBar.open + (this.spread / 2) + this.slippage
          : currentBar.open - (this.spread / 2) - this.slippage;

        openPosition = {
          ...pendingOrder,
          entryPrice: Number(effectiveEntry.toFixed(this.spec.pricePrecision)),
          entryTime: currentBar.timestamp
        };
        pendingOrder = null;
      }

      // 2. Check Exits for Open Position on current bar
      if (openPosition) {
        const isLong = openPosition.direction === 'BUY';
        const sl = openPosition.stopLoss;
        const tp = openPosition.takeProfit;

        const hitSL = isLong ? currentBar.low <= sl : currentBar.high >= sl;
        const hitTP = isLong ? currentBar.high >= tp : currentBar.low <= tp;

        let exitPrice = null;
        let result = null;

        if (hitSL && hitTP) {
          // Intrabar ambiguity: Pessimistic policy dictates stop hit first
          this.ambiguousTradesCount++;
          result = 'LOSS';
          exitPrice = sl;
        } else if (hitSL) {
          result = 'LOSS';
          // Gap check: if opened beyond stop, fill at gap open
          exitPrice = isLong ? Math.min(sl, currentBar.open) : Math.max(sl, currentBar.open);
        } else if (hitTP) {
          result = 'WIN';
          exitPrice = tp;
        }

        if (result && exitPrice !== null) {
          const stopDist = Math.abs(openPosition.entryPrice - sl);
          const profitDist = isLong ? (exitPrice - openPosition.entryPrice) : (openPosition.entryPrice - exitPrice);
          const grossPnl = profitDist * openPosition.lots * this.spec.contractSize;
          const commissionCost = openPosition.lots * this.commissionPerLot;
          const netPnl = Number((grossPnl - commissionCost).toFixed(2));
          const rMultiple = stopDist > 0 ? Number((profitDist / stopDist).toFixed(2)) : 0;

          balance += netPnl;

          this.trades.push({
            id: `bt_${this.trades.length + 1}`,
            symbol: this.symbol,
            direction: openPosition.direction,
            entryPrice: openPosition.entryPrice,
            exitPrice: Number(exitPrice.toFixed(this.spec.pricePrecision)),
            entryTime: openPosition.entryTime,
            exitTime: currentBar.timestamp,
            stopLoss: sl,
            takeProfit: tp,
            lots: openPosition.lots,
            result,
            pnl: netPnl,
            rMultiple,
            commission: commissionCost,
            balanceAfter: Number(balance.toFixed(2))
          });

          openPosition = null;
        }
      }

      // 3. Generate Signals from Point-In-Time View (Only if flat and no pending order)
      if (!openPosition && !pendingOrder) {
        const decision = strategyFn(view);
        if (decision && (decision.signal === 'BUY' || decision.signal === 'SELL')) {
          pendingOrder = {
            direction: decision.signal,
            stopLoss: decision.stopLoss,
            takeProfit: decision.takeProfit,
            lots: decision.lots || 0.1
          };
        }
      }
    }

    const metrics = calculateMetrics(this.trades, this.initialCapital);

    return {
      symbol: this.symbol,
      timeframe: this.timeframe,
      initialCapital: this.initialCapital,
      finalBalance: Number(balance.toFixed(2)),
      ambiguousTradesCount: this.ambiguousTradesCount,
      trades: this.trades,
      metrics
    };
  }
}
