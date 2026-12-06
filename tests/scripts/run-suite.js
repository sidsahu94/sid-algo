import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { REPORTS_DIR, ROOT_DIR, TEST_SUITE_GLOBS } from '../test-config/test-constants.js';

function expandGlobFiles(globPattern) {
  // Recursively match patterns like tests/unit/**/*.test.js without shell glob differences on Windows
  const parts = globPattern.split('/**/');
  const baseDir = path.join(ROOT_DIR, parts[0]);
  if (!fs.existsSync(baseDir)) return [];
  const suffix = (parts[1] || '.test.js').replace(/^\*/, '');
  const matched = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(suffix)) matched.push(path.relative(ROOT_DIR, full));
    }
  }
  walk(baseDir);
  return matched.sort();
}

function parseTapCounts(tapOutput) {
  let passed = 0;
  let failed = 0;
  let blocked = 0;
  let skipped = 0;
  const failures = [];
  const blockedDetails = [];

  for (const line of tapOutput.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (/^ok \d+ - /.test(trimmed)) {
      if (trimmed.includes('# SKIP')) {
        if (trimmed.includes('BLOCKED:')) {
          blocked++;
          blockedDetails.push(trimmed);
        } else {
          skipped++;
        }
      } else {
        passed++;
      }
    } else if (/^not ok \d+ - /.test(trimmed)) {
      failed++;
      failures.push(trimmed);
    }
  }

  return {
    total: passed + failed + blocked + skipped,
    passed,
    failed,
    blocked,
    skipped,
    failures,
    blockedDetails
  };
}

function parseCoverageTable(output) {
  const coverage = { files: [], summary: null };
  for (const line of output.split(/\r?\n/)) {
    const clean = line.replace(/^#\s*/, '').trim();
    const allFilesMatch = clean.match(/^all files\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)/i);
    if (allFilesMatch) {
      coverage.summary = {
        linePct: Number(allFilesMatch[1]),
        branchPct: Number(allFilesMatch[2]),
        funcsPct: Number(allFilesMatch[3])
      };
    }
  }
  return coverage;
}

export function executeSuite(suiteName, { coverage = false } = {}) {
  const glob = TEST_SUITE_GLOBS[suiteName];
  if (!glob) throw new Error(`Unknown suite: ${suiteName}`);
  const files = expandGlobFiles(glob);
  if (files.length === 0) {
    throw new Error(`No test files matched for suite "${suiteName}" (${glob})`);
  }

  const args = ['--test'];
  if (coverage) args.push('--experimental-test-coverage');
  args.push('--test-reporter=tap', ...files);

  const startedAt = Date.now();
  const proc = spawnSync(process.execPath, args, {
    cwd: ROOT_DIR,
    encoding: 'utf8',
    env: {
      ...process.env,
      NODE_ENV: 'test',
      AUTOTRADER_ENABLED: 'false'
    },
    maxBuffer: 20 * 1024 * 1024
  });

  const durationMs = Date.now() - startedAt;
  const combined = `${proc.stdout || ''}\n${proc.stderr || ''}`;
  const counts = parseTapCounts(proc.stdout || '');
  const cov = coverage ? parseCoverageTable(combined) : null;
  const ok = proc.status === 0 && counts.failed === 0;

  const result = {
    suite: suiteName,
    files,
    exitCode: proc.status ?? 1,
    ok,
    durationMs,
    ...counts,
    coverage: cov?.summary || null,
    rawTap: proc.stdout || ''
  };

  console.log(`[SUITE:${suiteName}] files=${files.length} total=${result.total} pass=${result.passed} fail=${result.failed} blocked=${result.blocked} skipped=${result.skipped} duration=${durationMs}ms status=${ok ? 'PASS' : 'FAIL'}`);
  if (!ok) {
    console.error(combined.slice(-2500));
  }

  fs.mkdirSync(path.join(REPORTS_DIR, 'coverage'), { recursive: true });
  fs.writeFileSync(path.join(REPORTS_DIR, `${suiteName}-result.json`), JSON.stringify(result, null, 2));
  return result;
}
