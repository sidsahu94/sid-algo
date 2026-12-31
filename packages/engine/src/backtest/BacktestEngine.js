/**
 * Event-Driven Point-In-Time Backtesting Engine
 * Executes strategies strictly bar-by-bar with next-bar-open fills, exit slippage/spread,
 * timeframe-accurate PIT boundaries, and quote-currency USD normalization.
 */

import { PITView } from '../pit/PITView.js';
import { calculateMetrics } from './Metrics.js';
import { evaluateExecutionRules, getNyseSessionState } from '../risk/ExecutionRules.js';
import { getSymbolSpec, getCommissionSchedule, TIMEFRAME_MS } from '@trading-platform/shared';

function getQuoteToUsd(spec, price, explicitRate = null) {
  if (Number.isFinite(Number(explicitRate)) && Number(explicitRate) > 0) {
    return Number(explicitRate);
  }
  if (!spec || !spec.quoteCurrency || spec.quoteCurrency === 'USD' || spec.quoteCurrency === 'USDT' || spec.quoteCurrency === 'USDC') {
    return 1.0;
  }
  if (spec.baseCurrency === 'USD' && Number.isFinite(price) && price > 0) {
    return 1 / price;
  }
  if (spec.quoteCurrency === 'JPY') {
    throw new Error(`MISSING_QUOTE_TO_USD_RATE: Cross-JPY pair ${spec.symbol} requires explicit quoteToUsdRate for accurate USD PnL.`);
  }
  throw new Error(`MISSING_QUOTE_TO_USD_RATE: Quote currency ${spec.quoteCurrency} on ${spec.symbol} requires explicit quoteToUsdRate.`);
}

export class BacktestEngine {
  constructor({
    symbol,
    timeframe,
    candles,
    initialCapital = 10000,
    spreadPips = 1.0,
    commissionPerLot = null,
    slippagePips = 0.5,
    fundingRateBpsPerDay = 0,
    quoteToUsdRate = null,
    executionRules = null
  }) {
    this.symbol = symbol;
    this.timeframe = timeframe || '1m';
    this.stepMs = TIMEFRAME_MS[this.timeframe] || 60000;
    this.spec = getSymbolSpec(symbol);
    this.quoteToUsdRate = quoteToUsdRate;
    this.executionRules = executionRules;
    this.candles = [...candles].sort((a, b) => a.timestamp - b.timestamp);
    this.initialCapital = initialCapital;
    this.spread = spreadPips * this.spec.pipSize;
    this.explicitCommissionPerLot = commissionPerLot != null ? Number(commissionPerLot) : null;
    this.commissionPerLot = commissionPerLot != null ? Number(commissionPerLot) : 5.0;
    this.slippage = slippagePips * this.spec.pipSize;
    this.fundingRateBpsPerDay = Math.max(0, Number(fundingRateBpsPerDay) || 0);

    this.trades = [];
    this.equityCurve = [];
    this.ambiguousTradesCount = 0;
    this.blockedEntriesCount = 0;
    this.blockedReasons = [];
  }

