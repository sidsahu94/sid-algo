/**
 * Confluence & Directional Evidence Scoring Engine
 * Evaluates bull and bear evidence separately with diminishing marginal returns per group,
 * preventing conflicting signals from inflating total scores and ensuring bear setups
 * label bearish evidence as Reasons (and bullish as Contradictions).
 */

import { EVIDENCE_GROUPS } from '@trading-platform/shared';

function emptyGroups() {
  return {
    STRUCTURE: 0,
    LIQUIDITY: 0,
    ZONES: 0,
    MTF: 0,
    TREND_FILTER: 0,
    MOMENTUM: 0,
    VOLUME: 0,
    PATTERN: 0,
    CONTEXT: 0
  };
}

export function evaluateConfluence(evidenceList = []) {
  const bullGroups = emptyGroups();
  const bearGroups = emptyGroups();
  const bullItems = [];
  const bearItems = [];

  for (const item of evidenceList) {
    const group = item.group && bullGroups[item.group] !== undefined ? item.group : 'CONTEXT';
    const maxWeight = EVIDENCE_GROUPS[group] ? EVIDENCE_GROUPS[group].defaultWeight : 10;
    const strength = Math.min(1.0, Math.max(0.0, Number(item.strength) || 0.5));

    if (item.direction === 'bull') {
      const share = bullGroups[group] / maxWeight;
      bullGroups[group] = (1 - (1 - share) * (1 - strength)) * maxWeight;
      bullItems.push({ group, text: item.text, strength });
    } else if (item.direction === 'bear') {
      const share = bearGroups[group] / maxWeight;
      bearGroups[group] = (1 - (1 - share) * (1 - strength)) * maxWeight;
      bearItems.push({ group, text: item.text, strength });
    }
  }

  const bullScore = Object.values(bullGroups).reduce((a, b) => a + b, 0);
  const bearScore = Object.values(bearGroups).reduce((a, b) => a + b, 0);
  const netDiff = bullScore - bearScore;
  const totalEvidence = bullScore + bearScore;

  // Directional thresholds (out of 100 max group weight)
  const direction = netDiff >= 10 ? 'bull' : netDiff <= -10 ? 'bear' : 'neutral';

  const dominantGroups = direction === 'bear' ? bearGroups : bullGroups;
  const dominantScore = direction === 'bear' ? bearScore : bullScore;
  const opposingScore = direction === 'bear' ? bullScore : bearScore;

  // Penalize dominant score smoothly when counter-evidence is strong
  const penalty = opposingScore * 0.45;
  const effectiveScore = direction === 'neutral'
    ? Math.max(0, Math.min(55, Math.max(bullScore, bearScore) - penalty))
    : Math.max(0, Math.min(100, dominantScore - penalty));

  const normalizedScore = Number(effectiveScore.toFixed(1));
  const consensusRatio = totalEvidence > 0 ? Math.abs(netDiff) / totalEvidence : 0;
  const confidence = direction === 'neutral'
    ? Math.min(45, Math.round(normalizedScore * 0.5))
    : Math.min(95, Math.round(normalizedScore * consensusRatio * 1.15));

  // Align Reasons with dominant direction and Contradictions with opposing items
  const reasons = direction === 'bear' ? bearItems : bullItems;
  const contradictions = direction === 'bear' ? bullItems : bearItems;

  return {
    score: normalizedScore,
    confidence,
    direction,
    bullScore: Number(bullScore.toFixed(1)),
    bearScore: Number(bearScore.toFixed(1)),
    groupBreakdown: dominantGroups,
    reasons,
    contradictions
  };
}
