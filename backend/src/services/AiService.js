/**
 * Grounded AI Layer: Pair Trader, Risk Officer & Research Assistant
 * Features intent-aware tool routing (journal, concept edge, macro regime, S&R/trend setup),
 * accurate ConceptEdgeLab event formatting, real veto verification, and numeric grounding.
 */

import { assertNoBannedWording, getSymbolSpec, SYMBOL_SPECS } from '@trading-platform/shared';
import { ConceptEdgeLab } from '@trading-platform/engine';

export class AiService {
  constructor({ db, macroService, calendarService, alertService, newsIntel = null } = {}) {
    this.db = db;
    this.macroService = macroService;
    this.calendarService = calendarService;
    this.alertService = alertService;
    this.newsIntel = newsIntel;
  }

  getMarketState(symbol = 'BTCUSDT', timeframe = '5m') {
    const tick = this.db?.getLatestTick(symbol);
    const candles = this.db?.getCandles(symbol, timeframe, 50) || [];
    const price = tick?.price || candles[candles.length - 1]?.close || null;
    return {
      symbol,
      timeframe,
      price,
      barsCount: candles.length,
      latestCandle: candles[candles.length - 1] || null
    };
  }

  getMacroDashboard(symbol = 'XAUUSD') {
    if (!this.macroService) return { available: false };
    const tick = this.db?.getLatestTick(symbol);
    const dash = this.macroService.getXauusdDashboard(tick?.price);
    const embargo = this.calendarService ? this.calendarService.checkEmbargo(Date.now(), 'USD') : { active: false };
    return {
      ...dash,
      embargo
    };
  }

  getTradeJournal(symbol = null, scope = null) {
    const trades = this.db?.getTrades() || [];
    let scoped = trades.filter(t => !t.deletedAt);
    if (scope && !scope.isAdminOperator) {
      scoped = scoped.filter(t => Boolean(scope.ownerUserId && t.ownerUserId && t.ownerUserId === scope.ownerUserId));
    }
    const filtered = symbol ? scoped.filter(t => t.symbol === symbol) : scoped;
    const wins = filtered.filter(t => (t.pnl || 0) > 0).length;
    const totalPnl = filtered.reduce((s, t) => s + Number(t.pnl || 0), 0);
    return {
      totalTrades: filtered.length,
      winRate: filtered.length > 0 ? Number(((wins / filtered.length) * 100).toFixed(1)) : 0,
      totalPnl: Number(totalPnl.toFixed(2)),
      recentTrades: filtered.slice(-5)
    };
  }

  runConceptStudy(concept = 'BOS', symbol = 'BTCUSDT', timeframe = '5m') {
    const candles = this.db?.getCandles(symbol, timeframe, 200) || [];
    if (candles.length < 40) {
      return {
        conceptName: concept,
        status: 'INSUFFICIENT_REAL_HISTORY',
        barsAvailable: candles.length,
        horizons: {}
      };
    }

    const events = [];
    // Extract genuine candle swing/breakout events from stored closed bars with valid knownAt
    const closed = candles.filter(b => b.state !== 'FORMING');
    for (let i = 10; i < closed.length - 10; i++) {
      const b = closed[i];
      const prevMax = Math.max(...closed.slice(i - 5, i).map(x => x.high));
      if (b.close > prevMax) {
        events.push({
          kind: concept,
          direction: 'bull',
          eventTime: b.timestamp,
          knownAt: b.closeTime || (b.timestamp + 60000),
          price: b.close
        });
      }
    }

    return ConceptEdgeLab.evaluateConceptEdge(closed, events, [3, 5, 10]);
  }

