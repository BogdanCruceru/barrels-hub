const { writeFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { exportDevtestCompatibilityReceipt } = require('../../apps/api/dist/update-manager/github-candidate.js');

async function main() {
  const [profile, candidate, api, id, output, ...extra] = process.argv.slice(2);
  if (!output || extra.length !== (profile === 'catalog' ? 2 : 0) || !/^[1-9][0-9]{0,15}$/.test(id)) {
    throw Error('Usage: node tools/devtest-web-evidence/export-receipt.cjs <css|legacy|catalog> <web-sha> <api-sha> <run-id> <new-output.json> [<catalog-ref> <web-baseline-sha>]');
  }
  const { path, receipt } = await exportDevtestCompatibilityReceipt(candidate, api, Number(id), profile, ...extra);
  writeFileSync(resolve(output), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
  console.log('Verified receipt. Destination on the protected evidence branch: ' + path);
}
main().catch(error => {
  const message = error instanceof Error ? error.message : '';
  console.error(/^(?:[A-Z0-9_]+|Usage: node tools\/devtest-web-evidence\/export-receipt\.cjs .+)$/.test(message) ? message : 'EVIDENCE_EXPORT_FAILED');
  process.exitCode = 1;
});
