/**
 * Paper Broker & Execution Engine Service
 * Enforces server-mark pricing (prevents forged client fill prices), USD quote normalization (USDJPY etc.),
 * daily trading-day counter rollover, opposite-side position netting, single portfolio broadcast on onTick,
 * null R-multiple when stopLoss is omitted, and honest journal auto-logging.
 */

import crypto from 'node:crypto';
import { getSymbolSpec, getCommissionSchedule } from '@trading-platform/shared';
import { calculateMetrics } from '@trading-platform/engine';
import { getQuoteToUsdRate } from './RiskFirewallService.js';

const INTERNAL_TRIGGER_FILL = Symbol('INTERNAL_TRIGGER_FILL');

function snapPriceToTick(price, spec) {
  if (!Number.isFinite(price) || price <= 0) return null;
  const prec = spec?.pricePrecision ?? 2;
  const tickSize = spec?.tickSize;
  const snapped = (Number.isFinite(tickSize) && tickSize > 0)
    ? Math.round(price / tickSize) * tickSize
    : price;
  return Number(snapped.toFixed(prec));
}

export class PaperBrokerService {
  constructor({ db, riskFirewall, journalService, executionController = null, broadcast }) {
    this.db = db;
    this.riskFirewall = riskFirewall;
    this.journalService = journalService;
    this.executionController = executionController;
    this.broadcast = broadcast || (() => {});
    this.idempotencyMap = new Map();
    this.restoreFromDb();
  }

