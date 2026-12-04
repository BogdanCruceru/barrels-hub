import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const fixture = vi.hoisted(() => ({ get: vi.fn(), request: vi.fn(), privateRepo: true as unknown, candidate: 'a'.repeat(40), pilot: false, profiledWorkflow: false, v23Workflow: false, correctedTree: false, payload: null as any, api: 'b'.repeat(40), ci: 'c'.repeat(40), bytes: Buffer.alloc(0), noRun: false, corrupt: false, wrongPin: false, mode: '', lists: 0, branchReads: 0, archived: null as any, calls: [] as { url: string; authorization: unknown }[] }));
vi.mock('./github-candidate', () => ({ readGitHubApiJson: fixture.get }));
vi.mock('node:https', () => ({ request: fixture.request }));

import { collectGitHubCompatibility, isTrustedGitHubCompatibility,
  collectGitHubPairedCompatibility, isTrustedPairedCompatibility } from './github-compatibility-evidence';
import { catalogApiRelease } from './catalog-api-release';
import { passiveCatalogSource, devtestCssCatalogRef } from './approved-read-only-targets';
import { evidenceArchivePath, legacyDevtestCandidateRef } from './github-verifier-policy';

const seed = JSON.parse(readFileSync('../../tools/devtest-web-evidence/trust-policy-v1.json', 'utf8'));
const hash = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
const changeFile = 'tools/devtest-web-evidence/run.mjs';
function gitFile(path: string, value: unknown) {
  const bytes = Buffer.from(JSON.stringify(value));
  const sha = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
  return { type: 'file', encoding: 'base64', path, sha, size: bytes.length, content: bytes.toString('base64') };
}
function testPolicy() {
  const versions = [
    { workflow: 'reviewed bytes', producer: 'reviewed bytes' },
    { workflow: 'reviewed pilot bytes', producer: 'reviewed pilot bytes' },
    { workflow: 'reviewed profiled workflow', producer: 'reviewed pilot bytes', tree: '1' },
    { workflow: 'reviewed v23 workflow', producer: 'reviewed pilot bytes', tree: '2' },
  ];
  if (fixture.mode === 'new-qualification') versions.push({ workflow: 'new workflow', producer: 'reviewed replacement verifier' });
  return {
    schemaVersion: 1, legacySourceFiles: {},
    revokedRuns: fixture.mode === 'revoked' ? [1] : [],
    profiles: versions.flatMap((version, index) => {
      const refs = index === 0 ? [legacyDevtestCandidateRef] : [legacyDevtestCandidateRef, devtestCssCatalogRef];
      if (version.workflow === 'new workflow') refs.push('refs/heads/candidate/web/commercial/*',
        'refs/heads/candidate/web/client-production/*', 'refs/heads/candidate/web/development-test/*');
      return refs.map(candidateRef => {
        const css = candidateRef === devtestCssCatalogRef;
        const files = Object.fromEntries(Object.keys(seed.profiles[css && index === 3 ? 6 : 0].files)
          .map(path => [path, hash(css && index === 3 && path === changeFile ? 'reviewed v23 producer' : version.producer)]));
        return { candidateRef, workflowSha256: hash(version.workflow), files,
          trees: { 'apps/web': (css && version.tree || 'f').repeat(40), 'packages/contracts': '3'.repeat(40) } };
      });
    }),
  };
}
function zip(report: any) {
  const data = Buffer.from(JSON.stringify(report)), name = Buffer.from('report.json'); let crc = 0xffffffff;
  for (const b of data) { crc ^= b; for (let i = 0; i < 8; i++) crc = crc >>> 1 ^ (0xedb88320 & -(crc & 1)); } crc = (crc ^ 0xffffffff) >>> 0;
  const l = Buffer.alloc(30), c = Buffer.alloc(46), e = Buffer.alloc(22);
  l.writeUInt32LE(0x04034b50); l.writeUInt32LE(crc, 14); l.writeUInt32LE(data.length, 18); l.writeUInt32LE(data.length, 22); l.writeUInt16LE(name.length, 26);
  c.writeUInt32LE(0x02014b50); c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(name.length, 28);
  e.writeUInt32LE(0x06054b50); e.writeUInt16LE(1, 8); e.writeUInt16LE(1, 10); e.writeUInt32LE(c.length + name.length, 12); e.writeUInt32LE(l.length + name.length + data.length, 16);
  return Buffer.concat([l, name, data, c, name, e]);
}
beforeEach(() => {
  fixture.privateRepo = true;
  fixture.pilot = false; fixture.profiledWorkflow = false; fixture.v23Workflow = false; fixture.correctedTree = false; fixture.noRun = false; fixture.corrupt = false; fixture.wrongPin = false; fixture.mode = ''; fixture.lists = 0; fixture.branchReads = 0; fixture.archived = null; fixture.calls = []; fixture.get.mockReset(); fixture.request.mockReset();
  const now = Date.now(), at = (ms: number) => new Date(now + ms).toISOString();
  const p = { version: 'DEVTEST_WEB_API_V3', repository: 'BogdanCruceru/barrels-hub', repositoryId: 1332089315, candidateSha: fixture.candidate, candidateRef: 'refs/heads/codex/approval-no-self-20261030', apiSha: fixture.api, verifierSha: 'd'.repeat(40), workflowSha: fixture.ci, workflowPath: '.github/workflows/devtest-web-compatibility.yml', workflowSha256: createHash('sha256').update('reviewed bytes').digest('hex'), runId: 1, runAttempt: 1, generatedAt: at(-30000), coverage: ['CSS_ONLY', 'REQUEST_CREATION_BASIC_V1'], tests: ['web-vitest', 'api-contracts', 'postgres-first-administrator', 'real-web-api-read-only', 'real-web-api-write-permissions'].map(id => ({ id, passed: 2, failed: 0, skipped: 0 })), restore: 'NOT_TESTED' };
  fixture.payload = p;
  fixture.bytes = zip({ payload: p, digest: createHash('sha256').update(JSON.stringify(p)).digest('hex') });
  const run = { id: 1, workflow_id: 2, path: p.workflowPath, repository: { id: 1332089315, full_name: p.repository }, head_repository: { id: 1332089315, full_name: p.repository }, head_sha: fixture.ci, head_branch: 'codex/devtest-web-compatibility-ci', display_title: `DevTest Web compatibility: ${fixture.candidate}`, event: 'workflow_dispatch', status: 'completed', conclusion: 'success', run_attempt: 1, created_at: at(-125000), run_started_at: at(-120000) };
  fixture.get.mockImplementation(async (path: string) => {
    if (path === '/repos/BogdanCruceru/barrels-hub') return {
      id: fixture.mode === 'foreign-repository' ? 1 : 1332089315,
      full_name: fixture.mode === 'renamed-repository' ? 'Other/barrels-hub' : p.repository,
      private: fixture.privateRepo,
    };
    if (path.includes('/rules/branches/')) return (fixture.mode === 'policy-write-unrestricted' ? ['deletion', 'non_fast_forward'] : ['update', 'deletion', 'non_fast_forward']).map(type => ({ type }));
    if (path.includes('/branches/')) {
      fixture.branchReads++;
      const revision = fixture.mode === 'new-qualification' || fixture.mode === 'policy-moved' && fixture.branchReads > 1 ? '2' : '1';
      return { name: 'codex/devtest-web-verifier-policy', protected: fixture.mode !== 'unprotected',
        commit: { sha: revision.repeat(40) } };
    }
    if (path.includes('/contents/devtest-web-evidence/')) {
      const approvedRevision = fixture.mode === 'new-qualification' ? '2' : '1';
      if (!path.endsWith('?ref=' + approvedRevision.repeat(40))) throw Error('MUTABLE_METADATA_READ');
      const file = path.split('/contents/')[1]!.split('?')[0]!;
      if (file === 'devtest-web-evidence/policy.json') {
        const response = gitFile(file, testPolicy());
        return fixture.mode === 'policy-digest' ? { ...response, sha: '0'.repeat(40) } : response;
      }
      if (file !== evidenceArchivePath(fixture.candidate, fixture.payload.candidateRef) && fixture.archived) return null;
      return fixture.archived ? gitFile(file, fixture.archived) : null;
    }
    if (path.includes('/contents/')) {
      // Application candidates need not contain the CI workflow or producer.
      if (path.endsWith(`?ref=${fixture.candidate}`)) throw Error('CANDIDATE_HAS_NO_WORKFLOW');
      let bytes = fixture.mode === 'new-qualification' ? 'reviewed replacement verifier' : fixture.pilot ? 'reviewed pilot bytes' : 'reviewed bytes';
      if (path.includes('/contents/.github/workflows/')) {
        if (fixture.profiledWorkflow) bytes = 'reviewed profiled workflow';
        if (fixture.v23Workflow) bytes = 'reviewed v23 workflow';
        if (fixture.mode === 'new-qualification') bytes = 'new workflow';
      }
      if (fixture.v23Workflow && fixture.payload.candidateRef === devtestCssCatalogRef && path.includes('/contents/' + changeFile + '?')) {
        bytes = 'reviewed v23 producer';
      }
      return { type: 'file', encoding: 'base64', content: Buffer.from(fixture.wrongPin ? 'unapproved' : bytes).toString('base64') };
    }
    if (path.includes('/git/commits/')) return { sha: p.verifierSha, tree: { sha: 'e'.repeat(40) } };
    if (path.includes('/git/trees/')) return { sha: 'e'.repeat(40), truncated: false, tree: [
      { path: 'apps/web', type: 'tree', mode: '040000', sha: (fixture.correctedTree ? fixture.v23Workflow ? '2' : '1' : 'f').repeat(40) },
      { path: 'packages/contracts', type: 'tree', mode: '040000', sha: (fixture.mode === 'wrong-contracts-tree' ? '4' : '3').repeat(40) },
    ] };
    if (path.endsWith('/actions/workflows/devtest-web-compatibility.yml')) return { id: 2, path: p.workflowPath, state: 'active' };
    if (path.includes('/runs?')) {
      fixture.lists++;
      const scope = passiveCatalogSource(p.candidateRef)?.targetId;
      const titlePrefix = scope === 'commercial' ? 'Commercial' : scope === 'client-production' ? 'Client Production' : 'DevTest';
      run.display_title = `${titlePrefix} Web compatibility: ${fixture.candidate}`;
      const other = { ...run, id: 3, display_title: `DevTest Web compatibility: ${fixture.api}` };
      const failed = { ...run, id: 2, conclusion: 'failure' };
      if (fixture.mode === 'unidentified-run') return { workflow_runs: [{ ...failed, display_title: null }, run] };
      if (fixture.mode === 'missing-title') return { workflow_runs: [{ ...run, display_title: '' }] };
      if (fixture.mode === 'archived-newer-on-page-two') {
        if (path.endsWith('&page=2')) return { total_count: 102, workflow_runs: [failed, run] };
        return { total_count: 102, workflow_runs: Array.from({ length: 100 }, (_, i) => ({ ...other, id: i + 3 })) };
      }
      const entries = fixture.noRun ? [] : fixture.mode === 'newer-failed' || fixture.mode === 'new-run' && fixture.lists > 1 ? [failed, run] : fixture.mode === 'other-candidate' ? [other, run] : fixture.mode === 'wrong-branch' ? [{ ...run, head_branch: 'codex/approval-no-self-20261030' }] : [run];
      return { total_count: entries.length, workflow_runs: entries };
    }
    if (path.includes('/jobs?')) return { total_count: 1, jobs: [{ name: 'verify', run_id: 1, head_sha: fixture.ci, status: 'completed', conclusion: 'success', completed_at: at(-10000), steps: ['Check nonsecret approved revisions', 'Validate verifier bundle', 'Run isolated compatibility checks', 'Publish trusted report'].map(name => ({ name, status: 'completed', conclusion: 'success' })) }] };
    if (path.includes('/artifacts?')) return { total_count: 1, artifacts: [{ id: 3, name: 'devtest-web-compatibility-v1', expired: false, workflow_run: { id: 1, repository_id: 1332089315, head_repository_id: 1332089315, head_sha: fixture.ci }, digest: 'sha256:' + (fixture.corrupt ? '0'.repeat(64) : createHash('sha256').update(fixture.bytes).digest('hex')), size_in_bytes: fixture.bytes.length, expires_at: at(86400000) }] };
    if (path.endsWith('/actions/runs/1')) return fixture.mode === 'run-removed' ? null : fixture.mode === 'rerun' ? { ...run, run_attempt: 2 } : fixture.mode === 'changed-ci' ? { ...run, head_sha: fixture.api } : run;
    throw Error('UNEXPECTED_TEST_PATH');
  });
  fixture.request.mockImplementation((url: URL, options: any, callback: any) => {
    fixture.calls.push({ url: url.hostname, authorization: options.headers.authorization });
    const req: any = new EventEmitter(); req.destroy = () => req.emit('error', Error('fixture transport failure'));
    req.end = () => queueMicrotask(() => { const res: any = new EventEmitter(); res.resume = () => {}; res.statusCode = url.hostname === 'api.github.com' ? 302 : 200; res.headers = { location: 'https://fixture.blob.core.windows.net/artifact/signed' }; callback(res); if (res.statusCode === 200) { res.emit('data', fixture.bytes); res.emit('end'); } }); return req;
  });
});
describe('fixed authenticated Actions collection (isolated synthetic provider)', () => {
  it.each([true, false])('seals a report without forwarding the GitHub credential (private=%s)', async visibility => {
    fixture.privateRepo = visibility;
    const proof = await collectGitHubCompatibility(fixture.candidate, fixture.api, 'fixture-only', () => true);
    expect(proof.status).toBe('VERIFIED'); expect(isTrustedGitHubCompatibility(proof)).toBe(true); expect(isTrustedGitHubCompatibility({ ...proof })).toBe(false);
    expect(fixture.calls.map(c => !!c.authorization)).toEqual([true, false]);
    expect(fixture.get.mock.calls.every(c => /^\/repos\/BogdanCruceru\/barrels-hub(?:\/|$)/.test(String(c[0])))).toBe(true);
    const paths = fixture.get.mock.calls.map(c => String(c[0]));
    expect(paths).toContain(`/repos/BogdanCruceru/barrels-hub/contents/.github/workflows/devtest-web-compatibility.yml?ref=${fixture.ci}`);
    expect(paths.filter(p => p.includes('/runs?')).every(p => p.includes('branch=codex%2Fdevtest-web-compatibility-ci&event=workflow_dispatch') && !p.includes('head_sha='))).toBe(true);
  });
  it.each(['foreign-repository', 'renamed-repository', 'unprotected', 'policy-write-unrestricted', 'policy-digest'])(
    'keeps the public-repository policy fail closed for %s', async mode => {
      fixture.privateRepo = false;
      fixture.mode = mode;
      expect((await collectGitHubCompatibility(fixture.candidate, fixture.api, 'fixture-only', () => true)).reason).toBe('VERIFIER_POLICY_UNAVAILABLE');
      expect(fixture.request).not.toHaveBeenCalled();
    },
  );
  it('rejects invalid repository visibility metadata', async () => {
    fixture.privateRepo = 'false';
    expect((await collectGitHubCompatibility(fixture.candidate, fixture.api, 'fixture-only', () => true)).reason).toBe('VERIFIER_POLICY_UNAVAILABLE');
    expect(fixture.request).not.toHaveBeenCalled();
  });
  it('accepts a new verifier workflow through policy alone and blocks its removal from policy', async () => {
    const read = () => collectGitHubCompatibility(fixture.candidate, fixture.api, 'fixture-only', () => true);
    fixture.payload.workflowSha256 = hash('new workflow');
    fixture.payload.verifierSha = '9'.repeat(40);
    fixture.bytes = zip({ payload: fixture.payload, digest: hash(JSON.stringify(fixture.payload)) });
    expect((await read()).status).toBe('BLOCKED');
    fixture.mode = 'new-qualification';
    expect((await read()).status).toBe('VERIFIED');
    fixture.mode = '';
    expect((await read()).status).toBe('BLOCKED');
  });
  it.each(['commercial','client-production','development-test'])('uses only the approved %s verifier revision without rebuilding', async target => {
    const ref = `refs/heads/candidate/web/${target}/synthetic`;
    const base = '8'.repeat(40);
    const read = (source = ref, baseline = base) => collectGitHubCompatibility(fixture.candidate, fixture.api, 'fixture-only', () => true, source, undefined, baseline);
    fixture.payload.candidateRef = ref;
    fixture.payload.version = 'WEB_CATALOG_V1';
    fixture.payload.webBaselineSha = base;
    fixture.payload.workflowSha256 = hash('new workflow');
    fixture.payload.verifierSha = '9'.repeat(40);
    fixture.bytes = zip({ payload: fixture.payload, digest: hash(JSON.stringify(fixture.payload)) });
    expect((await read()).status).toBe('BLOCKED');
    fixture.mode = 'new-qualification';
    expect(await read()).toMatchObject({status:'VERIFIED',candidateRef:ref});
    expect((await read(devtestCssCatalogRef)).status).toBe('BLOCKED');
    expect((await read(ref, '7'.repeat(40))).reason).toBe('REPORT_BINDING_OR_DIGEST_MISMATCH');
    fixture.wrongPin = true;
    expect((await read()).status).toBe('BLOCKED');
  });
  it('authenticates the pinned pilot producer without accepting its proof for the legacy ref', async () => {
    fixture.pilot = true;
    const payload = fixture.payload;
    payload.candidateRef = devtestCssCatalogRef;
    payload.workflowSha256 = createHash('sha256').update('reviewed pilot bytes').digest('hex');
    fixture.bytes = zip({ payload, digest: createHash('sha256').update(JSON.stringify(payload)).digest('hex') });
    const read = (ref?: string) => collectGitHubCompatibility(fixture.candidate, fixture.api, 'fixture-only', () => true, ref);
    expect((await read(devtestCssCatalogRef)).status).toBe('VERIFIED');
    expect((await read()).status).toBe('BLOCKED');
    fixture.wrongPin = true;
    expect((await read(devtestCssCatalogRef)).reason).toBe('VERIFIER_VERSION_UNAPPROVED');
  });
  it.each([false, true])('pins the verifier tree to the selected profile on the new workflow (CSS=%s)', async css => {
    fixture.pilot = true;
    fixture.profiledWorkflow = true;
    fixture.correctedTree = css;
    const payload = fixture.payload;
    if (css) payload.candidateRef = devtestCssCatalogRef;
    payload.workflowSha256 = createHash('sha256').update('reviewed profiled workflow').digest('hex');
    fixture.bytes = zip({ payload, digest: createHash('sha256').update(JSON.stringify(payload)).digest('hex') });
    const read = () => collectGitHubCompatibility(fixture.candidate, fixture.api, 'fixture-only', () => true, css ? devtestCssCatalogRef : undefined);
    expect((await read()).status).toBe('VERIFIED');
    fixture.correctedTree = !css;
    expect((await read()).reason).toBe('VERIFIER_VERSION_UNAPPROVED');
  });
  it.each([false, true])('keeps the legacy bundle and authenticates the v23 bundle only for CSS (CSS=%s)', async css => {
    fixture.pilot = true;
    fixture.v23Workflow = true;
    fixture.correctedTree = css;
    const payload = fixture.payload;
    if (css) payload.candidateRef = devtestCssCatalogRef;
    payload.workflowSha256 = createHash('sha256').update('reviewed v23 workflow').digest('hex');
    fixture.bytes = zip({ payload, digest: createHash('sha256').update(JSON.stringify(payload)).digest('hex') });
    const read = () => collectGitHubCompatibility(fixture.candidate, fixture.api, 'fixture-only', () => true, css ? devtestCssCatalogRef : undefined);
    expect((await read()).status).toBe('VERIFIED');
    if (css) {
      fixture.mode = 'wrong-contracts-tree';
    } else {
      fixture.correctedTree = true;
    }
    expect((await read()).reason).toBe('VERIFIER_VERSION_UNAPPROVED');
  });
  it.each(['noRun', 'corrupt', 'wrongPin'] as const)('blocks %s without authority or fallback to a previous run', async mode => { fixture[mode] = true; expect((await collectGitHubCompatibility(fixture.candidate, fixture.api, 'fixture-only', () => true)).status).toBe('BLOCKED'); });
  it('makes no request for an expired session', async () => { expect((await collectGitHubCompatibility(fixture.candidate, fixture.api, 'fixture-only', () => false)).reason).toBe('EVIDENCE_SESSION_EXPIRED'); expect(fixture.get).not.toHaveBeenCalled(); });
  it('ignores another candidate without confusing its newer CI run with this candidate', async () => { fixture.mode = 'other-candidate'; expect((await collectGitHubCompatibility(fixture.candidate, fixture.api, 'fixture-only', () => true)).status).toBe('VERIFIED'); });
  it.each(['newer-failed', 'wrong-branch', 'rerun', 'changed-ci', 'new-run', 'unidentified-run', 'missing-title', 'unprotected', 'policy-write-unrestricted', 'policy-digest', 'policy-moved', 'revoked'])('blocks %s and never falls back or seals changed evidence', async mode => { fixture.mode = mode; expect((await collectGitHubCompatibility(fixture.candidate, fixture.api, 'fixture-only', () => true)).status).toBe('BLOCKED'); });
  it('expires an in-flight session before sealing proof', async () => { expect((await collectGitHubCompatibility(fixture.candidate, fixture.api, 'fixture-only', () => fixture.lists < 2)).status).toBe('BLOCKED'); });
  it.each([true, false])('retains the authenticated artifact after Actions retention (private=%s)', async visibility => {
    fixture.privateRepo = visibility;
    const read = () => collectGitHubCompatibility(fixture.candidate, fixture.api, 'fixture-only', () => true);
    const before = await collectGitHubCompatibility(fixture.candidate, fixture.api, 'fixture-only', () => true,
      legacyDevtestCandidateRef, { runId: 1, save: receipt => { fixture.archived = receipt; } });
    expect(before.status).toBe('VERIFIED');
    expect(fixture.archived.zip).toBe(fixture.bytes.toString('base64'));
    fixture.request.mockClear();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 365 * 86400000);
    try {
      expect(await read()).toMatchObject({ status: 'VERIFIED', runId: 1, reportDigest: before.reportDigest });
      fixture.noRun = true;
      fixture.mode = 'run-removed';
      expect((await read()).status).toBe('VERIFIED');
      expect(fixture.request).not.toHaveBeenCalled();
      fixture.noRun = false;
      fixture.mode = 'newer-failed';
      expect((await read()).status).toBe('BLOCKED');
      fixture.mode = 'archived-newer-on-page-two';
      expect((await read()).status).toBe('BLOCKED');
      fixture.mode = 'rerun';
      expect((await read()).status).toBe('BLOCKED');
      fixture.mode = 'revoked';
      expect((await read()).reason).toBe('VERIFIER_EVIDENCE_REVOKED');
      fixture.mode = '';
      fixture.archived.zip = Buffer.alloc(fixture.bytes.length).toString('base64');
      expect((await read()).reason).toBe('ARTIFACT_DIGEST_MISMATCH');
    } finally { clock.mockRestore(); }
  });
  it('does not export a different run from the explicit run ID', async () => {
    const save = vi.fn();
    const result = await collectGitHubCompatibility(fixture.candidate, fixture.api, 'fixture-only', () => true,
      legacyDevtestCandidateRef, { runId: 9, save });
    expect(result.status).toBe('BLOCKED');
    expect(save).not.toHaveBeenCalled();
  });
  it('rejects a successful CI report for a different active API', async () => { expect((await collectGitHubCompatibility(fixture.candidate, 'e'.repeat(40), 'fixture-only', () => true)).reason).toBe('REPORT_BINDING_OR_DIGEST_MISMATCH'); });
});

