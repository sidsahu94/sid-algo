/**
 * Pre-Trade Risk Firewall & Budget Sizing Service
 * Enforces validated risk rules, USD quote-currency normalization (USDJPY etc.),
 * strict numeric validation, economic blackout blocking, US equity trading-window & PDT guards,
 * and SHA-256 fingerprint tickets.
 */

import crypto from 'node:crypto';
import { getSymbolSpec, getCommissionSchedule } from '@trading-platform/shared';
import { getNyseSessionState } from '@trading-platform/engine';

const ALLOWED_CONFIG_SCHEMA = {
  budget: { type: 'number', min: 100, max: 100000000 },
  cash_buffer_pct: { type: 'number', min: 0, max: 90 },
  max_position_pct: { type: 'number', min: 1, max: 100 },
  max_order_usd: { type: 'number', min: 10, max: 10000000 },
  min_order_usd: { type: 'number', min: 1, max: 10000 },
  max_loss_per_trade_usd: { type: 'number', min: 1, max: 100000 },
  max_daily_loss_usd: { type: 'number', min: 5, max: 500000 },
  trailing_daily_drawdown_usd: { type: 'number', min: 0, max: 500000 },
  max_trades_per_day: { type: 'number', min: 1, max: 200 },
  max_orders_per_day: { type: 'number', min: 1, max: 500 },
  min_reward_risk: { type: 'number', min: 0.5, max: 20 },
  require_stop: { type: 'boolean' },
  allow_short: { type: 'boolean' },
  enforce_equity_window: { type: 'boolean' },
  pdt_guard: { type: 'boolean' },
  kill_switch_active: { type: 'boolean' },
  max_open_positions: { type: 'number', min: 1, max: 50 },
  max_tick_age_ms: { type: 'number', min: 5000, max: 3600000 },
  no_entries_before: { type: 'time' },
  no_entries_after: { type: 'time' },
  flat_by: { type: 'time' },
  blocked: { type: 'stringArray' }
};

export function getQuoteToUsdRate(spec, price, db = null) {
  if (!spec || !spec.quoteCurrency || ['USD', 'USDT', 'USDC'].includes(spec.quoteCurrency)) {
    return 1.0;
  }
  if (spec.baseCurrency === 'USD' && Number.isFinite(price) && price > 0) {
    return 1 / price;
  }
  const direct = db?.getLatestTick?.(`${spec.quoteCurrency}USD`);
  if (direct?.price > 0) return direct.price;
  const inverse = db?.getLatestTick?.(`USD${spec.quoteCurrency}`);
  if (inverse?.price > 0) return 1 / inverse.price;
  return null;
}

export class RiskFirewallService {
  constructor({ db, calendarService }) {
    this.db = db;
    this.calendarService = calendarService;
    this.verdicts = new Map();
  }

  getConfig() {
    return this.db.riskConfig;
  }

  updateConfig(updates = {}) {
    if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
      throw new Error('Invalid risk configuration payload');
    }

    const sanitized = {};
    for (const [key, spec] of Object.entries(ALLOWED_CONFIG_SCHEMA)) {
      if (updates[key] === undefined) continue;
      const val = updates[key];

      if (spec.type === 'number') {
        const num = Number(val);
        if (!Number.isFinite(num) || num < spec.min || num > spec.max) {
          throw new Error(`Invalid ${key}: must be between ${spec.min} and ${spec.max}`);
        }
        sanitized[key] = num;
      } else if (spec.type === 'boolean') {
        if (typeof val !== 'boolean') {
          throw new Error(`Invalid ${key}: must be boolean`);
        }
        sanitized[key] = val;
      } else if (spec.type === 'time') {
        if (typeof val !== 'string' || !/^\d{2}:\d{2}$/.test(val)) {
          throw new Error(`Invalid ${key}: must match HH:MM format`);
        }
        sanitized[key] = val;
      } else if (spec.type === 'stringArray') {
        if (!Array.isArray(val)) {
          throw new Error(`Invalid ${key}: must be array of ticker strings`);
        }
        sanitized[key] = val.slice(0, 100).map(s => String(s).toUpperCase().trim()).filter(Boolean);
      }
    }

