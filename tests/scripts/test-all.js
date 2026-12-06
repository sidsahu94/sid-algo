import fs from 'node:fs';
import path from 'node:path';
import { execSync, spawnSync } from 'node:child_process';
import { REPORTS_DIR, ROOT_DIR, TEST_SUITE_GLOBS } from '../test-config/test-constants.js';
import { runPreflight } from './test-preflight.js';
import { executeSuite } from './run-suite.js';
import { generateReports } from './generate-test-report.js';

function collectMonorepoCoverage() {
  const globFiles = [];
  for (const dirName of Object.keys(TEST_SUITE_GLOBS)) {
    const p = path.join(REPORTS_DIR, `${dirName}-result.json`);
    if (fs.existsSync(p)) {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
      for (const f of parsed.files || []) globFiles.push(f);
    }
  }
  if (globFiles.length === 0) return null;

  const proc = spawnSync(
    process.execPath,
    ['--test', '--experimental-test-coverage', ...globFiles],
    {
      cwd: ROOT_DIR,
      encoding: 'utf8',
      env: { ...process.env, NODE_ENV: 'test', AUTOTRADER_ENABLED: 'false' },
      maxBuffer: 20 * 1024 * 1024
    }
  );
  const out = `${proc.stdout || ''}\n${proc.stderr || ''}`;
  const covSummary = { linePct: null, branchPct: null, funcsPct: null, rawTable: '' };
  const tableLines = out.split(/\r?\n/).filter((l) => l.includes('|'));
  covSummary.rawTable = tableLines.join('\n');
  for (const line of tableLines) {
    const clean = line.replace(/^#?\s*/, '').trim();
    const m = clean.match(/^all files\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)/i);
    if (m) {
      covSummary.linePct = Number(m[1]);
      covSummary.branchPct = Number(m[2]);
      covSummary.funcsPct = Number(m[3]);
    }
  }
  fs.mkdirSync(path.join(REPORTS_DIR, 'coverage'), { recursive: true });
  fs.writeFileSync(path.join(REPORTS_DIR, 'coverage', 'v8-coverage.json'), JSON.stringify(covSummary, null, 2));
  return covSummary;
}

async function main() {
  console.log('====================================================');
  console.log('  SID ALGO TERMINAL — FULL INSTITUTIONAL QA SUITE');
  console.log('====================================================\n');

  const pre = runPreflight();
  if (!pre.ok) process.exit(1);

  console.log('\n[BUILD] Building production Vite frontend bundle...');
  let buildOk = true;
  try {
    execSync('npm run build', { cwd: ROOT_DIR, stdio: 'inherit' });
  } catch {
    buildOk = false;
  }

  console.log('\n[SUITES] Executing all 8 QA suites sequentially with isolated state...');
  const results = [];
  for (const suite of ['unit', 'paper', 'integration', 'e2e', 'security', 'performance', 'reliability', 'regression']) {
    results.push(executeSuite(suite));
  }

  console.log('\n[COVERAGE] Collecting Node V8 native statement/branch/function coverage...');
  const coverageSummary = collectMonorepoCoverage();

  console.log('\n[REPORTS] Writing JSON, HTML, JUnit XML & Markdown reports...');
  const summary = generateReports({ buildOk, suiteResults: results, coverageSummary });

  console.log('\n====================================================');
  console.log(`VERDICT: ${summary.verdict} | TOTAL=${summary.total} PASS=${summary.passed} FAIL=${summary.failed} BLOCKED=${summary.blocked} SKIP=${summary.skipped}`);
  if (coverageSummary?.linePct != null) {
    console.log(`COVERAGE: Lines=${coverageSummary.linePct}% Branches=${coverageSummary.branchPct}% Functions=${coverageSummary.funcsPct}%`);
  }
  console.log(`REPORTS: ${REPORTS_DIR}`);
  console.log('====================================================');

  process.exit(buildOk && summary.failed === 0 ? 0 : 1);
}

main();
