import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateTestEnvironment } from '../test-config/environment-validation.js';

const __filename = fileURLToPath(import.meta.url);

export function runPreflight() {
  const report = validateTestEnvironment();
  console.log('=== SID ALGO TERMINAL QA PREFLIGHT ===');
  console.log(`Node: ${report.nodeVersion} | Platform: ${report.platform} | CPUs: ${report.cpuCount} | RAM: ${report.totalMemMb} MB`);
  console.log(`Live PostgreSQL Status: ${report.pgStatus}`);
  console.log(`Playwright Binary Status: ${report.playwrightAvailable ? 'AVAILABLE' : 'NOT_INSTALLED (Browser DOM test marked BLOCKED)'}`);

  for (const w of report.warnings) {
    console.warn(`[WARN] ${w}`);
  }
  for (const iss of report.issues) {
    console.error(`[FAIL] ${iss}`);
  }
  if (!report.ok) {
    console.error('❌ Preflight validation FAILED.');
    return report;
  }
  console.log('✅ Preflight validation PASSED.');
  return report;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  const res = runPreflight();
  process.exit(res.ok ? 0 : 1);
}
