import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, cpSync, rmSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const trustedSource = new URL('../../apps/api/src/update-manager/', import.meta.url);
const hook = registerHooks({
  resolve(specifier, context, next) {
    const sourceImport = context.parentURL?.startsWith(trustedSource.href) && specifier.startsWith('./') && !specifier.endsWith('.ts');
    return next(sourceImport ? specifier + '.ts' : specifier, context);
  },
});
const { catalogApiRelease } = await import(new URL('catalog-api-release.ts', trustedSource));
const { parseCatalog, catalogLocationFor } = await import(new URL('release-catalog-source.ts', trustedSource));
const { readVerifierPolicy } = await import(new URL('github-verifier-policy.ts', trustedSource));
const { collectFromCheckout } = await import(new URL('release-git-evidence.ts', trustedSource));
const { classifyRelease } = await import(new URL('release-classification.ts', trustedSource));
hook.deregister();

const repository = 'BogdanCruceru/barrels-hub';
const repositoryId = 1332089315;
const workflow = '.github/workflows/devtest-web-compatibility.yml';
const reviewRef = 'refs/heads/codex/consolidated-release-recovery';
const webCiRef = 'refs/heads/codex/devtest-web-compatibility-ci';
const origin = 'https://github.com/' + repository + '.git';
const sha = value => /^[a-f0-9]{40}$/.test(value ?? '');
const sha256 = value => createHash('sha256').update(value).digest('hex');
const postgresImage = 'postgres:17.6-bookworm@sha256:f3bd19c606e442c3d7bdfa8002e03fe260a1023351e0ea4598032022b68dd6e3';
const groups = ['web-vitest', 'api-contracts', 'postgres-first-administrator',
  'real-web-api-read-only', 'real-web-api-write-permissions'];

export async function planPairedReview(readCatalog, id, candidateSha) {
  if (!/^[a-z0-9][a-z0-9-]{0,80}$/.test(id ?? '') || !sha(candidateSha)) throw Error('PAIRED_REVIEW_INPUT');
  const location = catalogLocationFor('development-test');
  const catalog = parseCatalog(await readCatalog(location), location);
  const binding = catalogApiRelease(catalog?.entries.get(id));
  if (!binding || [...catalog.entries.values()].some(entry => entry === null) ||
    binding.targetId !== 'development-test' || binding.candidate !== candidateSha) throw Error('PAIRED_CATALOG_BINDING');
  // The protected profile needs a baseline-schema migration rehearsal as well
  // as both runtime pairs. A fresh schema from the existing suite is insufficient.
  if (binding.protectedMigration) throw Error('PAIRED_MIGRATION_REHEARSAL_REQUIRED');
  if (binding.installOrder.length !== 2) throw Error('PAIRED_API_WEB_REQUIRED');
  return { binding, catalogRevision: catalog.revision, catalogRef: location.ref,
    pairs: binding.compatibilityPairs };
}

const exec = (file, args, options = {}) => execFileSync(file, args, {
  stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024, timeout: 90_000, ...options,
});
const git = (cwd, ...args) => exec('git', args, { cwd, encoding: 'utf8' }).trim();

function remoteReads() {
  const readGitHub = endpoint => JSON.parse(exec('gh', ['api', endpoint], { encoding: 'utf8' }));
  const read = suffix => readGitHub('/repos/' + repository + suffix);
  const ref = branch => {
    const found = read('/git/ref/' + branch.slice('refs/'.length));
    if (found.ref !== branch || found.object?.type !== 'commit' || !sha(found.object?.sha)) throw Error('PAIRED_REF_UNVERIFIED');
    return found.object.sha;
  };
  const file = (revision, path) => {
    const blob = read('/contents/' + path + '?ref=' + revision);
    const encoded = typeof blob.content === 'string' ? blob.content.replace(/\r?\n/g, '') : '';
    const binary = Buffer.from(encoded, 'base64');
    if (blob.type !== 'file' || blob.path !== path || blob.encoding !== 'base64' || binary.toString('base64') !== encoded ||
      binary.length !== blob.size || !binary.length || binary.length > 1024 * 1024 ||
      createHash('sha1').update('blob ' + binary.length + '\0').update(binary).digest('hex') !== blob.sha) throw Error('PAIRED_BLOB_UNVERIFIED');
    return { blob, binary };
  };
  const identity = read('');
  if (identity.id !== repositoryId || identity.full_name !== repository) throw Error('PAIRED_REPOSITORY');
  return { ref, file, readGitHub };
}