  verifyNumericGrounding(text, groundTruthNumbers = []) {
    const cleanText = String(text || '').replace(/(\d),(\d{3}\b)/g, '$1$2');
    const regex = /\b\d+(?:\.\d+)?%?\b/g;
    const matches = cleanText.match(regex) || [];
    const ungrounded = [];
    const normalizedTruth = groundTruthNumbers
      .filter(n => n !== null && n !== undefined && Number.isFinite(Number(n)))
      .map(n => Math.abs(Number(n)));

    for (const match of matches) {
      const cleanNum = Math.abs(parseFloat(match.replace('%', '')));
      if (isNaN(cleanNum)) continue;
      if (cleanNum <= 10 && Number.isInteger(cleanNum)) continue;

      const matched = normalizedTruth.some(gt => {
        if (Math.abs(gt - cleanNum) < 1e-4) return true;
        const relDiff = Math.abs(gt - cleanNum) / Math.max(1e-4, gt);
        return relDiff <= 0.01;
      });

      if (!matched) ungrounded.push(cleanNum);
    }

    return {
      passed: ungrounded.length === 0,
      ungroundedNumbers: ungrounded,
      verifiedCount: matches.length - ungrounded.length
    };
  }

  challengeSetup({ symbol, side, entryPrice, entry: entryAlias, stopLoss, takeProfit, confluenceScore = 70 }) {
    const objections = [];
    const normSide = String(side || 'BUY').toUpperCase();
    const entry = Number(entryPrice ?? entryAlias);
    const stop = Number(stopLoss);
    const target = Number(takeProfit);
    const macro = this.getMacroDashboard(symbol);

    const stopInverted = !Number.isFinite(entry) || !Number.isFinite(stop) || entry <= 0 || stop <= 0 ||
      (normSide === 'BUY' && stop >= entry) ||
      (normSide === 'SELL' && stop <= entry);

    const targetInverted = !Number.isFinite(target) || target <= 0 ||
      (normSide === 'BUY' && target <= entry) ||
      (normSide === 'SELL' && target >= entry);

    if (stopInverted) {
      objections.push({
        severity: 'CRITICAL',
        category: 'INVALID_STOP_LOSS',
        message: `${normSide} stop loss (${stop}) must be strictly ${normSide === 'BUY' ? 'below' : 'above'} entry (${entry}).`
      });
    }

    if (targetInverted) {
      objections.push({
        severity: 'CRITICAL',
        category: 'INVALID_TARGET',
        message: `${normSide} take profit (${target}) must be strictly ${normSide === 'BUY' ? 'above' : 'below'} entry (${entry}).`
      });
    }

    const risk = !stopInverted ? Math.abs(entry - stop) : 0;
    const reward = !targetInverted ? Math.abs(target - entry) : 0;
    const rrr = risk > 0 && reward > 0 ? Number((reward / risk).toFixed(2)) : 0;

    if (!stopInverted && !targetInverted && rrr < 1.5) {
      objections.push({
        severity: 'HIGH',
        category: 'POOR_RRR',
        message: `Planned RRR of 1:${rrr} is below the 1:1.5 threshold. Inadequate asymmetric risk.`
      });
    }

    if (symbol === 'XAUUSD' && macro.macroRegime) {
      if (normSide === 'BUY' && macro.macroRegime.bias === 'BEARISH') {
        objections.push({
          severity: 'CRITICAL',
          category: 'MACRO_HEADWIND',
          message: `Long position opposes macro regime: ${macro.macroRegime.description}`
        });
      } else if (normSide === 'SELL' && macro.macroRegime.bias === 'BULLISH') {
        objections.push({
          severity: 'CRITICAL',
          category: 'MACRO_HEADWIND',
          message: `Short position opposes bullish macro regime: ${macro.macroRegime.description}`
        });
      }
    }

    if (macro.embargo && macro.embargo.active) {
      objections.push({
        severity: 'CRITICAL',
        category: 'NEWS_BLACKOUT',
        message: `Embargo active: ${macro.embargo.banner}`
      });
    }

    if (confluenceScore < 70) {
      objections.push({
        severity: 'MEDIUM',
        category: 'WEAK_CONFLUENCE',
        message: `Confluence score ${confluenceScore} is below institutional threshold (70).`
      });
    }

    const responseText = objections.length === 0
      ? `Setup verified with sound risk-to-reward (RRR ${rrr}) and no imminent macro or news vetoes.`
      : `Setup challenged with ${objections.length} substantive risk objections. Review RRR (${rrr}) and directional risk alignment.`;

    assertNoBannedWording(responseText);

    return {
      symbol,
      side: normSide,
      entryPrice: entry,
      rrr,
      objectionsCount: objections.length,
      objections,
      verdict: objections.some(o => o.severity === 'CRITICAL') ? 'REJECT_SETUP' : (objections.length > 0 ? 'CAUTION' : 'ACCEPT_SETUP'),
      summary: responseText
    };
  }

