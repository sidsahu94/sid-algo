/**
 * Paper Broker & Execution Engine Service
 * Enforces server-mark pricing (prevents forged client fill prices), USD quote normalization (USDJPY etc.),
 * daily trading-day counter rollover, opposite-side position netting, single portfolio broadcast on onTick,
 * null R-multiple when stopLoss is omitted, and honest journal auto-logging.
 */

import { getSymbolSpec } from '@trading-platform/shared';
import { calculateMetrics } from '@trading-platform/engine';
import { getQuoteToUsdRate } from './RiskFirewallService.js';

export class PaperBrokerService {
  constructor({ db, riskFirewall, journalService, executionController = null, broadcast }) {
    this.db = db;
    this.riskFirewall = riskFirewall;
    this.journalService = journalService;
    this.executionController = executionController;
    this.broadcast = broadcast || (() => {});
    this.idempotencyMap = new Map();
  }

  _rememberIdempotency(key, result) {
    if (!key) return;
    if (this.idempotencyMap.size >= 1000) {
      const oldest = this.idempotencyMap.keys().next().value;
      this.idempotencyMap.delete(oldest);
    }
    this.idempotencyMap.set(key, result);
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

    const closedTrades = this.db.getTrades();
    const analytics = calculateMetrics(closedTrades, acct.startingBalance || 25000);

    return {
      startingBalance: acct.startingBalance,
      cash: Number(acct.cash.toFixed(2)),
      equity: Number((acct.cash + totalMarginUsed + totalUnrealized).toFixed(2)),
      unrealizedPnl: Number(totalUnrealized.toFixed(2)),
      dailyRealizedPnl: Number(acct.dailyRealizedPnl.toFixed(2)),
      tradesToday: acct.tradesToday,
      ordersToday: acct.ordersToday,
      tradingDay: acct.tradingDay,
      killSwitchActive: Boolean(this.riskFirewall.getConfig().kill_switch_active),
      positions: enrichedPositions,
      pendingOrders: [...(acct.pendingOrders || [])].reverse(),
      recentOrders: acct.orders.slice(-30).reverse(),
      analytics
    };
  }

