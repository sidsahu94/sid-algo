import { executeSuite } from './run-suite.js';
const res = executeSuite('integration', { coverage: process.argv.includes('--coverage') });
process.exit(res.ok ? 0 : 1);