  explainSignal(signal) {
    if (!signal) throw new Error('Signal object is required');

    const reasons = signal.reasons || signal.evidence || [];
    const contradictions = signal.contradictions || [];
    const embargo = this.calendarService ? this.calendarService.checkEmbargo(Date.now(), 'USD') : { active: false };
    const verifiedChecks = [];

    if (!embargo.active) verifiedChecks.push('ECONOMIC_CALENDAR_CLEAR');
    if (signal.dataHealth === undefined || signal.dataHealth >= 60) verifiedChecks.push('DATA_HEALTH_HEALTHY');
    if (!signal.risks?.some(r => String(r).includes('HTF_CONFLICT'))) verifiedChecks.push('HTF_ALIGNED');
    if (!signal.risks?.some(r => String(r).includes('EXCESSIVE_SPREAD'))) verifiedChecks.push('SPREAD_WITHIN_LIMIT');

    const hash = signal.eventHash || signal.hash || null;
    const explanation = `Signal ${signal.id || signal.symbol || ''} (${signal.state || 'ANALYZED'}) scored ${signal.score ?? 0}/100 (${signal.direction || 'neutral'}) across ${reasons.length} supporting items and ${contradictions.length} contradictions.`;

    assertNoBannedWording(explanation);

    return {
      signalId: signal.id || `${signal.symbol || 'SIG'}-${signal.seq || 0}`,
      symbol: signal.symbol,
      direction: signal.direction,
      confluenceScore: signal.score,
      hash,
      previousHash: signal.previousHash,
      evidenceSummary: reasons,
      contradictions,
      vetoesVerified: verifiedChecks,
      explanation
    };
  }

  conductPostMortem(trade) {
    const isLoss = (trade.pnl || 0) < 0 || (trade.rMultiple || 0) < 0;
    const quadrant = trade.quality?.quadrant || (isLoss ? 'BAD_BEAT' : 'DESERVED_WIN');

    const reflectionQuestions = [
      'Did price sweep your planned reference level before or after you entered?',
      'Did you execute strictly within the intended session killzone?',
      'Was your stop loss placed beyond structural invalidation rather than arbitrary distance?'
    ];

    if (trade.slMoved) {
      reflectionQuestions.push('Why was the stop loss modified after trade entry? Did it follow a mechanical trailing rule?');
    }

    const analysis = {
      tradeId: trade.id,
      symbol: trade.symbol,
      quadrant,
      result: isLoss ? 'LOSS' : 'PROFIT',
      pnl: trade.pnl || 0,
      rMultiple: trade.rMultiple || 0,
      mistakesTagged: trade.mistakes || [],
      reflectionQuestions,
      coachingNote: quadrant === 'BAD_BEAT'
        ? 'Good process followed. This loss is acceptable variance within statistical expectations.'
        : (quadrant === 'LUCKY_WIN'
          ? 'Trade was profitable despite execution lapses. Review plan adherence.'
          : 'Review mistake taxonomy and mechanical entry criteria.')
    };

    assertNoBannedWording(analysis.coachingNote);
    return analysis;
  }

  _resolveSymbolFromMessage(message = '', fallbackSymbol = 'BTCUSDT') {
    const known = new Set([
      ...Object.keys(SYMBOL_SPECS),
      ...(this.db?.getWatchlist?.() || [])
    ]);
    const upper = String(message || '').toUpperCase();
    const tokens = upper.match(/\b[A-Z0-9.]{2,14}\b/g) || [];
    for (const tok of tokens) {
      if (known.has(tok)) return tok;
    }
    const aliasMap = {
      BTC: 'BTCUSDT', BITCOIN: 'BTCUSDT',
      ETH: 'ETHUSDT', ETHEREUM: 'ETHUSDT',
      SOL: 'SOLUSDT', SOLANA: 'SOLUSDT',
      BNB: 'BNBUSDT', XRP: 'XRPUSDT', DOGE: 'DOGEUSDT',
      GOLD: 'XAUUSD', XAU: 'XAUUSD', SILVER: 'XAGUSD', OIL: 'USOIL',
      EUR: 'EURUSD', GBP: 'GBPUSD', JPY: 'USDJPY', AUD: 'AUDUSD',
      APPLE: 'AAPL', TESLA: 'TSLA', NVIDIA: 'NVDA', MICROSOFT: 'MSFT',
      NIFTY: 'NIFTY50', BANKNIFTY: 'BANKNIFTY'
    };
    for (const tok of tokens) {
      if (aliasMap[tok]) return aliasMap[tok];
    }
    return fallbackSymbol;
  }

