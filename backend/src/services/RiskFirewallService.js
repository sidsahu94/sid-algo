/**
 * Pre-Trade Risk Firewall & Budget Sizing Service
 * Ported faithfully from day-trader-skill/trader-budget & trader-risk.
 * Enforces hard limits and signs every passing order ticket with a deterministic SHA-256 fingerprint.
 */

import crypto from 'node:crypto';
import { getSymbolSpec } from '@trading-platform/shared';

export class RiskFirewallService {
  constructor({ db, calendarService }) {
    this.db = db;
    this.calendarService = calendarService;
    this.verdicts = new Map(); // fingerprint -> verdict record
  }

  getConfig() {
    return this.db.riskConfig;
  }

  updateConfig(updates) {
    this.db.riskConfig = {
      ...this.db.riskConfig,
      ...updates
    };
    return this.db.riskConfig;
  }

  /**
   * Computes deterministic SHA-256 fingerprint matching an exact order payload.
   */
  static fingerprint(order) {
    const core = {
      symbol: order.symbol,
      side: order.side,
      qty: Number(order.qty),
      type: order.type || 'market',
      limitPrice: order.limitPrice ? Number(order.limitPrice) : null,
      stopLoss: order.stopLoss ? Number(order.stopLoss) : null,
      takeProfit: order.takeProfit ? Number(order.takeProfit) : null
    };
    return crypto.createHash('sha256').update(JSON.stringify(core)).digest('hex').slice(0, 16);
  }

  /**
   * Conservative position sizer (minimum across 4 risk/budget caps):
   * 1. Max Loss Cap: max_loss_per_trade_usd / riskPerUnit
   * 2. Position Cap: (budget * max_position_pct / 100) / effectiveEntry
   * 3. Order Cap: max_order_usd / effectiveEntry
   * 4. Available Cash Cap: (cash - budget * cash_buffer_pct / 100) / effectiveEntry
   */
  sizeOrder({ symbol, side = 'BUY', entry, stopLoss, takeProfit, freshPrice = null }) {
    const sym = symbol.toUpperCase();
    const spec = getSymbolSpec(sym);
    const cfg = this.getConfig();
    const acct = this.db.paperAccount;
    const isLong = side.toUpperCase() === 'BUY';

    // Slippage protection: use higher entry for longs when market price ran up above plan
    const effEntry = (freshPrice && isLong && freshPrice > entry) ? freshPrice
      : (freshPrice && !isLong && freshPrice < entry) ? freshPrice
      : entry;

    const unitRisk = isLong ? (effEntry - stopLoss) : (stopLoss - effEntry);
    if (unitRisk <= 0) {
      return {
        valid: false,
        reason: 'Stop loss must leave positive distance from entry'
      };
    }

    const perUnitNotional = effEntry * spec.contractSize;
    const riskPerLotOrShare = unitRisk * spec.contractSize;

    // Cap 1: max loss
    const capLoss = cfg.max_loss_per_trade_usd / riskPerLotOrShare;
    // Cap 2: position %
    const capPos = ((cfg.budget * (cfg.max_position_pct / 100)) / perUnitNotional) * spec.defaultLeverage;
    // Cap 3: max order notional
    const capMaxOrder = (cfg.max_order_usd / perUnitNotional) * spec.defaultLeverage;
    // Cap 4: available cash after reserve buffer
    const cashBuffer = cfg.budget * (cfg.cash_buffer_pct / 100);
    const spendableCash = Math.max(0, acct.cash - cashBuffer);
    const capCash = (spendableCash / perUnitNotional) * spec.defaultLeverage;

    const rawQty = Math.min(capLoss, capPos, capMaxOrder, capCash);
    const qty = Math.floor(rawQty / spec.lotStep) * spec.lotStep;
    const roundedQty = Number(qty.toFixed(4));

    if (roundedQty < spec.minLot) {
      return {
        valid: false,
        qty: 0,
        reason: `Computed size (${roundedQty}) below minimum lot (${spec.minLot}); risk distance $${unitRisk.toFixed(2)} exceeds max $${cfg.max_loss_per_trade_usd} loss or cash budget.`
      };
    }

    const notional = Number((roundedQty * perUnitNotional).toFixed(2));
    const maxLossUsd = Number((roundedQty * riskPerLotOrShare).toFixed(2));
    const rewardDist = takeProfit ? Math.abs(takeProfit - effEntry) : unitRisk * 2;
    const rrr = Number((rewardDist / unitRisk).toFixed(2));
    const targetProfitUsd = Number((roundedQty * rewardDist * spec.contractSize).toFixed(2));

    let limitingFactor = 'MAX_LOSS_PER_TRADE';
    if (rawQty === capCash) limitingFactor = 'CASH_BUFFER';
    else if (rawQty === capMaxOrder) limitingFactor = 'MAX_ORDER_USD';
    else if (rawQty === capPos) limitingFactor = 'MAX_POSITION_PCT';

    return {
      valid: true,
      symbol: sym,
      side: isLong ? 'BUY' : 'SELL',
      entry: Number(effEntry.toFixed(spec.pricePrecision)),
      stopLoss: Number(stopLoss.toFixed(spec.pricePrecision)),
      takeProfit: takeProfit ? Number(takeProfit.toFixed(spec.pricePrecision)) : null,
      qty: roundedQty,
      notional,
      maxLossUsd,
      targetProfitUsd,
      rrr,
      limitingFactor
    };
  }

