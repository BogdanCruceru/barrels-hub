import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const fixture = vi.hoisted(() => ({ get: vi.fn(), request: vi.fn(), candidate: 'a'.repeat(40), pilot: false, profiledWorkflow: false, v23Workflow: false, correctedTree: false, payload: null as any, api: 'b'.repeat(40), ci: 'c'.repeat(40), bytes: Buffer.alloc(0), noRun: false, corrupt: false, wrongPin: false, mode: '', lists: 0, calls: [] as { url: string; authorization: unknown }[] }));
vi.mock('./github-candidate', () => ({ readGitHubApiJson: fixture.get }));
vi.mock('node:https', () => ({ request: fixture.request }));
vi.mock('./github-evidence-pins', async () => {
  const { createHash } = await import('node:crypto');
  const digest = createHash('sha256').update('reviewed bytes').digest('hex');
  const workflow = '.github/workflows/devtest-web-compatibility.yml';
  const paths = [workflow, ...Array.from({ length: 10 }, (_, i) => `tools/devtest-web-evidence/${i}`)];
  const pilotDigest = createHash('sha256').update('reviewed pilot bytes').digest('hex');
  const pilotFiles = Object.fromEntries(paths.map(p => [p, pilotDigest]));
  const v23Workflow = createHash('sha256').update('reviewed v23 workflow').digest('hex');
  const v23Files = { ...pilotFiles, [workflow]: v23Workflow };
  return { DEVTEST_EVIDENCE_FILES: Object.fromEntries(paths.map(p => [p, digest])),
    DEVTEST_CSS_PILOT_EVIDENCE_FILES: pilotFiles,
    DEVTEST_CSS_FIXTURE_EVIDENCE_FILES: { ...pilotFiles, [workflow]: createHash('sha256').update('reviewed profiled workflow').digest('hex') },
    DEVTEST_EVIDENCE_TREES: { 'apps/web': 'f'.repeat(40) },
    DEVTEST_CSS_FIXTURE_EVIDENCE_TREES: { 'apps/web': '1'.repeat(40) },
    DEVTEST_V23_LEGACY_EVIDENCE_FILES: v23Files,
    DEVTEST_V23_CSS_EVIDENCE_FILES: { ...v23Files, [paths[1]!]: createHash('sha256').update('reviewed v23 producer').digest('hex') },
    DEVTEST_V23_CSS_EVIDENCE_TREES: { 'apps/web': '2'.repeat(40), 'packages/contracts': '3'.repeat(40) } };
});
import { collectGitHubCompatibility, isTrustedGitHubCompatibility } from './github-compatibility-evidence';
import { devtestCssCatalogRef } from './approved-read-only-targets';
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
  fixture.pilot = false; fixture.profiledWorkflow = false; fixture.v23Workflow = false; fixture.correctedTree = false; fixture.noRun = false; fixture.corrupt = false; fixture.wrongPin = false; fixture.mode = ''; fixture.lists = 0; fixture.calls = []; fixture.get.mockReset(); fixture.request.mockReset();
  const now = Date.now(), at = (ms: number) => new Date(now + ms).toISOString();
  const p = { version: 'DEVTEST_WEB_API_V3', repository: 'BogdanCruceru/barrels-hub', repositoryId: 1332089315, candidateSha: fixture.candidate, candidateRef: 'refs/heads/codex/approval-no-self-20261030', apiSha: fixture.api, verifierSha: 'd'.repeat(40), workflowSha: fixture.ci, workflowPath: '.github/workflows/devtest-web-compatibility.yml', workflowSha256: createHash('sha256').update('reviewed bytes').digest('hex'), runId: 1, runAttempt: 1, generatedAt: at(-30000), coverage: ['CSS_ONLY', 'REQUEST_CREATION_BASIC_V1'], tests: ['web-vitest', 'api-contracts', 'postgres-first-administrator', 'real-web-api-read-only', 'real-web-api-write-permissions'].map(id => ({ id, passed: 2, failed: 0, skipped: 0 })), restore: 'NOT_TESTED' };
  fixture.payload = p;
  fixture.bytes = zip({ payload: p, digest: createHash('sha256').update(JSON.stringify(p)).digest('hex') });
  const run = { id: 1, workflow_id: 2, path: p.workflowPath, repository: { id: 1332089315, full_name: p.repository }, head_repository: { id: 1332089315, full_name: p.repository }, head_sha: fixture.ci, head_branch: 'codex/devtest-web-compatibility-ci', display_title: `DevTest Web compatibility: ${fixture.candidate}`, event: 'workflow_dispatch', status: 'completed', conclusion: 'success', run_attempt: 1, run_started_at: at(-120000) };
  fixture.get.mockImplementation(async (path: string) => {
    if (path.includes('/contents/')) {
      // Application candidates need not contain the CI workflow or producer.
      if (path.endsWith(`?ref=${fixture.candidate}`)) throw Error('CANDIDATE_HAS_NO_WORKFLOW');
      let bytes = fixture.pilot ? 'reviewed pilot bytes' : 'reviewed bytes';
      if (path.includes('/contents/.github/workflows/')) {
        if (fixture.profiledWorkflow) bytes = 'reviewed profiled workflow';
        if (fixture.v23Workflow) bytes = 'reviewed v23 workflow';
      }
      if (fixture.v23Workflow && fixture.payload.candidateRef === devtestCssCatalogRef && path.includes('/contents/tools/devtest-web-evidence/0?')) {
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
      const other = { ...run, id: 3, display_title: `DevTest Web compatibility: ${fixture.api}` };
      const failed = { ...run, id: 2, conclusion: 'failure' };
      if (fixture.mode === 'unidentified-run') return { workflow_runs: [{ ...failed, display_title: null }, run] };
      if (fixture.mode === 'missing-title') return { workflow_runs: [{ ...run, display_title: '' }] };
      return { workflow_runs: fixture.noRun ? [] : fixture.mode === 'newer-failed' || fixture.mode === 'new-run' && fixture.lists > 1 ? [failed, run] : fixture.mode === 'other-candidate' ? [other, run] : fixture.mode === 'wrong-branch' ? [{ ...run, head_branch: 'codex/approval-no-self-20261030' }] : [run] };
    }
    if (path.includes('/jobs?')) return { total_count: 1, jobs: [{ name: 'verify', run_id: 1, head_sha: fixture.ci, status: 'completed', conclusion: 'success', completed_at: at(-10000), steps: ['Check nonsecret approved revisions', 'Validate verifier bundle', 'Run isolated compatibility checks', 'Publish trusted report'].map(name => ({ name, status: 'completed', conclusion: 'success' })) }] };
    if (path.includes('/artifacts?')) return { total_count: 1, artifacts: [{ id: 3, name: 'devtest-web-compatibility-v1', expired: false, workflow_run: { id: 1, repository_id: 1332089315, head_repository_id: 1332089315, head_sha: fixture.ci }, digest: 'sha256:' + (fixture.corrupt ? '0'.repeat(64) : createHash('sha256').update(fixture.bytes).digest('hex')), size_in_bytes: fixture.bytes.length, expires_at: at(86400000) }] };
    if (path.endsWith('/actions/runs/1')) return fixture.mode === 'rerun' ? { ...run, run_attempt: 2 } : fixture.mode === 'changed-ci' ? { ...run, head_sha: fixture.api } : run;
    throw Error('UNEXPECTED_TEST_PATH');
  });
  fixture.request.mockImplementation((url: URL, options: any, callback: any) => {
    fixture.calls.push({ url: url.hostname, authorization: options.headers.authorization });
    const req: any = new EventEmitter(); req.destroy = () => req.emit('error', Error('fixture transport failure'));
    req.end = () => queueMicrotask(() => { const res: any = new EventEmitter(); res.resume = () => {}; res.statusCode = url.hostname === 'api.github.com' ? 302 : 200; res.headers = { location: 'https://fixture.blob.core.windows.net/artifact/signed' }; callback(res); if (res.statusCode === 200) { res.emit('data', fixture.bytes); res.emit('end'); } }); return req;
  });
});
describe('fixed authenticated Actions collection (isolated synthetic provider)', () => {
  it('seals a fully validated report and never forwards the GitHub credential to storage', async () => {
    const proof = await collectGitHubCompatibility(fixture.candidate, fixture.api, 'fixture-only', () => true);
    expect(proof.status).toBe('VERIFIED'); expect(isTrustedGitHubCompatibility(proof)).toBe(true); expect(isTrustedGitHubCompatibility({ ...proof })).toBe(false);
    expect(fixture.calls.map(c => !!c.authorization)).toEqual([true, false]);
    expect(fixture.get.mock.calls.every(c => String(c[0]).startsWith('/repos/BogdanCruceru/barrels-hub/'))).toBe(true);
    const paths = fixture.get.mock.calls.map(c => String(c[0]));
    expect(paths).toContain(`/repos/BogdanCruceru/barrels-hub/contents/.github/workflows/devtest-web-compatibility.yml?ref=${fixture.ci}`);
    expect(paths.filter(p => p.includes('/runs?')).every(p => p.includes('branch=codex%2Fdevtest-web-compatibility-ci&event=workflow_dispatch') && !p.includes('head_sha='))).toBe(true);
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
  it.each(['newer-failed', 'wrong-branch', 'rerun', 'changed-ci', 'new-run', 'unidentified-run', 'missing-title'])('blocks %s and never falls back or seals changed evidence', async mode => { fixture.mode = mode; expect((await collectGitHubCompatibility(fixture.candidate, fixture.api, 'fixture-only', () => true)).status).toBe('BLOCKED'); });
  it('expires an in-flight session before sealing proof', async () => { expect((await collectGitHubCompatibility(fixture.candidate, fixture.api, 'fixture-only', () => fixture.lists < 2)).status).toBe('BLOCKED'); });
  it('rejects a successful CI report for a different active API', async () => { expect((await collectGitHubCompatibility(fixture.candidate, 'e'.repeat(40), 'fixture-only', () => true)).reason).toBe('REPORT_BINDING_OR_DIGEST_MISMATCH'); });
});
