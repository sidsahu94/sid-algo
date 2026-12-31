import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { evaluateConfluence, SignalEngine, verifySignalChain } from '@trading-platform/engine';
import { FIXTURES_DIR } from '../../test-config/test-constants.js';

const signalFixtures = JSON.parse(
  fs.readFileSync(path.join(FIXTURES_DIR, 'trading-signals', 'signal-events.json'), 'utf8')
);

test('Signal Scoring: Diminishing returns prevent correlated evidence inflation & balance contradictions', () => {
  const inflatedTrend = [
    { group: 'TREND_FILTER', strength: 1.0, direction: 'bull', text: 'EMA20' },
    { group: 'TREND_FILTER', strength: 1.0, direction: 'bull', text: 'EMA50' },
    { group: 'TREND_FILTER', strength: 1.0, direction: 'bull', text: 'EMA200' },
    { group: 'TREND_FILTER', strength: 1.0, direction: 'bull', text: 'Supertrend' }
  ];
  const res = evaluateConfluence(inflatedTrend);
  assert.ok(res.groupBreakdown.TREND_FILTER <= 8, 'Single group contribution must stay capped');

  const mixed = evaluateConfluence([
    ...signalFixtures[0].evidenceList,
    { group: 'STRUCTURE', strength: 0.9, direction: 'bear', text: 'HTF Supply rejection' },
    { group: 'MOMENTUM', strength: 0.8, direction: 'bear', text: 'Bearish RSI divergence' }
  ]);
  assert.ok(mixed.bullScore > 0 && mixed.bearScore > 0);
  assert.ok(mixed.score < 100);
});

test('SignalEngine: Reproducible state transitions, abstention on vetoes, and cryptographic SHA-256 chain', () => {
  const eng = new SignalEngine();
  const s1 = eng.evaluate(signalFixtures[0]);
  assert.ok(['POTENTIAL', 'CONFIRMED'].includes(s1.state));
  assert.equal(s1.direction, 'bull');
  assert.equal(s1.eventHash.length, 64);

  const vetoed = eng.evaluate({
    ...signalFixtures[0],
    barCloseTime: signalFixtures[0].barCloseTime + 300000,
    vetoes: ['ECONOMIC_EMBARGO_USD']
  });
  assert.equal(vetoed.state, 'NO_TRADE');
  assert.equal(vetoed.previousHash, s1.eventHash);

  const checkOk = verifySignalChain([s1, vetoed]);
  assert.equal(checkOk.verified, true);
  assert.equal(checkOk.tamperDetected, false);

  const tampered = { ...s1, score: 99 };
  const checkTampered = verifySignalChain([tampered, vetoed]);
  assert.equal(checkTampered.verified, false);
  assert.equal(checkTampered.tamperDetected, true);
});