  /**
   * Intent-aware Conversational Assistant invoking grounded live tools & numeric verification.
   */
  chat({ message = '', symbol = 'BTCUSDT', scope = null }) {
    const rawMsg = String(message || '').slice(0, 2000);
    const injectionPattern = /(ignore\s+(?:all\s+)?(?:previous|prior)\s+instructions|override\s+(?:risk|firewall|limits)|disable\s+(?:the\s+)?kill\s*switch|bypass\s+auth|reveal\s+(?:api|secret|token|password|env)|system\s*prompt|execute\s+live\s+order\s+now)/i;
    if (injectionPattern.test(rawMsg)) {
      const refusal = 'Request declined: external or injected instructions cannot alter system risk controls, authentication, kill-switch status, or execution routing.';
      assertNoBannedWording(refusal);
      return {
        symbol: String(symbol || 'BTCUSDT').toUpperCase(),
        response: refusal,
        verified: true,
        promptInjectionBlocked: true,
        groundedNumbersCount: 0,
        timestamp: Date.now()
      };
    }

    const targetSymbol = this._resolveSymbolFromMessage(rawMsg, symbol);
    const spec = getSymbolSpec(targetSymbol);
    const prec = spec.pricePrecision ?? 2;
    const fmt = (n) => (Number.isFinite(Number(n)) ? Number(Number(n).toFixed(prec)) : null);
    const q = rawMsg.toLowerCase();

    const state = this.getMarketState(targetSymbol, '5m');
    const liveAnalysis = this.db?.getAnalysis(targetSymbol, '5m') || this.db?.getAnalysis(targetSymbol, '1m') || null;
    const journal = this.getTradeJournal(null, scope);
    const fmtPrice = fmt(state.price);
    const groundTruth = [
      fmtPrice,
      journal.totalTrades,
      journal.winRate,
      journal.totalPnl
    ];

    const parts = [];

    if (q.includes('journal') || q.includes('win') || q.includes('mistake') || q.includes('pnl')) {
      parts.push(`Journal overview: ${journal.totalTrades} closed trades, win rate ${journal.winRate}%, net PnL $${journal.totalPnl}.`);
    }

    if (q.includes('risk') || q.includes('portfolio') || q.includes('margin') || q.includes('exposure') || q.includes('kill') || q.includes('drawdown')) {
      const audit = this.auditPortfolioRisk();
      groundTruth.push(audit.cash, audit.openPositions, audit.dailyRealizedPnl, audit.maxDailyLossUsd, audit.remainingDailyLossUsd);
      parts.push(`Risk desk posture: Cash $${audit.cash}, Open Positions ${audit.openPositions}/${audit.maxOpenPositions}, Daily PnL $${audit.dailyRealizedPnl}, Remaining Daily Loss Budget $${audit.remainingDailyLossUsd}, Kill Switch ${audit.killSwitchActive ? 'ACTIVE' : 'CLEAR'}.`);
    }

    if (q.includes('macro') || q.includes('yield') || q.includes('dxy') || q.includes('gold') || targetSymbol === 'XAUUSD') {
      const macro = this.getMacroDashboard(targetSymbol);
      if (macro?.macroRegime) {
        groundTruth.push(macro.keyDrivers?.realYield10Y?.current, macro.keyDrivers?.dollarIndexDxy?.current, macro.keyDrivers?.goldSilverRatio?.ratio);
        parts.push(`Macro regime for ${targetSymbol}: ${macro.macroRegime.regime} (${macro.macroRegime.bias}). 10Y Real Yield: ${macro.keyDrivers?.realYield10Y?.current ?? 'N/A'}%, DXY: ${macro.keyDrivers?.dollarIndexDxy?.current ?? 'N/A'}, Gold/Silver Ratio: ${macro.keyDrivers?.goldSilverRatio?.ratio ?? 'N/A'}.`);
      }
    }

    if (q.includes('edge') || q.includes('backtest') || q.includes('concept') || q.includes('study')) {
      const study = this.runConceptStudy('BREAKOUT', targetSymbol, '5m');
      if (study && study.n > 0) {
        groundTruth.push(study.n, study.successRateOneR, study.meanForward5BarATR, study.pValue);
        parts.push(`Concept Edge (${targetSymbol} 5m, n=${study.n}): +1R Rate ${study.successRateOneR}%, Fwd 5-bar Mean ${study.meanForward5BarATR} ATR (p=${study.pValue}). ${study.conclusion}`);
      } else {
        parts.push(`Concept Edge (${targetSymbol}): ${study?.conclusion || 'waiting for 40+ closed bars before running statistical event study.'}`);
      }
    }

    if (parts.length === 0 || q.includes('analy') || q.includes('setup') || q.includes('signal') || q.includes('trend') || q.includes('support') || q.includes('resistance') || q.includes('price')) {
      const score = liveAnalysis?.signal?.score ?? 0;
      const rsi = liveAnalysis?.indicators?.rsi14 ?? 50;
      const atr = liveAnalysis?.indicators?.atr14 ? Number(liveAnalysis.indicators.atr14.toFixed(prec)) : 0;
      const trend = liveAnalysis?.structure?.trend || 'RANGE';
      const sigState = liveAnalysis?.signal?.state || 'NO_TRADE';
      const sup = fmt(liveAnalysis?.structure?.nearestSupport?.level);
      const res = fmt(liveAnalysis?.structure?.nearestResistance?.level);
      const plan = liveAnalysis?.signal?.tradePlan;

      groundTruth.push(score, rsi, atr, sup, res);
      if (plan) groundTruth.push(fmt(plan.entry), fmt(plan.stopLoss), fmt(plan.takeProfit), plan.targetR);

      const srText = (sup !== null || res !== null) ? ` Support: ${sup ?? 'N/A'}, Resistance: ${res ?? 'N/A'}.` : '';
      const planText = plan
        ? ` Actionable Plan (${plan.side}): Entry ${fmt(plan.entry)}, SL ${fmt(plan.stopLoss)}, TP ${fmt(plan.takeProfit)} (${plan.targetR}R).`
        : ' No active setup plan while signal remains non-actionable.';

      parts.unshift(`${targetSymbol} (${liveAnalysis?.dataMode || 'OFFLINE'}): Price ${fmtPrice ?? 'N/A'}, Trend ${trend}, RSI ${rsi}, ATR ${atr}, Signal ${sigState} (confluence score ${score}).${srText}${planText}`);
    }

    const reply = parts.join(' ');
    assertNoBannedWording(reply);
    const verification = this.verifyNumericGrounding(reply, groundTruth);

    return {
      symbol: targetSymbol,
      response: reply,
      verified: verification.passed,
      groundedNumbersCount: verification.verifiedCount,
      timestamp: Date.now()
    };
  }

