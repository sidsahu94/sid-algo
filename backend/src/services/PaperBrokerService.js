/**
 * Paper Broker & Execution Engine Service
 * Ported from day-trader-skill/trader-broker.
 * Paper trading is strictly default. Orders require explicit approval (confirmed === true)
 * and a valid passing SHA-256 fingerprint from RiskFirewallService.
 */

import { getSymbolSpec } from '@trading-platform/shared';
import { RiskFirewallService } from './RiskFirewallService.js';

export class PaperBrokerService {
  constructor({ db, riskFirewall, journalService, broadcast }) {
    this.db = db;
    this.riskFirewall = riskFirewall;
    this.journalService = journalService;
    this.broadcast = broadcast || (() => {});
  }

  getPortfolio() {
    const acct = this.db.paperAccount;
    let totalUnrealized = 0;
    let totalMarginUsed = 0;

    const enrichedPositions = acct.positions.map(pos => {
      const tick = this.db.getLatestTick(pos.symbol);
      const spec = getSymbolSpec(pos.symbol);
      const markPrice = tick?.price || pos.entryPrice;
      const diff = pos.side === 'BUY' ? (markPrice - pos.entryPrice) : (pos.entryPrice - markPrice);
      const unrealizedPnl = Number((diff * pos.qty * spec.contractSize).toFixed(2));
      const riskPerUnit = pos.stopLoss ? Math.abs(pos.entryPrice - pos.stopLoss) : (pos.entryPrice * 0.01);
      const currentR = riskPerUnit > 0 ? Number((diff / riskPerUnit).toFixed(2)) : 0;

      totalUnrealized += unrealizedPnl;
      totalMarginUsed += pos.marginUsed || 0;

      return {
        ...pos,
        markPrice: Number(markPrice.toFixed(spec.pricePrecision)),
        unrealizedPnl,
        currentR
      };
    });

    return {
      startingBalance: acct.startingBalance,
      cash: Number(acct.cash.toFixed(2)),
      equity: Number((acct.cash + totalMarginUsed + totalUnrealized).toFixed(2)),
      unrealizedPnl: Number(totalUnrealized.toFixed(2)),
      dailyRealizedPnl: Number(acct.dailyRealizedPnl.toFixed(2)),
      tradesToday: acct.tradesToday,
      ordersToday: acct.ordersToday,
      positions: enrichedPositions,
      recentOrders: acct.orders.slice(-20).reverse()
    };
  }

  /**
   * Executes a paper order after verifying RiskFirewall PASS and explicit user confirmation.
   */
  submitOrder(orderRequest) {
    if (orderRequest.confirmed !== true) {
      throw new Error('Explicit user confirmation (confirmed: true) is required before submitting any order.');
    }

    // Run 11-gate risk check directly on the exact submitted order
    const check = this.riskFirewall.checkOrder(orderRequest);
    if (!check.passed) {
      const err = new Error(`Order blocked by Risk Firewall: ${check.reasons.join(' | ')}`);
      err.code = 'RISK_BLOCKED';
      err.reasons = check.reasons;
      throw err;
    }

    const sym = orderRequest.symbol.toUpperCase();
    const spec = getSymbolSpec(sym);
    const side = orderRequest.side.toUpperCase();
    const qty = Number(orderRequest.qty);
    const entryPrice = Number(orderRequest.entryPrice);
    const stopLoss = orderRequest.stopLoss ? Number(orderRequest.stopLoss) : null;
    const takeProfit = orderRequest.takeProfit ? Number(orderRequest.takeProfit) : null;

    const acct = this.db.paperAccount;
    const marginUsed = check.marginRequired;

    acct.cash = Number((acct.cash - marginUsed).toFixed(2));
    acct.ordersToday += 1;
    acct.tradesToday += 1;

    const orderRecord = {
      id: `ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      symbol: sym,
      side,
      qty,
      entryPrice,
      stopLoss,
      takeProfit,
      fingerprint: check.fingerprint,
      status: 'FILLED_PAPER',
      mode: 'PAPER',
      createdAt: Date.now()
    };
    acct.orders.push(orderRecord);

    const position = {
      id: `pos-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      orderId: orderRecord.id,
      symbol: sym,
      side,
      qty,
      entryPrice,
      stopLoss,
      takeProfit,
      marginUsed,
      confluenceScore: orderRequest.confluenceScore || 75,
      openedAt: Date.now(),
      maePrice: entryPrice,
      mfePrice: entryPrice
    };
    acct.positions.push(position);

    this.broadcast({
      type: 'paper.portfolio',
      channel: 'status',
      data: this.getPortfolio()
    });

    return { order: orderRecord, position, portfolio: this.getPortfolio() };
  }

