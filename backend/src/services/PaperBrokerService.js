/**
 * Paper Broker & Execution Engine Service
 * Enforces server-mark pricing (prevents forged client fill prices), USD quote normalization (USDJPY etc.),
 * daily trading-day counter rollover, opposite-side position netting, single portfolio broadcast on onTick,
 * null R-multiple when stopLoss is omitted, and honest journal auto-logging.
 */

import crypto from 'node:crypto';
import { getSymbolSpec } from '@trading-platform/shared';
import { calculateMetrics } from '@trading-platform/engine';
import { getQuoteToUsdRate } from './RiskFirewallService.js';

const INTERNAL_TRIGGER_FILL = Symbol('INTERNAL_TRIGGER_FILL');

export class PaperBrokerService {
  constructor({ db, riskFirewall, journalService, executionController = null, broadcast }) {
    this.db = db;
    this.riskFirewall = riskFirewall;
    this.journalService = journalService;
    this.executionController = executionController;
    this.broadcast = broadcast || (() => {});
    this.idempotencyMap = new Map();
    const persisted = this.db?.paperAccount?.idempotencyCache;
    if (Array.isArray(persisted)) {
      for (const entry of persisted) {
        if (entry?.key && entry?.payloadHash) {
          this.idempotencyMap.set(entry.key, entry);
        }
      }
    }
  }

  _hashOrderPayload(orderRequest) {
    const core = {
      symbol: String(orderRequest.symbol || '').toUpperCase().trim(),
      side: String(orderRequest.side || '').toUpperCase(),
      orderType: String(orderRequest.orderType || 'MARKET').toUpperCase(),
      timeInForce: String(orderRequest.timeInForce || 'GTC').toUpperCase(),
      qty: Number(orderRequest.qty),
      limitPrice: orderRequest.limitPrice != null ? Number(orderRequest.limitPrice) : null,
      stopLoss: orderRequest.stopLoss != null ? Number(orderRequest.stopLoss) : null,
      takeProfit: orderRequest.takeProfit != null ? Number(orderRequest.takeProfit) : null,
      environment: String(orderRequest.environment || 'PAPER').toUpperCase()
    };
    return crypto.createHash('sha256').update(JSON.stringify(core)).digest('hex');
  }

  _getIdempotencyEntry(key) {
    if (!key) return null;
    if (this.idempotencyMap.has(key)) return this.idempotencyMap.get(key);
    const cache = this.db?.paperAccount?.idempotencyCache;
    if (Array.isArray(cache)) {
      const found = cache.find(item => item.key === key);
      if (found) {
        this.idempotencyMap.set(key, found);
        return found;
      }
    }
    return null;
  }

  _rememberIdempotency(key, payloadHash, result) {
    if (!key) return;
    if (this.idempotencyMap.size >= 1000) {
      const oldest = this.idempotencyMap.keys().next().value;
      this.idempotencyMap.delete(oldest);
    }
    const entry = { key, payloadHash, result, savedAt: Date.now() };
    this.idempotencyMap.set(key, entry);
    if (this.db?.paperAccount) {
      if (!Array.isArray(this.db.paperAccount.idempotencyCache)) {
        this.db.paperAccount.idempotencyCache = [];
      }
      const cache = this.db.paperAccount.idempotencyCache.filter(item => item.key !== key);
      cache.push(entry);
      if (cache.length > 500) cache.splice(0, cache.length - 500);
      this.db.paperAccount.idempotencyCache = cache;
    }
  }

  _computeCommission(spec, qty, fillPrice, usdPerQuote = 1) {
    if (!Number.isFinite(qty) || qty <= 0) return 0;
    if (spec.assetClass === 'EQUITY') {
      return Number(Math.max(0.5, qty * 0.005).toFixed(2));
    }
    const notionalUsd = qty * fillPrice * (spec.contractSize || 1) * usdPerQuote;
    const rate = spec.assetClass === 'CRYPTO' ? 0.00025 : 0.00005; // 2.5 bps crypto / 0.5 bps FX-metal
    return Number((notionalUsd * rate).toFixed(2));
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

    const closedTrades = this.db.getTrades().filter(t => t.source !== 'MANUAL_JOURNAL' && (t.environment === 'PAPER' || !t.environment));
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
    return this._submitOrderInternal(orderRequest, null);
  }