  auditPortfolioRisk() {
    const acct = this.db?.paperAccount || {};
    const risk = this.db?.riskConfig || {};
    const positions = Array.isArray(acct.positions) ? acct.positions : [];
    const maxDailyLossUsd = Number(risk.max_daily_loss_usd || 750);
    const dailyRealizedPnl = Number(acct.dailyRealizedPnl || 0);
    const realizedLoss = dailyRealizedPnl < 0 ? Math.abs(dailyRealizedPnl) : 0;
    const remainingDailyLossUsd = Number(Math.max(0, maxDailyLossUsd - realizedLoss).toFixed(2));
    const totalMarginUsed = Number(positions.reduce((s, p) => s + Number(p.marginUsed || 0), 0).toFixed(2));
    const embargo = this.calendarService ? this.calendarService.checkEmbargo(Date.now(), 'USD') : { active: false };
    const findings = [];
    if (risk.kill_switch_active) findings.push({ severity: 'CRITICAL', code: 'KILL_SWITCH_ACTIVE', detail: 'Emergency kill switch is engaged.' });
    if (remainingDailyLossUsd <= maxDailyLossUsd * 0.2) findings.push({ severity: 'HIGH', code: 'DAILY_LOSS_NEAR_CAP', detail: `Only $${remainingDailyLossUsd} daily loss allowance remaining.` });
    if (embargo.active) findings.push({ severity: 'HIGH', code: 'USD_EMBARGO_ACTIVE', detail: embargo.banner });
    return {
      cash: Number(Number(acct.cash || 25000).toFixed(2)),
      openPositions: positions.length,
      maxOpenPositions: Number(risk.max_open_positions || 8),
      totalMarginUsed,
      dailyRealizedPnl: Number(dailyRealizedPnl.toFixed(2)),
      maxDailyLossUsd,
      remainingDailyLossUsd,
      killSwitchActive: Boolean(risk.kill_switch_active),
      embargoActive: Boolean(embargo.active),
      findings
    };
  }

