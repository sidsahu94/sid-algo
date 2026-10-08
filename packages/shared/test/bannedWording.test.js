import test from 'node:test';
import assert from 'node:assert/strict';
import { scanForBannedWording, assertNoBannedWording } from '../src/bannedWording.js';

test('scanForBannedWording detects prohibited terms', () => {
  const clean = 'This strategy shows an edge with 58% win rate across 120 trades.';
  assert.deepEqual(scanForBannedWording(clean), []);

  const violations = [
    'Our system offers guaranteed profit every month.',
    'This is a sure-shot setup with 100% win rate!',
    'Trade risk-free with our holy grail indicator.',
    'You cannot lose with this secret formula!'
  ];

  for (const text of violations) {
    const detected = scanForBannedWording(text);
    assert.ok(detected.length > 0, `Expected banned wording in: "${text}"`);
  }
});

test('assertNoBannedWording throws on violation and passes on clean text', () => {
  assert.doesNotThrow(() => {
    assertNoBannedWording('Probabilistic market analysis based on historical sample n=250.');
  });

  assert.throws(() => {
    assertNoBannedWording('100% accurate signals guaranteed!');
  }, /BannedWordingViolation/);
});
