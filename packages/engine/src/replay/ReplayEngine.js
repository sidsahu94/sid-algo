/**
 * Historical Chart Replay Engine
 * Provides deterministic PIT stepping, MAE/MFE tracking, quote-normalized PnL,
 * and reversible state snapshots for stepBackward().
 */

import { PITView } from '../pit/PITView.js';
import { MarketClock } from '../pit/MarketClock.js';
import { getSymbolSpec, TIMEFRAME_MS } from '@trading-platform/shared';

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
  return 1.0;
}

export class ReplayEngine {
  constructor(symbol, timeframe, candles = [], initialBalance = 10000, quoteToUsdRate = null) {
    this.symbol = symbol;
    this.timeframe = timeframe || '1m';
    this.stepMs = TIMEFRAME_MS[this.timeframe] || 60000;
    this.spec = getSymbolSpec(symbol);
    this.quoteToUsdRate = quoteToUsdRate;
    this.allCandles = [...candles].sort((a, b) => a.timestamp - b.timestamp);

    this.currentIndex = 0;
    this.clock = new MarketClock(this.allCandles.length > 0 ? this.allCandles[0].timestamp : 0);
    this.isPlaying = false;
    this.speed = 1.0;

    this.openPositions = [];
    this.closedTrades = [];
    this.balance = initialBalance;
    this.initialBalance = initialBalance;
    this._orderSeq = 0;
    this._snapshots = new Map();
    this._saveSnapshot();
  }

  _saveSnapshot() {
    this._snapshots.set(this.currentIndex, {
      openPositions: JSON.parse(JSON.stringify(this.openPositions)),
      closedTrades: JSON.parse(JSON.stringify(this.closedTrades)),
      balance: this.balance
    });
  }

  get currentTimestamp() {
    return this.allCandles[this.currentIndex] ? this.allCandles[this.currentIndex].timestamp : 0;
  }

  get visibleCandleCount() {
    return this.currentIndex + 1;
  }

  getCurrentView() {
    if (this.allCandles.length === 0) return new PITView([], 0);
    const visible = this.allCandles.slice(0, this.currentIndex + 1);
    const last = visible[visible.length - 1];
    const asOf = last.closeTime || (last.timestamp + this.stepMs);
    return new PITView(visible, asOf);
  }

  stepForward() {
    if (this.currentIndex < this.allCandles.length - 1) {
      this._saveSnapshot();
      this.currentIndex += 1;
      const currentBar = this.allCandles[this.currentIndex];
      this.clock.setAsOf(currentBar.timestamp);
      this._updatePositions(currentBar);
      this._saveSnapshot();
      return true;
    }
    return false;
  }

  stepBackward() {
    if (this.currentIndex > 0) {
      this.currentIndex -= 1;
      this.clock = new MarketClock(this.allCandles[this.currentIndex].timestamp);
      const snap = this._snapshots.get(this.currentIndex);
      if (snap) {
        this.openPositions = JSON.parse(JSON.stringify(snap.openPositions));
        this.closedTrades = JSON.parse(JSON.stringify(snap.closedTrades));
        this.balance = snap.balance;
      }
      return true;
    }
    return false;
  }

  reset(startIndex = 0) {
    this.currentIndex = Math.max(0, Math.min(startIndex, Math.max(0, this.allCandles.length - 1)));
    this.clock = new MarketClock(this.allCandles[this.currentIndex]?.timestamp || 0);
    this.openPositions = [];
    this.closedTrades = [];
    this.balance = this.initialBalance;
    this._snapshots.clear();
    this._saveSnapshot();
  }

  placeOrder({ direction, entry, stopLoss, takeProfit, lots, decisionSnapshot = null }) {
    const currentBar = this.allCandles[this.currentIndex];
    if (!currentBar) throw new Error('No candle at current replay index');
    const fillPrice = entry || currentBar.close;
    this._orderSeq += 1;

    const position = {
      id: `replay_pos_${this.symbol}_${currentBar.timestamp}_${this._orderSeq}`,
      symbol: this.symbol,
      timeframe: this.timeframe,
      direction,
      entryPrice: fillPrice,
      stopLoss,
      takeProfit,
      lots,
      openedAt: currentBar.timestamp,
      mae: 0,
      mfe: 0,
      decisionSnapshot,
      dataMode: 'REPLAY'
    };

    this.openPositions.push(position);
    this._saveSnapshot();
    return position;
  }