  /**
   * Monitors open paper positions on every live tick and auto-triggers Stop Loss / Take Profit.
   */
  onTick(tick) {
    if (!tick || !this.db.paperAccount?.positions?.length) return;
    const positions = [...this.db.paperAccount.positions];
    let changed = false;

    for (const pos of positions) {
      if (pos.symbol !== tick.symbol) continue;

      if (pos.side === 'BUY') {
        pos.maePrice = Math.min(pos.maePrice, tick.price);
        pos.mfePrice = Math.max(pos.mfePrice, tick.price);
        if (pos.stopLoss && tick.price <= pos.stopLoss) {
          this.closePosition(pos.id, pos.stopLoss, 'STOP_LOSS_HIT');
          changed = true;
        } else if (pos.takeProfit && tick.price >= pos.takeProfit) {
          this.closePosition(pos.id, pos.takeProfit, 'TAKE_PROFIT_HIT');
          changed = true;
        }
      } else {
        pos.maePrice = Math.max(pos.maePrice, tick.price);
        pos.mfePrice = Math.min(pos.mfePrice, tick.price);
        if (pos.stopLoss && tick.price >= pos.stopLoss) {
          this.closePosition(pos.id, pos.stopLoss, 'STOP_LOSS_HIT');
          changed = true;
        } else if (pos.takeProfit && tick.price <= pos.takeProfit) {
          this.closePosition(pos.id, pos.takeProfit, 'TAKE_PROFIT_HIT');
          changed = true;
        }
      }
    }

    if (changed) {
      this.broadcast({
        type: 'paper.portfolio',
        channel: 'status',
        data: this.getPortfolio()
      });
    }
  }

  /**
   * Closes an open paper position, releases margin + PnL, and logs trade to Journal.
   */
  closePosition(posId, customExitPrice = null, reason = 'MANUAL_CLOSE') {
    const acct = this.db.paperAccount;
    const idx = acct.positions.findIndex(p => p.id === posId);
    if (idx === -1) throw new Error('Position not found');

    const pos = acct.positions[idx];
    const spec = getSymbolSpec(pos.symbol);
    const tick = this.db.getLatestTick(pos.symbol);
    const exitPrice = customExitPrice || tick?.price || pos.entryPrice;

    const diff = pos.side === 'BUY' ? (exitPrice - pos.entryPrice) : (pos.entryPrice - exitPrice);
    const pnl = Number((diff * pos.qty * spec.contractSize).toFixed(2));
    const stopDist = pos.stopLoss ? Math.abs(pos.entryPrice - pos.stopLoss) : (pos.entryPrice * 0.01);
    const rMultiple = stopDist > 0 ? Number((diff / stopDist).toFixed(2)) : 0;

    acct.positions.splice(idx, 1);
    acct.cash = Number((acct.cash + pos.marginUsed + pnl).toFixed(2));
    acct.dailyRealizedPnl = Number((acct.dailyRealizedPnl + pnl).toFixed(2));

    // Automatically log closed trade into Journal with 2x2 skill-vs-luck scoring
    const tradeInput = {
      symbol: pos.symbol,
      side: pos.side,
      entryPrice: pos.entryPrice,
      exitPrice: Number(exitPrice.toFixed(spec.pricePrecision)),
      stopLoss: pos.stopLoss,
      takeProfit: pos.takeProfit,
      lots: pos.qty,
      pnl,
      rMultiple,
      confluenceScore: pos.confluenceScore || 75,
      planFollowed: true,
      slMoved: false,
      mistakes: [],
      notes: `Paper execution auto-logged (${reason})`,
      closedAt: Date.now()
    };

    if (this.journalService) {
      tradeInput.quality = this.journalService.evaluateTradeQuality(tradeInput);
    }
    const savedTrade = this.db.saveTrade(tradeInput);

    this.broadcast({
      type: 'paper.portfolio',
      channel: 'status',
      data: this.getPortfolio()
    });

    return { closedTrade: savedTrade, reason, portfolio: this.getPortfolio() };
  }

  flattenAll() {
    const ids = this.db.paperAccount.positions.map(p => p.id);
    const closed = [];
    for (const id of ids) {
      closed.push(this.closePosition(id, null, 'FLATTEN_ALL'));
    }
    return { closedCount: closed.length, portfolio: this.getPortfolio() };
  }
}