it.each([
  ['approved', 'VERIFIED', 'PAIRED_COMPATIBILITY_VERIFIED'],
  ['review-only', 'BLOCKED', 'PAIRED_REPORT_BINDING_MISMATCH'],
  ['wrong-producer', 'BLOCKED', 'PAIRED_PRODUCER_UNAPPROVED'],
  ['newer-failure', 'BLOCKED', 'PAIRED_RUN_UNVERIFIED'],
  ['ref-drift', 'BLOCKED', 'PAIRED_EVIDENCE_CHANGED'],
] as const)('checks the protected independent paired evidence path (%s)', async (mode, status, reason) => {
  const sha = (c: string) => c.repeat(40);
  const baseline = { apiSha: sha('a'), webSha: sha('b'), schema: { origin: 'LEGACY', version: 23 } };
  const candidate = { ...baseline, apiSha: sha('c'), webSha: sha('d') };
  const offer = catalogApiRelease({
    version: 2, releaseId: 'paired-offer', title: 'Release for verification', description: 'Exercise authentic receipt checks',
    repository: 'BogdanCruceru/barrels-hub', ref: 'refs/heads/candidate/api/development-test/paired-offer',
    serviceRefs: { WEB: 'refs/heads/candidate/web/development-test/paired-offer' }, sourceSha: candidate.apiSha,
    targetId: 'development-test', baseline, candidate, rollback: baseline, affectedServices: ['API', 'WEB'],
    migration: null, updateClass: 'API_AND_WEB', compatibilityProfile: 'API_WEB_REVIEW_V1', recoveryProfile: 'CODE_ROLLBACK_V1',
    evidenceRefs: { compatibility: 'paired-compatibility', recovery: 'paired-checkpoint' }, postChecks: ['API_READY', 'WEB_ASSETS'],
  })!;
  const catalogRevision = sha('e'), verifier = sha('f'), workflow = sha('1'), webCi = sha('2'), policyRev = sha('3');
  const appTree = sha('4'), sharedTree = sha('5'), codeTree = sha('6'), verifierTree = sha('7');
  const workflowBytes = 'paired workflow fixture';
  const webBytes = 'web workflow fixture', runnerBytes = 'paired runner fixture', verifierFile = 'verifier source fixture';
  const workflowPath = '.github/workflows/devtest-web-compatibility.yml';
  const runnerPath = 'tools/devtest-web-evidence/paired-review.mjs';
  const repo = { id: 1332089315, full_name: 'BogdanCruceru/barrels-hub', private: false };
  const at = (delta: number) => new Date(Date.now() + delta).toISOString();
  const run = { id: 1, workflow_id: 2, repository: repo, head_repository: repo, head_sha: workflow,
    head_branch: 'codex/consolidated-release-recovery', path: workflowPath, event: 'workflow_dispatch',
    display_title: 'DevTest API+Web: paired-offer ' + candidate.apiSha,
    status: 'completed', conclusion: 'success', run_attempt: 1, created_at: at(-90000), run_started_at: at(-80000) };
  const job = { name: 'verify-paired-review', run_id: 1, head_sha: workflow, status: 'completed', conclusion: 'success',
    completed_at: at(-10000), steps: ['Review both catalog runtime pairs in Docker', 'Publish paired compatibility report']
      .map(name => ({ name, status: 'completed', conclusion: 'success' })) };
  const payload = {
    purpose: mode === 'review-only' ? 'REVIEW_ONLY' : 'DEVTEST_API_WEB_COMPATIBILITY_V1',
    targetId: offer.targetId, repository: offer.repository, repositoryId: repo.id, catalogRevision,
    manifestDigest: offer.manifestDigest, verifierSha: verifier, policyRevision: policyRev, webCiRevision: webCi,
    workflowSha: workflow, workflowSha256: hash(workflowBytes), runId: run.id, runAttempt: run.run_attempt,
    generatedAt: at(-20000),
    reviews: offer.compatibilityPairs.map(pair => ({ ...pair,
      tests: ['web-vitest', 'api-contracts', 'postgres-first-administrator', 'real-web-api-read-only', 'real-web-api-write-permissions']
        .map(group => ({ group, passed: 3 })) })),
    authorizedToDeploy: false,
  };
  const bytes = zip({ payload, digest: hash(JSON.stringify(payload)) });
  const archived = { schemaVersion: 1, archivedAt: at(-1000), run, jobs: { total_count: 1, jobs: [job] },
    artifact: { id: 42, name: 'devtest-paired-compatibility-v1', expired: false, size_in_bytes: bytes.length,
      digest: 'sha256:' + hash(bytes), expires_at: at(20000), workflow_run: { id: 1, repository_id: repo.id,
        head_repository_id: repo.id, head_sha: workflow } }, zip: bytes.toString('base64') };
  const files = Object.fromEntries(Object.keys(seed.profiles[0].files).map(path => [path, hash(verifierFile)]));
  const policy = { schemaVersion: 1, legacySourceFiles: {}, revokedRuns: [], profiles: [{
    candidateRef: 'refs/heads/candidate/web/development-test/*', workflowSha256: hash(webBytes),
    files, trees: { 'apps/web': appTree, 'packages/contracts': sharedTree },
  }], pairedProfiles: [{ workflowSha256: hash(workflowBytes), runnerSha256: hash(runnerBytes), checkoutTree: codeTree }] };
  const root = '/repos/' + offer.repository;
  fixture.get.mockImplementation(async (path: string) => {
    const suffix = path.slice(root.length);
    if (!suffix) return repo;
    if (suffix.startsWith('/rules/branches/')) return ['update', 'deletion', 'non_fast_forward'].map(type => ({ type }));
    if (suffix.startsWith('/branches/')) return { name: 'codex/devtest-web-verifier-policy', protected: true, commit: { sha: policyRev } };
    if (suffix.startsWith('/contents/devtest-web-evidence/')) {
      const file = suffix.slice('/contents/'.length).split('?')[0]!;
      return gitFile(file, file.endsWith('/policy.json') ? policy : archived);
    }
    if (suffix.startsWith('/actions/workflows/2/runs?')) {
      return mode === 'newer-failure' ? { total_count: 2, workflow_runs: [run, { ...run, id: 2, conclusion: 'failure' }] }
        : { total_count: 1, workflow_runs: [run] };
    }
    if (suffix === '/actions/workflows/devtest-web-compatibility.yml') return { id: 2, path: workflowPath, state: 'active' };
    if (suffix === '/actions/runs/1') return run;
    if (suffix.startsWith('/git/commits/')) {
      const revision = suffix.split('/').at(-1);
      return { sha: revision, tree: { sha: revision === workflow ? sha('8') : verifierTree } };
    }
    if (suffix.startsWith('/git/trees/')) {
      const revision = suffix.split('/').at(-1)?.split('?')[0];
      const tree = revision === sha('8') ? { 'apps/api/src/update-manager': mode === 'wrong-producer' ? sha('9') : codeTree }
        : { 'apps/web': appTree, 'packages/contracts': sharedTree };
      return { sha: revision, truncated: false, tree: Object.entries(tree)
        .map(([path, value]) => ({ path, sha: value, type: 'tree', mode: '040000' })) };
    }
    if (suffix.startsWith('/git/ref/')) {
      const ref = 'refs/' + suffix.slice('/git/ref/'.length);
      return { ref, object: { type: 'commit', sha: ref === offer.manifest.ref ?
        mode === 'ref-drift' ? baseline.apiSha : candidate.apiSha : candidate.webSha } };
    }
    if (suffix.startsWith('/contents/')) {
      const [path, ref] = suffix.slice('/contents/'.length).split('?ref=');
      const content = ref === webCi ? webBytes : ref === verifier ? verifierFile : path === runnerPath ? runnerBytes : workflowBytes;
      return { type: 'file', path, encoding: 'base64', content: Buffer.from(content).toString('base64') };
    }
    throw Error('Unexpected mocked endpoint');
  });
  const result = await collectGitHubPairedCompatibility(offer, catalogRevision, 'synthetic', () => true);
  expect(result).toMatchObject({ status, reason, authorizedToDeploy: false });
  expect(isTrustedPairedCompatibility(result)).toBe(status === 'VERIFIED');
  expect(isTrustedPairedCompatibility(payload)).toBe(false);
  expect(fixture.request).not.toHaveBeenCalled();
});
