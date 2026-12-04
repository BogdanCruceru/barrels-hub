import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { planPairedReview } from './paired-review.mjs';

const baseline = { apiSha: 'a'.repeat(40), webSha: 'b'.repeat(40), schema: { origin: 'LEGACY', version: 23 } };
const candidate = { ...baseline, apiSha: '3'.repeat(40), webSha: '4'.repeat(40) };
const manifest = {
  version: 2, releaseId: 'paired-offer', title: 'Synthetic API and Web', description: 'Validate catalog binding',
  repository: 'BogdanCruceru/barrels-hub', targetId: 'development-test',
  ref: 'refs/heads/candidate/api/development-test/paired-offer',
  serviceRefs: { WEB: 'refs/heads/candidate/web/development-test/paired-offer' },
  sourceSha: candidate.apiSha, baseline, candidate, migration: null, updateClass: 'API_AND_WEB',
  affectedServices: ['API', 'WEB'], rollback: baseline, compatibilityProfile: 'API_WEB_REVIEW_V1',
  recoveryProfile: 'CODE_ROLLBACK_V1', postChecks: ['API_READY', 'WEB_ASSETS'],
  evidenceRefs: { compatibility: 'pending-compatibility', recovery: 'pending-recovery' },
};
const catalog = (manifest, override) => async location => ({
  ...location, revision: 'f'.repeat(40),
  contents: JSON.stringify({ version: 1, offers: [{ id: manifest.releaseId, manifest }] }),
  ...override,
});

test('qualifies the intermediate pair and final pair in API then Web order', async () => {
  const { binding, catalogRevision, pairs } = await planPairedReview(catalog(manifest), 'paired-offer', candidate.apiSha);
  assert.equal(catalogRevision, 'f'.repeat(40));
  assert.deepEqual(binding.installOrder, ['API', 'WEB']);
  assert.deepEqual(binding.rollbackOrder, ['WEB', 'API']);
  assert.deepEqual(pairs, [
    { apiSha: candidate.apiSha, webSha: baseline.webSha },
    { apiSha: candidate.apiSha, webSha: candidate.webSha },
  ]);
});

test('rejects a catalog outside its approved ref and an unexpected SHA', async () => {
  await assert.rejects(() => planPairedReview(catalog(manifest, { ref: 'refs/heads/another-ref' }), 'paired-offer', candidate.apiSha),
    /PAIRED_CATALOG_BINDING/);
  await assert.rejects(() => planPairedReview(catalog(manifest), 'paired-offer', baseline.apiSha), /PAIRED_CATALOG_BINDING/);
});

test('a protected manifest cannot be qualified by testing a freshly initialized schema', async () => {
  const protectedManifest = {
    ...manifest, candidate: { ...candidate, schema: { origin: 'LEGACY', version: 24 } },
    migration: { versions: [24] }, updateClass: 'PROTECTED_MIGRATION_OR_DATA_CHANGE',
    compatibilityProfile: 'PROTECTED_REVIEW_V1', recoveryProfile: 'PROTECTED_CHECKPOINT_V1',
    postChecks: [...manifest.postChecks, 'SCHEMA_LEDGER'],
    evidenceRefs: { ...manifest.evidenceRefs, migration: 'pending-migration' },
  };
  await assert.rejects(() => planPairedReview(catalog(protectedManifest), 'paired-offer', candidate.apiSha),
    /PAIRED_MIGRATION_REHEARSAL_REQUIRED/);
});

test('paired Actions job stays manual and restricted to the review branch', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/devtest-web-compatibility.yml', import.meta.url), 'utf8');
  assert.match(workflow, /^on:\r?\n  workflow_dispatch:/m);
  assert.doesNotMatch(workflow, /^  (?:push|make|pull_request|schedule|workflow_run):/m);
  assert.match(workflow, /verify-paired-review:[\s\S]*refs\/heads\/codex\/consolidated-release-recovery/);
  assert.match(workflow, /name: devtest-paired-compatibility-v1\r?\n          path: paired-review-evidence\/report\.json/);
  assert.match(workflow, /^permissions:\r?\n  contents: read$/m);
});
