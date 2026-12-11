/**
 * Pure Execution Rules Engine (ADR-001 Compliant, I/O-Free, Explicit asOf Clock)
 * Implements trader-risk pre-trade & backtest guardrails:
 *  - DST-aware NYSE session calendar, 2026-2027 holidays, and 1:00 p.m. ET early-close 3h window shift
 *  - Entry vs. Exit intent classification (exits are never blocked by daily/window limits)
 *  - Conservative worst-case fresh-quote entry risk measurement with staleness check
 *  - Sequential batch risk evaluation simulating cumulative fills
 */

import { getSymbolSpec } from '@trading-platform/shared';

export const NYSE_HOLIDAYS = {
  '2026-01-01': "New Year's Day",
  '2026-01-19': 'Martin Luther King, Jr. Day',
  '2026-02-16': "Washington's Birthday",
  '2026-04-03': 'Good Friday',
  '2026-05-25': 'Memorial Day',
  '2026-06-19': 'Juneteenth National Independence Day',
  '2026-07-03': 'Independence Day (observed)',
  '2026-09-07': 'Labor Day',
  '2026-11-26': 'Thanksgiving Day',
  '2026-12-25': 'Christmas Day',
  '2027-01-01': "New Year's Day",
  '2027-01-18': 'Martin Luther King, Jr. Day',
  '2027-02-15': "Washington's Birthday",
  '2027-03-26': 'Good Friday',
  '2027-05-31': 'Memorial Day',
  '2027-06-18': 'Juneteenth National Independence Day (observed)',
  '2027-07-05': 'Independence Day (observed)',
  '2027-09-06': 'Labor Day',
  '2027-11-25': 'Thanksgiving Day',
  '2027-12-24': 'Christmas Day (observed)'
};

export const NYSE_EARLY_CLOSE = {
  '2026-11-27': 'Day after Thanksgiving',
  '2026-12-24': 'Christmas Eve',
  '2027-11-26': 'Day after Thanksgiving'
};

export const DEFAULT_EXECUTION_CONFIG = {
  budget: 25000,
  cash_buffer_pct: 10,
  max_position_pct: 75,
  max_order_usd: 10000,
  min_order_usd: 5,
  max_loss_per_trade_usd: 250,
  max_daily_loss_usd: 750,
  max_trades_per_day: 6,
  max_orders_per_day: 20,
  min_reward_risk: 1.0,
  require_stop: true,
  allow_short: false,
  enforce_equity_window: true,
  pdt_guard: false,
  kill_switch_active: false,
  max_open_positions: 8,
  max_tick_age_ms: 15 * 60 * 1000,
  no_entries_before: '09:45',
  no_entries_after: '15:30',
  flat_by: '15:55',
  blocked: []
};