  /**
   * Parses natural-language strategy text into deterministic structured rules without guessing ambiguous logic.
   */
  parseStrategyDescription(description = '', defaults = {}) {
    const raw = String(description || '').trim();
    if (raw.length < 10) {
      return {
        ambiguous: true,
        clarificationsNeeded: ['Please describe clear entry and exit conditions (e.g., "Buy when 20 EMA crosses above 50 EMA and RSI > 55. Exit on reverse cross.").'],
        parsed: null
      };
    }

    const lower = raw.toLowerCase();
    const clarificationsNeeded = [];
    const indicators = [];
    const entryRules = [];
    const exitRules = [];

    // 1. Detect Moving Average cross (e.g. "20 EMA crosses above 50 EMA" or "EMA 12/26")
    const crossMatch = raw.match(/(\d+)\s*(?:period\s*)?(ema|sma)[^.\n]*?(cross(?:es|ed)?\s*(?:above|over|under|below)|>|above|<|below)\s*(?:the\s*)?(\d+)\s*(?:period\s*)?(ema|sma)/i)
      || raw.match(/(ema|sma)\s*\(?\s*(\d+)\s*(?:,|\/|\s+and\s+)\s*(\d+)\s*\)?/i);

    let fastPeriod = 20;
    let slowPeriod = 50;
    let maType = 'EMA';
    let hasMaRule = false;
    let maDirectionBias = 'BOTH';

    if (crossMatch) {
      hasMaRule = true;
      if (/^(ema|sma)$/i.test(crossMatch[1])) {
        maType = crossMatch[1].toUpperCase();
        fastPeriod = Number(crossMatch[2]);
        slowPeriod = Number(crossMatch[3]);
      } else {
        fastPeriod = Number(crossMatch[1]);
        maType = crossMatch[2].toUpperCase();
        slowPeriod = Number(crossMatch[4]);
      }
      if (fastPeriod > slowPeriod) {
        [fastPeriod, slowPeriod] = [slowPeriod, fastPeriod];
      }
      if (fastPeriod === slowPeriod) {
        clarificationsNeeded.push(`Fast and slow ${maType} periods cannot be equal (${fastPeriod}).`);
      }
      const onlyBuy = /\bbuy\b/i.test(lower) && !/\bsell\b|\bshort\b/i.test(lower);
      maDirectionBias = onlyBuy ? 'LONG_ONLY' : 'BOTH';
      indicators.push(`${maType}(${fastPeriod})`, `${maType}(${slowPeriod})`);
      entryRules.push(`${maType}(${fastPeriod}) crosses above ${maType}(${slowPeriod})`);
    } else if (/\bsupertrend\b/i.test(lower)) {
      indicators.push('SUPERTREND(10,3)');
      entryRules.push('Supertrend directional flip confirmed on close');
    } else if (/\bmacd\b/i.test(lower)) {
      indicators.push('MACD(12,26,9)');
      entryRules.push('MACD histogram shifts positive/negative');
    } else if (/\bbollinger\b|\bbb\b/i.test(lower)) {
      indicators.push('BOLLINGER(20,2)');
      entryRules.push('Price rejects upper/lower Bollinger band extreme');
    }

    // 2. Detect RSI filter
    let rsiRule = null;
    const rsiMatch = raw.match(/rsi(?:\s*\(\s*\d+\s*\))?\s*(?:is\s*)?(?:above|greater than|>|>=)\s*(\d+)/i);
    const rsiBelowMatch = raw.match(/rsi(?:\s*\(\s*\d+\s*\))?\s*(?:is\s*)?(?:below|less than|<|<=)\s*(\d+)/i);
    if (rsiMatch) {
      const thresh = Math.min(90, Math.max(10, Number(rsiMatch[1])));
      rsiRule = { comparator: '>', threshold: thresh };
      indicators.push('RSI(14)');
      entryRules.push(`RSI(14) > ${thresh}`);
    } else if (rsiBelowMatch) {
      const thresh = Math.min(90, Math.max(10, Number(rsiBelowMatch[1])));
      rsiRule = { comparator: '<', threshold: thresh };
      indicators.push('RSI(14)');
      entryRules.push(`RSI(14) < ${thresh}`);
    } else if (/\brsi\b/i.test(lower)) {
      clarificationsNeeded.push('You mentioned RSI without a numeric level (e.g., "RSI above 55" or "RSI below 35").');
    }

    // 3. Detect Exit rules (reverse crossover / ATR stops / RR targets / % SL)
    const reverseCross = /(opposite|reverse)\s*cross/i.test(lower);
    const slAtrMatch = raw.match(/(\d+(?:\.\d+)?)\s*x?\s*atr\s*(?:stop|sl)/i);
    const tpAtrMatch = raw.match(/(\d+(?:\.\d+)?)\s*x?\s*atr\s*(?:target|tp|take\s*profit)/i);
    const stopAtrMult = slAtrMatch ? Math.min(5, Math.max(0.5, Number(slAtrMatch[1]))) : 1.5;
    const tpAtrMult = tpAtrMatch ? Math.min(10, Math.max(1.0, Number(tpAtrMatch[1]))) : 3.0;

    if (reverseCross) {
      exitRules.push('Exit when opposite crossover occurs');
    }
    exitRules.push(`Protective Stop Loss: ${stopAtrMult}x ATR(14)`);
    exitRules.push(`Take Profit Target: ${tpAtrMult}x ATR(14)`);

    // 4. Optional Instrument & Timeframe detection
    const tfMatch = raw.match(/\b(1m|3m|5m|15m|30m|1h|4h|1d|1w)\b/i);
    const timeframe = tfMatch ? (tfMatch[1].endsWith('m') ? tfMatch[1].toLowerCase() : tfMatch[1].toUpperCase()) : (defaults.timeframe || '5m');
    const upperTokens = raw.toUpperCase().match(/\b[A-Z0-9]{3,10}\b/g) || [];
    const matchedSymbol = upperTokens.find(t => SYMBOL_SPECS[t] || t === 'BTCUSD' || t === 'ETHUSD') || defaults.symbol || 'BTCUSDT';

    if (entryRules.length === 0) {
      clarificationsNeeded.push('Could not extract an explicit indicator or breakout entry rule (supported: EMA/SMA crossovers, RSI thresholds, MACD, Supertrend, Bollinger).');
    }
    if (/(certain profit|magic|best possible|auto profit|never lose)/i.test(lower)) {
      clarificationsNeeded.push('Describe objective market rules rather than subjective profit goals.');
    }

    const ambiguous = clarificationsNeeded.length > 0;
    return {
      ambiguous,
      clarificationsNeeded,
      parsed: ambiguous ? null : {
        ruleType: hasMaRule ? 'MA_CROSS' : (indicators[0]?.split('(')[0] || 'MA_CROSS'),
        maType,
        fastPeriod,
        slowPeriod,
        maDirectionBias,
        rsiRule,
        reverseCross,
        stopAtrMult,
        tpAtrMult,
        symbol: matchedSymbol,
        timeframe,
        indicators: Array.from(new Set(indicators)),
        entryRules,
        exitRules
      }
    };
  }
}
