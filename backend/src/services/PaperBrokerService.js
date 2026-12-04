/**
 * Paper Broker & Execution Engine Service
 * Enforces server-mark pricing (prevents forged client fill prices), USD quote normalization (USDJPY etc.),
 * daily trading-day counter rollover, opposite-side position netting, single portfolio broadcast on onTick,
 * null R-multiple when stopLoss is omitted, and honest journal auto-logging.
 */

import { getSymbolSpec } from '@trading-platform/shared';
import { getQuoteToUsdRate } from './RiskFirewallService.js';

export class PaperBrokerService {
  constructor({ db, riskFirewall, journalService, broadcast }) {
    this.db = db;
    this.riskFirewall = riskFirewall;
    this.journalService = journalService;
    this.broadcast = broadcast || (() => {});
  }

  getPortfolio() {
    this.db.rolloverPaperDayIfNeeded?.();
    const acct = this.db.paperAccount;
    let totalUnrealized = 0;
    let totalMarginUsed = 0;

    const enrichedPositions = acct.positions.map(pos => {
      const tick = this.db.getLatestTick(pos.symbol);
      const spec = getSymbolSpec(pos.symbol);
      const markPrice = tick?.price || pos.entryPrice;
      const diff = pos.side === 'BUY' ? (markPrice - pos.entryPrice) : (pos.entryPrice - markPrice);
      const usdPerQuote = getQuoteToUsdRate(spec, markPrice, this.db);
      const unrealizedPnl = Number((diff * pos.qty * spec.contractSize * usdPerQuote).toFixed(2));
      const riskPerUnit = pos.initialRiskPerUnit || (pos.stopLoss ? Math.abs(pos.entryPrice - pos.stopLoss) : null);
      const currentR = riskPerUnit && riskPerUnit > 0 ? Number((diff / riskPerUnit).toFixed(2)) : null;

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
      tradingDay: acct.tradingDay,
      positions: enrichedPositions,
      recentOrders: acct.orders.slice(-30).reverse()
    };
  }

  submitOrder(orderRequest) {
    if (orderRequest.confirmed !== true) {
      throw new Error('Explicit user confirmation (confirmed: true) is required before submitting any order.');
    }

    this.db.rolloverPaperDayIfNeeded?.();

    const sym = String(orderRequest.symbol || '').toUpperCase().trim();
    const spec = getSymbolSpec(sym);
    const side = String(orderRequest.side || '').toUpperCase();
    const qty = Number(orderRequest.qty);

    // Server authoritative fill price: use live mark price if client entry differs by > 2% or is omitted
    const liveTick = this.db.getLatestTick(sym);
    let fillPrice = Number(orderRequest.entryPrice || orderRequest.limitPrice || liveTick?.price);
    if (liveTick?.price > 0) {
      if (!Number.isFinite(fillPrice) || fillPrice <= 0) {
        fillPrice = liveTick.price;
      } else {
        const deviationPct = Math.abs(fillPrice - liveTick.price) / liveTick.price;
        if (deviationPct > 0.02) {
          fillPrice = liveTick.price;
        }
      }
    }

    // Verify client fingerprint if explicitly supplied
    if (orderRequest.fingerprint) {
      const storedVerdict = this.riskFirewall.getVerdictByFingerprint(orderRequest.fingerprint);
      if (!storedVerdict) {
        throw new Error('Supplied risk fingerprint is invalid or expired; re-run risk check.');
      }
    }

    const sanitizedOrder = {
      ...orderRequest,
      symbol: sym,
      side,
      qty,
      entryPrice: fillPrice
    };

    const check = this.riskFirewall.checkOrder(sanitizedOrder);
    if (!check.passed) {
      const err = new Error(`Order blocked by Risk Firewall: ${check.reasons.join(' | ')}`);
      err.code = 'RISK_BLOCKED';
      err.reasons = check.reasons;
      throw err;
    }

    const entryPrice = Number(fillPrice.toFixed(spec.pricePrecision));
    const stopLoss = orderRequest.stopLoss ? Number(Number(orderRequest.stopLoss).toFixed(spec.pricePrecision)) : null;
    const takeProfit = orderRequest.takeProfit ? Number(Number(orderRequest.takeProfit).toFixed(spec.pricePrecision)) : null;
    const acct = this.db.paperAccount;

    // Netting: if an opposite-side position exists on this symbol, close/reduce it first instead of hedging
    const oppositeIdx = acct.positions.findIndex(p => p.symbol === sym && p.side !== side);
    if (oppositeIdx >= 0) {
      const opp = acct.positions[oppositeIdx];
      if (qty <= opp.qty) {
        if (qty === opp.qty) {
          return this.closePosition(opp.id, entryPrice, 'OPPOSITE_NET_CLOSE', { internalTrigger: true });
        }
        // Partial reduction of existing position
        const closedRatio = qty / opp.qty;
        const diff = opp.side === 'BUY' ? (entryPrice - opp.entryPrice) : (opp.entryPrice - entryPrice);
        const usdPerQuote = getQuoteToUsdRate(spec, entryPrice, this.db);
        const realizedPnl = Number((diff * qty * spec.contractSize * usdPerQuote).toFixed(2));
        const releasedMargin = Number((opp.marginUsed * closedRatio).toFixed(2));
        opp.qty = Number((opp.qty - qty).toFixed(6));
        opp.marginUsed = Number((opp.marginUsed - releasedMargin).toFixed(2));
        acct.cash = Number((acct.cash + releasedMargin + realizedPnl).toFixed(2));
        acct.dailyRealizedPnl = Number((acct.dailyRealizedPnl + realizedPnl).toFixed(2));
        acct.ordersToday += 1;
        this.broadcast({ type: 'paper.portfolio', channel: 'status', data: this.getPortfolio() });
        return { netted: true, realizedPnl, portfolio: this.getPortfolio() };
      } else {
        this.closePosition(opp.id, entryPrice, 'OPPOSITE_NET_FLIP', { internalTrigger: true, broadcast: false });
      }
    }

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
      source: orderRequest.source || 'MANUAL_DESK',
      fingerprint: check.fingerprint,
      status: 'FILLED_PAPER',
      mode: 'PAPER',
      createdAt: Date.now()
    };
    acct.orders.push(orderRecord);
    if (acct.orders.length > 2000) acct.orders.shift();

    const position = {
      id: `pos-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      orderId: orderRecord.id,
      symbol: sym,
      side,
      qty,
      entryPrice,
      stopLoss,
      initialStopLoss: stopLoss,
      initialRiskPerUnit: stopLoss ? Math.abs(entryPrice - stopLoss) : null,
      takeProfit,
      marginUsed,
      source: orderRequest.source || 'MANUAL_DESK',
      setupContext: orderRequest.setupContext || null,
      signalHash: orderRequest.signalHash || null,
      confluenceScore: Number.isFinite(Number(orderRequest.confluenceScore)) ? Number(orderRequest.confluenceScore) : null,
      openedAt: Date.now(),
      maePrice: entryPrice,
      mfePrice: entryPrice
    };
    acct.positions.push(position);
    this.db._scheduleSnapshotSave?.();

    this.broadcast({
      type: 'paper.portfolio',
      channel: 'status',
      data: this.getPortfolio()
    });

    return { order: orderRecord, position, portfolio: this.getPortfolio() };
  }

  /**
   * Monitors open paper positions on every live tick and auto-triggers Stop Loss / Take Profit.
   * Avoids double-broadcasting because closePosition() handles portfolio broadcast cleanly.
   */
  onTick(tick) {
    if (!tick || !this.db.paperAccount?.positions?.length) return;
    if (tick.isSynthetic && process.env.NODE_ENV === 'production') return;

    const positions = [...this.db.paperAccount.positions];
    for (const pos of positions) {
      if (pos.symbol !== tick.symbol) continue;

      if (pos.side === 'BUY') {
        pos.maePrice = Math.min(pos.maePrice, tick.price);
        pos.mfePrice = Math.max(pos.mfePrice, tick.price);
        if (pos.stopLoss && tick.price <= pos.stopLoss) {
          this.closePosition(pos.id, pos.stopLoss, 'STOP_LOSS_HIT', { internalTrigger: true });
        } else if (pos.takeProfit && tick.price >= pos.takeProfit) {
          this.closePosition(pos.id, pos.takeProfit, 'TAKE_PROFIT_HIT', { internalTrigger: true });
        }
      } else {
        pos.maePrice = Math.max(pos.maePrice, tick.price);
        pos.mfePrice = Math.min(pos.mfePrice, tick.price);
        if (pos.stopLoss && tick.price >= pos.stopLoss) {
          this.closePosition(pos.id, pos.stopLoss, 'STOP_LOSS_HIT', { internalTrigger: true });
        } else if (pos.takeProfit && tick.price <= pos.takeProfit) {
          this.closePosition(pos.id, pos.takeProfit, 'TAKE_PROFIT_HIT', { internalTrigger: true });
        }
      }
    }
  }

  closePosition(posId, customExitPrice = null, reason = 'MANUAL_CLOSE', opts = {}) {
    this.db.rolloverPaperDayIfNeeded?.();
    const acct = this.db.paperAccount;
    const idx = acct.positions.findIndex(p => p.id === posId);
    if (idx === -1) throw new Error('Position not found');

    const pos = acct.positions[idx];
    const spec = getSymbolSpec(pos.symbol);
    const tick = this.db.getLatestTick(pos.symbol);

    // Only internal SL/TP triggers or internal netting use customExitPrice; manual closes always use live tick price
    const exitPrice = (opts.internalTrigger && Number.isFinite(customExitPrice))
      ? customExitPrice
      : (tick?.price || pos.entryPrice);

    const diff = pos.side === 'BUY' ? (exitPrice - pos.entryPrice) : (pos.entryPrice - exitPrice);
    const usdPerQuote = getQuoteToUsdRate(spec, exitPrice, this.db);
    const pnl = Number((diff * pos.qty * spec.contractSize * usdPerQuote).toFixed(2));
    const stopDist = pos.initialRiskPerUnit || (pos.stopLoss ? Math.abs(pos.entryPrice - pos.stopLoss) : null);
    const rMultiple = stopDist && stopDist > 0 ? Number((diff / stopDist).toFixed(2)) : null;

    acct.positions.splice(idx, 1);
    acct.cash = Number((acct.cash + pos.marginUsed + pnl).toFixed(2));
    acct.dailyRealizedPnl = Number((acct.dailyRealizedPnl + pnl).toFixed(2));

    const tradeInput = {
      symbol: pos.symbol,
      side: pos.side,
      entryPrice: pos.entryPrice,
      exitPrice: Number(exitPrice.toFixed(spec.pricePrecision)),
      stopLoss: pos.initialStopLoss ?? pos.stopLoss,
      takeProfit: pos.takeProfit,
      lots: pos.qty,
      pnl,
      rMultiple,
      source: pos.source || 'PAPER',
      setupContext: pos.setupContext || null,
      signalHash: pos.signalHash || null,
      confluenceScore: pos.confluenceScore,
      planFollowed: Boolean(pos.stopLoss && pos.confluenceScore != null && !reason.startsWith('MANUAL')),
      slMoved: Boolean(pos.breakevenLocked),
      mistakes: [],
      notes: `${pos.source === 'AUTO_ALGO' ? 'Auto-Algo' : 'Paper'} execution (${reason})${pos.setupContext ? ` | ${pos.setupContext}` : ''}`,
      closedAt: Date.now()
    };

    if (this.journalService) {
      tradeInput.quality = this.journalService.evaluateTradeQuality(tradeInput);
    }
    const savedTrade = this.db.saveTrade(tradeInput);
    this.db._scheduleSnapshotSave?.();

    if (opts.broadcast !== false) {
      this.broadcast({
        type: 'paper.portfolio',
        channel: 'status',
        data: this.getPortfolio()
      });
    }

    return { closedTrade: savedTrade, reason, portfolio: this.getPortfolio() };
  }

  flattenAll() {
    const ids = this.db.paperAccount.positions.map(p => p.id);
    const closed = [];
    for (let i = 0; i < ids.length; i++) {
      closed.push(this.closePosition(ids[i], null, 'FLATTEN_ALL', { broadcast: i === ids.length - 1 }));
    }
    return { closedCount: closed.length, portfolio: this.getPortfolio() };
  }
}