  run(strategyFn) {
    let openPosition = null;
    let pendingOrder = null;
    let balance = this.initialCapital;
    let currentDayKey = null;
    let dailyRealizedPnl = 0;
    let tradesToday = 0;
    let ordersToday = 0;
    this.blockedEntriesCount = 0;
    this.blockedReasons = [];
    this.equityCurve = this.candles.length > 20
      ? [{ time: this.candles[20].timestamp, balance: Number(balance.toFixed(2)) }]
      : [];

    for (let i = 20; i < this.candles.length; i++) {
      const currentBar = this.candles[i];
      const asOf = currentBar.closeTime || (currentBar.timestamp + this.stepMs);
      const dayKey = this.executionRules
        ? getNyseSessionState(asOf, this.executionRules).nyDate
        : new Date(asOf).toISOString().slice(0, 10);
      if (dayKey !== currentDayKey) {
        currentDayKey = dayKey;
        dailyRealizedPnl = 0;
        tradesToday = 0;
        ordersToday = 0;
      }
      const view = new PITView(this.candles.slice(0, i + 1), asOf);

      if (pendingOrder) {
        const isLong = pendingOrder.direction === 'BUY';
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

      if (openPosition) {
        const isLong = openPosition.direction === 'BUY';
        const sl = openPosition.stopLoss;
        const tp = openPosition.takeProfit;

        const hitSL = isLong ? currentBar.low <= sl : currentBar.high >= sl;
        const hitTP = isLong ? currentBar.high >= tp : currentBar.low <= tp;

        let exitPrice = null;
        let result = null;

        if (hitSL && hitTP) {
          this.ambiguousTradesCount++;
          result = 'LOSS';
          exitPrice = isLong ? (sl - this.slippage) : (sl + this.slippage);
        } else if (hitSL) {
          result = 'LOSS';
          const baseStop = isLong ? Math.min(sl, currentBar.open) : Math.max(sl, currentBar.open);
          exitPrice = isLong ? (baseStop - this.slippage) : (baseStop + this.slippage);
        } else if (hitTP) {
          result = 'WIN';
          exitPrice = isLong ? Math.max(tp, currentBar.open) : Math.min(tp, currentBar.open);
        }

        if (result && exitPrice !== null) {
          const stopDist = Math.abs(openPosition.entryPrice - sl);
          const profitDist = isLong ? (exitPrice - openPosition.entryPrice) : (openPosition.entryPrice - exitPrice);
          const quoteToUsd = getQuoteToUsd(this.spec, exitPrice, this.quoteToUsdRate);
          const grossPnl = profitDist * openPosition.lots * this.spec.contractSize * quoteToUsd;

          // Use asset-class fee schedule unless caller passed explicit FX/CFD per-lot fee
          const sched = getCommissionSchedule(this.spec);
          let commissionCost;
          if (sched.mode === 'PER_UNIT') {
            commissionCost = Number(Math.max(sched.minUsd || 0.5, openPosition.lots * (sched.usdPerUnit || 0.005)).toFixed(2));
          } else if (this.explicitCommissionPerLot !== null) {
            commissionCost = Number((openPosition.lots * this.explicitCommissionPerLot).toFixed(2));
          } else if (sched.mode === 'BPS_NOTIONAL') {
            const exitNotionalUsd = exitPrice * openPosition.lots * this.spec.contractSize * quoteToUsd;
            commissionCost = Number(Math.max(sched.minUsd || 0, exitNotionalUsd * ((sched.rateBps || 2.5) / 10000)).toFixed(2));
          } else {
            commissionCost = Number((openPosition.lots * this.commissionPerLot).toFixed(2));
          }

          const holdingDays = Math.max(0, (currentBar.timestamp - openPosition.entryTime) / 86400000);
          const positionNotionalUsd = openPosition.entryPrice * openPosition.lots * this.spec.contractSize * quoteToUsd;
          const fundingCost = Number((positionNotionalUsd * (this.fundingRateBpsPerDay / 10000) * holdingDays).toFixed(2));

          const netPnl = Number((grossPnl - commissionCost - fundingCost).toFixed(2));
          const rMultiple = stopDist > 0 ? Number((profitDist / stopDist).toFixed(2)) : 0;

          balance += netPnl;
          dailyRealizedPnl += netPnl;
          const roundedBal = Number(balance.toFixed(2));
          this.equityCurve.push({ time: currentBar.timestamp, balance: roundedBal });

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
            fundingCost,
            balanceAfter: roundedBal
          });

          openPosition = null;
        }
      }

      if (!openPosition && !pendingOrder && balance > 0) {
        const decision = strategyFn(view);
        if (decision && (decision.signal === 'BUY' || decision.signal === 'SELL')) {
          const candidateLots = decision.lots || 0.1;
          let allowEntry = true;
          if (this.executionRules) {
            const ruleCheck = evaluateExecutionRules({
              order: {
                symbol: this.symbol,
                side: decision.signal,
                orderType: 'MARKET',
                qty: candidateLots,
                entryPrice: currentBar.close,
                stopLoss: decision.stopLoss,
                takeProfit: decision.takeProfit
              },
              account: {
                cash: balance,
                positions: [],
                pendingOrders: [],
                dailyRealizedPnl,
                tradesToday,
                ordersToday
              },
              config: {
                budget: balance,
                ...this.executionRules
              },
              spec: this.spec,
              asOf,
              quoteToUsdRate: this.quoteToUsdRate
            });
            if (!ruleCheck.passed) {
              allowEntry = false;
              this.blockedEntriesCount += 1;
              this.blockedReasons.push({ asOf, reasons: ruleCheck.reasons });
            }
          }
          if (allowEntry) {
            tradesToday += 1;
            ordersToday += 1;
            pendingOrder = {
              direction: decision.signal,
              stopLoss: decision.stopLoss,
              takeProfit: decision.takeProfit,
              lots: candidateLots
            };
          }
        }
      }
    }

    const lastClose = this.candles.length > 0 ? this.candles[this.candles.length - 1].close : null;
    const openPositionAtEnd = openPosition && Number.isFinite(lastClose)
      ? {
          symbol: this.symbol,
          direction: openPosition.direction,
          entryPrice: openPosition.entryPrice,
          markPrice: lastClose,
          lots: openPosition.lots,
          unrealizedPnl: Number(((openPosition.direction === 'BUY' ? (lastClose - openPosition.entryPrice) : (openPosition.entryPrice - lastClose)) * openPosition.lots * this.spec.contractSize * getQuoteToUsd(this.spec, lastClose, this.quoteToUsdRate)).toFixed(2))
        }
      : null;

    const metrics = calculateMetrics(this.trades, this.initialCapital);

    return {
      symbol: this.symbol,
      timeframe: this.timeframe,
      initialCapital: this.initialCapital,
      finalBalance: Number(balance.toFixed(2)),
      ambiguousTradesCount: this.ambiguousTradesCount,
      blockedEntriesCount: this.blockedEntriesCount,
      blockedReasons: this.blockedReasons,
      openPositionAtEnd,
      trades: this.trades,
      equityCurve: this.equityCurve,
      metrics
    };
  }
}