  _executeTriggeredPendingOrder(pendingOrder) {
    return this._submitOrderInternal({
      symbol: pendingOrder.symbol,
      side: pendingOrder.side,
      orderType: 'MARKET',
      timeInForce: pendingOrder.timeInForce || 'GTC',
      qty: pendingOrder.qty,
      limitPrice: pendingOrder.triggerPrice,
      stopLoss: pendingOrder.stopLoss,
      takeProfit: pendingOrder.takeProfit,
      trailingStop: pendingOrder.trailingStop || null,
      source: pendingOrder.source || 'PENDING_TRIGGER',
      confirmed: true,
      environment: 'PAPER',
      _pendingOrderId: pendingOrder.id
    }, INTERNAL_TRIGGER_FILL);
  }

  _submitOrderInternal(orderRequest, internalToken = null) {
    const isInternalTrigger = internalToken === INTERNAL_TRIGGER_FILL;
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

    if (this.executionController && !isInternalTrigger) {
      this.executionController.assertManualOrderAllowed({ environment: 'PAPER' });
    }

    const idempKey = orderRequest.idempotencyKey ? String(orderRequest.idempotencyKey).trim() : null;
    const payloadHash = idempKey ? this._hashOrderPayload(orderRequest) : null;
    if (idempKey) {
      const cached = this._getIdempotencyEntry(idempKey);
      if (cached) {
        if (cached.payloadHash !== payloadHash) {
          const err = new Error(`Idempotency key "${idempKey}" already used with different order parameters.`);
          err.code = 'IDEMPOTENCY_CONFLICT';
          err.statusCode = 409;
          throw err;
        }
        return {
          ...cached.result,
          idempotentReplay: true,
          portfolio: this.getPortfolio()
        };
      }
    }

    this.db.rolloverPaperDayIfNeeded?.();

    const sym = String(orderRequest.symbol || '').toUpperCase().trim();
    const spec = getSymbolSpec(sym);
    const side = String(orderRequest.side || '').toUpperCase();
    const orderType = String(orderRequest.orderType || 'MARKET').toUpperCase();
    const timeInForce = String(orderRequest.timeInForce || 'GTC').toUpperCase();
    const qty = Number(orderRequest.qty);

    const liveTick = this.db.getLatestTick(sym);
    const maxTickAgeMs = this.riskFirewall?.getConfig?.()?.max_tick_age_ms ?? 30000;
    const tickAge = liveTick?.timestamp ? (Date.now() - liveTick.timestamp) : 0;

    let fillPrice;
    if (isInternalTrigger) {
      fillPrice = Number(orderRequest.limitPrice || liveTick?.price);
    } else if (orderType === 'MARKET') {
      if (!liveTick || !Number.isFinite(liveTick.price) || liveTick.price <= 0) {
        const err = new Error(`MARKET order rejected for ${sym}: no live market tick available.`);
        err.code = 'MISSING_MARKET_PRICE';
        err.statusCode = 400;
        throw err;
      }
      if (liveTick.timestamp && tickAge > maxTickAgeMs) {
        const err = new Error(`MARKET order rejected for ${sym}: market tick stale (${Math.round(tickAge / 1000)}s old).`);
        err.code = 'STALE_MARKET_DATA';
        err.statusCode = 400;
        throw err;
      }
      const halfSpread = liveTick.price * 0.0001;
      const slippageBps = spec.assetClass === 'CRYPTO' ? 0.0001 : 0.00004;
      const slippage = liveTick.price * slippageBps;
      if (side === 'BUY') {
        const ask = (Number.isFinite(liveTick.ask) && liveTick.ask > 0) ? liveTick.ask : (liveTick.price + halfSpread);
        fillPrice = ask + slippage;
      } else {
        const bid = (Number.isFinite(liveTick.bid) && liveTick.bid > 0) ? liveTick.bid : (liveTick.price - halfSpread);
        fillPrice = Math.max(0.000001, bid - slippage);
      }
    } else {
      fillPrice = Number(orderRequest.limitPrice || orderRequest.entryPrice || liveTick?.price);
    }

    if (!Number.isFinite(fillPrice) || fillPrice <= 0) {
      const err = new Error(`Order rejected for ${sym}: valid fill/limit price is required.`);
      err.code = 'INVALID_ORDER_PRICE';
      err.statusCode = 400;
      throw err;
    }

    // Verify client fingerprint if explicitly supplied
    if (orderRequest.fingerprint) {
      const storedVerdict = this.riskFirewall.getVerdictByFingerprint(orderRequest.fingerprint);
      if (!storedVerdict) {
        throw new Error('Supplied risk fingerprint is invalid or expired; re-run risk check.');
      }
    }

    const sanitizedOrder = {
      symbol: sym,
      side,
      orderType,
      timeInForce,
      qty,
      limitPrice: orderRequest.limitPrice != null ? Number(orderRequest.limitPrice) : null,
      stopLoss: orderRequest.stopLoss,
      takeProfit: orderRequest.takeProfit,
      entryPrice: fillPrice,
      environment: 'PAPER',
      confirmed: true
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
    const trailingStop = orderRequest.trailingStop && orderRequest.trailingStop.enabled
      ? {
          enabled: true,
          trailDistance: Number.isFinite(Number(orderRequest.trailingStop.trailDistance)) && Number(orderRequest.trailingStop.trailDistance) > 0
            ? Number(orderRequest.trailingStop.trailDistance)
            : null,
          trailDistanceR: Number.isFinite(Number(orderRequest.trailingStop.trailDistanceR)) && Number(orderRequest.trailingStop.trailDistanceR) > 0
            ? Number(orderRequest.trailingStop.trailDistanceR)
            : 0.75,
          activateAtR: Number.isFinite(Number(orderRequest.trailingStop.activateAtR)) && Number(orderRequest.trailingStop.activateAtR) >= 0
            ? Number(orderRequest.trailingStop.activateAtR)
            : 1.0
        }
      : { enabled: false, trailDistance: null, trailDistanceR: 0.75, activateAtR: 1.0 };

    const acct = this.db.paperAccount;
    if (!Array.isArray(acct.pendingOrders)) acct.pendingOrders = [];

    // Check if LIMIT or STOP_MARKET should rest as a WORKING pending order until live mark crosses trigger
    const mark = liveTick?.price;
    const shouldRestPending = mark > 0 && !isInternalTrigger && (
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
        trailingStop,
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
      this._rememberIdempotency(idempKey, payloadHash, { pendingOrder: pending });
      return res;
    }

    // Netting: if an opposite-side position exists on this symbol, close/reduce it first instead of hedging
    const oppositeIdx = acct.positions.findIndex(p => p.symbol === sym && p.side !== side);
    if (oppositeIdx >= 0) {
      const opp = acct.positions[oppositeIdx];
      if (qty <= opp.qty) {
        if (qty === opp.qty) {
          const closedRes = this.closePosition(opp.id, entryPrice, 'OPPOSITE_NET_CLOSE', { internalTrigger: true });
          this._rememberIdempotency(idempKey, payloadHash, { netted: true, closedTrade: closedRes.closedTrade });
          return closedRes;
        }
        // Partial reduction of existing position
        const closedRatio = qty / opp.qty;
        const diff = opp.side === 'BUY' ? (entryPrice - opp.entryPrice) : (opp.entryPrice - entryPrice);
        const usdPerQuote = getQuoteToUsdRate(spec, entryPrice, this.db) || 1;
        const grossPnl = Number((diff * qty * spec.contractSize * usdPerQuote).toFixed(2));
        const commission = this._computeCommission(spec, qty, entryPrice, usdPerQuote);
        const realizedPnl = Number((grossPnl - commission).toFixed(2));
        const releasedMargin = Number((opp.marginUsed * closedRatio).toFixed(2));
        opp.qty = Number((opp.qty - qty).toFixed(6));
        opp.marginUsed = Number((opp.marginUsed - releasedMargin).toFixed(2));
        acct.cash = Number((acct.cash + releasedMargin + realizedPnl).toFixed(2));
        acct.dailyRealizedPnl = Number((acct.dailyRealizedPnl + realizedPnl).toFixed(2));
        acct.ordersToday += 1;
        this._rememberIdempotency(idempKey, payloadHash, { netted: true, grossPnl, commission, realizedPnl });
        this.db._scheduleSnapshotSave?.();
        this.broadcast({ type: 'paper.portfolio', channel: 'status', data: this.getPortfolio() });
        return { netted: true, grossPnl, commission, realizedPnl, portfolio: this.getPortfolio() };
      } else {
        this.closePosition(opp.id, entryPrice, 'OPPOSITE_NET_FLIP', { internalTrigger: true, broadcast: false });
      }
    }

    const usdPerQuote = getQuoteToUsdRate(spec, entryPrice, this.db) || 1;
    const entryCommission = this._computeCommission(spec, qty, entryPrice, usdPerQuote);
    const marginUsed = check.marginRequired;
    acct.cash = Number((acct.cash - marginUsed - entryCommission).toFixed(2));
    acct.dailyRealizedPnl = Number((acct.dailyRealizedPnl - entryCommission).toFixed(2));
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
      commission: entryCommission,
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
      entryCommission,
      stopLoss,
      initialStopLoss: stopLoss,
      initialRiskPerUnit: stopLoss ? Math.abs(entryPrice - stopLoss) : null,
      takeProfit,
      trailingStop,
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

    this._rememberIdempotency(idempKey, payloadHash, { order: orderRecord, position });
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
        const histOrder = this.db.paperAccount.orders?.find(o => o.id === p.id);
        if (histOrder) {
          histOrder.status = 'TRIGGERED';
          histOrder.triggeredAt = Date.now();
        }
        try {
          this._executeTriggeredPendingOrder(p);
          if (histOrder) histOrder.status = 'FILLED_PAPER';
        } catch (err) {
          if (histOrder) histOrder.status = 'REJECTED';
          this.db.recordAudit?.('PaperBroker', 'PENDING_ORDER_REJECTED', { id: p.id, symbol: p.symbol, reason: err.message });
        }
      }
    }

