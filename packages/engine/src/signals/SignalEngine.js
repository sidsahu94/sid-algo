/**
 * Signal Engine & Immutable Ledger Generator
 * Section 7 Specification
 * Implements Hard Vetoes, State Machine with Hysteresis, and SHA-256 Hash Chaining.
 */

import crypto from 'node:crypto';
import { evaluateConfluence } from '../confluence/Confluence.js';

export class SignalEngine {
  constructor() {
    this.currentState = 'NO_TRADE';
    this.previousLedgerHash = '0000000000000000000000000000000000000000000000000000000000000000';
    this.seq = 0;
  }

  evaluate({
    symbol,
    timeframe,
    barCloseTime,
    evidenceList = [],
    vetoes = [],
    dataHealth = 100,
    dataMode = 'LIVE',
    configHash = 'default_cfg_hash'
  }) {
    // 1. Check Hard Vetoes (force NO_TRADE regardless of score)
    if (vetoes.length > 0) {
      return this._transition({
        symbol,
        timeframe,
        barCloseTime,
        direction: 'neutral',
        state: 'NO_TRADE',
        score: 0,
        confidence: 0,
        reasons: [],
        contradictions: [],
        risks: vetoes,
        invalidation: `Hard veto active: ${vetoes.join('; ')}`,
        dataHealth,
        dataMode,
        configHash
      });
    }

    if (dataHealth < 60) {
      return this._transition({
        symbol,
        timeframe,
        barCloseTime,
        direction: 'neutral',
        state: 'NO_TRADE',
        score: 0,
        confidence: 0,
        reasons: [],
        contradictions: [],
        risks: ['Data quality below threshold (60)'],
        invalidation: 'Data health degraded',
        dataHealth,
        dataMode,
        configHash
      });
    }

    // 2. Evaluate Confluence
    const confluence = evaluateConfluence(evidenceList);

    // 3. State Machine with Hysteresis
    let targetState = 'NO_TRADE';

    if (this.currentState === 'CONFIRMED') {
      // High threshold to exit (hysteresis)
      if (confluence.score >= 50 && confluence.direction !== 'neutral') {
        targetState = 'CONFIRMED';
      } else {
        targetState = 'INVALIDATED';
      }
    } else {
      // Entry thresholds
      if (confluence.score >= 75 && confluence.confidence >= 65 && confluence.direction !== 'neutral') {
        targetState = 'CONFIRMED';
      } else if (confluence.score >= 60 && confluence.direction !== 'neutral') {
        targetState = 'POTENTIAL';
      } else if (confluence.score >= 45) {
        targetState = 'WATCH';
      } else {
        targetState = 'NO_TRADE';
      }
    }

    return this._transition({
      symbol,
      timeframe,
      barCloseTime,
      direction: confluence.direction,
      state: targetState,
      score: confluence.score,
      confidence: confluence.confidence,
      reasons: confluence.reasons,
      contradictions: confluence.contradictions,
      risks: confluence.contradictions.map(c => `Contradictory evidence: ${c.text}`),
      invalidation: confluence.direction === 'bull' ? 'Close below key structural low' : 'Close above key structural high',
      dataHealth,
      dataMode,
      configHash
    });
  }

  _transition(signalData) {
    const fromState = this.currentState;
    this.currentState = signalData.state;
    this.seq += 1;

    // Cryptographic hash chaining (SHA-256)
    const transitionStr = `${this.seq}:${signalData.symbol}:${signalData.timeframe}:${fromState}->${signalData.state}:${signalData.barCloseTime}:${this.previousLedgerHash}`;
    const eventHash = crypto.createHash('sha256').update(transitionStr).digest('hex');
    this.previousLedgerHash = eventHash;

    return {
      ...signalData,
      seq: this.seq,
      fromState,
      eventHash,
      previousHash: this.previousLedgerHash
    };
  }
}
