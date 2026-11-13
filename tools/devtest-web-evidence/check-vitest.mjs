import { readFileSync, existsSync } from 'node:fs';
if (!existsSync(process.argv[2])) {
  const output = process.argv[3] && existsSync(process.argv[3]) ? readFileSync(process.argv[3], 'utf8').slice(-2400) : 'no test report';
  console.error('ISOLATED_TEST_RUNNER_FAILURE ' + JSON.stringify(output.replace(/eyJ[A-Za-z0-9_.-]+/g, '[jwt]').replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')));
  throw Error('REQUIRED_TEST_REPORT_MISSING');
}
const r = JSON.parse(readFileSync(process.argv[2], 'utf8'));
if (r.success !== true || !Number.isSafeInteger(r.numPassedTests) || r.numPassedTests < 1 || r.numFailedTests !== 0 || r.numPendingTests !== 0 || r.numTodoTests !== 0 || !r.testResults?.length || r.testResults.some(t => !t.assertionResults?.length || t.assertionResults.some(a => a.status !== 'passed'))) {
  const first = r.testResults?.flatMap(t => t.assertionResults ?? []).find(a => a.status === 'failed');
  const reason = String(first?.failureMessages?.[0] ?? r.testResults?.find(t => t.message)?.message ?? 'empty or skipped required group').replace(/eyJ[A-Za-z0-9_.-]+/g, '[jwt]').replace(/Bearer\s+\S+/gi, 'Bearer [redacted]').slice(0, 1400);
  console.error('ISOLATED_REQUIRED_TEST_FAILURE ' + JSON.stringify({ passed: r.numPassedTests, failed: r.numFailedTests, reason }));
  throw Error('REQUIRED_TESTS_INCOMPLETE');
}
console.log(JSON.stringify({ passed: r.numPassedTests, failed: 0, skipped: 0 }));
