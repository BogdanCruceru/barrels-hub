import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
const cwd = process.cwd(), verifier = resolve(cwd, 'verifier'), candidate = resolve(cwd, 'candidate'), api = resolve(cwd, 'api');
const trusted = join(verifier, 'tools/devtest-web-evidence');
const postgresImage = 'postgres:17.6-bookworm@sha256:f3bd19c606e442c3d7bdfa8002e03fe260a1023351e0ea4598032022b68dd6e3';
const policy = JSON.parse(readFileSync(join(trusted, 'policy.json')));
const sha = v => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v);
const command = (file, args, options = {}) => execFileSync(file, args, { encoding: 'utf8', maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'], ...options }).trim();
const head = dir => command('git', ['-C', dir, 'rev-parse', 'HEAD']);
const webSha = head(candidate), apiSha = head(api), verifierSha = head(verifier);
if (![webSha, apiSha, verifierSha].every(sha) || webSha !== process.env.EXPECTED_WEB_SHA || apiSha !== process.env.EXPECTED_API_SHA || verifierSha !== process.env.EXPECTED_VERIFIER_SHA || process.env.GITHUB_REPOSITORY !== policy.repository || process.env.GITHUB_REF !== `refs/heads/${policy.branch}` || !['push', 'workflow_dispatch'].includes(process.env.GITHUB_EVENT_NAME)) throw Error('UNAPPROVED_SOURCE');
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
  const payload = { version: policy.version, repository: policy.repository, repositoryId: policy.repositoryId, candidateSha: webSha, apiSha, verifierSha, workflowPath: policy.workflow, workflowSha256: createHash('sha256').update(readFileSync(join(candidate, policy.workflow))).digest('hex'), runId: Number(process.env.GITHUB_RUN_ID), runAttempt: Number(process.env.GITHUB_RUN_ATTEMPT), generatedAt: new Date().toISOString(), coverage: policy.coverage, tests: policy.requiredTests.map(id => ({ id, ...counts[id] })), restore: 'NOT_TESTED' };
  const digest = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  mkdirSync('evidence', { recursive: true });
  writeFileSync('evidence/report.json', JSON.stringify({ payload, digest }) + '\n', { flag: 'wx' });
} catch {
  // Never relay untrusted container stdout/stderr, which could contain source,
  // fixture credentials, terminal control sequences or Actions commands.
  console.error('ISOLATED_COMPATIBILITY_FAILED — no success report produced');
  process.exitCode = 1;
}
