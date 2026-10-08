/**
 * Historical Chart Replay Engine
 * Section 10 Specification
 * Provides point-in-time stepping, order execution, MAE/MFE tracking, and decision snapshots.
 * Look-ahead bias is structurally impossible through PITView isolation.
 */

import { PITView } from '../pit/PITView.js';
import { MarketClock } from '../pit/MarketClock.js';
import { getSymbolSpec } from '@trading-platform/shared';

export class ReplayEngine {
  constructor(symbol, timeframe, candles = []) {
    this.symbol = symbol;
    this.timeframe = timeframe;
    this.spec = getSymbolSpec(symbol);
    this.allCandles = [...candles].sort((a, b) => a.timestamp - b.timestamp);

    this.currentIndex = 0;
    this.clock = new MarketClock(this.allCandles.length > 0 ? this.allCandles[0].timestamp : 0);
    this.isPlaying = false;
    this.speed = 1.0;

    // Trading state
    this.openPositions = [];
    this.closedTrades = [];
    this.balance = 10000;
  }

  get currentTimestamp() {
    return this.allCandles[this.currentIndex] ? this.allCandles[this.currentIndex].timestamp : 0;
  }

  get visibleCandleCount() {
    return this.currentIndex + 1;
  }

  /**
   * Returns PITView of candles up to the current replay timestamp.
   * Bars beyond currentIndex are strictly inaccessible.
   */
  getCurrentView() {
    if (this.allCandles.length === 0) return new PITView([], 0);
    const visible = this.allCandles.slice(0, this.currentIndex + 1);
    const asOf = visible[visible.length - 1].closeTime || visible[visible.length - 1].timestamp + 60000;
    return new PITView(visible, asOf);
  }

  stepForward() {
    if (this.currentIndex < this.allCandles.length - 1) {
      this.currentIndex += 1;
      const currentBar = this.allCandles[this.currentIndex];
      this.clock.setAsOf(currentBar.timestamp);
      this._updatePositions(currentBar);
      return true;
    }
    return false;
  }

  stepBackward() {
    if (this.currentIndex > 0) {
      this.currentIndex -= 1;
      this.clock = new MarketClock(this.allCandles[this.currentIndex].timestamp);
      return true;
    }
    return false;
  }

  reset(startIndex = 0) {
    this.currentIndex = Math.max(0, Math.min(startIndex, this.allCandles.length - 1));
    this.clock = new MarketClock(this.allCandles[this.currentIndex].timestamp);
    this.openPositions = [];
    this.closedTrades = [];
  }

  /**
   * Places a manual trade during replay.
   */
  placeOrder({ direction, entry, stopLoss, takeProfit, lots, decisionSnapshot = null }) {
    const currentBar = this.allCandles[this.currentIndex];
    const fillPrice = entry || currentBar.close;

    const position = {
      id: `replay_pos_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      symbol: this.symbol,
      timeframe: this.timeframe,
      direction, // 'BUY' or 'SELL'
      entryPrice: fillPrice,
      stopLoss,
      takeProfit,
      lots,
      openedAt: currentBar.timestamp,
      mae: 0, // Maximum Adverse Excursion
      mfe: 0, // Maximum Favorable Excursion
      decisionSnapshot,
      dataMode: 'REPLAY'
    };

    this.openPositions.push(position);
    return position;
  }

  _updatePositions(bar) {
    const remaining = [];

    for (const pos of this.openPositions) {
      const isLong = pos.direction === 'BUY';
      const contractSize = this.spec.contractSize;

      // Track MAE and MFE
      if (isLong) {
        const adverse = Math.max(0, pos.entryPrice - bar.low);
        const favorable = Math.max(0, bar.high - pos.entryPrice);
        pos.mae = Math.max(pos.mae, adverse);
        pos.mfe = Math.max(pos.mfe, favorable);
      } else {
        const adverse = Math.max(0, bar.high - pos.entryPrice);
        const favorable = Math.max(0, pos.entryPrice - bar.low);
        pos.mae = Math.max(pos.mae, adverse);
        pos.mfe = Math.max(pos.mfe, favorable);
      }

      // Check SL or TP hits (pessimistic check: SL first if both hit)
      let closed = false;
      let exitPrice = 0;
      let result = 'OPEN';

      if (isLong) {
        if (bar.low <= pos.stopLoss) {
          closed = true;
          exitPrice = pos.stopLoss;
          result = 'LOSS';
        } else if (bar.high >= pos.takeProfit) {
          closed = true;
          exitPrice = pos.takeProfit;
          result = 'WIN';
        }
      } else {
        if (bar.high >= pos.stopLoss) {
          closed = true;
          exitPrice = pos.stopLoss;
          result = 'LOSS';
        } else if (bar.low <= pos.takeProfit) {
          closed = true;
          exitPrice = pos.takeProfit;
          result = 'WIN';
        }
      }

      if (closed) {
        const stopDistance = Math.abs(pos.entryPrice - pos.stopLoss);
        const profitDistance = isLong ? (exitPrice - pos.entryPrice) : (pos.entryPrice - exitPrice);
        const pnl = Number((profitDistance * pos.lots * contractSize).toFixed(2));
        const rMultiple = stopDistance > 0 ? Number((profitDistance / stopDistance).toFixed(2)) : 0;

        this.balance += pnl;

        this.closedTrades.push({
          ...pos,
          exitPrice,
          closedAt: bar.timestamp,
          result,
          pnl,
          rMultiple,
          balanceAfter: Number(this.balance.toFixed(2))
        });
      } else {
        remaining.push(pos);
      }
    }

    this.openPositions = remaining;
  }
}
