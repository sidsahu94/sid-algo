/**
 * Risk & Trade Planning Engine
 * Implements exact position sizing with USD quote-currency normalization,
 * IEEE-754 safe downward lot-step rounding, minimum-lot rejection, and RRR evaluation.
 */

import { getSymbolSpec } from '@trading-platform/shared';

function resolveQuoteToUsdRate(spec, price, overrideRate = null) {
  if (Number.isFinite(overrideRate) && overrideRate > 0) return overrideRate;
  if (!spec || !spec.quoteCurrency || ['USD', 'USDT', 'USDC'].includes(spec.quoteCurrency)) {
    return 1.0;
  }
  if (spec.baseCurrency === 'USD' && Number.isFinite(price) && price > 0) {
    return 1 / price;
  }
  return null;
}

export class RiskEngine {
  calculatePositionSize({ balance, riskPct, entry, stopLoss, takeProfit, symbol, quoteToUsdRate = null }) {
    if (
      !Number.isFinite(balance) || balance <= 0 ||
      !Number.isFinite(riskPct) || riskPct <= 0 ||
      !Number.isFinite(entry) || entry <= 0 ||
      !Number.isFinite(stopLoss) || stopLoss <= 0
    ) {
      throw new Error('Invalid finite balance, risk percentage, or entry/stop prices');
    }

    const spec = getSymbolSpec(symbol);
    const stopDistance = Math.abs(entry - stopLoss);
    if (stopDistance <= 0) {
      throw new Error('Stop loss distance cannot be zero');
    }

    const riskBudget = balance * (riskPct / 100);
    const usdPerQuote = resolveQuoteToUsdRate(spec, entry, quoteToUsdRate);
    if (!Number.isFinite(usdPerQuote) || usdPerQuote <= 0) {
      return {
        rejected: true,
        reason: 'MISSING_FX_CROSS_RATE',
        details: `No USD conversion rate available for non-USD quote pair ${symbol} (${spec.quoteCurrency}).`
      };
    }
    const valuePerPriceUnitPerLot = spec.contractSize * usdPerQuote;

    const rawLots = riskBudget / (stopDistance * valuePerPriceUnitPerLot);
    const lots = Math.floor((rawLots / spec.lotStep) + 1e-9) * spec.lotStep;
    const roundedLots = Number(lots.toFixed(6));

    if (roundedLots < spec.minLot) {
      return {
        rejected: true,
        reason: 'MIN_LOT_EXCEEDS_RISK_BUDGET',
        details: `Minimum lot (${spec.minLot}) requires $${(spec.minLot * stopDistance * valuePerPriceUnitPerLot).toFixed(2)} risk, exceeding $${riskBudget.toFixed(2)} budget.`,
        suggestedRiskPct: Number(((spec.minLot * stopDistance * valuePerPriceUnitPerLot / balance) * 100).toFixed(2))
      };
    }

    const actualRisk = Number((roundedLots * stopDistance * valuePerPriceUnitPerLot).toFixed(2));

    const rewardDistance = Number.isFinite(takeProfit) && takeProfit > 0 ? Math.abs(takeProfit - entry) : 0;
    const potentialReward = Number((roundedLots * rewardDistance * valuePerPriceUnitPerLot).toFixed(2));
    const rrr = Number((rewardDistance / stopDistance).toFixed(2));

    let rrrLabel = 'Poor';
    if (rrr >= 3.0) rrrLabel = 'Strong';
    else if (rrr >= 2.0) rrrLabel = 'Good';
    else if (rrr >= 1.5) rrrLabel = 'Acceptable';
    else if (rrr >= 1.0) rrrLabel = 'Weak';

    const marginRequired = Number(((roundedLots * spec.contractSize * entry * usdPerQuote) / spec.defaultLeverage).toFixed(2));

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
      marginRequired
    };
  }
}

export const riskEngine = new RiskEngine();