async function main() {
  const env = process.env;
  const checkout = resolve('.');
  if (env.GITHUB_REPOSITORY !== repository || env.GITHUB_REPOSITORY_ID !== String(repositoryId) ||
    env.GITHUB_REF !== reviewRef || env.GITHUB_WORKFLOW_REF !== repository + '/' + workflow + '@' + reviewRef ||
    env.GITHUB_EVENT_NAME !== 'workflow_dispatch' || !sha(env.GITHUB_SHA) || env.GITHUB_SHA !== env.GITHUB_WORKFLOW_SHA ||
    env.GITHUB_SHA !== git(checkout, 'rev-parse', 'HEAD') || !sha(env.PAIRED_VERIFIER_SHA) ||
    !/^[1-9][0-9]{0,15}$/.test(env.GITHUB_RUN_ID ?? '') ||
    !/^[1-9][0-9]{0,3}$/.test(env.GITHUB_RUN_ATTEMPT ?? '')) throw Error('PAIRED_WORKFLOW_UNVERIFIED');
  const { ref, file, readGitHub } = remoteReads();
  const plan = await planPairedReview(async location => {
    const revision = ref(location.ref);
    const { binary } = file(revision, location.path);
    if (ref(location.ref) !== revision) throw Error('PAIRED_CATALOG_CHANGED');
    return { repository, ref: location.ref, path: location.path, revision,
      contents: new TextDecoder('utf-8', { fatal: true }).decode(binary) };
  }, env.PAIRED_OFFER, env.PAIRED_API_SHA);
  const { binding, catalogRevision, catalogRef, pairs } = plan;
  const { manifest } = binding;
  const exactRefs = [[manifest.ref, manifest.candidate.apiSha], [manifest.serviceRefs.WEB, manifest.candidate.webSha]];
  const verifyRefs = () => {
    if (ref(catalogRef) !== catalogRevision || exactRefs.some(([branch, expected]) => ref(branch) !== expected)) {
      throw Error('PAIRED_CATALOG_OR_CANDIDATE_CHANGED');
    }
  };
  verifyRefs();
  const policy = await readVerifierPolicy(readGitHub);
  const webCiRevision = ref(webCiRef);
  const approved = policy?.pinsFor(manifest.serviceRefs.WEB, sha256(file(webCiRevision, workflow).binary));
  const workflowSha256 = sha256(readFileSync(workflow));
  const paired = policy?.pairedPinsFor(workflowSha256);
  if (!approved || !paired || paired.checkoutTree !== git(checkout, 'rev-parse', 'HEAD:apps/api/src/update-manager') ||
    paired.runnerSha256 !== sha256(readFileSync('tools/devtest-web-evidence/paired-review.mjs')) ||
    policy.revokedRuns.has(Number(env.GITHUB_RUN_ID))) throw Error('PAIRED_VERIFIER_POLICY');
  const root = mkdtempSync(join(env.RUNNER_TEMP, 'paired-api-web-'));
  git(root, 'init', '--quiet');
  git(root, 'remote', 'add', 'origin', origin);
  git(root, 'fetch', '--quiet', '--no-tags', 'origin', ...exactRefs.map(([branch]) =>
    branch + ':refs/remotes/origin/' + branch.slice('refs/heads/'.length)));
  const fetched = new Set(exactRefs.map(([, revision]) => revision));
  function fetchRevision(revision) {
    if (!fetched.has(revision)) {
      try { git(root, 'cat-file', '-e', revision + '^{commit}'); }
      catch { git(root, 'fetch', '--quiet', '--no-tags', 'origin', revision); }
      if (git(root, 'rev-parse', '--verify', revision + '^{commit}') !== revision) throw Error('PAIRED_SOURCE_SHA_MISMATCH');
      fetched.add(revision);
    }
  }
  function unpack(revision, directory) {
    fetchRevision(revision);
    const entries = git(root, 'ls-tree', '-r', '-z', revision).split('\0').filter(Boolean);
    if (!entries.length || entries.some(line => !/^100(?:644|755) blob [a-f0-9]{40}\t[A-Za-z0-9_. /()@-]+$/.test(line) ||
      /\t(?:.*\/)?(?:\.env(?:\.[^/]+)?|\.gitattributes|\.pnpmfile\.cjs|\.npmrc)$/.test(line))) throw Error('PAIRED_UNSAFE_TREE');
    mkdirSync(directory);
    const archive = directory + '.tar';
    exec('git', ['archive', '--format=tar', '-o', archive, revision], { cwd: root });
    try { exec('tar', ['-xf', archive, '-C', directory]); }
    finally { rmSync(archive); }
  }
  const verifier = join(root, 'approved-verifier');
  fetchRevision(env.PAIRED_VERIFIER_SHA);
  for (const [path, expected] of Object.entries(approved.files)) {
    if (sha256(exec('git', ['show', env.PAIRED_VERIFIER_SHA + ':' + path], { cwd: root })) !== expected) throw Error('PAIRED_VERIFIER_FILE');
  }
  for (const [path, expected] of Object.entries(approved.trees)) {
    if (git(root, 'rev-parse', env.PAIRED_VERIFIER_SHA + ':' + path) !== expected) throw Error('PAIRED_VERIFIER_TREE');
  }
  fetchRevision(manifest.baseline.apiSha);
  fetchRevision(manifest.baseline.webSha);
  git(root, 'merge-base', '--is-ancestor', manifest.baseline.apiSha, manifest.candidate.apiSha);
  git(root, 'merge-base', '--is-ancestor', manifest.baseline.webSha, manifest.candidate.webSha);
  const source = collectFromCheckout(manifest, 'CURRENT_RELEASE_PREPARATION', root);
  if (source.status !== 'VERIFIED' || source.manifestDigest !== binding.manifestDigest ||
    classifyRelease(source.comparisons, []).updateClass !== 'API_AND_WEB') throw Error('PAIRED_SOURCE_CHANGES_REQUIRE_REVIEW');
  unpack(env.PAIRED_VERIFIER_SHA, verifier);
  const trusted = join(verifier, 'tools/devtest-web-evidence');
  const { runContainers } = await import(pathToFileURL(join(trusted, 'container-runner.mjs')));
  const reviews = [];
  for (const [index, pair] of pairs.entries()) {
    const pairRoot = join(root, 'pair-' + index);
    mkdirSync(pairRoot);
    unpack(pair.apiSha, join(pairRoot, 'api'));
    unpack(pair.webSha, join(pairRoot, 'web'));
    // Keep source, toolchain and tests distinct, as in the approved Web verifier.
    for (const path of ['package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml', 'tsconfig.base.json',
      'apps/api/package.json', 'apps/web/package.json', 'packages/contracts']) {
      if (git(root, 'rev-parse', pair.apiSha + ':' + path) !== git(root, 'rev-parse', pair.webSha + ':' + path)) {
        throw Error('PAIRED_RUNTIME_INPUT_MISMATCH');
      }
    }
    const approvedInputs = JSON.parse(readFileSync(join(trusted, 'policy.json')));
    for (const [path, expected] of Object.entries({
      ...approvedInputs.apiInputBlobs, ...approvedInputs.catalogApiInputBlobs?.['development-test'],
    })) {
      if (git(root, 'rev-parse', pair.apiSha + ':' + path) !== expected) throw Error('PAIRED_API_TOOLCHAIN_REVIEW_REQUIRED');
    }
    const apiFixture = 'apps/api/src/work-requests/linked-approvals.contract.spec.ts';
    if (git(root, 'rev-parse', env.PAIRED_VERIFIER_SHA + ':' + apiFixture) !==
      git(root, 'rev-parse', manifest.baseline.apiSha + ':' + apiFixture)) throw Error('PAIRED_API_FIXTURE_REVIEW_REQUIRED');
    cpSync(join(verifier, apiFixture), join(pairRoot, 'api', apiFixture));
    cpSync(verifier, join(pairRoot, 'verifier'), { recursive: true });
    const results = await runContainers({ root: pairRoot, trusted, postgresImage });
    if (groups.some(group => !results[group] || results[group].failed !== 0 || results[group].skipped !== 0 ||
      !Number.isSafeInteger(results[group].passed) || results[group].passed < 1)) throw Error('PAIRED_GROUP_UNPROVEN');
    reviews.push({ ...pair, tests: groups.map(group => ({ group, passed: results[group].passed })) });
  }
  verifyRefs();
  if (ref(webCiRef) !== webCiRevision || !await policy.isCurrent()) throw Error('PAIRED_VERIFIER_POLICY_CHANGED');
  const payload = {
    purpose: 'DEVTEST_API_WEB_COMPATIBILITY_V1', targetId: binding.targetId, repository, repositoryId, catalogRevision,
    manifestDigest: binding.manifestDigest, verifierSha: env.PAIRED_VERIFIER_SHA, policyRevision: policy.revision, webCiRevision,
    workflowSha: env.GITHUB_WORKFLOW_SHA, workflowSha256, runId: Number(env.GITHUB_RUN_ID),
    runAttempt: Number(env.GITHUB_RUN_ATTEMPT), generatedAt: new Date().toISOString(), reviews, authorizedToDeploy: false,
  };
  mkdirSync('paired-review-evidence');
  writeFileSync('paired-review-evidence/report.json', JSON.stringify({ payload, digest: sha256(JSON.stringify(payload)) }) + '\n', { flag: 'wx' });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error(/^PAIRED_[A-Z_]+$/.test(error?.message ?? '') ? error.message : 'PAIRED_REVIEW_EXECUTION_FAILED');
    process.exitCode = 1;
  });
}