  closePosition(posId) {
    const idx = this.openPositions.findIndex(p => p.id === posId);
    if (idx === -1) return null;
    const pos = this.openPositions[idx];
    const bar = this.allCandles[this.currentIndex];
    const exitPrice = bar.close;
    const isLong = pos.direction === 'BUY';
    const profitDistance = isLong ? (exitPrice - pos.entryPrice) : (pos.entryPrice - exitPrice);
    const stopDistance = pos.stopLoss ? Math.abs(pos.entryPrice - pos.stopLoss) : 0;
    const quoteToUsd = getQuoteToUsd(this.spec, exitPrice);
    const pnl = Number((profitDistance * pos.lots * this.spec.contractSize * quoteToUsd).toFixed(2));
    const rMultiple = stopDistance > 0 ? Number((profitDistance / stopDistance).toFixed(2)) : null;

    this.balance = Number((this.balance + pnl).toFixed(2));
    const closed = {
      ...pos,
      exitPrice,
      closedAt: bar.timestamp,
      result: pnl >= 0 ? 'WIN' : 'LOSS',
      pnl,
      rMultiple,
      balanceAfter: this.balance
    };
    this.closedTrades.push(closed);
    this.openPositions.splice(idx, 1);
    this._saveSnapshot();
    return closed;
  }

  _updatePositions(bar) {
    const remaining = [];

    for (const pos of this.openPositions) {
      const isLong = pos.direction === 'BUY';
      const contractSize = this.spec.contractSize;

      if (isLong) {
        pos.mae = Math.max(pos.mae, Math.max(0, pos.entryPrice - bar.low));
        pos.mfe = Math.max(pos.mfe, Math.max(0, bar.high - pos.entryPrice));
      } else {
        pos.mae = Math.max(pos.mae, Math.max(0, bar.high - pos.entryPrice));
        pos.mfe = Math.max(pos.mfe, Math.max(0, pos.entryPrice - bar.low));
      }

      let closed = false;
      let exitPrice = 0;
      let result = 'OPEN';

      if (isLong) {
        if (pos.stopLoss != null && bar.low <= pos.stopLoss) {
          closed = true;
          exitPrice = pos.stopLoss;
          result = 'LOSS';
        } else if (pos.takeProfit != null && bar.high >= pos.takeProfit) {
          closed = true;
          exitPrice = pos.takeProfit;
          result = 'WIN';
        }
      } else {
        if (pos.stopLoss != null && bar.high >= pos.stopLoss) {
          closed = true;
          exitPrice = pos.stopLoss;
          result = 'LOSS';
        } else if (pos.takeProfit != null && bar.low <= pos.takeProfit) {
          closed = true;
          exitPrice = pos.takeProfit;
          result = 'WIN';
        }
      }

      if (closed) {
        const stopDistance = pos.stopLoss ? Math.abs(pos.entryPrice - pos.stopLoss) : 0;
        const profitDistance = isLong ? (exitPrice - pos.entryPrice) : (pos.entryPrice - exitPrice);
        const quoteToUsd = getQuoteToUsd(this.spec, exitPrice, this.quoteToUsdRate);
        const pnl = Number((profitDistance * pos.lots * contractSize * quoteToUsd).toFixed(2));
        const rMultiple = stopDistance > 0 ? Number((profitDistance / stopDistance).toFixed(2)) : null;

        this.balance = Number((this.balance + pnl).toFixed(2));

        this.closedTrades.push({
          ...pos,
          exitPrice,
          closedAt: bar.timestamp,
          result,
          pnl,
          rMultiple,
          balanceAfter: this.balance
        });
      } else {
        remaining.push(pos);
      }
    }

    this.openPositions = remaining;
  }
}
