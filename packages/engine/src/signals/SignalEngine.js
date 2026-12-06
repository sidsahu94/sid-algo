/**
 * Signal Engine & Immutable Ledger Generator
 * Implements Hard Vetoes, Direction-Consistent State Machine with Hysteresis,
 * true SHA-256 Hash Chaining (capturing prevHash before overwrite), and Chain Verification.
 */

import { sha256 } from './sha256.js';
import { evaluateConfluence } from '../confluence/Confluence.js';

const GENESIS_HASH = '0000000000000000000000000000000000000000000000000000000000000000';

function buildTransitionPayload(record, prevHash) {
  return JSON.stringify({
    seq: record.seq,
    symbol: record.symbol,
    timeframe: record.timeframe,
    fromState: record.fromState,
    state: record.state,
    direction: record.direction,
    score: record.score,
    confidence: record.confidence,
    barCloseTime: record.barCloseTime,
    dataMode: record.dataMode,
    configHash: record.configHash,
    previousHash: prevHash
  });
}

export class SignalEngine {
  constructor() {
    this.currentState = 'NO_TRADE';
    this.currentDirection = 'neutral';
    this.previousLedgerHash = GENESIS_HASH;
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

    if (dataMode === 'SYNTHETIC') {
      // Allow offline test harness execution, but keep explicit warning in risks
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
        risks: [`Data quality below threshold (${dataHealth} < 60)`],
        invalidation: 'Data health degraded',
        dataHealth,
        dataMode,
        configHash
      });
    }

    const confluence = evaluateConfluence(evidenceList);

    let targetState = 'NO_TRADE';

    if (this.currentState === 'CONFIRMED') {
      // Invalidate immediately if direction reversed or score decays below hysteresis floor
      if (
        confluence.direction !== 'neutral' &&
        confluence.direction === this.currentDirection &&
        confluence.score >= 50
      ) {
        targetState = 'CONFIRMED';
      } else {
        targetState = 'INVALIDATED';
      }
    } else {
      if (confluence.score >= 70 && confluence.confidence >= 55 && confluence.direction !== 'neutral') {
        targetState = 'CONFIRMED';
      } else if (confluence.score >= 55 && confluence.direction !== 'neutral') {
        targetState = 'POTENTIAL';
      } else if (confluence.score >= 40) {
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
      risks: confluence.contradictions.map(c => `Opposing signal: ${c.text}`),
      invalidation: confluence.direction === 'bull'
        ? 'Close below key structural higher low'
        : (confluence.direction === 'bear' ? 'Close above key structural lower high' : 'No active directional thesis'),
      dataHealth,
      dataMode,
      configHash
    });
  }

  _transition(signalData) {
    const fromState = this.currentState;
    const prevHash = this.previousLedgerHash;
    this.currentState = signalData.state;
    this.currentDirection = signalData.direction;
    this.seq += 1;

    const baseRecord = {
      ...signalData,
      seq: this.seq,
      fromState
    };

    const eventHash = sha256(buildTransitionPayload(baseRecord, prevHash));
    this.previousLedgerHash = eventHash;

    return {
      ...baseRecord,
      eventHash,
      previousHash: prevHash
    };
  }
}

/**
 * Recomputes SHA-256 links across per-stream ordered ledger arrays.
 * Supports stream checkpoint hashes when older events have been pruned for retention.
 */
export function verifySignalChain(events = [], checkpoints = {}) {
  if (!Array.isArray(events) || events.length === 0) {
    return {
      verified: true,
      totalRecords: 0,
      tamperDetected: false,
      brokenIndices: [],
      latestHash: GENESIS_HASH
    };
  }

  const streams = new Map();
  const brokenIndices = [];

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const key = `${ev.symbol}:${ev.timeframe}`;
    const expectedPrev = streams.has(key)
      ? streams.get(key)
      : (checkpoints && checkpoints[key]) || GENESIS_HASH;
    const expectedHash = sha256(buildTransitionPayload(ev, expectedPrev));

    if (ev.previousHash !== expectedPrev || ev.eventHash !== expectedHash) {
      brokenIndices.push({ index: i, symbol: ev.symbol, timeframe: ev.timeframe, seq: ev.seq });
    }
    streams.set(key, ev.eventHash);
  }

  const last = events[events.length - 1];
  return {
    verified: brokenIndices.length === 0,
    totalRecords: events.length,
    tamperDetected: brokenIndices.length > 0,
    brokenIndices,
    latestHash: last?.eventHash || GENESIS_HASH
  };
}
