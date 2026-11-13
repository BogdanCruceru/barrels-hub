import { readFileSync } from 'node:fs';
const r = JSON.parse(readFileSync(process.argv[2], 'utf8'));
if (r.success !== true || !Number.isSafeInteger(r.numPassedTests) || r.numPassedTests < 1 || r.numFailedTests !== 0 || r.numPendingTests !== 0 || r.numTodoTests !== 0 || !r.testResults?.length || r.testResults.some(t => !t.assertionResults?.length || t.assertionResults.some(a => a.status !== 'passed'))) throw Error('REQUIRED_TESTS_INCOMPLETE');
console.log(JSON.stringify({ passed: r.numPassedTests, failed: 0, skipped: 0 }));