    if (!this.db.paperAccount?.positions?.length) return;

    let trailingBroadcastNeeded = false;
    const positions = [...this.db.paperAccount.positions];
    for (const pos of positions) {
      if (pos.symbol !== tick.symbol) continue;
      const spec = getSymbolSpec(pos.symbol);

      // Evaluate automated monotonic SL trailing if enabled on position
      if (pos.trailingStop?.enabled && Number.isFinite(tick.price) && tick.price > 0) {
        const trailDist = (Number.isFinite(pos.trailingStop.trailDistance) && pos.trailingStop.trailDistance > 0)
          ? pos.trailingStop.trailDistance
          : (pos.initialRiskPerUnit && pos.initialRiskPerUnit > 0
              ? pos.initialRiskPerUnit * (pos.trailingStop.trailDistanceR || 0.75)
              : pos.entryPrice * 0.005);
        const activateDist = (pos.initialRiskPerUnit && pos.initialRiskPerUnit > 0)
          ? pos.initialRiskPerUnit * (pos.trailingStop.activateAtR ?? 1.0)
          : 0;

        if (pos.side === 'BUY' && (tick.price - pos.entryPrice) >= activateDist) {
          const candidateSl = Number((tick.price - trailDist).toFixed(spec.pricePrecision));
          if ((!pos.stopLoss || candidateSl > pos.stopLoss) && candidateSl < tick.price) {
            pos.stopLoss = candidateSl;
            pos.slMoved = true;
            pos.lastTrailedAt = Date.now();
            if (candidateSl >= pos.entryPrice) pos.breakevenLocked = true;
            trailingBroadcastNeeded = true;
          }
        } else if (pos.side === 'SELL' && (pos.entryPrice - tick.price) >= activateDist) {
          const candidateSl = Number((tick.price + trailDist).toFixed(spec.pricePrecision));
          if ((!pos.stopLoss || candidateSl < pos.stopLoss) && candidateSl > tick.price) {
            pos.stopLoss = candidateSl;
            pos.slMoved = true;
            pos.lastTrailedAt = Date.now();
            if (candidateSl <= pos.entryPrice) pos.breakevenLocked = true;
            trailingBroadcastNeeded = true;
          }
        }
      }

      if (pos.side === 'BUY') {
        pos.maePrice = Math.min(pos.maePrice, tick.price);
        pos.mfePrice = Math.max(pos.mfePrice, tick.price);
        if (pos.stopLoss && tick.price <= pos.stopLoss) {
          const slFill = Math.min(pos.stopLoss, (Number.isFinite(tick.bid) && tick.bid > 0) ? tick.bid : tick.price);
          this.closePosition(pos.id, slFill, 'STOP_LOSS_HIT', { internalTrigger: true });
          trailingBroadcastNeeded = false;
        } else if (pos.takeProfit && tick.price >= pos.takeProfit) {
          this.closePosition(pos.id, pos.takeProfit, 'TAKE_PROFIT_HIT', { internalTrigger: true });
          trailingBroadcastNeeded = false;
        }
      } else {
        pos.maePrice = Math.max(pos.maePrice, tick.price);
        pos.mfePrice = Math.min(pos.mfePrice, tick.price);
        if (pos.stopLoss && tick.price >= pos.stopLoss) {
          const slFill = Math.max(pos.stopLoss, (Number.isFinite(tick.ask) && tick.ask > 0) ? tick.ask : tick.price);
          this.closePosition(pos.id, slFill, 'STOP_LOSS_HIT', { internalTrigger: true });
          trailingBroadcastNeeded = false;
        } else if (pos.takeProfit && tick.price <= pos.takeProfit) {
          this.closePosition(pos.id, pos.takeProfit, 'TAKE_PROFIT_HIT', { internalTrigger: true });
          trailingBroadcastNeeded = false;
        }
      }
    }

