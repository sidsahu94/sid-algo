import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FIXTURES_DIR, REPORTS_DIR, ROOT_DIR, SUPPORTED_FIXTURE_SYMBOLS } from './test-constants.js';

export function validateTestEnvironment() {
  const issues = [];
  const warnings = [];

  const nodeMajor = Number(process.versions.node.split('.')[0]);
  if (!Number.isFinite(nodeMajor) || nodeMajor < 20) {
    issues.push(`Node.js >= 20 required (detected ${process.versions.node})`);
  }

  // Ensure no live broker keys accidentally leak into test runner environment
  if (process.env.OANDA_ENVIRONMENT === 'live' && process.env.OANDA_API_KEY) {
    issues.push('SAFETY VIOLATION: Live OANDA credentials detected in test environment!');
  }
  if (process.env.BINANCE_API_KEY && process.env.BINANCE_API_SECRET) {
    warnings.push('Binance API credentials present in env; ExecutionController tests will isolate PAPER mode.');
  }

  // Verify monorepo workspaces exist
  for (const rel of ['packages/shared/src/index.js', 'packages/engine/src/index.js', 'backend/src/server.js', 'frontend/package.json']) {
    if (!fs.existsSync(path.join(ROOT_DIR, rel))) {
      issues.push(`Missing required module file: ${rel}`);
    }
  }

  // Verify deterministic candle fixtures exist
  for (const sym of SUPPORTED_FIXTURE_SYMBOLS) {
    const f = path.join(FIXTURES_DIR, 'historical-candles', `${sym}_5m.json`);
    if (!fs.existsSync(f)) {
      issues.push(`Missing fixture file: ${path.relative(ROOT_DIR, f)}`);
    }
  }

  const pgStatus = (process.env.TEST_DATABASE_URL || process.env.DATABASE_URL)
    ? 'CONFIGURED'
    : 'BLOCKED_NO_TEST_DATABASE_URL';

  const playwrightAvailable = fs.existsSync(path.join(ROOT_DIR, 'node_modules', 'playwright'))
    || fs.existsSync(path.join(ROOT_DIR, 'node_modules', '@playwright', 'test'));

  return {
    ok: issues.length === 0,
    nodeVersion: process.versions.node,
    platform: `${os.platform()} ${os.release()}`,
    cpuCount: os.cpus().length,
    totalMemMb: Math.round(os.totalmem() / (1024 * 1024)),
    pgStatus,
    playwrightAvailable,
    reportsDir: REPORTS_DIR,
    issues,
    warnings
  };
}
