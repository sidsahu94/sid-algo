import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT_DIR = path.resolve(__dirname, '..', '..');
export const TESTS_DIR = path.resolve(ROOT_DIR, 'tests');
export const FIXTURES_DIR = path.resolve(TESTS_DIR, 'fixtures');
export const REPORTS_DIR = path.resolve(TESTS_DIR, 'reports');

export const SUPPORTED_FIXTURE_SYMBOLS = [
  'BTCUSDT',
  'ETHUSDT',
  'SOLUSDT',
  'XRPUSDT',
  'EURUSD',
  'GBPUSD',
  'XAUUSD'
];

export const TEST_SUITE_GLOBS = {
  unit: 'tests/unit/**/*.test.js',
  paper: 'tests/paper-trading/**/*.test.js',
  integration: 'tests/integration/**/*.test.js',
  e2e: 'tests/e2e/**/*.test.js',
  security: 'tests/security/**/*.test.js',
  performance: 'tests/performance/**/*.test.js',
  reliability: 'tests/reliability/**/*.test.js',
  regression: 'tests/regression/**/*.test.js'
};

export const PERFORMANCE_BASELINE_TARGETS = {
  apiHealthzP95Ms: 50,
  apiAnalysisP95Ms: 250,
  backtest500BarsMaxMs: 500,
  wsBroadcast100FramesMaxMs: 500,
  ingest1000TicksMaxMs: 1000
};
