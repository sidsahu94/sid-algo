/**
 * Trade Journal & Behavioral Analytics Service
 * Section 13 Specification
 * 
 * Tracks trades, mistake taxonomy, trade quality scores (2x2 skill-vs-luck matrix),
 * and behavioral anomaly detection (tilt, revenge trading, overtrading).
 */

export const MISTAKES_TAXONOMY = [
  'ENTERED_TOO_EARLY',
  'ENTERED_TOO_LATE',
  'CHASED_MARKET',
  'MOVED_SL',
  'REMOVED_SL',
  'WIDENED_SL',
  'TOOK_PROFIT_TOO_EARLY',
  'REVENGE_TRADE',
  'OVERLEVERAGED',
  'IGNORED_TREND',
  'IGNORED_LIQUIDITY',
  'IGNORED_NEWS',
  'IGNORED_CONFIRMATION',
  'TRADED_OUTSIDE_KILLZONE',
  'TRADED_TIRED_OR_TILTED',
  'EMOTIONAL_ENTRY'
];

export class JournalService {
  constructor(db) {
    this.db = db;
  }

  /**
   * Evaluates trade quality score (Setup vs Execution vs Result).
   * Maps to 2x2 Skill vs Luck Quadrants:
   * - Good process / Good result: DESERVED_WIN
   * - Good process / Bad result: BAD_BEAT
   * - Bad process / Good result: LUCKY_WIN (Dangerous habit)
   * - Bad process / Bad result: DESERVED_LOSS
   */
  evaluateTradeQuality(trade) {
    // 1. Setup Quality (0-100)
    let setupScore = 70;
    const rrr = trade.rrr || (trade.takeProfit && trade.stopLoss && trade.entryPrice ?
      Math.abs(trade.takeProfit - trade.entryPrice) / Math.max(1e-6, Math.abs(trade.entryPrice - trade.stopLoss)) : 1.5);

    if (rrr >= 2.0) setupScore += 15;
    else if (rrr < 1.5) setupScore -= 15;
    if (trade.confluenceScore && trade.confluenceScore >= 75) setupScore += 15;

    // 2. Execution Quality (0-100)
    let executionScore = 80;
    if (trade.slMoved || trade.widenedStop) executionScore -= 25;
    if (trade.slRemoved) executionScore -= 40;
    if (trade.planFollowed === false) executionScore -= 30;
    if (trade.mistakes && Array.isArray(trade.mistakes)) {
      executionScore -= (trade.mistakes.length * 15);
    }

    setupScore = Math.max(0, Math.min(100, setupScore));
    executionScore = Math.max(0, Math.min(100, executionScore));

    const isGoodProcess = executionScore >= 70 && setupScore >= 70;
    const isGoodResult = (trade.pnl != null ? trade.pnl > 0 : (trade.rMultiple != null ? trade.rMultiple > 0 : false));

    let quadrant = 'DESERVED_WIN';
    if (isGoodProcess && !isGoodResult) quadrant = 'BAD_BEAT';
    else if (!isGoodProcess && isGoodResult) quadrant = 'LUCKY_WIN';
    else if (!isGoodProcess && !isGoodResult) quadrant = 'DESERVED_LOSS';

    return {
      setupQuality: setupScore,
      executionQuality: executionScore,
      processGrade: isGoodProcess ? 'GOOD_PROCESS' : 'POOR_PROCESS',
      resultGrade: isGoodResult ? 'PROFITABLE' : 'LOSS',
      quadrant
    };
  }

