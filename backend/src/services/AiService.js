/**
 * Grounded AI Layer: Pair Trader, Risk Officer & Research Assistant
 * Features intent-aware tool routing (journal, concept edge, macro regime, S&R/trend setup),
 * accurate ConceptEdgeLab event formatting, real veto verification, and numeric grounding.
 */

import { assertNoBannedWording } from '@trading-platform/shared';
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

  getTradeJournal(symbol = null) {
    const trades = this.db?.getTrades() || [];
    const filtered = symbol ? trades.filter(t => t.symbol === symbol) : trades;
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
    const regex = /\b\d+(?:\.\d+)?%?\b/g;
    const matches = text.match(regex) || [];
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

  challengeSetup({ symbol, side, entryPrice, stopLoss, takeProfit, confluenceScore = 70 }) {
    const objections = [];
    const macro = this.getMacroDashboard(symbol);

    const risk = Math.abs(entryPrice - stopLoss);
    const reward = Math.abs(takeProfit - entryPrice);
    const rrr = risk > 0 ? Number((reward / risk).toFixed(2)) : 0;

    if (rrr < 1.5) {
      objections.push({
        severity: 'HIGH',
        category: 'POOR_RRR',
        message: `Planned RRR of 1:${rrr} is below the 1:1.5 threshold. Inadequate asymmetric risk.`
      });
    }

    if (symbol === 'XAUUSD' && macro.macroRegime) {
      if (side === 'BUY' && macro.macroRegime.bias === 'BEARISH') {
        objections.push({
          severity: 'CRITICAL',
          category: 'MACRO_HEADWIND',
          message: `Long position opposes macro regime: ${macro.macroRegime.description}`
        });
      } else if (side === 'SELL' && macro.macroRegime.bias === 'BULLISH') {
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
      : `Setup challenged with ${objections.length} substantive risk objections. Review RRR (${rrr}) and macro alignment.`;

    assertNoBannedWording(responseText);

    return {
      symbol,
      side,
      entryPrice,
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

  /**
   * Intent-aware Conversational Assistant invoking grounded live tools & numeric verification.
   */
  chat({ message = '', symbol = 'BTCUSDT' }) {
    assertNoBannedWording(message);
    const q = String(message).toLowerCase();

    const state = this.getMarketState(symbol, '5m');
    const liveAnalysis = this.db?.getAnalysis(symbol, '5m') || this.db?.getAnalysis(symbol, '1m') || null;
    const journal = this.getTradeJournal(null);
    const groundTruth = [
      state.price,
      journal.totalTrades,
      journal.winRate,
      journal.totalPnl
    ];

    const parts = [];

    if (q.includes('journal') || q.includes('win') || q.includes('mistake') || q.includes('pnl')) {
      parts.push(`Journal overview: ${journal.totalTrades} closed trades, win rate ${journal.winRate}%, net PnL $${journal.totalPnl}.`);
    }

    if (q.includes('macro') || q.includes('yield') || q.includes('dxy') || q.includes('gold') || symbol === 'XAUUSD') {
      const macro = this.getMacroDashboard(symbol);
      if (macro?.macroRegime) {
        groundTruth.push(macro.keyDrivers?.realYield10Y?.current, macro.keyDrivers?.dollarIndexDxy?.current, macro.keyDrivers?.goldSilverRatio?.ratio);
        parts.push(`Macro regime for ${symbol}: ${macro.macroRegime.regime} (${macro.macroRegime.bias}). 10Y Real Yield: ${macro.keyDrivers?.realYield10Y?.current ?? 'N/A'}%, DXY: ${macro.keyDrivers?.dollarIndexDxy?.current ?? 'N/A'}, Gold/Silver Ratio: ${macro.keyDrivers?.goldSilverRatio?.ratio ?? 'N/A'}.`);
      }
    }

    if (q.includes('edge') || q.includes('backtest') || q.includes('concept') || q.includes('study')) {
      const study = this.runConceptStudy('BREAKOUT', symbol, '5m');
      if (study && study.n > 0) {
        groundTruth.push(study.n, study.successRateOneR, study.meanForward5BarATR, study.pValue);
        parts.push(`Concept Edge (${symbol} 5m, n=${study.n}): +1R Rate ${study.successRateOneR}%, Fwd 5-bar Mean ${study.meanForward5BarATR} ATR (p=${study.pValue}). ${study.conclusion}`);
      } else {
        parts.push(`Concept Edge (${symbol}): ${study?.conclusion || 'waiting for 40+ closed bars before running statistical event study.'}`);
      }
    }

    if (parts.length === 0 || q.includes('setup') || q.includes('signal') || q.includes('trend') || q.includes('support') || q.includes('resistance') || q.includes('price')) {
      const score = liveAnalysis?.signal?.score ?? 0;
      const rsi = liveAnalysis?.indicators?.rsi14 ?? 50;
      const atr = liveAnalysis?.indicators?.atr14 ?? 0;
      const trend = liveAnalysis?.structure?.trend || 'RANGE';
      const sigState = liveAnalysis?.signal?.state || 'NO_TRADE';
      const sup = liveAnalysis?.structure?.nearestSupport?.level ?? null;
      const res = liveAnalysis?.structure?.nearestResistance?.level ?? null;
      const plan = liveAnalysis?.signal?.tradePlan;

      groundTruth.push(score, rsi, atr, sup, res);
      if (plan) groundTruth.push(plan.entry, plan.stopLoss, plan.takeProfit, plan.targetR);

      const srText = (sup || res) ? ` Support: ${sup ?? 'N/A'}, Resistance: ${res ?? 'N/A'}.` : '';
      const planText = plan
        ? ` Actionable Plan (${plan.side}): Entry ${plan.entry}, SL ${plan.stopLoss}, TP ${plan.takeProfit} (${plan.targetR}R).`
        : ' No active setup plan while signal remains non-actionable.';

      parts.unshift(`${symbol} (${liveAnalysis?.dataMode || 'OFFLINE'}): Price ${state.price ?? 'N/A'}, Trend ${trend}, RSI ${rsi}, ATR ${atr}, Signal ${sigState} (confluence score ${score}).${srText}${planText}`);
    }

    const reply = parts.join(' ');
    assertNoBannedWording(reply);
    const verification = this.verifyNumericGrounding(reply, groundTruth);

    return {
      response: reply,
      verified: verification.passed,
      groundedNumbersCount: verification.verifiedCount,
      timestamp: Date.now()
    };
  }
}
