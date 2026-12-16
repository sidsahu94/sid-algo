#!/usr/bin/env node
/**
 * Master Verification Script
 * Enforces CI gate: runs banned wording lint, unit tests, and invariance checks.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { scanForBannedWording } from '../packages/shared/src/bannedWording.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

console.log('====================================================');
console.log('   TRADING PLATFORM - MASTER VERIFICATION GATE');
console.log('====================================================\n');

let failed = false;

// 1. Banned Wording Lint
console.log('[1/3] Scanning codebase for banned promotional wording...');
const extensionsToScan = ['.js', '.jsx', '.html', '.md', '.json'];
const excludeDirs = ['node_modules', '.git', 'dist', 'coverage', '.agents', '.venv', '__pycache__', '.hf_cache'];

function scanDirectory(dir) {
  let violations = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });

  for (const entry of entries) {
    if (excludeDirs.includes(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      violations = violations.concat(scanDirectory(fullPath));
    } else if (extensionsToScan.includes(path.extname(entry.name))) {
      // Do not scan the bannedWording definition file, its tests, or full codebase bundle for itself
      if (entry.name.includes('bannedWording') || entry.name === 'CODEBASE_FULL.md') continue;

      const content = fs.readFileSync(fullPath, 'utf8');
      const found = scanForBannedWording(content);
      if (found.length > 0) {
        violations.push({
          file: path.relative(rootDir, fullPath),
          violations: found
        });
      }
    }
  }
  return violations;
}

const bannedViolations = scanDirectory(rootDir);
if (bannedViolations.length > 0) {
  console.error('❌ Banned wording violations found:');
  for (const v of bannedViolations) {
    console.error(`  - ${v.file}: ${v.violations.join(', ')}`);
  }
  failed = true;
} else {
  console.log('✅ Banned wording lint passed: 0 promotional violations detected.');
}

// 2. Run Test Suites
console.log('\n[2/3] Running automated unit and invariance test suites...');
try {
  const output = execSync('node --test packages/shared/test/*.test.js packages/engine/test/*.test.js backend/test/*.test.js', {
    cwd: rootDir,
    encoding: 'utf8',
    stdio: 'pipe'
  });
  console.log(output);
  console.log('✅ Unit, backend, and invariance test suites passed.');
} catch (err) {
  console.error('❌ Test suite failed:\n', err.stdout || err.message);
  failed = true;
}

// 3. Summary
console.log('\n[3/3] Verification Summary');
if (failed) {
  console.error('\n❌ VERIFICATION FAILED. Correct issues before advancing phase.');
  process.exit(1);
} else {
  console.log('\n✅ ALL VERIFICATION GATES PASSED (GREEN).');
  process.exit(0);
}