  restoreFromDb() {
    this.idempotencyMap.clear();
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

  _requireQuoteToUsdRate(spec, price) {
    const rate = getQuoteToUsdRate(spec, price, this.db);
    if (!Number.isFinite(rate) || rate <= 0) {
      const err = new Error(`MISSING_FX_CROSS_RATE: Missing live USD conversion tick for ${spec.quoteCurrency} quote pair (${spec.symbol}).`);
      err.code = 'MISSING_FX_CROSS_RATE';
      err.statusCode = 400;
      throw err;
    }
    return rate;
  }

  _computeCommission(spec, qty, fillPrice, usdPerQuote = 1) {
    if (!Number.isFinite(qty) || qty <= 0) return 0;
    const sched = getCommissionSchedule(spec);
    if (sched.mode === 'PER_UNIT') {
      return Number(Math.max(sched.minUsd || 0, qty * (sched.usdPerUnit || 0)).toFixed(2));
    }
    const notionalUsd = qty * fillPrice * (spec.contractSize || 1) * usdPerQuote;
    return Number(Math.max(sched.minUsd || 0, notionalUsd * ((sched.rateBps || 0) / 10000)).toFixed(2));
  }

  getAccountSnapshot() {
    return this.db.paperAccount;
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
    const equity = Number((acct.cash + totalMarginUsed + totalUnrealized).toFixed(2));
    acct.intradayHighEquity = Math.max(Number(acct.intradayHighEquity) || acct.startingBalance || equity, equity);

    return {
      environment: 'PAPER',
      activeExecutionEnv: this.executionController?.environment || 'PAPER',
      startingBalance: acct.startingBalance,
      cash: Number(acct.cash.toFixed(2)),
      equity,
      intradayHighEquity: Number((acct.intradayHighEquity || equity).toFixed(2)),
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

  _executeTriggeredPendingOrder(pendingOrder, triggerTick = null) {
    return this._submitOrderInternal({
      symbol: pendingOrder.symbol,
      side: pendingOrder.side,
      orderType: 'MARKET',
      timeInForce: pendingOrder.timeInForce || 'GTC',
      qty: pendingOrder.qty,
      limitPrice: pendingOrder.limitPrice ?? pendingOrder.triggerPrice,
      triggerPrice: pendingOrder.triggerPrice,
      stopLoss: pendingOrder.stopLoss,
      takeProfit: pendingOrder.takeProfit,
      trailingStop: pendingOrder.trailingStop || null,
      bracket: pendingOrder.bracket || null,
      strategyId: pendingOrder.strategyId || null,
      source: pendingOrder.source || 'PENDING_TRIGGER',
      confirmed: true,
      environment: 'PAPER',
      _pendingOrderId: pendingOrder.id,
      _triggerOrderType: pendingOrder.orderType,
      _triggerTick: triggerTick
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
        if (cached.status === 'IN_FLIGHT') {
          const err = new Error(`Order with idempotencyKey "${idempKey}" is currently in flight.`);
          err.code = 'IDEMPOTENCY_IN_FLIGHT';
          err.statusCode = 409;
          throw err;
        }
        if (cached.payloadHash !== payloadHash) {
          const err = new Error(`Idempotency key "${idempKey}" already used with different order parameters.`);
          err.code = 'IDEMPOTENCY_CONFLICT';
          err.statusCode = 409;
          throw err;
        }
        const livePos = cached.result?.position?.id
          ? (this.db.paperAccount.positions.find(p => p.id === cached.result.position.id) || null)
          : null;
        return {
          ...cached.result,
          idempotentReplay: true,
          currentPosition: livePos,
          portfolio: this.getPortfolio()
        };
      }
      this.idempotencyMap.set(idempKey, { key: idempKey, payloadHash, status: 'IN_FLIGHT' });
    }

    try {
      this.db.rolloverPaperDayIfNeeded?.();

      const sym = String(orderRequest.symbol || '').toUpperCase().trim();
      const spec = getSymbolSpec(sym);
      const side = String(orderRequest.side || '').toUpperCase();
      const orderType = String(orderRequest.orderType || 'MARKET').toUpperCase();
      const timeInForce = String(orderRequest.timeInForce || 'GTC').toUpperCase();
      const qty = Number(orderRequest.qty);

      const liveTick = (isInternalTrigger && orderRequest._triggerTick)
        ? orderRequest._triggerTick
        : this.db.getLatestTick(sym);
      const maxTickAgeMs = this.riskFirewall?.getConfig?.()?.max_tick_age_ms ?? 30000;
      const tickAge = liveTick?.timestamp ? (Date.now() - liveTick.timestamp) : 0;

      const calcServerFill = () => {
        if (!liveTick || !Number.isFinite(liveTick.price) || liveTick.price <= 0) {
          const err = new Error(`${orderType} order rejected for ${sym}: no live market tick available.`);
          err.code = 'MISSING_MARKET_PRICE';
          err.statusCode = 400;
          throw err;
        }
        if (liveTick.dataMode === 'CACHED' || (liveTick.isSynthetic && (process.env.NODE_ENV === 'production' || process.env.ZERO_MOCK_MODE === 'true'))) {
          const err = new Error(`${orderType} order rejected for ${sym}: non-live/cached quote cannot execute.`);
          err.code = 'STALE_MARKET_DATA';
          err.statusCode = 400;
          throw err;
        }
        if (liveTick.timestamp && tickAge > maxTickAgeMs) {
          const err = new Error(`${orderType} order rejected for ${sym}: market tick stale (${Math.round(tickAge / 1000)}s old).`);
          err.code = 'STALE_MARKET_DATA';
          err.statusCode = 400;
          throw err;
        }
        const halfSpread = liveTick.price * 0.0001;
        const slippageBps = isTriggeredStop
          ? (spec.assetClass === 'CRYPTO' ? 0.0002 : 0.00008)
          : (spec.assetClass === 'CRYPTO' ? 0.0001 : 0.00004);
        const slippage = liveTick.price * slippageBps;
        const ask = (Number.isFinite(liveTick.ask) && liveTick.ask > 0) ? liveTick.ask : (liveTick.price + halfSpread);
        const bid = (Number.isFinite(liveTick.bid) && liveTick.bid > 0) ? liveTick.bid : (liveTick.price - halfSpread);
        return {
          ask,
          bid,
          fill: side === 'BUY' ? (ask + slippage) : Math.max(0.000001, bid - slippage)
        };
      };

      let fillPrice;
      let shouldRestPending = false;
      const isTriggeredStop = isInternalTrigger && orderRequest._triggerOrderType === 'STOP_MARKET';
      if (isInternalTrigger && !isTriggeredStop) {
        // Resting LIMIT or STOP_LIMIT that triggers fills at limitPx or better using executable side of the book
        const limitPx = Number(orderRequest.limitPrice);
        const basePx = Number(liveTick?.price);
        const askPx = (Number.isFinite(liveTick?.ask) && liveTick.ask > 0) ? liveTick.ask : basePx;
        const bidPx = (Number.isFinite(liveTick?.bid) && liveTick.bid > 0) ? liveTick.bid : basePx;
        if (Number.isFinite(limitPx) && limitPx > 0 && Number.isFinite(basePx) && basePx > 0) {
          fillPrice = side === 'BUY' ? Math.min(limitPx, askPx) : Math.max(limitPx, bidPx);
        } else {
          fillPrice = Number.isFinite(limitPx) && limitPx > 0 ? limitPx : basePx;
        }
      } else if (orderType === 'MARKET' || isTriggeredStop) {
        if (!liveTick || !Number.isFinite(liveTick.price) || liveTick.price <= 0) {
          if (isTriggeredStop && Number.isFinite(orderRequest.limitPrice)) {
            fillPrice = Number(orderRequest.limitPrice);
          } else {
            const err = new Error(`MARKET order rejected for ${sym}: no live market tick available.`);
            err.code = 'MISSING_MARKET_PRICE';
            err.statusCode = 400;
            throw err;
          }
        } else if (!isTriggeredStop && (
          liveTick.dataMode === 'CACHED'
          || (liveTick.isSynthetic && (process.env.NODE_ENV === 'production' || process.env.ZERO_MOCK_MODE === 'true'))
          || (liveTick.timestamp && tickAge > maxTickAgeMs)
        )) {
          const err = new Error(`MARKET order rejected for ${sym}: market tick ${liveTick.dataMode === 'CACHED' ? 'cached' : 'stale'}.`);
          err.code = 'STALE_MARKET_DATA';
          err.statusCode = 400;
          throw err;
        } else {
          const halfSpread = liveTick.price * 0.0001;
          const slippageBps = isTriggeredStop
            ? (spec.assetClass === 'CRYPTO' ? 0.0002 : 0.00008)
            : (spec.assetClass === 'CRYPTO' ? 0.0001 : 0.00004);
          const slippage = liveTick.price * slippageBps;
          if (side === 'BUY') {
            const ask = (Number.isFinite(liveTick.ask) && liveTick.ask > 0) ? liveTick.ask : (liveTick.price + halfSpread);
            fillPrice = ask + slippage;
          } else {
            const bid = (Number.isFinite(liveTick.bid) && liveTick.bid > 0) ? liveTick.bid : (liveTick.price - halfSpread);
            fillPrice = Math.max(0.000001, bid - slippage);
          }
        }
      } else {
        // LIMIT / STOP_MARKET: require fresh live quote and never fill immediately at favorable client limitPrice
        const srv = calcServerFill();
        const reqLimit = Number(orderRequest.limitPrice || orderRequest.entryPrice);
        if (!Number.isFinite(reqLimit) || reqLimit <= 0) {
          const err = new Error(`Order rejected for ${sym}: valid limit/trigger price is required.`);
          err.code = 'INVALID_ORDER_PRICE';
          err.statusCode = 400;
          throw err;
        }
        if (orderType === 'LIMIT') {
          if ((side === 'BUY' && reqLimit < srv.ask) || (side === 'SELL' && reqLimit > srv.bid)) {
            shouldRestPending = true;
            fillPrice = reqLimit;
          } else {
            fillPrice = srv.fill; // Marketable limit fills at authoritative server book + slippage
          }
        } else if (orderType === 'STOP_MARKET' || orderType === 'STOP_LIMIT') {
          const stopTrigger = Number(orderRequest.stopPrice || orderRequest.triggerPrice || reqLimit);
          const limitCap = orderType === 'STOP_LIMIT'
            ? Number(orderRequest.limitPrice || stopTrigger)
            : stopTrigger;
          if ((side === 'BUY' && stopTrigger > liveTick.price) || (side === 'SELL' && stopTrigger < liveTick.price)) {
            shouldRestPending = true;
            fillPrice = stopTrigger;
            orderRequest._resolvedLimitCap = limitCap;
          } else if (orderType === 'STOP_LIMIT') {
            // Stop already triggered; execute immediately only if current book is within limitCap
            if ((side === 'BUY' && srv.ask <= limitCap) || (side === 'SELL' && srv.bid >= limitCap)) {
              fillPrice = srv.fill;
            } else {
              shouldRestPending = true;
              fillPrice = limitCap;
              orderRequest._resolvedLimitCap = limitCap;
              orderRequest._convertedLimitOnTrigger = true;
            }
          } else {
            fillPrice = srv.fill; // Already-triggered stop fills at authoritative server book + slippage
          }
        } else {
          fillPrice = srv.fill;
        }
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

      const acct = this.db.paperAccount;
      if (!Array.isArray(acct.pendingOrders)) acct.pendingOrders = [];
      const oppBefore = acct.positions.find(p => p.symbol === sym && p.side !== side) || null;
      const isPureReduce = Boolean(oppBefore && qty <= oppBefore.qty && !shouldRestPending);
      const isOppositeFlip = Boolean(oppBefore && qty > oppBefore.qty && !shouldRestPending);
      const netFlipQty = isOppositeFlip ? Number((qty - oppBefore.qty).toFixed(6)) : qty;

      const entryPrice = snapPriceToTick(fillPrice, spec) ?? Number(fillPrice.toFixed(spec.pricePrecision));
      const stopLoss = orderRequest.stopLoss ? snapPriceToTick(Number(orderRequest.stopLoss), spec) : null;
      const takeProfit = orderRequest.takeProfit ? snapPriceToTick(Number(orderRequest.takeProfit), spec) : null;

      let flipEffectiveCash = acct.cash;
      if (isOppositeFlip && oppBefore) {
        const oppQuote = this._requireQuoteToUsdRate(spec, entryPrice);
        const oppDiff = oppBefore.side === 'BUY' ? (entryPrice - oppBefore.entryPrice) : (oppBefore.entryPrice - entryPrice);
        const oppGross = oppDiff * oppBefore.qty * spec.contractSize * oppQuote;
        const oppComm = this._computeCommission(spec, oppBefore.qty, entryPrice, oppQuote);
        flipEffectiveCash = acct.cash + oppBefore.marginUsed + oppGross - oppComm;
      }

      if (shouldRestPending && (timeInForce === 'IOC' || timeInForce === 'FOK')) {
        if (idempKey) this.idempotencyMap.delete(idempKey);
        acct.ordersToday += 1;
        const cancelledOrder = {
          id: `ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          symbol: sym,
          side,
          orderType,
          timeInForce,
          qty,
          triggerPrice: entryPrice,
          status: 'EXPIRED_UNFILLED',
          environment: 'PAPER',
          createdAt: Date.now()
        };
        acct.orders.push(cancelledOrder);
        this.db.recordAudit?.('PaperBroker', 'ORDER_IOC_FOK_UNFILLED', { id: cancelledOrder.id, symbol: sym, timeInForce });
        this.db.flushSnapshot?.();
        return { cancelledUnfilled: true, order: cancelledOrder, status: 'EXPIRED_UNFILLED', portfolio: this.getPortfolio() };
      }

      const sanitizedOrder = {
        symbol: sym,
        side,
        orderType,
        timeInForce,
        qty: isOppositeFlip ? netFlipQty : qty,
        limitPrice: orderRequest.limitPrice != null ? Number(orderRequest.limitPrice) : null,
        stopLoss,
        takeProfit,
        entryPrice: fillPrice,
        environment: 'PAPER',
        confirmed: true,
        ...(isOppositeFlip ? { _isOppositeFlip: true, _effectiveCash: flipEffectiveCash } : {})
      };

      const check = isPureReduce
        ? { passed: true, fingerprint: orderRequest.fingerprint || 'NET_REDUCE', marginRequired: 0 }
        : this.riskFirewall.checkOrder(sanitizedOrder);
      if (!check.passed) {
        const err = new Error(`Order blocked by Risk Firewall: ${check.reasons.join(' | ')}`);
        err.code = 'RISK_BLOCKED';
        err.reasons = check.reasons;
        throw err;
      }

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

      let bracket = null;
      if (orderRequest.bracket && Number(orderRequest.bracket.tp1) > 0) {
        const tp1Val = snapPriceToTick(Number(orderRequest.bracket.tp1), spec);
        const tp1Valid = tp1Val != null && (side === 'BUY' ? tp1Val > entryPrice : tp1Val < entryPrice);
        if (!tp1Valid) {
          throw new Error(`Bracket tp1 (${tp1Val}) must be in profitable direction for ${side} entry (${entryPrice}).`);
        }
        bracket = {
          tp1: tp1Val,
          tp2: Number(orderRequest.bracket.tp2) > 0 ? snapPriceToTick(Number(orderRequest.bracket.tp2), spec) : takeProfit,
          tp1ClosePct: Math.min(0.9, Math.max(0.1, Number(orderRequest.bracket.tp1ClosePct) || 0.5)),
          moveSlToBeOnTp1: orderRequest.bracket.moveSlToBeOnTp1 !== false
        };
      }

      if (shouldRestPending) {
        acct.ordersToday += 1;
        const pending = {
          id: `pnd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          symbol: sym,
          side,
          orderType: orderRequest._convertedLimitOnTrigger ? 'LIMIT' : orderType,
          timeInForce,
          qty,
          triggerPrice: entryPrice,
          limitPrice: orderType === 'STOP_LIMIT'
            ? (snapPriceToTick(Number(orderRequest._resolvedLimitCap ?? orderRequest.limitPrice ?? entryPrice), spec) ?? entryPrice)
            : entryPrice,
          stopLoss,
          takeProfit: bracket?.tp2 || takeProfit,
          trailingStop,
          bracket,
          strategyId: orderRequest.strategyId || null,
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
        this.db.flushSnapshot?.();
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
          acct.ordersToday += 1;
          if (qty === opp.qty) {
            const netOrder = {
              id: `ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              symbol: sym,
              side,
              orderType,
              timeInForce,
              qty,
              entryPrice,
              strategyId: orderRequest.strategyId || opp.strategyId || null,
              source: orderRequest.source || 'MANUAL_DESK',
              status: 'FILLED_PAPER',
              environment: 'PAPER',
              createdAt: Date.now()
            };
            acct.orders.push(netOrder);
            if (acct.orders.length > 2000) acct.orders.shift();
            const closedRes = this.closePosition(opp.id, entryPrice, 'OPPOSITE_NET_CLOSE', { internalTrigger: true });
            this._rememberIdempotency(idempKey, payloadHash, { netted: true, order: netOrder, closedTrade: closedRes.closedTrade });
            return { ...closedRes, order: netOrder };
          }
          // Partial reduction of existing position
          const closedRatio = qty / opp.qty;
          const diff = opp.side === 'BUY' ? (entryPrice - opp.entryPrice) : (opp.entryPrice - entryPrice);
          const usdPerQuote = this._requireQuoteToUsdRate(spec, entryPrice);
          const grossPnl = Number((diff * qty * spec.contractSize * usdPerQuote).toFixed(2));
          const exitCommission = this._computeCommission(spec, qty, entryPrice, usdPerQuote);
          const entryCommShare = Number(((opp.entryCommission || 0) * closedRatio).toFixed(2));
          const realizedPnl = Number((grossPnl - exitCommission).toFixed(2));
          const totalNetPnl = Number((grossPnl - exitCommission - entryCommShare).toFixed(2));
          const releasedMargin = Number((opp.marginUsed * closedRatio).toFixed(2));
          opp.qty = Number((opp.qty - qty).toFixed(6));
          opp.marginUsed = Number((opp.marginUsed - releasedMargin).toFixed(2));
          if (opp.entryCommission != null) {
            opp.entryCommission = Math.max(0, Number((opp.entryCommission - entryCommShare).toFixed(2)));
          }
          acct.cash = Number((acct.cash + releasedMargin + realizedPnl).toFixed(2));
          acct.dailyRealizedPnl = Number((acct.dailyRealizedPnl + realizedPnl).toFixed(2));
          const rRisk = opp.initialStopLoss ? Math.abs(opp.entryPrice - opp.initialStopLoss) : (opp.stopLoss ? Math.abs(opp.entryPrice - opp.stopLoss) : 0);
          const netPartOrder = {
            id: `ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            symbol: sym,
            side,
            orderType,
            timeInForce,
            qty,
            entryPrice,
            commission: exitCommission,
            strategyId: orderRequest.strategyId || opp.strategyId || null,
            source: orderRequest.source || 'MANUAL_DESK',
            status: 'FILLED_PAPER',
            environment: 'PAPER',
            createdAt: Date.now()
          };
          acct.orders.push(netPartOrder);
          if (acct.orders.length > 2000) acct.orders.shift();
          this.db.saveTrade({
            symbol: opp.symbol,
            side: opp.side,
            entryPrice: opp.entryPrice,
            exitPrice: entryPrice,
            stopLoss: opp.stopLoss,
            takeProfit: opp.takeProfit,
            lots: qty,
            pnl: totalNetPnl,
            grossPnl,
            commission: Number((entryCommShare + exitCommission).toFixed(2)),
            rMultiple: rRisk > 0 ? Number((diff / rRisk).toFixed(2)) : null,
            strategyId: opp.strategyId || null,
            source: opp.source || 'PAPER_BROKER',
            environment: 'PAPER',
            closeReason: 'OPPOSITE_NET_PARTIAL',
            openedAt: opp.openedAt,
            closedAt: Date.now()
          });
          this._rememberIdempotency(idempKey, payloadHash, { netted: true, order: netPartOrder, grossPnl, commission: exitCommission, realizedPnl });
          this.db.flushSnapshot?.();
          this.broadcast({ type: 'paper.portfolio', channel: 'status', data: this.getPortfolio() });
          return { netted: true, order: netPartOrder, grossPnl, commission: exitCommission, realizedPnl, portfolio: this.getPortfolio() };
        } else {
          this.closePosition(opp.id, entryPrice, 'OPPOSITE_NET_FLIP', { internalTrigger: true, broadcast: false });
        }
      }

      const openQty = (oppositeIdx >= 0 && isOppositeFlip) ? netFlipQty : qty;
      const usdPerQuote = this._requireQuoteToUsdRate(spec, entryPrice);
      const entryCommission = this._computeCommission(spec, openQty, entryPrice, usdPerQuote);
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
        qty: openQty,
        entryPrice,
        commission: entryCommission,
        stopLoss,
        takeProfit: bracket?.tp2 || takeProfit,
        strategyId: orderRequest.strategyId || null,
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
        qty: openQty,
        entryPrice,
        entryCommission,
        stopLoss,
        initialStopLoss: stopLoss,
        initialRiskPerUnit: stopLoss ? Math.abs(entryPrice - stopLoss) : null,
        takeProfit: bracket?.tp2 || takeProfit,
        trailingStop,
        bracket,
        tp1Hit: false,
        strategyId: orderRequest.strategyId || null,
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
      this.db.flushSnapshot?.();

      this.broadcast({
        type: 'paper.portfolio',
        channel: 'status',
        data: this.getPortfolio()
      });

      this._rememberIdempotency(idempKey, payloadHash, { order: orderRecord, position });
      return { order: orderRecord, position, portfolio: this.getPortfolio() };
    } catch (err) {
      if (idempKey && this.idempotencyMap.get(idempKey)?.status === 'IN_FLIGHT') {
        this.idempotencyMap.delete(idempKey);
      }
      throw err;
    }
  }

  /**
   * Monitors open paper positions on every live tick and auto-triggers Stop Loss / Take Profit.
   * Avoids double-broadcasting because closePosition() handles portfolio broadcast cleanly.
   */
  onTick(tick) {
    if (!tick) return;
    if (tick.isSynthetic && process.env.NODE_ENV === 'production') return;

    const newlyFilledIds = new Set();

    // 1. Evaluate Resting LIMIT / STOP_MARKET / STOP_LIMIT Pending Orders
    const pendingList = Array.isArray(this.db.paperAccount?.pendingOrders) ? [...this.db.paperAccount.pendingOrders] : [];
    for (const p of pendingList) {
      if (p.symbol !== tick.symbol) continue;
      const pendingAsk = (Number.isFinite(tick.ask) && tick.ask > 0) ? tick.ask : tick.price;
      const pendingBid = (Number.isFinite(tick.bid) && tick.bid > 0) ? tick.bid : tick.price;
      const hitLimit = p.orderType === 'LIMIT' && (
        (p.side === 'BUY' && pendingAsk <= p.triggerPrice) ||
        (p.side === 'SELL' && pendingBid >= p.triggerPrice)
      );
      const hitStop = (p.orderType === 'STOP_MARKET' || p.orderType === 'STOP_LIMIT') && (
        (p.side === 'BUY' && pendingAsk >= p.triggerPrice) ||
        (p.side === 'SELL' && pendingBid <= p.triggerPrice)
      );
      if (hitLimit || hitStop) {
        if (p.orderType === 'STOP_LIMIT') {
          const cap = Number(p.limitPrice || p.triggerPrice);
          const askPx = (Number.isFinite(tick.ask) && tick.ask > 0) ? tick.ask : tick.price;
          const bidPx = (Number.isFinite(tick.bid) && tick.bid > 0) ? tick.bid : tick.price;
          const withinLimit = (p.side === 'BUY' && askPx <= cap) || (p.side === 'SELL' && bidPx >= cap);
          if (!withinLimit) {
            // Stop triggered, convert into resting LIMIT order at limitPrice until price re-enters cap
            p.orderType = 'LIMIT';
            p.triggerPrice = cap;
            p.triggeredAt = Date.now();
            this.db.recordAudit?.('PaperBroker', 'STOP_LIMIT_CONVERTED_TO_LIMIT', { id: p.id, symbol: p.symbol, limitPrice: cap });
            continue;
          }
        }
        this.db.paperAccount.pendingOrders = this.db.paperAccount.pendingOrders.filter(x => x.id !== p.id);
        const histOrder = this.db.paperAccount.orders?.find(o => o.id === p.id);
        if (histOrder) {
          histOrder.status = 'TRIGGERED';
          histOrder.triggeredAt = Date.now();
        }
        try {
          const fillRes = this._executeTriggeredPendingOrder(p, tick);
          if (fillRes?.position?.id) newlyFilledIds.add(fillRes.position.id);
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
      // Do not evaluate SL/TP/trailing on the exact tick a pending entry filled
      if (newlyFilledIds.has(pos.id)) continue;

      const spec = getSymbolSpec(pos.symbol);

      // Evaluate OCO Bracket TP1 scale-out + BE lock before full TP2
      if (pos.bracket && !pos.tp1Hit && Number(pos.bracket.tp1) > 0) {
        const effectiveExitMark = pos.side === 'BUY'
          ? ((Number.isFinite(tick.bid) && tick.bid > 0) ? tick.bid : tick.price)
          : ((Number.isFinite(tick.ask) && tick.ask > 0) ? tick.ask : tick.price);
        const hitTp1 = pos.side === 'BUY'
          ? (effectiveExitMark >= pos.bracket.tp1)
          : (effectiveExitMark <= pos.bracket.tp1);
        if (hitTp1) {
          pos.tp1Hit = true;
          try {
            const pRes = this.partialClosePosition(pos.id, pos.bracket.tp1ClosePct || 0.5);
            if (pos.bracket.moveSlToBeOnTp1 && this.db.paperAccount.positions.some(p => p.id === pos.id)) {
              const targetBe = snapPriceToTick(pos.entryPrice, spec) ?? pos.entryPrice;
              if ((pos.side === 'BUY' && (!pos.stopLoss || targetBe > pos.stopLoss) && targetBe < tick.price) ||
                  (pos.side === 'SELL' && (!pos.stopLoss || targetBe < pos.stopLoss) && targetBe > tick.price)) {
                pos.stopLoss = targetBe;
                pos.breakevenLocked = true;
                pos.slMoved = true;
              }
            }
            this.broadcast({ type: 'paper.bracket_tp1', channel: 'status', data: { posId: pos.id, symbol: pos.symbol, partialQty: pRes.partialQty, tp1: pos.bracket.tp1 } });
          } catch {
            // Position may have closed cleanly if residual < minLot
          }
          if (!this.db.paperAccount.positions.some(p => p.id === pos.id)) continue;
        }
      }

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
          const candidateSl = snapPriceToTick(tick.price - trailDist, spec);
          if (candidateSl && (!pos.stopLoss || candidateSl > pos.stopLoss) && candidateSl < tick.price) {
            pos.stopLoss = candidateSl;
            pos.slMoved = true;
            pos.lastTrailedAt = Date.now();
            if (candidateSl >= pos.entryPrice) pos.breakevenLocked = true;
            trailingBroadcastNeeded = true;
          }
        } else if (pos.side === 'SELL' && (pos.entryPrice - tick.price) >= activateDist) {
          const candidateSl = snapPriceToTick(tick.price + trailDist, spec);
          if (candidateSl && (!pos.stopLoss || candidateSl < pos.stopLoss) && candidateSl > tick.price) {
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
        const effBid = (Number.isFinite(tick.bid) && tick.bid > 0) ? tick.bid : tick.price;
        const diff = effBid - pos.entryPrice;
        const usdPerQuote = getQuoteToUsdRate(spec, effBid, this.db);
        const unrealized = usdPerQuote && usdPerQuote > 0 ? (diff * pos.qty * spec.contractSize * usdPerQuote) : null;

        if (unrealized !== null && pos.marginUsed > 0 && spec.defaultLeverage > 1 && (pos.marginUsed + unrealized) <= (pos.marginUsed * 0.5)) {
          this.closePosition(pos.id, effBid, 'MARGIN_LIQUIDATION', { internalTrigger: true });
          trailingBroadcastNeeded = false;
        } else if (pos.stopLoss && effBid <= pos.stopLoss) {
          const slFill = Math.min(pos.stopLoss, effBid);
          this.closePosition(pos.id, slFill, 'STOP_LOSS_HIT', { internalTrigger: true });
          trailingBroadcastNeeded = false;
        } else if (pos.takeProfit && effBid >= pos.takeProfit) {
          const tpFill = Math.max(pos.takeProfit, effBid);
          this.closePosition(pos.id, tpFill, 'TAKE_PROFIT_HIT', { internalTrigger: true });
          trailingBroadcastNeeded = false;
        }
      } else {
        pos.maePrice = Math.max(pos.maePrice, tick.price);
        pos.mfePrice = Math.min(pos.mfePrice, tick.price);
        const effAsk = (Number.isFinite(tick.ask) && tick.ask > 0) ? tick.ask : tick.price;
        const diff = pos.entryPrice - effAsk;
        const usdPerQuote = getQuoteToUsdRate(spec, effAsk, this.db);
        const unrealized = usdPerQuote && usdPerQuote > 0 ? (diff * pos.qty * spec.contractSize * usdPerQuote) : null;

        if (unrealized !== null && pos.marginUsed > 0 && spec.defaultLeverage > 1 && (pos.marginUsed + unrealized) <= (pos.marginUsed * 0.5)) {
          this.closePosition(pos.id, effAsk, 'MARGIN_LIQUIDATION', { internalTrigger: true });
          trailingBroadcastNeeded = false;
        } else if (pos.stopLoss && effAsk >= pos.stopLoss) {
          const slFill = Math.max(pos.stopLoss, effAsk);
          this.closePosition(pos.id, slFill, 'STOP_LOSS_HIT', { internalTrigger: true });
          trailingBroadcastNeeded = false;
        } else if (pos.takeProfit && effAsk <= pos.takeProfit) {
          const tpFill = Math.min(pos.takeProfit, effAsk);
          this.closePosition(pos.id, tpFill, 'TAKE_PROFIT_HIT', { internalTrigger: true });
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
    const usdPerQuote = this._requireQuoteToUsdRate(spec, exitPrice);
    const grossPnl = Number((diff * pos.qty * spec.contractSize * usdPerQuote).toFixed(2));
    const exitCommission = this._computeCommission(spec, pos.qty, exitPrice, usdPerQuote);
    const cashSettlementPnl = Number((grossPnl - exitCommission).toFixed(2));
    const totalCommission = Number(((pos.entryCommission || 0) + exitCommission).toFixed(2));
    const netTradePnl = Number((grossPnl - totalCommission).toFixed(2));
    const stopDist = pos.initialRiskPerUnit || (pos.stopLoss ? Math.abs(pos.entryPrice - pos.stopLoss) : null);
    const rMultiple = stopDist && stopDist > 0 ? Number((diff / stopDist).toFixed(2)) : null;
    const mfeDiff = pos.side === 'BUY' ? Math.max(0, (pos.mfePrice ?? exitPrice) - pos.entryPrice) : Math.max(0, pos.entryPrice - (pos.mfePrice ?? exitPrice));
    const maeDiff = pos.side === 'BUY' ? Math.max(0, pos.entryPrice - (pos.maePrice ?? exitPrice)) : Math.max(0, (pos.maePrice ?? exitPrice) - pos.entryPrice);
    const mfeR = stopDist && stopDist > 0 ? Number((mfeDiff / stopDist).toFixed(2)) : null;
    const maeR = stopDist && stopDist > 0 ? Number((maeDiff / stopDist).toFixed(2)) : null;

    acct.positions.splice(idx, 1);
    acct.cash = Number((acct.cash + pos.marginUsed + cashSettlementPnl).toFixed(2));
    acct.dailyRealizedPnl = Number((acct.dailyRealizedPnl + cashSettlementPnl).toFixed(2));

    const tradeInput = {
      symbol: pos.symbol,
      side: pos.side,
      entryPrice: pos.entryPrice,
      exitPrice: Number(exitPrice.toFixed(spec.pricePrecision)),
      stopLoss: pos.initialStopLoss ?? pos.stopLoss,
      takeProfit: pos.takeProfit,
      lots: pos.qty,
      grossPnl,
      commission: totalCommission,
      pnl: netTradePnl,
      rMultiple,
      mfeR,
      maeR,
      strategyId: pos.strategyId || null,
      source: pos.source || 'PAPER',
      environment: pos.environment || 'PAPER',
      setupContext: pos.setupContext || null,
      signalHash: pos.signalHash || null,
      confluenceScore: pos.confluenceScore,
      planFollowed: Boolean((pos.initialStopLoss ?? pos.stopLoss) && !pos.widenedStop),
      widenedStop: Boolean(pos.widenedStop),
      slMoved: Boolean(pos.breakevenLocked || pos.slMoved),
      mistakes: pos.widenedStop ? ['WIDENED_SL'] : [],
      notes: `${pos.source === 'AUTO_ALGO' ? 'Auto-Algo' : 'Paper'} execution (${reason})${pos.setupContext ? ` | ${pos.setupContext}` : ''}`,
      closedAt: Date.now()
    };

    if (this.journalService) {
      tradeInput.quality = this.journalService.evaluateTradeQuality(tradeInput);
    }
    const savedTrade = this.db.saveTrade(tradeInput);
    this.db.flushSnapshot?.();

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
      const sl = snapPriceToTick(Number(stopLoss), spec);
      if (!Number.isFinite(sl) || sl <= 0) throw new Error('Invalid stopLoss value');
      // Allow trailing SL into profit beyond entryPrice, so long as it stays on the protective side of current mark price
      if (pos.side === 'BUY' && sl >= currentMark) throw new Error(`BUY stopLoss (${sl}) must stay below current market mark (${currentMark})`);
      if (pos.side === 'SELL' && sl <= currentMark) throw new Error(`SELL stopLoss (${sl}) must stay above current market mark (${currentMark})`);

      // Prevent post-entry stop widening beyond max_loss_per_trade_usd & flag only true risk-increasing widens
      const isRiskWiden = pos.stopLoss != null && (
        (pos.side === 'BUY' && sl < pos.stopLoss && sl < pos.entryPrice) ||
        (pos.side === 'SELL' && sl > pos.stopLoss && sl > pos.entryPrice)
      );
      if (isRiskWiden) {
        const usdPerQuote = this._requireQuoteToUsdRate(spec, pos.entryPrice);
        const projectedRiskUsd = Math.abs(pos.entryPrice - sl) * pos.qty * spec.contractSize * usdPerQuote;
        const maxLossUsd = this.riskFirewall?.getConfig?.()?.max_loss_per_trade_usd ?? 250;
        if (projectedRiskUsd > maxLossUsd) {
          throw new Error(`Cannot widen stopLoss: projected loss $${projectedRiskUsd.toFixed(2)} exceeds max_loss_per_trade_usd ($${maxLossUsd}).`);
        }
        pos.widenedStop = true;
      }

      pos.stopLoss = sl;
      pos.slMoved = true;
      if ((pos.side === 'BUY' && pos.stopLoss >= pos.entryPrice) || (pos.side === 'SELL' && pos.stopLoss <= pos.entryPrice)) {
        pos.breakevenLocked = true;
      }
    }
    if (takeProfit !== undefined && takeProfit !== null && takeProfit !== '') {
      const tp = snapPriceToTick(Number(takeProfit), spec);
      if (!Number.isFinite(tp) || tp <= 0) throw new Error('Invalid takeProfit value');
      if (pos.side === 'BUY' && tp <= Math.max(pos.entryPrice, currentMark)) {
        throw new Error(`BUY takeProfit (${tp}) must stay strictly above current market mark (${currentMark}) and entry.`);
      }
      if (pos.side === 'SELL' && tp >= Math.min(pos.entryPrice, currentMark)) {
        throw new Error(`SELL takeProfit (${tp}) must stay strictly below current market mark (${currentMark}) and entry.`);
      }
      pos.takeProfit = tp;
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
    this.db.flushSnapshot?.();
    this.broadcast({ type: 'paper.portfolio', channel: 'status', data: this.getPortfolio() });
    return { position: pos, portfolio: this.getPortfolio() };
  }

  partialClosePosition(posId, fraction = 0.5) {
    const frac = Math.min(0.95, Math.max(0.1, Number(fraction) || 0.5));
    const acct = this.db.paperAccount;
    const pos = acct.positions.find(p => p.id === posId);
    if (!pos) throw new Error('Position not found');

    const spec = getSymbolSpec(pos.symbol);
    const step = spec.lotStep || 0.01;
    const closeQty = Number((Math.floor(((pos.qty * frac) / step) + 1e-9) * step).toFixed(6));
    const remainingQty = Number((pos.qty - closeQty).toFixed(6));
    if (closeQty <= 0 || closeQty >= pos.qty || remainingQty < (spec.minLot || 0.01)) {
      return this.closePosition(posId, null, 'MANUAL_FULL_CLOSE');
    }

    const effectiveFrac = closeQty / pos.qty;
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
    const usdPerQuote = this._requireQuoteToUsdRate(spec, exitPrice);
    const grossPnl = Number((diff * closeQty * spec.contractSize * usdPerQuote).toFixed(2));
    const exitCommission = this._computeCommission(spec, closeQty, exitPrice, usdPerQuote);
    const realizedPnl = Number((grossPnl - exitCommission).toFixed(2));
    const entryCommPortion = Number(((pos.entryCommission || 0) * effectiveFrac).toFixed(2));
    pos.entryCommission = Number(Math.max(0, (pos.entryCommission || 0) - entryCommPortion).toFixed(2));
    const totalPartialComm = Number((entryCommPortion + exitCommission).toFixed(2));
    const netTradePnl = Number((grossPnl - totalPartialComm).toFixed(2));
    const stopDist = pos.initialRiskPerUnit || (pos.stopLoss ? Math.abs(pos.entryPrice - pos.stopLoss) : null);
    const rMultiple = stopDist && stopDist > 0 ? Number((diff / stopDist).toFixed(2)) : null;

    const releasedMargin = Number((pos.marginUsed * effectiveFrac).toFixed(2));
    pos.qty = remainingQty;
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
      commission: totalPartialComm,
      pnl: netTradePnl,
      rMultiple,
      strategyId: pos.strategyId || null,
      source: pos.source || 'PAPER',
      environment: pos.environment || 'PAPER',
      planFollowed: Boolean((pos.initialStopLoss ?? pos.stopLoss) && !pos.widenedStop),
      notes: `Partial scale-out (${Math.round(effectiveFrac * 100)}%)`,
      closedAt: Date.now()
    };
    if (this.journalService) partialTrade.quality = this.journalService.evaluateTradeQuality(partialTrade);
    this.db.saveTrade(partialTrade);
    this.db.flushSnapshot?.();
    this.broadcast({ type: 'paper.portfolio', channel: 'status', data: this.getPortfolio() });
    return { partialQty: closeQty, grossPnl, commission: exitCommission, realizedPnl, portfolio: this.getPortfolio() };
  }

  resetAccount({ startingBalance, initialCash } = {}) {
    const acct = this.db.paperAccount;
    if (acct.positions.length > 0) {
      const err = new Error(`Cannot reset paper account while ${acct.positions.length} open position(s) exist.`);
      err.code = 'OPEN_POSITIONS_EXIST';
      err.statusCode = 409;
      throw err;
    }
    const reqBal = initialCash ?? startingBalance;
    const bal = Math.min(10000000, Math.max(1000, Number(reqBal) || 25000));
    this.idempotencyMap.clear();
    acct.pendingOrders = [];
    acct.orders = [];
    acct.idempotencyCache = [];
    acct.startingBalance = bal;
    acct.cash = bal;
    acct.intradayHighEquity = bal;
    acct.dailyRealizedPnl = 0;
    acct.tradesToday = 0;
    acct.ordersToday = 0;
    acct.tradingDay = new Date().toISOString().slice(0, 10);
    this.riskFirewall.updateConfig({ kill_switch_active: false, budget: bal });
    this.db.recordAudit?.('PaperBroker', 'PAPER_ACCOUNT_RESET', { startingBalance: bal });
    this.db.flushSnapshot?.();
    this.broadcast({ type: 'paper.portfolio', channel: 'status', data: this.getPortfolio() });
    return this.getPortfolio();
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
      this.db.flushSnapshot?.();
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
    this.db.flushSnapshot?.();
    this.broadcast({ type: 'risk.kill_switch', channel: 'status', data: { active: true, reason, closedCount: flattened.closedCount } });
    return { active: true, reason, cancelledPending: pendingIds.length, ...flattened };
  }
}
