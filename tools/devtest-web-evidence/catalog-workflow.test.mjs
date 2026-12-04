import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { approvedCandidateRef, assertSourceBinding } from './run.mjs';

const workflow = readFileSync(new URL('../../.github/workflows/devtest-web-compatibility.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const scripts = [...workflow.matchAll(/node --input-type=module <<'NODE'\n((?: {10}[^\n]*\n)+)/g)];
assert.equal(scripts.length, 2);
const resolver = scripts[0][1].replace(/^ {10}/gm, '').split('\nNODE\n')[0].replace(/^import .*;\n/gm, '');
const repo = 'BogdanCruceru/barrels-hub';
const catalog = 'refs/heads/codex/update-manager-web-catalog';
const sha = { catalog: 'c'.repeat(40), web: 'a'.repeat(40), base: 'b'.repeat(40), api: 'd'.repeat(40) };

function resolveOffer(target, changes = {}, fault) {
  const ref = `refs/heads/candidate/web/${target}/synthetic`;
  const schema = { origin: 'LEGACY', version: 23 };
  const manifest = { version: 2, repository: repo, releaseId: 'fixture-css', targetId: target, ref,
    updateClass: 'WEB_ONLY', migration: null, compatibilityProfile: 'WEB_REVIEW_V1', recoveryProfile: 'WEB_IMAGE_V1',
    affectedServices: ['WEB'], sourceSha: sha.web, baseline: { webSha: sha.base, apiSha: sha.api, schema },
    candidate: { webSha: sha.web, apiSha: sha.api, schema }, rollback: { webSha: sha.base, apiSha: sha.api, schema },
    ...changes };
  const offers = [{ id: 'fixture-css', manifest }];
  if (fault === 'duplicate') offers.push(offers[0]);
  const path = `releases/web/${target}.json`;
  const data = Buffer.from(JSON.stringify({version: 1, offers}));
  const blob = createHash('sha1').update('blob ' + data.length + '\0').update(data).digest('hex');
  let saved = '', catalogReads = 0;
  const responses = {
    ['repos/' + repo]: { id: 1332089315, full_name: repo },
    ['repos/' + repo + '/contents/' + path + '?ref=' + sha.catalog]: {
      type: 'file', path, sha: fault === 'corrupt' ? 'f'.repeat(40) : blob, encoding: 'base64', size: data.length, content: data.toString('base64'),
    },
    ['repos/' + repo + '/git/ref/' + ref.slice(5)]: { ref, object: { type: 'commit', sha: fault === 'candidate moved' ? sha.base : sha.web } },
  };
  runInNewContext(resolver, {
    process: { env: { CATALOG_TARGET: target, CATALOG_OFFER: fault === 'missing' ? 'missing' : 'fixture-css',
      CANDIDATE_SHA: sha.web, API_SHA: sha.api, GITHUB_OUTPUT: 'synthetic-only' } },
    Buffer, TextDecoder, createHash,
    execFileSync: (program, [command, request]) => {
      assert.equal(program, 'gh'); assert.equal(command, 'api');
      if (request === 'repos/' + repo + '/git/ref/' + catalog.slice(5)) {
        const commit = ++catalogReads === 2 && fault === 'catalog moved' ? sha.base : sha.catalog;
        return JSON.stringify({ ref: catalog, object: { type: 'commit', sha: commit } });
      }
      assert.ok(responses[request], 'Unexpected GitHub request');
      return JSON.stringify(responses[request]);
    },
    appendFileSync: (file, output) => { assert.equal(file, 'synthetic-only'); saved += output; },
  });
  return { ref, saved };
}

for (const target of ['development-test', 'commercial', 'client-production']) {
  test('resolves an exact new ' + target + ' Web/API pair', () => {
    const {ref,saved} = resolveOffer(target);
    assert.equal(saved, `ref=${ref}\nweb_baseline=${sha.base}\n`);
    assert.equal(approvedCandidateRef({}, {CATALOG_TARGET:target, EXPECTED_WEB_BASELINE_SHA:sha.base,EXPECTED_CANDIDATE_REF:ref}), ref);
    assert.throws(() => approvedCandidateRef({}, {CATALOG_TARGET:'another', EXPECTED_WEB_BASELINE_SHA:sha.base,EXPECTED_CANDIDATE_REF:ref}));
  });
}

test('pins the known API toolchains by instance without exercising an operational target', () => {
  const baselines = {
    'development-test':'66f6f45fb6240288b1c43e4f8a1d76a9a0a8d023',
    commercial:'785d3c958e4508307bda2c51384b5c5c7fee1361',
    'client-production':'13c524828814c96efcdf08d3a1524c6ccb2b9e6b',
  };
  const policy = JSON.parse(readFileSync(new URL('./policy.json', import.meta.url), 'utf8'));
  const root = new URL('../../', import.meta.url);
  for (const [target, revision] of Object.entries(baselines)) {
    const pins = {...policy.apiInputBlobs, ...policy.catalogApiInputBlobs[target]};
    for (const [file, pin] of Object.entries(pins)) {
      assert.equal(execFileSync('git',['rev-parse',revision+':'+file],{cwd:root,encoding:'utf8'}).trim(), pin);
    }
  }
});

test('binds the runner to the exact API, candidate and authorized dispatch context', () => {
  const branch = 'codex/devtest-web-compatibility-ci';
  const policy = { repository: repo, repositoryId: 1332089315, ciBranch: branch, workflow: '.github/workflows/devtest-web-compatibility.yml' };
  const workflowSha = 'e'.repeat(40), verifierSha = 'f'.repeat(40);
  const refs = { webSha: sha.web, apiSha: sha.api, workflowSha, verifierSha, candidateRefSha: sha.web };
  const env = { EXPECTED_WEB_SHA: sha.web, EXPECTED_API_SHA: sha.api, EXPECTED_VERIFIER_SHA: verifierSha,
    GITHUB_SHA: workflowSha, GITHUB_WORKFLOW_SHA: workflowSha, GITHUB_REPOSITORY: repo,
    GITHUB_REPOSITORY_ID: String(policy.repositoryId), GITHUB_REF: 'refs/heads/' + branch,
    GITHUB_WORKFLOW_REF: `${repo}/${policy.workflow}@refs/heads/${branch}`,
    GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_RUN_ID: '1', GITHUB_RUN_ATTEMPT: '1' };
  assert.doesNotThrow(() => assertSourceBinding(policy, refs, env));
  assert.throws(() => assertSourceBinding(policy, { ...refs, apiSha: sha.base }, env));
  assert.throws(() => assertSourceBinding(policy, { ...refs, candidateRefSha: sha.base }, env));
  assert.throws(() => assertSourceBinding(policy, refs, {...env,GITHUB_EVENT_NAME:'push'}));
});

test('isolates the verifier setting for new Development/Test offers from the archived CSS pilot', () => {
  const selection = workflow.match(/^      APPROVED_VERIFIER_SHA: (.+)$/m)?.[1];
  assert.match(selection, /inputs\.catalog_offer != '' && vars\.DEVTEST_CATALOG_VERIFIER_SHA/);
  assert.match(selection, /inputs\.css_pilot && vars\.DEVTEST_VERIFIER_SHA/);
  assert.match(workflow, /\[\[ -n "\$DEVTEST_CATALOG_VERIFIER_SHA" && "\$VERIFIER_SHA" == "\$DEVTEST_CATALOG_VERIFIER_SHA" \]\]/);
});

test('rejects wrong instance, scope, API, immutable source or changed catalog', () => {
  for (const changes of [{targetId:'commercial'}, {ref:'refs/heads/candidate/web/commercial/bad'},
    {migration:{versions:[24]}}, {candidate:{apiSha:sha.base,webSha:sha.web}},
    {ref:'refs/heads/candidate/client-web-ios-2bdd6989'}, {recoveryProfile:'PROTECTED_CHECKPOINT_V1'}]) {
    assert.throws(() => resolveOffer('client-production', changes), /CATALOG_OFFER_UNAPPROVED/);
  }
  for (const fault of ['duplicate','corrupt','missing','candidate moved','catalog moved']) {
    assert.throws(() => resolveOffer('client-production', {}, fault), /CATALOG_.*(?:INVALID|UNAPPROVED)/);
  }
  assert.doesNotMatch(workflow, /^  (push|schedule|pull_request|pull_request_target|workflow_run|repository_dispatch):/m);
});
