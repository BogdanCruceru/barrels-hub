import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
const sha = v => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v);
const pilotRef = 'refs/heads/codex/devtest-css-pilot';
const isolatedPhases = [
  'docker-preflight', 'trusted-toolchain', 'temporary-postgres-image', 'postgres-isolation',
  'web-vitest-build', 'api-postgres-tests', 'real-api-fixture', 'real-browser-probe',
];

export function isolatedFailurePhase(error) {
  const phase = /^ISOLATED_CHECK_FAILED:([a-z-]+):/.exec(error?.message)?.[1];
  return isolatedPhases.includes(phase) ? phase : 'unclassified';
}

export function approvedCandidateRef(policy, env) {
  const ref = env.EXPECTED_CANDIDATE_REF ?? policy.candidateRef;
  const target = env.CATALOG_TARGET ?? 'development-test';
  const allowed = target === 'development-test' ? [policy.candidateRef, pilotRef]
    : target === 'commercial' ? ['refs/heads/candidate/commercial-web-ios-1b91a58']
    : target === 'client-production' ? ['refs/heads/candidate/client-web-ios-2bdd6989'] : [];
  if (!allowed.includes(ref)) throw Error('UNAPPROVED_SOURCE');
  return ref;
}

// Candidate selection is a reviewed source-ref checkout, not the CI run's HEAD
// or caller JSON. Context validation happens before any test container starts.
export function assertSourceBinding(policy, revisions, env) {
  const { webSha, apiSha, verifierSha, workflowSha, candidateRefSha } = revisions;
  if (![webSha, apiSha, verifierSha, workflowSha, candidateRefSha].every(sha)
    || webSha !== env.EXPECTED_WEB_SHA || webSha !== candidateRefSha
    || apiSha !== env.EXPECTED_API_SHA || verifierSha !== env.EXPECTED_VERIFIER_SHA
    || workflowSha !== env.GITHUB_SHA || workflowSha !== env.GITHUB_WORKFLOW_SHA
    || env.GITHUB_REPOSITORY !== policy.repository || env.GITHUB_REPOSITORY_ID !== String(policy.repositoryId)
    || env.GITHUB_REF !== `refs/heads/${policy.ciBranch}`
    || env.GITHUB_WORKFLOW_REF !== `${policy.repository}/${policy.workflow}@refs/heads/${policy.ciBranch}`
    || env.GITHUB_EVENT_NAME !== 'workflow_dispatch'
    || ![env.GITHUB_RUN_ID, env.GITHUB_RUN_ATTEMPT].every(v => /^[1-9][0-9]*$/.test(v) && Number.isSafeInteger(Number(v)))) throw Error('UNAPPROVED_SOURCE');
}

export async function main() {
  const cwd = process.cwd(), verifier = resolve(cwd, 'verifier'), candidate = resolve(cwd, 'candidate'), api = resolve(cwd, 'api'), workflow = resolve(cwd, 'workflow');
  const trusted = join(verifier, 'tools/devtest-web-evidence');
  const postgresImage = 'postgres:17.6-bookworm@sha256:f3bd19c606e442c3d7bdfa8002e03fe260a1023351e0ea4598032022b68dd6e3';
  const policy = JSON.parse(readFileSync(join(trusted, 'policy.json')));
  const command = (file, args, options = {}) => execFileSync(file, args, { encoding: 'utf8', maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'], ...options }).trim();
  const head = dir => command('git', ['-C', dir, 'rev-parse', 'HEAD']);
  const webSha = head(candidate), apiSha = head(api), verifierSha = head(verifier), workflowSha = head(workflow);
  const candidateRef = approvedCandidateRef(policy, process.env);
  const candidateRefSha = command('git', ['-C', candidate, 'rev-parse', `refs/remotes/origin/${candidateRef.slice('refs/heads/'.length)}`]);
  assertSourceBinding(policy, { webSha, apiSha, verifierSha, workflowSha, candidateRefSha }, process.env);
  for (const [path, blob] of Object.entries(policy.apiInputBlobs)) {
    if (command('git', ['-C', api, 'rev-parse', `HEAD:${path}`]) !== blob) throw Error('API_TOOLCHAIN_REVIEW_REQUIRED');
  }
  for (const path of ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'tsconfig.base.json', 'apps/api/package.json', 'apps/web/package.json', 'packages/contracts']) {
    if (command('git', ['-C', candidate, 'rev-parse', `HEAD:${path}`]) !== command('git', ['-C', api, 'rev-parse', `HEAD:${path}`])) throw Error('CANDIDATE_RUNTIME_INPUT_MISMATCH');
  }
  // The reviewed verifier lock adds Playwright only as a test dependency. Runtime
  // dependencies must still be exactly those of the approved active API input.
  if (JSON.stringify(JSON.parse(readFileSync(join(api, 'apps/api/package.json'))).dependencies) !== JSON.stringify(JSON.parse(readFileSync(join(verifier, 'apps/api/package.json'))).dependencies)) throw Error('API_RUNTIME_DEPENDENCIES_DIFFER');
  // Checkouts are never executed on the runner. git archive excludes credentials,
  // ignored .env files and .git; reject symlinks/submodules before copying to Docker.
  const root = join(process.env.RUNNER_TEMP, `web-evidence-${randomUUID()}`);
  mkdirSync(root);
  for (const [name, source] of [['web', candidate], ['api', api], ['verifier', verifier]]) {
    const dest = join(root, name); mkdirSync(dest);
    const entries = command('git', ['-C', source, 'ls-tree', '-r', 'HEAD']);
    if (entries.split('\n').some(line => !/^100644 |^100755 /.test(line) || /\t(?:.*\/)?(?:\.env(?:\.|$)|\.gitattributes$|\.pnpmfile\.cjs$|\.npmrc$)/.test(line))) throw Error('UNSAFE_SOURCE_TREE');
    const tar = join(root, `${name}.tar`);
    execFileSync('git', ['-C', source, 'archive', '--format=tar', '-o', tar, 'HEAD']);
    command('tar', ['-xf', tar, '-C', dest]);
  }
  const { runContainers } = await import('./container-runner.mjs');
  try {
    const counts = await runContainers({ root, trusted, postgresImage });
    const payload = { version: policy.version, repository: policy.repository, repositoryId: policy.repositoryId, candidateSha: webSha, candidateRef, apiSha, verifierSha, workflowSha, workflowPath: policy.workflow, workflowSha256: createHash('sha256').update(readFileSync(join(workflow, policy.workflow))).digest('hex'), runId: Number(process.env.GITHUB_RUN_ID), runAttempt: Number(process.env.GITHUB_RUN_ATTEMPT), generatedAt: new Date().toISOString(), coverage: policy.coverage, tests: policy.requiredTests.map(id => ({ id, ...counts[id] })), restore: 'NOT_TESTED' };
    const digest = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    mkdirSync('evidence', { recursive: true });
    writeFileSync('evidence/report.json', JSON.stringify({ payload, digest }) + '\n', { flag: 'wx' });
  } catch (error) {
    // Never relay untrusted container stdout/stderr, which could contain source,
    // fixture credentials, terminal control sequences or Actions commands.
    console.error('ISOLATED_COMPATIBILITY_FAILED:' + isolatedFailurePhase(error));
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(() => { console.error('COMPATIBILITY_SOURCE_OR_EXECUTION_REJECTED — no success report produced'); process.exitCode = 1; });
}
