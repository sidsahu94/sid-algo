/**
 * Risk & Trade Planning Engine
 * Section 8 Specification
 * Implements exact position sizing, lot-step downward rounding, minimum-lot rejection,
 * and RRR evaluation.
 */

import { getSymbolSpec } from '@trading-platform/shared';

export class RiskEngine {
  /**
   * Computes position sizing adhering to risk budget and contract specifications.
   * @param {{
   *   balance: number,
   *   riskPct: number,
   *   entry: number,
   *   stopLoss: number,
   *   takeProfit: number,
   *   symbol: string
   * }} params
   * @returns {object} Position sizing details or rejection error
   */
  calculatePositionSize({ balance, riskPct, entry, stopLoss, takeProfit, symbol }) {
    if (balance <= 0 || riskPct <= 0 || entry <= 0 || stopLoss <= 0) {
      throw new Error('Invalid balance, risk percentage, or entry/stop prices');
    }

    const spec = getSymbolSpec(symbol);
    const stopDistance = Math.abs(entry - stopLoss);
    if (stopDistance <= 0) {
      throw new Error('Stop loss distance cannot be zero');
    }

    const riskBudget = balance * (riskPct / 100);

    // Value of a 1.0 price unit move per 1.0 standard lot
    // e.g. for XAUUSD (100 oz contract), $1 move = $100 per lot
    const valuePerPriceUnitPerLot = spec.contractSize;

    // Raw lot calculation
    const rawLots = riskBudget / (stopDistance * valuePerPriceUnitPerLot);

    // Always round DOWN to nearest lotStep
    const lots = Math.floor(rawLots / spec.lotStep) * spec.lotStep;
    const roundedLots = Number(lots.toFixed(4));

    // If minimum lot exceeds risk budget, REJECT trade rather than round up
    if (roundedLots < spec.minLot) {
      return {
        rejected: true,
        reason: 'MIN_LOT_EXCEEDS_RISK_BUDGET',
        details: `Minimum lot (${spec.minLot}) requires $${(spec.minLot * stopDistance * valuePerPriceUnitPerLot).toFixed(2)} risk, exceeding $${riskBudget.toFixed(2)} budget.`,
        suggestedRiskPct: Number(((spec.minLot * stopDistance * valuePerPriceUnitPerLot / balance) * 100).toFixed(2))
      };
    }

    const actualRisk = Number((roundedLots * stopDistance * valuePerPriceUnitPerLot).toFixed(2));

    // Reward and RRR
    const rewardDistance = Math.abs(takeProfit - entry);
    const potentialReward = Number((roundedLots * rewardDistance * valuePerPriceUnitPerLot).toFixed(2));
    const rrr = Number((rewardDistance / stopDistance).toFixed(2));

    let rrrLabel = 'Poor';
    if (rrr >= 3.0) rrrLabel = 'Strong';
    else if (rrr >= 2.0) rrrLabel = 'Good';
    else if (rrr >= 1.5) rrrLabel = 'Acceptable';
    else if (rrr >= 1.0) rrrLabel = 'Weak';

    return {
      rejected: false,
      symbol,
      entry,
      stopLoss,
      takeProfit,
      stopDistance: Number(stopDistance.toFixed(spec.pricePrecision)),
      rewardDistance: Number(rewardDistance.toFixed(spec.pricePrecision)),
      lots: roundedLots,
      riskBudget: Number(riskBudget.toFixed(2)),
      actualRisk,
      potentialReward,
      rrr,
      rrrLabel,
      marginRequired: Number(((roundedLots * spec.contractSize * entry) / spec.defaultLeverage).toFixed(2))
    };
  }
}

export const riskEngine = new RiskEngine();