function hhmmToMinutes(hhmm) {
  if (typeof hhmm !== 'string' || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function minutesToHhmm(totalMinutes) {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = String(Math.floor(clamped / 60)).padStart(2, '0');
  const m = String(clamped % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function shiftHhmm(hhmm, deltaMinutes) {
  const mins = hhmmToMinutes(hhmm);
  if (mins == null) return hhmm;
  return minutesToHhmm(mins + deltaMinutes);
}

/**
 * Computes DST-aware New York NYSE session state for an explicit UTC epoch timestamp.
 * @param {number} asOfMs - Epoch milliseconds UTC
 * @param {object} [windowConfig] - Optional overrides for no_entries_before, no_entries_after, flat_by
 */
export function getNyseSessionState(asOfMs, windowConfig = {}) {
  const ts = Number.isFinite(asOfMs) ? asOfMs : 0;
  const date = new Date(ts);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(date);

  const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
  const nyDate = `${map.year}-${map.month}-${map.day}`;
  const hourNum = Number(map.hour) % 24;
  const minNum = Number(map.minute);
  const nyHHMM = `${String(hourNum).padStart(2, '0')}:${String(minNum).padStart(2, '0')}`;
  const weekday = map.weekday;
  const isWeekend = weekday === 'Sat' || weekday === 'Sun';

  const holidayName = NYSE_HOLIDAYS[nyDate] || null;
  const isHoliday = Boolean(holidayName);
  const earlyCloseReason = NYSE_EARLY_CLOSE[nyDate] || null;
  const isEarlyClose = Boolean(earlyCloseReason);

  const closeHHMM = isEarlyClose ? '13:00' : '16:00';
  const marketOpen = !isWeekend && !isHoliday && nyHHMM >= '09:30' && nyHHMM < closeHHMM;

  const baseBefore = windowConfig.no_entries_before ?? '09:45';
  const baseAfter = windowConfig.no_entries_after ?? '15:30';
  const baseFlatBy = windowConfig.flat_by ?? '15:55';

  const effectiveBefore = baseBefore;
  const effectiveAfter = baseAfter && isEarlyClose ? shiftHhmm(baseAfter, -180) : baseAfter;
  const effectiveFlatBy = baseFlatBy && isEarlyClose ? shiftHhmm(baseFlatBy, -180) : baseFlatBy;

  let inTradingWindow = marketOpen;
  if (inTradingWindow && effectiveBefore && nyHHMM < effectiveBefore) inTradingWindow = false;
  if (inTradingWindow && effectiveAfter && nyHHMM > effectiveAfter) inTradingWindow = false;
  if (inTradingWindow && effectiveFlatBy && nyHHMM >= effectiveFlatBy) inTradingWindow = false;

  return {
    nyDate,
    nyHHMM,
    // Numeric HHMM (e.g. 09:45 ET => 945, 15:55 ET => 1555) for arithmetic/exchange clients.
    nyTimeHHMM: hourNum * 100 + minNum,
    weekday,
    isWeekend,
    isHoliday,
    holidayName,
    isEarlyClose,
    earlyCloseReason,
    closeHHMM,
    marketOpen,
    // Explicit aliases so REST/UI clients share one vocabulary with the execution engine.
    isOpen: marketOpen,
    inEntryWindow: inTradingWindow,
    effectiveBefore,
    effectiveAfter,
    effectiveFlatBy,
    inTradingWindow
  };
}

/**
 * Classifies an order as an EXIT (reduces an existing opposite-side position without flipping)
 * or an ENTRY (opens new exposure, adds to same side, or flips net direction).
 */
export function classifyOrderIntent(order, positions = []) {
  const sym = String(order?.symbol || '').toUpperCase().trim();
  const side = String(order?.side || '').toUpperCase().trim();
  const qty = Number(order?.qty);
  if (!sym || !['BUY', 'SELL'].includes(side) || !Number.isFinite(qty) || qty <= 0) {
    return 'ENTRY';
  }
  const oppositeSide = side === 'BUY' ? 'SELL' : 'BUY';
  const openOppositeQty = (positions || [])
    .filter(p => String(p.symbol || '').toUpperCase().trim() === sym && String(p.side || '').toUpperCase().trim() === oppositeSide)
    .reduce((sum, p) => sum + (Number(p.qty) || 0), 0);

  return openOppositeQty > 0 && qty <= openOppositeQty ? 'EXIT' : 'ENTRY';
}

function resolveQuoteUsd(spec, price, overrideRate = null) {
  if (Number.isFinite(overrideRate) && overrideRate > 0) return overrideRate;
  if (!spec || !spec.quoteCurrency || ['USD', 'USDT', 'USDC'].includes(spec.quoteCurrency)) return 1.0;
  if (spec.baseCurrency === 'USD' && Number.isFinite(price) && price > 0) return 1 / price;
  return null;
}

/**
 * Evaluates a single proposed order against pure risk & execution rules at explicit timestamp `asOf`.
 */
export function evaluateExecutionRules({
  order = {},
  account = {},
  config = {},
  spec = null,
  asOf = 0,
  freshQuote = null,
  quoteToUsdRate = null
}) {
  const cfg = { ...DEFAULT_EXECUTION_CONFIG, ...config };
  const sym = String(order.symbol || '').toUpperCase().trim();
  const resolvedSpec = spec || (sym ? getSymbolSpec(sym) : {
    symbol: sym,
    assetClass: 'EQUITY',
    contractSize: 1,
    defaultLeverage: 1,
    minLot: 1,
    maxLot: 1000000,
    lotStep: 1,
    pricePrecision: 2,
    quoteCurrency: 'USD'
  });

  const positions = Array.isArray(account.positions) ? account.positions : [];
  const pendingOrders = Array.isArray(account.pendingOrders) ? account.pendingOrders : [];
  const intent = classifyOrderIntent(order, positions);

  const reasons = [];
  const warnings = [];

  const side = String(order.side || '').toUpperCase().trim();
  const orderType = String(order.orderType || order.type || 'MARKET').toUpperCase().trim();
  const qty = Number(order.qty);
  const planEntry = Number(order.entryPrice ?? order.limitPrice);
  const stopLoss = order.stopLoss != null && order.stopLoss !== '' ? Number(order.stopLoss) : null;
  const takeProfit = order.takeProfit != null && order.takeProfit !== '' ? Number(order.takeProfit) : null;

  // Structural / format checks apply to BOTH entries and exits
  if (!sym || !['BUY', 'SELL'].includes(side) || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(planEntry) || planEntry <= 0) {
    reasons.push('format: Missing valid symbol, side (BUY/SELL), finite positive qty, or entryPrice.');
  }

  if (Number.isFinite(qty) && qty > 0) {
    if (qty < resolvedSpec.minLot || qty > resolvedSpec.maxLot) {
      reasons.push(`lot_bounds: Qty ${qty} outside instrument bounds [${resolvedSpec.minLot}, ${resolvedSpec.maxLot}].`);
    } else {
      const steps = qty / resolvedSpec.lotStep;
      if (Math.abs(steps - Math.round(steps)) > 1e-4) {
        reasons.push(`lot_step: Qty ${qty} must align with lotStep ${resolvedSpec.lotStep}.`);
      }
    }
  }

  if (intent === 'ENTRY' && side === 'SELL' && !cfg.allow_short) {
    const holdingLong = positions.some(p => String(p.symbol || '').toUpperCase() === sym && p.side === 'BUY');
    if (!holdingLong) {
      reasons.push('short: Short selling is disabled in risk config.');
    }
  }

  // Determine conservative entry reference (limit price for LIMIT; worst-case of plan vs fresh quote for MARKET)
  let effectiveEntry = planEntry;
  const maxTickAge = Number(cfg.max_tick_age_ms) || DEFAULT_EXECUTION_CONFIG.max_tick_age_ms;
  if (orderType === 'MARKET' && freshQuote && Number.isFinite(freshQuote.price) && freshQuote.price > 0) {
    const ageMs = Number.isFinite(freshQuote.timestamp) ? (asOf - freshQuote.timestamp) : 0;
    if (ageMs < 0) {
      warnings.push('quote: Quote timestamp is ahead of asOf clock; using plan entry.');
    } else if (ageMs > maxTickAge) {
      warnings.push(`quote: Fresh quote is stale (${Math.round(ageMs / 60000)}m old > ${Math.round(maxTickAge / 60000)}m); using plan entry.`);
    } else if (Number.isFinite(planEntry) && planEntry > 0) {
      effectiveEntry = side === 'BUY'
        ? Math.max(planEntry, freshQuote.price)
        : Math.min(planEntry, freshQuote.price);
    }
  }

  const usdPerQuote = resolveQuoteUsd(resolvedSpec, effectiveEntry, quoteToUsdRate);
  if (!Number.isFinite(usdPerQuote) || usdPerQuote <= 0) {
    reasons.push(`fx_rate: Missing USD conversion rate for ${resolvedSpec.quoteCurrency} quote pair (${sym}).`);
  }

  const isEquity = resolvedSpec.assetClass === 'EQUITY' || resolvedSpec.assetClass === 'ETF';
  const session = isEquity ? getNyseSessionState(asOf, cfg) : null;

  const entryReasons = [];
  const emitEntryRule = (msg) => {
    if (intent === 'EXIT') warnings.push(`exit_exempt(${msg})`);
    else entryReasons.push(msg);
  };

  if (cfg.kill_switch_active) {
    emitEntryRule('kill_switch: Emergency Global Kill Switch is ACTIVE.');
  }
  if (Array.isArray(cfg.blocked) && cfg.blocked.includes(sym)) {
    emitEntryRule(`blocked: ${sym} is on the restricted symbol blocklist.`);
  }

  const safeQuoteRate = usdPerQuote || 0;
  const notional = Number.isFinite(qty * effectiveEntry) ? qty * effectiveEntry * resolvedSpec.contractSize * safeQuoteRate : 0;
  const marginRequired = notional / (resolvedSpec.defaultLeverage || 1);

  if (notional > 0 && notional < cfg.min_order_usd) {
    emitEntryRule(`size: Order notional $${notional.toFixed(2)} below minimum $${cfg.min_order_usd}.`);
  }
  if (marginRequired > cfg.max_order_usd) {
    emitEntryRule(`size: Capital deployed $${marginRequired.toFixed(2)} exceeds max_order_usd ($${cfg.max_order_usd}).`);
  }

  const cashBuffer = cfg.budget * (cfg.cash_buffer_pct / 100);
  const reservedPendingMargin = pendingOrders.reduce((sum, p) => {
    const pSpec = p.spec || getSymbolSpec(p.symbol);
    const pRate = resolveQuoteUsd(pSpec, p.triggerPrice, null) || 0;
    return sum + (((p.qty || 0) * (p.triggerPrice || 0) * pSpec.contractSize * pRate) / (pSpec.defaultLeverage || 1));
  }, 0);
  const cash = Number.isFinite(account.cash) ? account.cash : cfg.budget;
  if ((cash - reservedPendingMargin - marginRequired) < cashBuffer) {
    emitEntryRule(`cash: Order leaves cash below ${cfg.cash_buffer_pct}% reserve buffer ($${cashBuffer.toFixed(0)}).`);
  }

  const maxPosAllowed = cfg.budget * (cfg.max_position_pct / 100);
  if (marginRequired > maxPosAllowed) {
    emitEntryRule(`position: Deployed value $${marginRequired.toFixed(2)} exceeds max_position_pct (${cfg.max_position_pct}%).`);
  }

  const alreadyOpenSameSide = positions.some(p => String(p.symbol || '').toUpperCase() === sym && p.side === side);
  if (alreadyOpenSameSide) {
    emitEntryRule(`duplicate: Open ${side} position already active on ${sym}.`);
  }
  if (!alreadyOpenSameSide && positions.length >= cfg.max_open_positions) {
    emitEntryRule(`max_positions: Reached max_open_positions (${cfg.max_open_positions}).`);
  }

  if ((account.ordersToday || 0) >= cfg.max_orders_per_day) {
    emitEntryRule(`daily limit: Reached max_orders_per_day (${cfg.max_orders_per_day}).`);
  }
  if ((account.tradesToday || 0) >= cfg.max_trades_per_day) {
    emitEntryRule(`trades: Reached max_trades_per_day (${cfg.max_trades_per_day}).`);
  }

  if (cfg.require_stop && (!Number.isFinite(stopLoss) || stopLoss <= 0)) {
    emitEntryRule('stop: Mandatory stopLoss missing.');
  }
  if (Number.isFinite(stopLoss) && stopLoss > 0 && Number.isFinite(effectiveEntry) && effectiveEntry > 0) {
    if (side === 'BUY' && stopLoss >= effectiveEntry) {
      emitEntryRule(`stop: BUY stop (${stopLoss}) must be strictly below entry (${effectiveEntry}).`);
    } else if (side === 'SELL' && stopLoss <= effectiveEntry) {
      emitEntryRule(`stop: SELL stop (${stopLoss}) must be strictly above entry (${effectiveEntry}).`);
    }
  }
  if (Number.isFinite(takeProfit) && takeProfit > 0 && Number.isFinite(effectiveEntry) && effectiveEntry > 0) {
    if (side === 'BUY' && takeProfit <= effectiveEntry) {
      emitEntryRule(`target: BUY target (${takeProfit}) must be strictly above entry (${effectiveEntry}).`);
    } else if (side === 'SELL' && takeProfit >= effectiveEntry) {
      emitEntryRule(`target: SELL target (${takeProfit}) must be strictly below entry (${effectiveEntry}).`);
    }
  }

  const realizedLossToday = (account.dailyRealizedPnl || 0) < 0 ? Math.abs(account.dailyRealizedPnl) : 0;
  const openPotentialLosses = positions.reduce((acc, p) => {
    if (!p.stopLoss) return acc;
    const pSpec = p.spec || getSymbolSpec(p.symbol);
    const pRate = resolveQuoteUsd(pSpec, p.entryPrice, null) || 0;
    return acc + (Math.abs(p.entryPrice - p.stopLoss) * p.qty * pSpec.contractSize * pRate);
  }, 0);

  if (realizedLossToday >= cfg.max_daily_loss_usd) {
    emitEntryRule(`daily loss: Realized daily loss ($${realizedLossToday.toFixed(2)}) reached limit ($${cfg.max_daily_loss_usd}).`);
  }

  let riskUsd = 0;
  let rrr = null;
  if (Number.isFinite(stopLoss) && stopLoss > 0 && Number.isFinite(effectiveEntry) && effectiveEntry > 0 && Number.isFinite(qty)) {
    const stopDist = Math.abs(effectiveEntry - stopLoss);
    riskUsd = Number((qty * stopDist * resolvedSpec.contractSize * safeQuoteRate).toFixed(2));
    if (riskUsd > cfg.max_loss_per_trade_usd) {
      emitEntryRule(`loss: Max stop loss $${riskUsd.toFixed(2)} exceeds max_loss_per_trade_usd ($${cfg.max_loss_per_trade_usd}).`);
    }

    const projectedWorstDaily = realizedLossToday + openPotentialLosses + riskUsd;
    if (projectedWorstDaily > cfg.max_daily_loss_usd) {
      emitEntryRule(`daily loss: Worst-case daily drawdown ($${projectedWorstDaily.toFixed(2)}) exceeds limit ($${cfg.max_daily_loss_usd}).`);
    }

    if (Number.isFinite(takeProfit) && takeProfit > 0 && stopDist > 0) {
      const rewardDist = side === 'BUY' ? (takeProfit - effectiveEntry) : (effectiveEntry - takeProfit);
      rrr = Number((rewardDist / stopDist).toFixed(2));
      if (rrr < cfg.min_reward_risk) {
        emitEntryRule(`reward:risk: Plan RRR ${rrr.toFixed(2)}R is below minimum ${cfg.min_reward_risk}R.`);
      }
    }
  }

  if (isEquity && cfg.enforce_equity_window && session && !session.inTradingWindow) {
    const reasonDetail = session.isHoliday
      ? `NYSE holiday (${session.holidayName})`
      : session.isWeekend
        ? 'weekend market closed'
        : `outside ${session.effectiveBefore}-${session.effectiveAfter} ET window (current ${session.nyHHMM} ET${session.isEarlyClose ? `, early close ${session.closeHHMM}` : ''})`;
    emitEntryRule(`window: ${reasonDetail}.`);
  }

  if (isEquity && cfg.pdt_guard && cash < 25000 && (account.dayTradesLast5Days ?? account.tradesToday ?? 0) >= 3) {
    emitEntryRule('pdt_guard: Pattern Day Trader limit reached under $25,000 equity.');
  }

  const allReasons = [...reasons, ...entryReasons];
  const passed = allReasons.length === 0;

  return {
    verdict: passed ? 'PASS' : 'BLOCK',
    passed,
    intent,
    reasons: allReasons,
    warnings,
    effectiveEntry: Number.isFinite(effectiveEntry) ? Number(effectiveEntry.toFixed(resolvedSpec.pricePrecision)) : null,
    riskUsd,
    notional: Number(notional.toFixed(2)),
    marginRequired: Number(marginRequired.toFixed(2)),
    rrr,
    session
  };
}

const REASON_CODE_MAP = [
  ['reward:risk', 'MIN_REWARD_RISK'],
  ['daily loss', 'MAX_DAILY_LOSS'],
  ['daily limit', 'MAX_ORDERS_PER_DAY'],
  ['max_positions', 'MAX_OPEN_POSITIONS'],
  ['lot_bounds', 'LOT_BOUNDS'],
  ['lot_step', 'LOT_STEP'],
  ['kill_switch', 'KILL_SWITCH_ACTIVE'],
  ['fx_rate', 'MISSING_FX_RATE'],
  ['pdt_guard', 'PDT_GUARD'],
  ['format', 'INVALID_ORDER_FORMAT'],
  ['blocked', 'SYMBOL_BLOCKED'],
  ['position', 'POSITION_CAP'],
  ['duplicate', 'DUPLICATE_POSITION'],
  ['trades', 'MAX_TRADES_PER_DAY'],
  ['target', 'TARGET_INVALID'],
  ['window', 'ENTRY_WINDOW'],
  ['short', 'SHORT_DISABLED'],
  ['size', 'ORDER_SIZE'],
  ['cash', 'CASH_BUFFER'],
  ['stop', 'STOP_INVALID'],
  ['loss', 'MAX_LOSS_PER_TRADE']
];

function deriveReasonCode(reason, duplicateInBatch = false) {
  if (typeof reason !== 'string') return 'BLOCKED';
  if (reason.startsWith('duplicate:') && duplicateInBatch) return 'BATCH_DUPLICATE_SYMBOL';
  for (const [prefix, code] of REASON_CODE_MAP) {
    if (reason.startsWith(`${prefix}:`) || reason.startsWith(`${prefix} `)) return code;
  }
  return 'BLOCKED';
}

/**
 * Evaluates a batch of orders sequentially, simulating each PASS order's impact
 * on cash, positions, daily trade/order counts, and open stop risk for subsequent orders.
 */
export function evaluateBatchExecutionRules(orders = [], { account = {}, config = {}, asOf = 0, quotesBySymbol = {} } = {}) {
  const simAccount = {
    cash: Number.isFinite(account.cash) ? account.cash : (config.budget ?? DEFAULT_EXECUTION_CONFIG.budget),
    positions: Array.isArray(account.positions) ? account.positions.map(p => ({ ...p })) : [],
    pendingOrders: Array.isArray(account.pendingOrders) ? account.pendingOrders.map(p => ({ ...p })) : [],
    dailyRealizedPnl: account.dailyRealizedPnl || 0,
    tradesToday: account.tradesToday || 0,
    ordersToday: account.ordersToday || 0,
    dayTradesLast5Days: account.dayTradesLast5Days
  };

  const results = [];
  const batchEntrySymbols = new Set();
  let allPassed = true;

  for (const order of orders) {
    const sym = String(order.symbol || '').toUpperCase().trim();
    const res = evaluateExecutionRules({
      order,
      account: simAccount,
      config,
      spec: order.spec || null,
      asOf,
      freshQuote: quotesBySymbol[sym] || order.freshQuote || null,
      quoteToUsdRate: order.quoteToUsdRate ?? null
    });

    const duplicateInBatch = res.intent === 'ENTRY' && batchEntrySymbols.has(`${sym}:${String(order.side || '').toUpperCase()}`);
    const reasonCode = res.passed ? null : deriveReasonCode(res.reasons[0], duplicateInBatch);

    results.push({ symbol: sym, side: order.side, allowed: res.passed, reasonCode, ...res });
    if (!res.passed) {
      allPassed = false;
      continue;
    }

    // Apply simulated fill impact to subsequent orders in the batch
    simAccount.ordersToday += 1;
    if (res.intent === 'ENTRY') {
      batchEntrySymbols.add(`${sym}:${String(order.side || '').toUpperCase()}`);
      simAccount.tradesToday += 1;
      simAccount.cash = Math.max(0, simAccount.cash - res.marginRequired);
      simAccount.positions.push({
        symbol: sym,
        side: String(order.side || '').toUpperCase(),
        qty: Number(order.qty),
        entryPrice: res.effectiveEntry,
        stopLoss: order.stopLoss != null ? Number(order.stopLoss) : null,
        spec: order.spec || null
      });
    } else {
      simAccount.cash += res.marginRequired;
      const oppSide = String(order.side || '').toUpperCase() === 'BUY' ? 'SELL' : 'BUY';
      let rem = Number(order.qty);
      for (const pos of simAccount.positions) {
        if (rem <= 0) break;
        if (String(pos.symbol || '').toUpperCase() === sym && pos.side === oppSide && pos.qty > 0) {
          const take = Math.min(pos.qty, rem);
          pos.qty -= take;
          rem -= take;
        }
      }
      simAccount.positions = simAccount.positions.filter(p => p.qty > 0);
    }
  }

  return {
    allPassed,
    results,
    finalAccountSummary: {
      cash: Number(simAccount.cash.toFixed(2)),
      openPositions: simAccount.positions.length,
      tradesToday: simAccount.tradesToday,
      ordersToday: simAccount.ordersToday
    }
  };
}
