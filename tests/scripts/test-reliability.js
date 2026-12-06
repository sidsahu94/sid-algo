import { executeSuite } from './run-suite.js';
const res = executeSuite('reliability', { coverage: process.argv.includes('--coverage') });
process.exit(res.ok ? 0 : 1);