  submitOrder(orderRequest) {
    if (orderRequest.confirmed !== true) {
      throw new Error('Explicit user confirmation (confirmed: true) is required before submitting any order.');
    }

    const targetEnv = String(orderRequest.environment || 'PAPER').toUpperCase();
    if (targetEnv !== 'PAPER') {
      const err = new Error(`PaperBroker only executes PAPER orders; requested environment "${targetEnv}" blocked.`);
      err.code = 'ENVIRONMENT_ISOLATION_VIOLATION';
      err.statusCode = 403;
      throw err;
    }

    if (this.executionController && !orderRequest._forceFill) {
      this.executionController.assertManualOrderAllowed({ environment: 'PAPER' });
    }

    const idempKey = orderRequest.idempotencyKey ? String(orderRequest.idempotencyKey).trim() : null;
    if (idempKey && this.idempotencyMap.has(idempKey)) {
      const cached = this.idempotencyMap.get(idempKey);
      return {
        ...cached,
        idempotentReplay: true,
        portfolio: this.getPortfolio()
      };
    }

    this.db.rolloverPaperDayIfNeeded?.();

    const sym = String(orderRequest.symbol || '').toUpperCase().trim();
    const spec = getSymbolSpec(sym);
    const side = String(orderRequest.side || '').toUpperCase();
    const orderType = String(orderRequest.orderType || 'MARKET').toUpperCase();
    const timeInForce = String(orderRequest.timeInForce || 'GTC').toUpperCase();
    const qty = Number(orderRequest.qty);

    // Server authoritative fill price for client MARKET orders; triggered pending orders (_forceFill) & LIMIT/STOP preserve trigger price
    const liveTick = this.db.getLatestTick(sym);
    const requestedPrice = Number(orderRequest.limitPrice || orderRequest.entryPrice || liveTick?.price);
    let fillPrice = requestedPrice;
    if (orderType === 'MARKET' && !orderRequest._forceFill && liveTick?.price > 0) {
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
      orderType,
      timeInForce,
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
    if (!Array.isArray(acct.pendingOrders)) acct.pendingOrders = [];

    // Check if LIMIT or STOP_MARKET should rest as a WORKING pending order until live mark crosses trigger
    const mark = liveTick?.price;
    const shouldRestPending = mark > 0 && !orderRequest._forceFill && (
      (orderType === 'LIMIT' && ((side === 'BUY' && entryPrice < mark * 0.9995) || (side === 'SELL' && entryPrice > mark * 1.0005))) ||
      (orderType === 'STOP_MARKET' && ((side === 'BUY' && entryPrice > mark * 1.0005) || (side === 'SELL' && entryPrice < mark * 0.9995)))
    );

    if (shouldRestPending) {
      acct.ordersToday += 1;
      const pending = {
        id: `pnd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        symbol: sym,
        side,
        orderType,
        timeInForce,
        qty,
        triggerPrice: entryPrice,
        stopLoss,
        takeProfit,
        source: orderRequest.source || 'MANUAL_DESK',
        fingerprint: check.fingerprint,
        status: 'WORKING_PENDING',
        environment: 'PAPER',
        lifecycle: ['CREATED', 'VALIDATED', 'SUBMITTED', 'ACKNOWLEDGED', 'WORKING_PENDING'],
        createdAt: Date.now()
      };
      acct.pendingOrders.push(pending);
      acct.orders.push({ ...pending, entryPrice });
      this.db.recordAudit?.('PaperBroker', 'ORDER_SUBMITTED_PENDING', { id: pending.id, symbol: sym, orderType, triggerPrice: entryPrice, environment: 'PAPER' });
      this.db._scheduleSnapshotSave?.();
      this.broadcast({ type: 'paper.portfolio', channel: 'status', data: this.getPortfolio() });
      const res = { pendingOrder: pending, portfolio: this.getPortfolio() };
      this._rememberIdempotency(idempKey, { pendingOrder: pending });
      return res;
    }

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
      orderType,
      timeInForce,
      qty,
      entryPrice,
      stopLoss,
      takeProfit,
      source: orderRequest.source || 'MANUAL_DESK',
      fingerprint: check.fingerprint,
      status: 'FILLED_PAPER',
      environment: 'PAPER',
      lifecycle: ['CREATED', 'VALIDATED', 'SUBMITTED', 'ACKNOWLEDGED', 'FILLED_PAPER'],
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
      environment: 'PAPER',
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

    this._rememberIdempotency(idempKey, { order: orderRecord, position });
    return { order: orderRecord, position, portfolio: this.getPortfolio() };
  }

  /**
   * Monitors open paper positions on every live tick and auto-triggers Stop Loss / Take Profit.
   * Avoids double-broadcasting because closePosition() handles portfolio broadcast cleanly.
   */
  onTick(tick) {
    if (!tick) return;
    if (tick.isSynthetic && process.env.NODE_ENV === 'production') return;

    // 1. Evaluate Resting LIMIT / STOP_MARKET Pending Orders
    const pendingList = Array.isArray(this.db.paperAccount?.pendingOrders) ? [...this.db.paperAccount.pendingOrders] : [];
    for (const p of pendingList) {
      if (p.symbol !== tick.symbol) continue;
      const hitLimit = p.orderType === 'LIMIT' && (
        (p.side === 'BUY' && tick.price <= p.triggerPrice) ||
        (p.side === 'SELL' && tick.price >= p.triggerPrice)
      );
      const hitStop = p.orderType === 'STOP_MARKET' && (
        (p.side === 'BUY' && tick.price >= p.triggerPrice) ||
        (p.side === 'SELL' && tick.price <= p.triggerPrice)
      );
      if (hitLimit || hitStop) {
        this.db.paperAccount.pendingOrders = this.db.paperAccount.pendingOrders.filter(x => x.id !== p.id);
        try {
          this.submitOrder({
            symbol: p.symbol,
            side: p.side,
            orderType: 'MARKET',
            qty: p.qty,
            entryPrice: p.triggerPrice,
            stopLoss: p.stopLoss,
            takeProfit: p.takeProfit,
            source: p.source,
            confirmed: true,
            _forceFill: true
          });
        } catch (err) {
          this.db.recordAudit?.('PaperBroker', 'PENDING_ORDER_REJECTED', { id: p.id, symbol: p.symbol, reason: err.message });
        }
      }
    }

    if (!this.db.paperAccount?.positions?.length) return;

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
      environment: pos.environment || 'PAPER',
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

  updatePositionLevels(posId, { stopLoss, takeProfit } = {}) {
    const pos = this.db.paperAccount.positions.find(p => p.id === posId);
    if (!pos) throw new Error('Position not found');
    const spec = getSymbolSpec(pos.symbol);

    if (stopLoss !== undefined && stopLoss !== null && stopLoss !== '') {
      const sl = Number(stopLoss);
      if (!Number.isFinite(sl) || sl <= 0) throw new Error('Invalid stopLoss value');
      if (pos.side === 'BUY' && sl >= pos.entryPrice) throw new Error('BUY stopLoss must stay below entry');
      if (pos.side === 'SELL' && sl <= pos.entryPrice) throw new Error('SELL stopLoss must stay above entry');
      pos.stopLoss = Number(sl.toFixed(spec.pricePrecision));
      pos.slMoved = true;
    }
    if (takeProfit !== undefined && takeProfit !== null && takeProfit !== '') {
      const tp = Number(takeProfit);
      if (!Number.isFinite(tp) || tp <= 0) throw new Error('Invalid takeProfit value');
      if (pos.side === 'BUY' && tp <= pos.entryPrice) throw new Error('BUY takeProfit must stay above entry');
      if (pos.side === 'SELL' && tp >= pos.entryPrice) throw new Error('SELL takeProfit must stay below entry');
      pos.takeProfit = Number(tp.toFixed(spec.pricePrecision));
    }

    this.db.recordAudit?.('PaperBroker', 'MODIFY_POSITION_LEVELS', { posId, symbol: pos.symbol, stopLoss: pos.stopLoss, takeProfit: pos.takeProfit });
    this.db._scheduleSnapshotSave?.();
    this.broadcast({ type: 'paper.portfolio', channel: 'status', data: this.getPortfolio() });
    return { position: pos, portfolio: this.getPortfolio() };
  }

  partialClosePosition(posId, fraction = 0.5) {
    const frac = Math.min(0.95, Math.max(0.1, Number(fraction) || 0.5));
    const acct = this.db.paperAccount;
    const pos = acct.positions.find(p => p.id === posId);
    if (!pos) throw new Error('Position not found');

    const closeQty = Number((pos.qty * frac).toFixed(6));
    if (closeQty <= 0 || closeQty >= pos.qty) {
      return this.closePosition(posId, null, 'MANUAL_FULL_CLOSE');
    }

    const spec = getSymbolSpec(pos.symbol);
    const tick = this.db.getLatestTick(pos.symbol);
    const exitPrice = Number((tick?.price || pos.entryPrice).toFixed(spec.pricePrecision));
    const diff = pos.side === 'BUY' ? (exitPrice - pos.entryPrice) : (pos.entryPrice - exitPrice);
    const usdPerQuote = getQuoteToUsdRate(spec, exitPrice, this.db);
    const realizedPnl = Number((diff * closeQty * spec.contractSize * usdPerQuote).toFixed(2));
    const stopDist = pos.initialRiskPerUnit || (pos.stopLoss ? Math.abs(pos.entryPrice - pos.stopLoss) : null);
    const rMultiple = stopDist && stopDist > 0 ? Number((diff / stopDist).toFixed(2)) : null;

    const releasedMargin = Number((pos.marginUsed * frac).toFixed(2));
    pos.qty = Number((pos.qty - closeQty).toFixed(6));
    pos.marginUsed = Number((pos.marginUsed - releasedMargin).toFixed(2));
    acct.cash = Number((acct.cash + releasedMargin + realizedPnl).toFixed(2));
    acct.dailyRealizedPnl = Number((acct.dailyRealizedPnl + realizedPnl).toFixed(2));

    const partialTrade = {
      symbol: pos.symbol,
      side: pos.side,
      entryPrice: pos.entryPrice,
      exitPrice,
      stopLoss: pos.initialStopLoss ?? pos.stopLoss,
      takeProfit: pos.takeProfit,
      lots: closeQty,
      pnl: realizedPnl,
      rMultiple,
      source: pos.source || 'PAPER',
      environment: pos.environment || 'PAPER',
      notes: `Partial scale-out (${Math.round(frac * 100)}%)`,
      closedAt: Date.now()
    };
    if (this.journalService) partialTrade.quality = this.journalService.evaluateTradeQuality(partialTrade);
    this.db.saveTrade(partialTrade);
    this.db._scheduleSnapshotSave?.();
    this.broadcast({ type: 'paper.portfolio', channel: 'status', data: this.getPortfolio() });
    return { partialQty: closeQty, realizedPnl, portfolio: this.getPortfolio() };
  }

  cancelPendingOrder(orderId) {
    const acct = this.db.paperAccount;
    if (!Array.isArray(acct.pendingOrders)) return false;
    const before = acct.pendingOrders.length;
    acct.pendingOrders = acct.pendingOrders.filter(p => p.id !== orderId);
    const removed = acct.pendingOrders.length < before;
    if (removed) {
      this.db.recordAudit?.('PaperBroker', 'PENDING_ORDER_CANCELLED', { orderId });
      this.db._scheduleSnapshotSave?.();
      this.broadcast({ type: 'paper.portfolio', channel: 'status', data: this.getPortfolio() });
    }
    return removed;
  }

  reconcilePositions() {
    const acct = this.db.paperAccount;
    const usedMarginSum = acct.positions.reduce((s, p) => s + (p.marginUsed || 0), 0);
    const expectedMinCash = 0;
    const status = acct.cash >= expectedMinCash ? 'RECONCILED' : 'MARGIN_WARNING';
    this.db.recordAudit?.('PaperBroker', 'POSITION_RECONCILIATION', {
      status,
      openPositions: acct.positions.length,
      pendingOrders: acct.pendingOrders?.length || 0,
      cash: acct.cash,
      usedMargin: Number(usedMarginSum.toFixed(2))
    });
    return {
      status,
      timestamp: Date.now(),
      openPositions: acct.positions.length,
      pendingOrders: acct.pendingOrders?.length || 0,
      cash: Number(acct.cash.toFixed(2)),
      usedMargin: Number(usedMarginSum.toFixed(2))
    };
  }

  flattenAll() {
    const ids = this.db.paperAccount.positions.map(p => p.id);
    const closed = [];
    for (let i = 0; i < ids.length; i++) {
      closed.push(this.closePosition(ids[i], null, 'FLATTEN_ALL', { broadcast: i === ids.length - 1 }));
    }
    return { closedCount: closed.length, portfolio: this.getPortfolio() };
  }

  emergencyKillSwitch(reason = 'OPERATOR_EMERGENCY_STOP') {
    this.riskFirewall.updateConfig({ kill_switch_active: true });
    const flattened = this.flattenAll();
    this.db.recordAudit?.('RiskFirewall', 'EMERGENCY_KILL_SWITCH_ACTIVATED', { reason, closedCount: flattened.closedCount });
    this.db._scheduleSnapshotSave?.();
    this.broadcast({ type: 'risk.kill_switch', channel: 'status', data: { active: true, reason, closedCount: flattened.closedCount } });
    return { active: true, reason, ...flattened };
  }
}
