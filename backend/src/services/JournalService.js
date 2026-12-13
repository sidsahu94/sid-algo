/**
 * Trade Journal & Behavioral Analytics Service
 * Handles accurate breakeven accounting, chronological revenge-trade detection,
 * formula-safe CSV export, and bulk broker statement CSV import.
 */

import { calculateMetrics } from '@trading-platform/engine';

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

function sanitizeCsvCell(val) {
  const s = val == null ? '' : String(val).replace(/\r/g, '');
  const neutralized = /^[\t\r ]*[=+\-@]/.test(s) ? `'${s}` : s;
  if (neutralized.includes(',') || neutralized.includes('"') || neutralized.includes('\n') || neutralized.includes('\t')) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

function parseCsvRow(line) {
  const cols = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

function parseBrokerNumber(raw) {
  if (raw === null || raw === undefined) return NaN;
  let s = String(raw).trim();
  if (!s) return NaN;
  const isParenNeg = /^\(.*\)$/.test(s);
  if (isParenNeg) s = `-${s.slice(1, -1)}`;
  s = s.replace(/[$€£₹,\s]/g, '');
  return Number(s);
}

export class JournalService {
  constructor(db) {
    this.db = db;
  }

  evaluateTradeQuality(trade) {
    let setupScore = 65;
    const hasStop = Number(trade.stopLoss) > 0;
    const hasTp = Number(trade.takeProfit) > 0;
    const rrr = Number(trade.rrr) || (hasStop && hasTp && Number(trade.entryPrice) > 0
      ? Math.abs(trade.takeProfit - trade.entryPrice) / Math.max(1e-6, Math.abs(trade.entryPrice - trade.stopLoss))
      : null);

    if (!hasStop) setupScore -= 25;
    if (rrr !== null) {
      if (rrr >= 2.0) setupScore += 20;
      else if (rrr >= 1.5) setupScore += 10;
      else if (rrr < 1.2) setupScore -= 15;
    }
    if (Number.isFinite(Number(trade.confluenceScore)) && Number(trade.confluenceScore) >= 70) {
      setupScore += 15;
    }

    let executionScore = 85;
    if (trade.slMoved || trade.widenedStop) executionScore -= 20;
    if (trade.slRemoved) executionScore -= 40;
    if (trade.planFollowed === false) executionScore -= 30;
    if (Array.isArray(trade.mistakes)) {
      executionScore -= (trade.mistakes.length * 15);
    }

    setupScore = Math.max(0, Math.min(100, setupScore));
    executionScore = Math.max(0, Math.min(100, executionScore));

    const isGoodProcess = executionScore >= 70 && setupScore >= 70;
    const isGoodResult = trade.pnl != null ? Number(trade.pnl) > 0 : (trade.rMultiple != null ? Number(trade.rMultiple) > 0 : false);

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

  getAnalytics(trades = []) {
    if (!trades || trades.length === 0) {
      return {
        totalTrades: 0,
        wins: 0,
        losses: 0,
        breakevens: 0,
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
    const quadrants = { DESERVED_WIN: 0, BAD_BEAT: 0, LUCKY_WIN: 0, DESERVED_LOSS: 0 };

    let wins = 0;
    let losses = 0;
    let breakevens = 0;
    let totalR = 0;
    let rCount = 0;
    let grossProfit = 0;
    let grossLoss = 0;

    let consecutiveLosses = 0;
    let maxConsecutiveLosses = 0;
    const behavioralAlerts = [];
    const byInstrument = {};

    const ordered = [...trades].sort((a, b) => (a.closedAt || a.createdAt || 0) - (b.closedAt || b.createdAt || 0));

    for (let i = 0; i < ordered.length; i++) {
      const t = ordered[i];
      const pnl = Number(t.pnl || 0);
      const hasR = t.rMultiple !== null && t.rMultiple !== undefined && Number.isFinite(Number(t.rMultiple));
      const r = hasR ? Number(t.rMultiple) : (pnl > 0 ? 1.0 : pnl < 0 ? -1.0 : 0);

      if (hasR) {
        totalR += r;
        rCount++;
      }

      if (pnl > 0 || (pnl === 0 && r > 0)) {
        wins++;
        grossProfit += (pnl > 0 ? pnl : r * 100);
        consecutiveLosses = 0;
      } else if (pnl < 0 || r < 0) {
        losses++;
        grossLoss += Math.abs(pnl < 0 ? pnl : r * 100);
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
        breakevens++;
        consecutiveLosses = 0;
      }

      const quality = t.quality || this.evaluateTradeQuality(t);
      if (quadrants[quality.quadrant] !== undefined) {
        quadrants[quality.quadrant]++;
      }

      if (Array.isArray(t.mistakes)) {
        for (const m of t.mistakes) {
          mistakeCounts[m] = (mistakeCounts[m] || 0) + 1;
          const rLoss = r < 0 ? Math.abs(r) : 0;
          mistakeImpactR[m] = (mistakeImpactR[m] || 0) + rLoss;
          if (pnl < 0) {
            mistakeDollarLoss[m] = (mistakeDollarLoss[m] || 0) + Math.abs(pnl);
          }
        }
      }

      // Signed chronological revenge-trade detection
      if (i > 0) {
        const prev = ordered[i - 1];
        const prevCloseTs = prev.closedAt || prev.createdAt || prev.timestamp || 0;
        const curOpenTs = t.timestamp || t.openedAt || t.createdAt || 0;
        const deltaMin = (curOpenTs - prevCloseTs) / 60000;
        const wasPrevLoss = (prev.pnl || 0) < 0 || (prev.rMultiple || 0) < 0;
        const largerSize = Number(t.lots || 1) > Number(prev.lots || 1);

        if (wasPrevLoss && deltaMin >= 0 && deltaMin <= 15 && largerSize) {
          behavioralAlerts.push({
            type: 'REVENGE_TRADING_DETECTED',
            severity: 'HIGH',
            tradeId: t.id,
            details: `Trade entered ${Math.round(deltaMin)} mins after a loss with larger size (${t.lots} vs ${prev.lots} lots).`
          });
        }
      }

      const sym = t.symbol || 'UNKNOWN';
      if (!byInstrument[sym]) {
        byInstrument[sym] = { count: 0, wins: 0, totalPnl: 0, totalR: 0 };
      }
      byInstrument[sym].count++;
      if (pnl > 0) byInstrument[sym].wins++;
      byInstrument[sym].totalPnl = Number((byInstrument[sym].totalPnl + pnl).toFixed(2));
      byInstrument[sym].totalR = Number((byInstrument[sym].totalR + r).toFixed(2));
    }

    const topMistakes = Object.entries(mistakeCounts)
      .map(([category, count]) => ({
        category,
        count,
        estimatedRImpact: Number((-(mistakeImpactR[category] || 0)).toFixed(2)),
        dollarCost: Number((-(mistakeDollarLoss[category] || 0)).toFixed(2))
      }))
      .sort((a, b) => b.count - a.count);

    const winRate = ordered.length > 0 ? Number(((wins / ordered.length) * 100).toFixed(1)) : 0;
    const expectancyR = rCount > 0 ? Number((totalR / rCount).toFixed(2)) : 0;
    const profitFactor = grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : (grossProfit > 0 ? 99.9 : 0);
    const quantMetrics = calculateMetrics(ordered, this.db?.paperAccount?.startingBalance || 25000);

    return {
      totalTrades: ordered.length,
      wins,
      losses,
      breakevens,
      winRate,
      expectancyR,
      profitFactor,
      sharpeRatio: quantMetrics.sharpeRatio || 0,
      sortinoRatio: quantMetrics.sortinoRatio || 0,
      calmarRatio: quantMetrics.calmarRatio || 0,
      sqn: quantMetrics.sqn || 0,
      var95Pct: quantMetrics.var95Pct || 0,
      maxConsecutiveLosses,
      quadrants,
      topMistakes,
      behavioralAlerts,
      byInstrument
    };
  }

  exportTrades(trades = [], format = 'json') {
    if (format === 'csv') {
      const headers = ['id', 'symbol', 'side', 'entryPrice', 'exitPrice', 'stopLoss', 'takeProfit', 'lots', 'commission', 'pnl', 'rMultiple', 'quadrant', 'source', 'mistakes', 'notes', 'createdAt'];
      const rows = trades.map(t => [
        sanitizeCsvCell(t.id),
        sanitizeCsvCell(t.symbol),
        sanitizeCsvCell(t.side),
        sanitizeCsvCell(t.entryPrice),
        sanitizeCsvCell(t.exitPrice || ''),
        sanitizeCsvCell(t.stopLoss ?? ''),
        sanitizeCsvCell(t.takeProfit ?? ''),
        sanitizeCsvCell(t.lots || ''),
        sanitizeCsvCell(t.commission ?? ''),
        sanitizeCsvCell(t.pnl ?? ''),
        sanitizeCsvCell(t.rMultiple ?? ''),
        sanitizeCsvCell(t.quality?.quadrant || ''),
        sanitizeCsvCell(t.source || ''),
        sanitizeCsvCell((t.mistakes || []).join(';')),
        sanitizeCsvCell(t.notes || ''),
        sanitizeCsvCell(new Date(t.createdAt || t.timestamp || Date.now()).toISOString())
      ]);
      return [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    }
    return JSON.stringify(trades, null, 2);
  }

  importTradesCsv(csvText, { ownerUserId = null } = {}) {
    if (!csvText || typeof csvText !== 'string') throw new Error('Empty CSV payload');
    const lines = csvText.trim().split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) throw new Error('CSV must include header row and at least one trade row');

    const headers = parseCsvRow(lines[0]).map(h => h.toLowerCase());
    const idxOf = (names) => headers.findIndex(h => names.includes(h));

    const symIdx = idxOf(['symbol', 'ticker', 'instrument']);
    const sideIdx = idxOf(['side', 'direction', 'type']);
    const entryIdx = idxOf(['entryprice', 'entry', 'openprice']);
    const exitIdx = idxOf(['exitprice', 'exit', 'closeprice']);
    const slIdx = idxOf(['stoploss', 'sl']);
    const tpIdx = idxOf(['takeprofit', 'tp']);
    const lotsIdx = idxOf(['lots', 'qty', 'quantity', 'size']);
    const commIdx = idxOf(['commission', 'fee', 'fees']);
    const pnlIdx = idxOf(['pnl', 'profit', 'netpnl']);
    const rIdx = idxOf(['rmultiple', 'r']);
    const sourceIdx = idxOf(['source']);
    const mistakesIdx = idxOf(['mistakes', 'tags']);
    const notesIdx = idxOf(['notes', 'comment']);

    if (symIdx === -1 || sideIdx === -1 || entryIdx === -1) {
      throw new Error('CSV missing required columns: symbol, side, entryPrice');
    }

    const imported = [];
    for (let i = 1; i < Math.min(lines.length, 501); i++) {
      const cols = parseCsvRow(lines[i]);
      const symbol = (cols[symIdx] || '').toUpperCase().replace(/[/_-]/g, '').trim();
      const side = (cols[sideIdx] || 'BUY').toUpperCase();
      const entryPrice = parseBrokerNumber(cols[entryIdx]);
      if (!/^[A-Z0-9.=^_-]{1,20}$/.test(symbol) || !Number.isFinite(entryPrice) || entryPrice <= 0) continue;

      const parsedExit = exitIdx >= 0 ? parseBrokerNumber(cols[exitIdx]) : NaN;
      const parsedSl = slIdx >= 0 ? parseBrokerNumber(cols[slIdx]) : NaN;
      const parsedTp = tpIdx >= 0 ? parseBrokerNumber(cols[tpIdx]) : NaN;
      const parsedLots = lotsIdx >= 0 ? parseBrokerNumber(cols[lotsIdx]) : NaN;
      const parsedComm = commIdx >= 0 ? parseBrokerNumber(cols[commIdx]) : NaN;
      const parsedPnl = pnlIdx >= 0 ? parseBrokerNumber(cols[pnlIdx]) : NaN;
      const parsedR = rIdx >= 0 ? parseBrokerNumber(cols[rIdx]) : NaN;

      const trade = {
        ...(ownerUserId ? { ownerUserId } : {}),
        symbol,
        side: side.startsWith('S') ? 'SELL' : 'BUY',
        entryPrice,
        exitPrice: Number.isFinite(parsedExit) ? parsedExit : null,
        stopLoss: Number.isFinite(parsedSl) ? parsedSl : null,
        takeProfit: Number.isFinite(parsedTp) ? parsedTp : null,
        lots: Number.isFinite(parsedLots) ? parsedLots : 1,
        commission: Number.isFinite(parsedComm) ? parsedComm : 0,
        pnl: Number.isFinite(parsedPnl) ? parsedPnl : 0,
        rMultiple: Number.isFinite(parsedR) ? parsedR : null,
        mistakes: mistakesIdx >= 0 && cols[mistakesIdx] ? cols[mistakesIdx].split(';').map(s => s.trim()).filter(Boolean) : [],
        notes: notesIdx >= 0 && cols[notesIdx] ? cols[notesIdx] : 'Imported from CSV statement',
        source: sourceIdx >= 0 && cols[sourceIdx] ? cols[sourceIdx] : 'CSV_IMPORT'
      };
      trade.quality = this.evaluateTradeQuality(trade);
      imported.push(this.db.saveTrade(trade));
    }
    return imported;
  }
}