  /**
   * Evaluates an order against all pre-trade risk gates. Returns PASS or BLOCK with explicit reasons.
   */
  checkOrder(order) {
    const cfg = this.getConfig();
    const acct = this.db.paperAccount;
    const spec = getSymbolSpec(order.symbol || '');
    const reasons = [];
    const warnings = [];

    const sym = (order.symbol || '').toUpperCase().trim();
    const side = (order.side || '').toUpperCase();
    const qty = Number(order.qty);
    const entry = Number(order.entryPrice || order.limitPrice);
    const stopLoss = order.stopLoss != null ? Number(order.stopLoss) : null;
    const takeProfit = order.takeProfit != null ? Number(order.takeProfit) : null;

    // Gate 1: Format
    if (!sym || !['BUY', 'SELL'].includes(side) || !(qty > 0) || !(entry > 0)) {
      reasons.push('format: Missing valid symbol, side (BUY/SELL), positive qty, or positive entryPrice.');
    }

    // Gate 2: Blocked Ticker List
    if (Array.isArray(cfg.blocked) && cfg.blocked.includes(sym)) {
      reasons.push(`blocked: ${sym} is on the restricted symbol blocklist.`);
    }

    // Gate 3: Short Sale Permission
    const holdingLong = acct.positions.some(p => p.symbol === sym && p.side === 'BUY');
    if (side === 'SELL' && !holdingLong && !cfg.allow_short) {
      reasons.push('short: Short selling is disabled in risk config.');
    }

    // Gate 4: Order Size Notional ($ min / $ max)
    const notional = qty * entry * spec.contractSize;
    const marginNeeded = notional / spec.defaultLeverage;
    if (notional < cfg.min_order_usd) {
      reasons.push(`size: Order notional $${notional.toFixed(2)} below minimum $${cfg.min_order_usd}.`);
    }
    if (marginNeeded > cfg.max_order_usd) {
      reasons.push(`size: Capital deployed $${marginNeeded.toFixed(2)} exceeds max_order_usd ($${cfg.max_order_usd}).`);
    }

    // Gate 5: Cash Reserve Buffer & Max Position %
    const cashBuffer = cfg.budget * (cfg.cash_buffer_pct / 100);
    if ((acct.cash - marginNeeded) < cashBuffer) {
      reasons.push(`cash: Order leaves cash below ${cfg.cash_buffer_pct}% reserve buffer ($${cashBuffer.toFixed(0)}).`);
    }
    const maxPosAllowed = cfg.budget * (cfg.max_position_pct / 100);
    if (marginNeeded > maxPosAllowed) {
      reasons.push(`position: Deployed value $${marginNeeded.toFixed(2)} exceeds max_position_pct (${cfg.max_position_pct}%).`);
    }

    // Gate 6: Duplicate Position Guard
    const alreadyOpenSameSide = acct.positions.some(p => p.symbol === sym && p.side === side);
    if (alreadyOpenSameSide) {
      reasons.push(`duplicate: Open ${side} position already active on ${sym}.`);
    }

    // Gate 7 & 8: Daily Order & Trade Count Limits
    if (acct.ordersToday >= cfg.max_orders_per_day) {
      reasons.push(`daily limit: Reached max_orders_per_day (${cfg.max_orders_per_day}).`);
    }
    if (acct.tradesToday >= cfg.max_trades_per_day) {
      reasons.push(`trades: Reached max_trades_per_day (${cfg.max_trades_per_day}).`);
    }

    // Gate 9: Stop Loss Presence & Side Validity
    if (cfg.require_stop) {
      if (!stopLoss || stopLoss <= 0) {
        reasons.push('stop: Mandatory stopLoss missing.');
      } else if (side === 'BUY' && stopLoss >= entry) {
        reasons.push(`stop: BUY stop (${stopLoss}) must be strictly below entry (${entry}).`);
      } else if (side === 'SELL' && stopLoss <= entry) {
        reasons.push(`stop: SELL stop (${stopLoss}) must be strictly above entry (${entry}).`);
      }
    }

    // Gate 10: Max Loss Per Trade USD & Daily Loss Lockout
    let riskUsd = 0;
    if (stopLoss && entry > 0) {
      const stopDist = Math.abs(entry - stopLoss);
      riskUsd = qty * stopDist * spec.contractSize;
      if (riskUsd > cfg.max_loss_per_trade_usd) {
        reasons.push(`loss: Max stop loss $${riskUsd.toFixed(2)} exceeds max_loss_per_trade_usd ($${cfg.max_loss_per_trade_usd}).`);
      }

      const openPotentialLosses = acct.positions.reduce((acc, p) => {
        if (!p.stopLoss) return acc;
        const pSpec = getSymbolSpec(p.symbol);
        return acc + (Math.abs(p.entryPrice - p.stopLoss) * p.qty * pSpec.contractSize);
      }, 0);
      const realizedLossToday = acct.dailyRealizedPnl < 0 ? Math.abs(acct.dailyRealizedPnl) : 0;
      const projectedWorstDailyLoss = realizedLossToday + openPotentialLosses + riskUsd;

      if (projectedWorstDailyLoss > cfg.max_daily_loss_usd) {
        reasons.push(`daily loss: Worst-case daily drawdown ($${projectedWorstDailyLoss.toFixed(2)}) exceeds limit ($${cfg.max_daily_loss_usd}).`);
      }

      // Gate 11: Min Reward:Risk Ratio
      if (takeProfit && stopDist > 0) {
        const rewardDist = side === 'BUY' ? (takeProfit - entry) : (entry - takeProfit);
        const rrr = rewardDist / stopDist;
        if (rrr < cfg.min_reward_risk) {
          reasons.push(`reward:risk: Plan RRR ${rrr.toFixed(2)}R is below minimum threshold ${cfg.min_reward_risk}R.`);
        }
      }
    }

    // News Blackout Warning/Block
    if (this.calendarService && sym) {
      const clean = sym.replace(/[^A-Z]/g, '');
      const cur1 = clean.length >= 6 ? clean.slice(0, 3) : 'USD';
      const embargo = this.calendarService.checkEmbargo(Date.now(), cur1);
      if (embargo.active) {
        warnings.push(`High-impact economic event blackout active (${embargo.event.event}).`);
      }
    }

    const passed = reasons.length === 0;
    const fp = RiskFirewallService.fingerprint({
      symbol: sym,
      side,
      qty,
      type: order.type || 'market',
      limitPrice: order.limitPrice,
      stopLoss,
      takeProfit
    });

    const record = {
      verdict: passed ? 'PASS' : 'BLOCK',
      passed,
      reasons,
      warnings,
      fingerprint: fp,
      riskUsd: Number(riskUsd.toFixed(2)),
      notional: Number(notional.toFixed(2)),
      marginRequired: Number(marginNeeded.toFixed(2)),
      checkedAt: Date.now()
    };

    if (passed) {
      this.verdicts.set(fp, record);
    }

    return record;
  }

  getVerdictByFingerprint(fp) {
    return this.verdicts.get(fp) || null;
  }
}