  /**
   * Computes comprehensive analytics with mistake impact in R multiples,
   * 2x2 matrix distribution, expectancy, and behavioral alerts.
   */
  getAnalytics(trades = []) {
    if (!trades || trades.length === 0) {
      return {
        totalTrades: 0,
        winRate: 0,
        expectancyR: 0,
        profitFactor: 0,
        quadrants: { DESERVED_WIN: 0, BAD_BEAT: 0, LUCKY_WIN: 0, DESERVED_LOSS: 0 },
        topMistakes: [],
        behavioralAlerts: [],
        byInstrument: {}
      };
    }

    const mistakeCounts = {};
    const mistakeImpactR = {};
    const mistakeDollarLoss = {};

    const quadrants = {
      DESERVED_WIN: 0,
      BAD_BEAT: 0,
      LUCKY_WIN: 0,
      DESERVED_LOSS: 0
    };

    let wins = 0;
    let losses = 0;
    let totalR = 0;
    let grossProfit = 0;
    let grossLoss = 0;

    let consecutiveLosses = 0;
    let maxConsecutiveLosses = 0;
    const behavioralAlerts = [];
    const byInstrument = {};

    // Analyze sequential trades
    for (let i = 0; i < trades.length; i++) {
      const t = trades[i];
      const pnl = Number(t.pnl || 0);
      const r = Number(t.rMultiple != null ? t.rMultiple : (pnl > 0 ? 1.5 : -1.0));

      totalR += r;
      if (pnl > 0 || r > 0) {
        wins++;
        grossProfit += (pnl > 0 ? pnl : r * 100);
      } else {
        losses++;
        grossLoss += Math.abs(pnl < 0 ? pnl : r * 100);
      }

      // 2x2 Evaluation quadrant
      const quality = t.quality || this.evaluateTradeQuality(t);
      if (quadrants[quality.quadrant] !== undefined) {
        quadrants[quality.quadrant]++;
      }

      // Mistake aggregation
      if (Array.isArray(t.mistakes)) {
        for (const m of t.mistakes) {
          mistakeCounts[m] = (mistakeCounts[m] || 0) + 1;
          const rLoss = r < 0 ? Math.abs(r) : 1.0;
          mistakeImpactR[m] = (mistakeImpactR[m] || 0) + rLoss;
          if (pnl < 0) {
            mistakeDollarLoss[m] = (mistakeDollarLoss[m] || 0) + Math.abs(pnl);
          }
        }
      }

      // Track loss streaks
      if (pnl < 0 || r < 0) {
        consecutiveLosses++;
        if (consecutiveLosses > maxConsecutiveLosses) maxConsecutiveLosses = consecutiveLosses;
        if (consecutiveLosses >= 3) {
          behavioralAlerts.push({
            type: 'TILT_WARNING_LOSS_STREAK',
            severity: consecutiveLosses >= 4 ? 'CRITICAL' : 'HIGH',
            tradeId: t.id,
            details: `Loss streak of ${consecutiveLosses} consecutive trades detected. Disciplinary pause recommended.`
          });
        }
      } else {
        consecutiveLosses = 0;
      }

      // Revenge Trade Rule: Re-entry within 15 minutes after a loss with larger position size
      if (i > 0) {
        const prev = trades[i - 1];
        const timeDiffMin = Math.abs((t.timestamp || t.createdAt || 0) - (prev.closedAt || prev.timestamp || prev.createdAt || 0)) / 60000;
        const wasPrevLoss = (prev.pnl || 0) < 0 || (prev.rMultiple || 0) < 0;
        const largerSize = Number(t.lots || 1) > Number(prev.lots || 1);

        if (wasPrevLoss && timeDiffMin <= 15 && largerSize) {
          behavioralAlerts.push({
            type: 'REVENGE_TRADING_DETECTED',
            severity: 'HIGH',
            tradeId: t.id,
            details: `Trade entered within ${Math.round(timeDiffMin)} mins after a loss with larger position size (${t.lots} vs ${prev.lots} lots).`
          });
        }
      }

      // Breakdown by Instrument
      const sym = t.symbol || 'UNKNOWN';
      if (!byInstrument[sym]) {
        byInstrument[sym] = { count: 0, wins: 0, totalPnl: 0, totalR: 0 };
      }
      byInstrument[sym].count++;
      if (pnl > 0 || r > 0) byInstrument[sym].wins++;
      byInstrument[sym].totalPnl += pnl;
      byInstrument[sym].totalR += r;
    }

    // Format top mistakes
    const topMistakes = Object.entries(mistakeCounts)
      .map(([category, count]) => ({
        category,
        count,
        estimatedRImpact: Number((-(mistakeImpactR[category] || 0)).toFixed(2)),
        dollarCost: Number((-(mistakeDollarLoss[category] || 0)).toFixed(2))
      }))
      .sort((a, b) => b.count - a.count);

    const winRate = trades.length > 0 ? Number(((wins / trades.length) * 100).toFixed(1)) : 0;
    const expectancyR = trades.length > 0 ? Number((totalR / trades.length).toFixed(2)) : 0;
    const profitFactor = grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : (grossProfit > 0 ? 99.9 : 0);

    return {
      totalTrades: trades.length,
      winRate,
      expectancyR,
      profitFactor,
      maxConsecutiveLosses,
      quadrants,
      topMistakes,
      behavioralAlerts,
      byInstrument
    };
  }

  /**
   * Export trades as CSV or JSON.
   */
  exportTrades(trades = [], format = 'json') {
    if (format === 'csv') {
      const headers = ['id', 'symbol', 'side', 'entryPrice', 'exitPrice', 'lots', 'pnl', 'rMultiple', 'quadrant', 'mistakes', 'createdAt'];
      const rows = trades.map(t => [
        t.id,
        t.symbol,
        t.side,
        t.entryPrice,
        t.exitPrice || '',
        t.lots || '',
        t.pnl || '',
        t.rMultiple || '',
        t.quality?.quadrant || '',
        (t.mistakes || []).join(';'),
        new Date(t.createdAt || t.timestamp || Date.now()).toISOString()
      ]);
      return [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    }
    return JSON.stringify(trades, null, 2);
  }
}