    this.db.riskConfig = {
      ...this.db.riskConfig,
      ...sanitized
    };
    this.db.recordAudit?.('RiskFirewall', 'CONFIG_UPDATED', sanitized);
    this.db.flushSnapshot?.();
    return this.db.riskConfig;
  }

  static fingerprint(order) {
    const core = {
      symbol: order.symbol,
      side: order.side,
      qty: Number(order.qty),
      orderType: String(order.orderType || order.type || 'MARKET').toUpperCase(),
      limitPrice: order.limitPrice ? Number(order.limitPrice) : null,
      stopLoss: order.stopLoss ? Number(order.stopLoss) : null,
      takeProfit: order.takeProfit ? Number(order.takeProfit) : null
    };
    return crypto.createHash('sha256').update(JSON.stringify(core)).digest('hex').slice(0, 16);
  }

  sizeOrder({ symbol, side = 'BUY', entry, stopLoss, takeProfit, freshPrice = null }) {
    if (!symbol || typeof symbol !== 'string') {
      return { valid: false, reason: 'Symbol is required' };
    }
    const numEntry = Number(entry);
    const numStop = Number(stopLoss);
    const numTp = takeProfit != null && takeProfit !== '' ? Number(takeProfit) : null;
    if (!Number.isFinite(numEntry) || numEntry <= 0 || !Number.isFinite(numStop) || numStop <= 0) {
      return { valid: false, qty: 0, reason: 'Entry and stopLoss must be finite positive numbers' };
    }

    const sym = symbol.toUpperCase().trim();
    const spec = getSymbolSpec(sym);
    const cfg = this.getConfig();
    const acct = this.db.paperAccount;
    const isLong = side.toUpperCase() === 'BUY';

    // Incorporate live ask/bid + slippage buffer into sizing so MARKET fills never breach max_loss_per_trade_usd
    let worstFill = Number.isFinite(freshPrice) && freshPrice > 0 ? freshPrice : null;
    if (worstFill == null && this.db?.getLatestTick) {
      const tick = this.db.getLatestTick(sym);
      if (tick?.price > 0) {
        const slipBps = spec.assetClass === 'CRYPTO' ? 0.00015 : 0.0001;
        const base = isLong
          ? ((Number.isFinite(tick.ask) && tick.ask > 0) ? tick.ask : tick.price * 1.0001)
          : ((Number.isFinite(tick.bid) && tick.bid > 0) ? tick.bid : tick.price * 0.9999);
        worstFill = isLong ? (base + tick.price * slipBps) : Math.max(0.000001, base - tick.price * slipBps);
      }
    }

    const effEntry = (Number.isFinite(worstFill) && worstFill > 0 && isLong && worstFill > numEntry) ? worstFill
      : (Number.isFinite(worstFill) && worstFill > 0 && !isLong && worstFill < numEntry) ? worstFill
      : numEntry;

    const unitRisk = isLong ? (effEntry - numStop) : (numStop - effEntry);
    if (!Number.isFinite(unitRisk) || unitRisk <= 0) {
      return {
        valid: false,
        qty: 0,
        reason: 'Stop loss must leave positive distance from entry'
      };
    }

    const usdPerQuote = getQuoteToUsdRate(spec, effEntry, this.db);
    if (!Number.isFinite(usdPerQuote) || usdPerQuote <= 0) {
      return { valid: false, qty: 0, reason: `Missing USD conversion rate for ${spec.quoteCurrency} cross pair (${sym})` };
    }
    const perUnitNotional = effEntry * spec.contractSize * usdPerQuote;
    const riskPerLotOrShare = unitRisk * spec.contractSize * usdPerQuote;

    const capLoss = cfg.max_loss_per_trade_usd / riskPerLotOrShare;
    const capPos = ((cfg.budget * (cfg.max_position_pct / 100)) / perUnitNotional) * spec.defaultLeverage;
    const capMaxOrder = (cfg.max_order_usd / perUnitNotional) * spec.defaultLeverage;
    const cashBuffer = cfg.budget * (cfg.cash_buffer_pct / 100);
    const spendableCash = Math.max(0, acct.cash - cashBuffer);
    const capCash = (spendableCash / perUnitNotional) * spec.defaultLeverage;

    const rawQty = Math.min(capLoss, capPos, capMaxOrder, capCash);
    const qty = Math.floor((rawQty / spec.lotStep) + 1e-9) * spec.lotStep;
    const roundedQty = Number(qty.toFixed(6));

    if (!Number.isFinite(roundedQty) || roundedQty < spec.minLot) {
      return {
        valid: false,
        qty: 0,
        reason: `Computed size (${roundedQty || 0}) below minimum lot (${spec.minLot}); risk per lot $${(spec.minLot * riskPerLotOrShare).toFixed(2)} exceeds cap.`
      };
    }

    const notional = Number((roundedQty * perUnitNotional).toFixed(2));
    const maxLossUsd = Number((roundedQty * riskPerLotOrShare).toFixed(2));
    const rewardDist = Number.isFinite(numTp) && numTp > 0 ? Math.abs(numTp - effEntry) : unitRisk * 2;
    const rrr = Number((rewardDist / unitRisk).toFixed(2));
    const targetProfitUsd = Number((roundedQty * rewardDist * spec.contractSize * usdPerQuote).toFixed(2));

    let limitingFactor = 'MAX_LOSS_PER_TRADE';
    if (rawQty === capCash) limitingFactor = 'CASH_BUFFER';
    else if (rawQty === capMaxOrder) limitingFactor = 'MAX_ORDER_USD';
    else if (rawQty === capPos) limitingFactor = 'MAX_POSITION_PCT';

    return {
      valid: true,
      symbol: sym,
      side: isLong ? 'BUY' : 'SELL',
      entry: Number(effEntry.toFixed(spec.pricePrecision)),
      stopLoss: Number(numStop.toFixed(spec.pricePrecision)),
      takeProfit: Number.isFinite(numTp) && numTp > 0 ? Number(numTp.toFixed(spec.pricePrecision)) : null,
      qty: roundedQty,
      notional,
      maxLossUsd,
      targetProfitUsd,
      usdPerQuote: Number(usdPerQuote.toFixed(6)),
      rrr,
      limitingFactor
    };
  }

  checkOrder(order = {}) {
    this.db.rolloverPaperDayIfNeeded?.();

    const cfg = this.getConfig();
    const acct = this.db.paperAccount;
    const sym = (order.symbol || '').toUpperCase().trim();
    const spec = getSymbolSpec(sym);
    const reasons = [];
    const warnings = [];

    const side = (order.side || '').toUpperCase();
    const qty = Number(order.qty);
    const entry = Number(order.entryPrice || order.limitPrice);
    const stopLoss = order.stopLoss != null && order.stopLoss !== '' ? Number(order.stopLoss) : null;
    const takeProfit = order.takeProfit != null && order.takeProfit !== '' ? Number(order.takeProfit) : null;

    // Gate 0: Global Emergency Kill Switch
    if (cfg.kill_switch_active) {
      reasons.push('kill_switch: Emergency Global Kill Switch is ACTIVE — all new orders blocked.');
    }

    // Gate 1: Strict Finite Format
    if (!sym || !['BUY', 'SELL'].includes(side) || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(entry) || entry <= 0) {
      reasons.push('format: Missing valid symbol, side (BUY/SELL), finite positive qty, or entryPrice.');
    }

    // Reject synthetic data feeds & stale ticks
    const latestTick = this.db.getLatestTick?.(sym);
    if (latestTick?.isSynthetic && process.env.NODE_ENV === 'production') {
      reasons.push(`data: ${sym} latest tick is SYNTHETIC and blocked from execution.`);
    }
    const maxTickAge = Number(cfg.max_tick_age_ms) || 180000;
    if (latestTick && Number.isFinite(latestTick.timestamp) && Date.now() - latestTick.timestamp > maxTickAge) {
      reasons.push(`stale_data: ${sym} latest tick is ${Math.round((Date.now() - latestTick.timestamp) / 1000)}s old (max ${Math.round(maxTickAge / 1000)}s).`);
    }

    // Gate 1B: Lot step, minLot, and maxLot validation on manual & auto orders
    if (Number.isFinite(qty) && qty > 0) {
      if (qty < spec.minLot || qty > spec.maxLot) {
        reasons.push(`lot_bounds: Qty ${qty} outside instrument bounds [${spec.minLot}, ${spec.maxLot}].`);
      } else {
        const steps = qty / spec.lotStep;
        if (Math.abs(steps - Math.round(steps)) > 1e-4) {
          reasons.push(`lot_step: Qty ${qty} must align with lotStep ${spec.lotStep}.`);
        }
      }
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

    // Gate 4 & 5: Normalized USD Notional / Margin / Reserve Buffer / Reserved Pending Margin / Commission
    const orderType = String(order.orderType || order.type || 'MARKET').toUpperCase();
    if ((orderType === 'LIMIT' || orderType === 'STOP_MARKET' || orderType === 'STOP_LIMIT') && latestTick?.price > 0 && Number.isFinite(entry) && entry > 0 && !order.allowWideLimit) {
      const devPct = Math.abs(entry - latestTick.price) / latestTick.price;
      if (devPct > 0.25) {
        reasons.push(`price_collar: Order price ${entry} deviates ${(devPct * 100).toFixed(1)}% from live mark ${latestTick.price} (>25% limit collar).`);
      }
      if ((orderType === 'STOP_MARKET' || orderType === 'STOP_LIMIT') && Number.isFinite(takeProfit) && takeProfit > 0) {
        if (side === 'BUY' && takeProfit <= latestTick.price) {
          reasons.push(`target: ${orderType} BUY target (${takeProfit}) already below live mark (${latestTick.price}).`);
        } else if (side === 'SELL' && takeProfit >= latestTick.price) {
          reasons.push(`target: ${orderType} SELL target (${takeProfit}) already above live mark (${latestTick.price}).`);
        }
      }
    }

    const usdPerQuoteRaw = getQuoteToUsdRate(spec, entry, this.db);
    if (!Number.isFinite(usdPerQuoteRaw) || usdPerQuoteRaw <= 0) {
      reasons.push(`fx_rate: Missing USD conversion rate for ${spec.quoteCurrency} quote pair (${sym}).`);
    }
    const usdPerQuote = usdPerQuoteRaw || 0;
    const notional = Number.isFinite(qty * entry) ? qty * entry * spec.contractSize * usdPerQuote : 0;
    const marginNeeded = notional / spec.defaultLeverage;
    const commSched = getCommissionSchedule(spec);
    const estimatedCommission = commSched.mode === 'PER_UNIT'
      ? Math.max(commSched.minUsd || 0, qty * (commSched.usdPerUnit || 0))
      : Math.max(commSched.minUsd || 0, notional * ((commSched.rateBps || 0) / 10000));

    if (notional > 0 && notional < cfg.min_order_usd) {
      reasons.push(`size: Order notional $${notional.toFixed(2)} below minimum $${cfg.min_order_usd}.`);
    }
    if (marginNeeded > cfg.max_order_usd) {
      reasons.push(`size: Capital deployed $${marginNeeded.toFixed(2)} exceeds max_order_usd ($${cfg.max_order_usd}).`);
    }

    let openUnrealizedLossUsd = 0;
    let openUnrealizedNetUsd = 0;
    for (const p of acct.positions) {
      const pSpec = getSymbolSpec(p.symbol);
      const t = this.db?.getLatestTick?.(p.symbol);
      const mark = Number.isFinite(t?.price) && t.price > 0 ? t.price : p.entryPrice;
      const pQuote = getQuoteToUsdRate(pSpec, mark, this.db) || 0;
      const diff = p.side === 'BUY' ? (mark - p.entryPrice) : (p.entryPrice - mark);
      const uPnl = diff * (p.qty || 0) * pSpec.contractSize * pQuote;
      openUnrealizedNetUsd += uPnl;
      if (uPnl < 0) openUnrealizedLossUsd += Math.abs(uPnl);
    }

    const reservedPendingMargin = (acct.pendingOrders || []).reduce((sum, p) => {
      const pSpec = getSymbolSpec(p.symbol);
      const pQuote = getQuoteToUsdRate(pSpec, p.triggerPrice, this.db) || 0;
      const pNotional = (p.qty || 0) * (p.triggerPrice || 0) * pSpec.contractSize * pQuote;
      return sum + (pNotional / pSpec.defaultLeverage);
    }, 0);
    const baseCash = Number.isFinite(Number(order._effectiveCash)) ? Number(order._effectiveCash) : acct.cash;
    const cashBuffer = cfg.budget * (cfg.cash_buffer_pct / 100);
    if ((baseCash - openUnrealizedLossUsd - reservedPendingMargin - marginNeeded - estimatedCommission) < cashBuffer) {
      reasons.push(`cash: Order leaves available cash below ${cfg.cash_buffer_pct}% reserve buffer ($${cashBuffer.toFixed(0)}, incl. pending margin, unrealized loss & est. fees).`);
    }
    const maxPosAllowed = cfg.budget * (cfg.max_position_pct / 100);
    if (marginNeeded > maxPosAllowed) {
      reasons.push(`position: Deployed value $${marginNeeded.toFixed(2)} exceeds max_position_pct (${cfg.max_position_pct}%).`);
    }

    // Gate 6: Duplicate Position Guard (same side) & Max Open Positions Guard (netting flip frees a slot)
    const alreadyOpenSameSide = acct.positions.some(p => p.symbol === sym && p.side === side);
    if (alreadyOpenSameSide) {
      reasons.push(`duplicate: Open ${side} position already active on ${sym}.`);
    }
    const flipSlotOffset = order._isOppositeFlip ? 1 : 0;
    const maxOpenPos = Number(cfg.max_open_positions) || 8;
    if (!alreadyOpenSameSide && (acct.positions.length - flipSlotOffset) >= maxOpenPos) {
      reasons.push(`max_positions: Reached max_open_positions (${maxOpenPos}).`);
    }

    // Gate 7 & 8: Daily Order & Trade Count Limits
    if (acct.ordersToday >= cfg.max_orders_per_day) {
      reasons.push(`daily limit: Reached max_orders_per_day (${cfg.max_orders_per_day}).`);
    }
    if (acct.tradesToday >= cfg.max_trades_per_day) {
      reasons.push(`trades: Reached max_trades_per_day (${cfg.max_trades_per_day}).`);
    }

    // Gate 9: Stop Loss Presence & Directional Side Validity (enforced even when require_stop=false if levels supplied)
    if (cfg.require_stop && (!Number.isFinite(stopLoss) || stopLoss <= 0)) {
      reasons.push('stop: Mandatory stopLoss missing.');
    }
    if (Number.isFinite(stopLoss) && stopLoss > 0 && Number.isFinite(entry) && entry > 0) {
      if (side === 'BUY' && stopLoss >= entry) {
        reasons.push(`stop: BUY stop (${stopLoss}) must be strictly below entry (${entry}).`);
      } else if (side === 'SELL' && stopLoss <= entry) {
        reasons.push(`stop: SELL stop (${stopLoss}) must be strictly above entry (${entry}).`);
      }
    }
    if (Number.isFinite(takeProfit) && takeProfit > 0 && Number.isFinite(entry) && entry > 0) {
      if (side === 'BUY' && takeProfit <= entry) {
        reasons.push(`target: BUY target (${takeProfit}) must be strictly above entry (${entry}).`);
      } else if (side === 'SELL' && takeProfit >= entry) {
        reasons.push(`target: SELL target (${takeProfit}) must be strictly below entry (${entry}).`);
      }
    }

    // Gate 10: Unconditional Daily Realized Loss Lockout + Max Loss Per Trade USD + Trailing Intraday Drawdown
    const realizedLossToday = acct.dailyRealizedPnl < 0 ? Math.abs(acct.dailyRealizedPnl) : 0;
    const openPotentialLosses = acct.positions.reduce((acc, p) => {
      if (!p.stopLoss) return acc;
      const riskSide = p.side === 'BUY' ? (p.stopLoss < p.entryPrice) : (p.stopLoss > p.entryPrice);
      if (!riskSide) return acc; // Profit-locked or breakeven stop introduces zero entry-loss exposure
      const pSpec = getSymbolSpec(p.symbol);
      const pQuote = getQuoteToUsdRate(pSpec, p.entryPrice, this.db) || 0;
      return acc + (Math.abs(p.entryPrice - p.stopLoss) * p.qty * pSpec.contractSize * pQuote);
    }, 0);

    if (realizedLossToday >= cfg.max_daily_loss_usd) {
      reasons.push(`daily loss: Realized daily loss ($${realizedLossToday.toFixed(2)}) reached limit ($${cfg.max_daily_loss_usd}).`);
    }
    const trailDdCap = Number(cfg.trailing_daily_drawdown_usd) || 0;
    if (trailDdCap > 0 && Number.isFinite(acct.intradayHighEquity)) {
      const usedM = acct.positions.reduce((s, p) => s + (p.marginUsed || 0), 0);
      const currentApproxEq = acct.cash + usedM + openUnrealizedNetUsd;
      const pullback = Math.max(0, acct.intradayHighEquity - currentApproxEq);
      if (pullback >= trailDdCap) {
        reasons.push(`daily_trailing_dd: Intraday equity pullback ($${pullback.toFixed(2)}) reached trailing drawdown lock ($${trailDdCap}).`);
      }
    }

    let riskUsd = 0;
    if (Number.isFinite(stopLoss) && stopLoss > 0 && Number.isFinite(entry) && entry > 0 && Number.isFinite(qty)) {
      const stopDist = Math.abs(entry - stopLoss);
      riskUsd = qty * stopDist * spec.contractSize * usdPerQuote;
      if (riskUsd > cfg.max_loss_per_trade_usd) {
        reasons.push(`loss: Max stop loss $${riskUsd.toFixed(2)} exceeds max_loss_per_trade_usd ($${cfg.max_loss_per_trade_usd}).`);
      }

      const projectedWorstDailyLoss = realizedLossToday + openPotentialLosses + riskUsd;
      if (projectedWorstDailyLoss > cfg.max_daily_loss_usd) {
        reasons.push(`daily loss: Worst-case daily drawdown ($${projectedWorstDailyLoss.toFixed(2)}) exceeds limit ($${cfg.max_daily_loss_usd}).`);
      }

      // Gate 11: Min Reward:Risk Ratio
      if (Number.isFinite(takeProfit) && takeProfit > 0 && stopDist > 0) {
        const rewardDist = side === 'BUY' ? (takeProfit - entry) : (entry - takeProfit);
        const rrr = rewardDist / stopDist;
        if (rrr < cfg.min_reward_risk) {
          reasons.push(`reward:risk: Plan RRR ${rrr.toFixed(2)}R is below minimum threshold ${cfg.min_reward_risk}R.`);
        }
      }
    }

    // Gate 12: Enforce US Equity Window, NYSE Holidays, Early-Close 3h shift, flat_by Cutoff & PDT Guard
    const isEquity = spec.assetClass === 'EQUITY' || spec.assetClass === 'ETF';
    if (isEquity && cfg.enforce_equity_window) {
      const session = getNyseSessionState(Date.now(), cfg);
      if (!session.inTradingWindow) {
        const detail = session.isHoliday
          ? `NYSE holiday (${session.holidayName})`
          : session.isWeekend
            ? 'NYSE weekend closed'
            : `Outside allowed US Equity window (${session.effectiveBefore}–${session.effectiveAfter} / flat_by ${session.effectiveFlatBy} ET; current ${session.nyHHMM} ET)`;
        reasons.push(`window: ${detail}.`);
      } else if (session.isEarlyClose) {
        warnings.push(`NYSE 1:00 p.m. ET early close today (${session.earlyCloseReason}); entry window shifted to ${session.effectiveAfter} ET.`);
      }
    }
    if (isEquity && cfg.pdt_guard && acct.cash < 25000 && acct.tradesToday >= 3) {
      reasons.push('pdt_guard: Pattern Day Trader cap reached under $25,000 equity.');
    }

    // Gate 13: Economic Calendar RED Blackout Embargo (enforced as blocking reason, both base & quote currencies)
    if (this.calendarService && sym) {
      const currencies = (spec.assetClass === 'FOREX' || spec.assetClass === 'COMMODITY_METALS')
        ? [spec.baseCurrency || 'USD', spec.quoteCurrency || 'USD']
        : ['USD'];
      const now = Date.now();
      for (const cur of currencies) {
        const embargo = this.calendarService.checkEmbargo(now, cur);
        if (embargo.active) {
          reasons.push(`news_blackout: High-impact event embargo active (${embargo.event.event} • ${cur}).`);
          break;
        }
      }
    }

    const passed = reasons.length === 0;
    const fp = RiskFirewallService.fingerprint({
      symbol: sym,
      side,
      qty,
      orderType: order.orderType || order.type || 'MARKET',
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
      checkedAt: Date.now(),
      expiresAt: Date.now() + 5 * 60 * 1000
    };

    if (passed) {
      this.verdicts.set(fp, record);
      if (this.verdicts.size > 500) {
        const oldest = this.verdicts.keys().next().value;
        this.verdicts.delete(oldest);
      }
    }

    return record;
  }

  getVerdictByFingerprint(fp) {
    const v = this.verdicts.get(fp);
    if (!v) return null;
    if (Date.now() > v.expiresAt) {
      this.verdicts.delete(fp);
      return null;
    }
    return v;
  }
}
