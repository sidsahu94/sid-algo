/**
 * Confluence & Evidence Scoring Engine
 * Section 7.1 Specification
 * Prevents double-counting using diminishing marginal returns within correlated evidence groups.
 */

import { EVIDENCE_GROUPS } from '@trading-platform/shared';

export function evaluateConfluence(evidenceList = []) {
  const groupScores = {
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

  const reasons = [];
  const contradictions = [];

  let bullAccum = 0;
  let bearAccum = 0;

  for (const item of evidenceList) {
    const group = item.group || 'CONTEXT';
    const maxWeight = EVIDENCE_GROUPS[group] ? EVIDENCE_GROUPS[group].defaultWeight : 10;
    const strength = Math.min(1.0, Math.max(0.0, item.strength || 0.5));

    // Combine members with diminishing returns: s = 1 - (1 - s_prev) * (1 - s_curr)
    const currentShare = groupScores[group] / maxWeight;
    const combinedShare = 1 - (1 - currentShare) * (1 - strength);
    groupScores[group] = combinedShare * maxWeight;

    if (item.direction === 'bull') {
      reasons.push({ group, text: item.text, strength });
      bullAccum += item.strength * maxWeight;
    } else if (item.direction === 'bear') {
      contradictions.push({ group, text: item.text, strength });
      bearAccum += item.strength * maxWeight;
    }
  }

  // Total score across all groups
  const totalScore = Object.values(groupScores).reduce((a, b) => a + b, 0);
  const normalizedScore = Number(Math.min(100, Math.max(0, totalScore)).toFixed(1));

  // Determine net edge and confidence
  const netEdge = bullAccum - bearAccum;
  const direction = netEdge > 15 ? 'bull' : netEdge < -15 ? 'bear' : 'neutral';
  const confidence = Math.min(95, Math.round(normalizedScore * (Math.abs(netEdge) / (bullAccum + bearAccum || 1))));

  return {
    score: normalizedScore,
    confidence,
    direction,
    groupBreakdown: groupScores,
    reasons,
    contradictions
  };
}