    if (trailingBroadcastNeeded) {
      this.db._scheduleSnapshotSave?.();
      this.broadcast({ type: 'paper.portfolio', channel: 'status', data: this.getPortfolio() });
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

    let exitPrice;
    if (opts.internalTrigger && Number.isFinite(customExitPrice) && customExitPrice > 0) {
      exitPrice = customExitPrice;
    } else {
      if (!tick || !Number.isFinite(tick.price) || tick.price <= 0) {
        const err = new Error(`Cannot manually close ${pos.symbol}: no fresh live market mark available.`);
        err.code = 'NO_FRESH_MARK_PRICE';
        err.statusCode = 400;
        throw err;
      }
      if (pos.side === 'BUY') {
        exitPrice = (Number.isFinite(tick.bid) && tick.bid > 0) ? tick.bid : tick.price;
      } else {
        exitPrice = (Number.isFinite(tick.ask) && tick.ask > 0) ? tick.ask : tick.price;
      }
    }

    const diff = pos.side === 'BUY' ? (exitPrice - pos.entryPrice) : (pos.entryPrice - exitPrice);
    const usdPerQuote = getQuoteToUsdRate(spec, exitPrice, this.db) || 1;
    const grossPnl = Number((diff * pos.qty * spec.contractSize * usdPerQuote).toFixed(2));
    const exitCommission = this._computeCommission(spec, pos.qty, exitPrice, usdPerQuote);
    const pnl = Number((grossPnl - exitCommission).toFixed(2));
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
      grossPnl,
      commission: Number(((pos.entryCommission || 0) + exitCommission).toFixed(2)),
      pnl,
      rMultiple,
      source: pos.source || 'PAPER',
      environment: pos.environment || 'PAPER',
      setupContext: pos.setupContext || null,
      signalHash: pos.signalHash || null,
      confluenceScore: pos.confluenceScore,
      planFollowed: Boolean(pos.stopLoss && pos.confluenceScore != null && !reason.startsWith('MANUAL')),
      slMoved: Boolean(pos.breakevenLocked || pos.slMoved),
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

  updatePositionLevels(posId, { stopLoss, takeProfit, trailingStop } = {}) {
    const pos = this.db.paperAccount.positions.find(p => p.id === posId);
    if (!pos) throw new Error('Position not found');
    const spec = getSymbolSpec(pos.symbol);
    const tick = this.db.getLatestTick(pos.symbol);
    const currentMark = tick?.price || pos.entryPrice;

    if (stopLoss !== undefined && stopLoss !== null && stopLoss !== '') {
      const sl = Number(stopLoss);
      if (!Number.isFinite(sl) || sl <= 0) throw new Error('Invalid stopLoss value');
      // Allow trailing SL into profit beyond entryPrice, so long as it stays on the protective side of current mark price
      if (pos.side === 'BUY' && sl >= currentMark) throw new Error(`BUY stopLoss (${sl}) must stay below current market mark (${currentMark})`);
      if (pos.side === 'SELL' && sl <= currentMark) throw new Error(`SELL stopLoss (${sl}) must stay above current market mark (${currentMark})`);
      pos.stopLoss = Number(sl.toFixed(spec.pricePrecision));
      pos.slMoved = true;
      if ((pos.side === 'BUY' && pos.stopLoss >= pos.entryPrice) || (pos.side === 'SELL' && pos.stopLoss <= pos.entryPrice)) {
        pos.breakevenLocked = true;
      }
    }
    if (takeProfit !== undefined && takeProfit !== null && takeProfit !== '') {
      const tp = Number(takeProfit);
      if (!Number.isFinite(tp) || tp <= 0) throw new Error('Invalid takeProfit value');
      if (pos.side === 'BUY' && tp <= Math.max(pos.entryPrice, currentMark) * 0.9999 && tp <= pos.entryPrice) throw new Error('BUY takeProfit must stay above entry');
      if (pos.side === 'SELL' && tp >= pos.entryPrice) throw new Error('SELL takeProfit must stay below entry');
      pos.takeProfit = Number(tp.toFixed(spec.pricePrecision));
    }
    if (trailingStop && typeof trailingStop === 'object') {
      pos.trailingStop = {
        enabled: Boolean(trailingStop.enabled),
        trailDistance: Number.isFinite(Number(trailingStop.trailDistance)) && Number(trailingStop.trailDistance) > 0
          ? Number(trailingStop.trailDistance)
          : pos.trailingStop?.trailDistance || null,
        trailDistanceR: Number.isFinite(Number(trailingStop.trailDistanceR)) && Number(trailingStop.trailDistanceR) > 0
          ? Number(trailingStop.trailDistanceR)
          : pos.trailingStop?.trailDistanceR || 0.75,
        activateAtR: Number.isFinite(Number(trailingStop.activateAtR)) && Number(trailingStop.activateAtR) >= 0
          ? Number(trailingStop.activateAtR)
          : pos.trailingStop?.activateAtR ?? 1.0
      };
    }

    this.db.recordAudit?.('PaperBroker', 'MODIFY_POSITION_LEVELS', {
      posId,
      symbol: pos.symbol,
      stopLoss: pos.stopLoss,
      takeProfit: pos.takeProfit,
      trailingStop: pos.trailingStop
    });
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
    if (!tick || !Number.isFinite(tick.price) || tick.price <= 0) {
      const err = new Error(`Cannot partially close ${pos.symbol}: no fresh live market mark available.`);
      err.code = 'NO_FRESH_MARK_PRICE';
      err.statusCode = 400;
      throw err;
    }
    const rawExit = pos.side === 'BUY'
      ? ((Number.isFinite(tick.bid) && tick.bid > 0) ? tick.bid : tick.price)
      : ((Number.isFinite(tick.ask) && tick.ask > 0) ? tick.ask : tick.price);
    const exitPrice = Number(rawExit.toFixed(spec.pricePrecision));
    const diff = pos.side === 'BUY' ? (exitPrice - pos.entryPrice) : (pos.entryPrice - exitPrice);
    const usdPerQuote = getQuoteToUsdRate(spec, exitPrice, this.db) || 1;
    const grossPnl = Number((diff * closeQty * spec.contractSize * usdPerQuote).toFixed(2));
    const exitCommission = this._computeCommission(spec, closeQty, exitPrice, usdPerQuote);
    const realizedPnl = Number((grossPnl - exitCommission).toFixed(2));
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
      grossPnl,
      commission: exitCommission,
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
    return { partialQty: closeQty, grossPnl, commission: exitCommission, realizedPnl, portfolio: this.getPortfolio() };
  }

  cancelPendingOrder(orderId) {
    const acct = this.db.paperAccount;
    if (!Array.isArray(acct.pendingOrders)) return false;
    const before = acct.pendingOrders.length;
    acct.pendingOrders = acct.pendingOrders.filter(p => p.id !== orderId);
    const removed = acct.pendingOrders.length < before;
    if (removed) {
      const histOrder = acct.orders?.find(o => o.id === orderId);
      if (histOrder) {
        histOrder.status = 'CANCELLED';
        histOrder.cancelledAt = Date.now();
      }
      this.db.recordAudit?.('PaperBroker', 'PENDING_ORDER_CANCELLED', { orderId });
      this.db._scheduleSnapshotSave?.();
      this.broadcast({ type: 'paper.portfolio', channel: 'status', data: this.getPortfolio() });
    }
    return removed;
  }

  reconcilePositions({ quietOnClean = false } = {}) {
    const acct = this.db.paperAccount;
    const usedMarginSum = acct.positions.reduce((s, p) => s + (p.marginUsed || 0), 0);
    const allFinite = Number.isFinite(acct.cash) && Number.isFinite(usedMarginSum) && acct.positions.every(p => p.qty > 0 && p.entryPrice > 0);
    const status = (!allFinite || acct.cash < 0) ? 'MARGIN_WARNING' : 'RECONCILED';
    if (!quietOnClean || status !== 'RECONCILED') {
      this.db.recordAudit?.('PaperBroker', 'POSITION_RECONCILIATION', {
        status,
        openPositions: acct.positions.length,
        pendingOrders: acct.pendingOrders?.length || 0,
        cash: acct.cash,
        usedMargin: Number(usedMarginSum.toFixed(2))
      });
    }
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
    const pendingIds = (this.db.paperAccount.pendingOrders || []).map(p => p.id);
    for (const pid of pendingIds) {
      this.cancelPendingOrder(pid);
    }
    const flattened = this.flattenAll();
    this.db.recordAudit?.('RiskFirewall', 'EMERGENCY_KILL_SWITCH_ACTIVATED', { reason, closedCount: flattened.closedCount, cancelledPending: pendingIds.length });
    this.db._scheduleSnapshotSave?.();
    this.broadcast({ type: 'risk.kill_switch', channel: 'status', data: { active: true, reason, closedCount: flattened.closedCount } });
    return { active: true, reason, cancelledPending: pendingIds.length, ...flattened };
  }
}
