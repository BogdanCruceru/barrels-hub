import { readFileSync } from 'node:fs';
import { parseVerifierPolicy, legacyDevtestCandidateRef } from './github-verifier-policy';
const seed = JSON.parse(readFileSync('../../tools/devtest-web-evidence/trust-policy-v1.json', 'utf8'));
const policy = parseVerifierPolicy(seed)!;
const acceptsWorkflow = (ref: string, digest: unknown) => !!policy.pinsFor(ref, digest);
import { devtestCssCatalogRef } from './approved-read-only-targets';
import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { describe, it, expect } from 'vitest';
import { isTrustedGitHubCompatibility, readCompatibilityArchive, validateCompatibilityReport } from './github-compatibility-evidence';
const hash = (v: string) => createHash('sha256').update(v).digest('hex');
const web = 'a'.repeat(40), api = 'b'.repeat(40), ci = 'c'.repeat(40), time = Date.parse('2026-11-13T08:00:00Z');
function fixture() {
  const run: any = { id: 123, workflow_id: 456, repository: { id: 1332089315, full_name: 'BogdanCruceru/barrels-hub' }, head_repository: { id: 1332089315, full_name: 'BogdanCruceru/barrels-hub' }, head_sha: ci, head_branch: 'codex/devtest-web-compatibility-ci', display_title: `DevTest Web compatibility: ${web}`, path: '.github/workflows/devtest-web-compatibility.yml', event: 'workflow_dispatch', status: 'completed', conclusion: 'success', run_attempt: 1, created_at: '2026-11-13T07:49:00Z', run_started_at: '2026-11-13T07:50:00Z' };
  const jobs: any = { total_count: 1, jobs: [{ name: 'verify', run_id: 123, head_sha: ci, status: 'completed', conclusion: 'success', completed_at: '2026-11-13T07:59:00Z', steps: ['Check nonsecret approved revisions', 'Validate verifier bundle', 'Run isolated compatibility checks', 'Publish trusted report'].map(name => ({ name, status: 'completed', conclusion: 'success' })) }] };
  const artifact: any = { id: 789, name: 'devtest-web-compatibility-v1', expired: false, workflow_run: { id: 123, repository_id: 1332089315, head_repository_id: 1332089315, head_sha: ci }, digest: 'sha256:' + 'c'.repeat(64), size_in_bytes: 1500, expires_at: '2026-11-17T08:00:00Z' };
  const payload: any = { version: 'DEVTEST_WEB_API_V3', repository: 'BogdanCruceru/barrels-hub', repositoryId: 1332089315, candidateSha: web, candidateRef: 'refs/heads/codex/approval-no-self-20261030', apiSha: api, verifierSha: 'd'.repeat(40), workflowSha: ci, workflowPath: run.path, workflowSha256: seed.profiles[0].workflowSha256, runId: 123, runAttempt: 1, generatedAt: '2026-11-13T07:58:00Z', coverage: ['CSS_ONLY', 'REQUEST_CREATION_BASIC_V1'], tests: ['web-vitest', 'api-contracts', 'postgres-first-administrator', 'real-web-api-read-only', 'real-web-api-write-permissions'].map(id => ({ id, passed: 2, failed: 0, skipped: 0 })), restore: 'NOT_TESTED' };
  const report: any = { payload, digest: hash(JSON.stringify(payload)) };
  return { run, jobs, artifact, payload, report, assess: () => validateCompatibilityReport(report, run, jobs, artifact, web, api, time, legacyDevtestCandidateRef, acceptsWorkflow), rehash: () => { report.digest = hash(JSON.stringify(payload)); } };
}
function archive(value: unknown, filename = 'report.json', compressed = false) {
  const bytes = Buffer.from(JSON.stringify(value)), data = compressed ? deflateRawSync(bytes) : bytes, name = Buffer.from(filename);
  let crc = 0xffffffff; for (const b of bytes) { crc ^= b; for (let k = 0; k < 8; k++) crc = crc >>> 1 ^ (0xedb88320 & -(crc & 1)); } crc = (crc ^ 0xffffffff) >>> 0;
  const local = Buffer.alloc(30), central = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50); local.writeUInt16LE(compressed ? 8 : 0, 8); local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(bytes.length, 22); local.writeUInt16LE(name.length, 26);
  central.writeUInt32LE(0x02014b50); central.writeUInt16LE(compressed ? 8 : 0, 10); central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(bytes.length, 24); central.writeUInt16LE(name.length, 28);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(central.length + name.length, 12); end.writeUInt32LE(local.length + name.length + data.length, 16);
  return Buffer.concat([local, name, data, central, name, end]);
}
describe('authenticated Actions evidence shape and archive boundary', () => {
  it('validates an exact binding without turning caller JSON into a capability', () => { const x = fixture(); expect(x.assess()).toBeNull(); expect(isTrustedGitHubCompatibility(x.report)).toBe(false); });
  it('accepts an old report while the original Actions artifact is still available', () => {
    const x = fixture();
    const later = time + 365 * 86400000;
    x.artifact.expires_at = new Date(later + 86400000).toISOString();
    expect(validateCompatibilityReport(x.report, x.run, x.jobs, x.artifact, web, api, later, legacyDevtestCandidateRef, acceptsWorkflow)).toBeNull();
  });
  it("binds the pilot ref to its reviewed producer, independently of the legacy ref", () => {
    const x = fixture();
    x.payload.candidateRef = devtestCssCatalogRef; x.rehash();
    const assess = () => validateCompatibilityReport(x.report, x.run, x.jobs, x.artifact, web, api, time, devtestCssCatalogRef, acceptsWorkflow);
    expect(assess()).toBe('REPORT_BINDING_OR_DIGEST_MISMATCH');
    x.payload.workflowSha256 = seed.profiles[2].workflowSha256; x.rehash();
    expect(assess()).toBeNull();
    expect(x.assess()).toBe('REPORT_BINDING_OR_DIGEST_MISMATCH');
  });
  it.each([
    (x: any) => { x.run.head_sha = api; }, (x: any) => { x.run.head_repository.id++; },
    (x: any) => { x.run.head_branch = 'codex/approval-no-self-20261030'; },
    (x: any) => { x.run.display_title = `DevTest Web compatibility: ${api}`; },
    (x: any) => { x.run.event = 'push'; },
    (x: any) => { x.jobs.jobs[0].head_sha = web; },
    (x: any) => { x.payload.workflowSha = web; x.rehash(); },
    (x: any) => { x.payload.candidateRef = 'refs/heads/main'; x.rehash(); },
    (x: any) => { x.payload.version = 'DEVTEST_WEB_API_V2'; x.rehash(); },
    (x: any) => { x.run.path = 'unapproved.yml'; }, (x: any) => { x.run.event = 'pull_request_target'; },
    (x: any) => { x.run.conclusion = 'failure'; }, (x: any) => { x.run.run_attempt = 2; },
    (x: any) => { x.jobs.jobs[0].steps.pop(); }, (x: any) => { x.jobs.jobs[0].conclusion = 'skipped'; },
    (x: any) => { x.artifact.expired = true; }, (x: any) => { x.artifact.workflow_run.head_sha = api; },
    (x: any) => { x.artifact.digest = null; }, (x: any) => { x.payload.apiSha = web; x.rehash(); },
    (x: any) => { x.payload.candidateSha = api; x.rehash(); }, (x: any) => { x.payload.tests.pop(); x.rehash(); },
    (x: any) => { x.payload.tests[0].skipped = 1; x.rehash(); }, (x: any) => { x.payload.tests[0].passed = 0; x.rehash(); },
    (x: any) => { x.payload.coverage = ['ALL_WEB']; x.rehash(); }, (x: any) => { x.payload.restore = 'SUCCESS'; x.rehash(); },
    (x: any) => { x.payload.generatedAt = '2026-11-01T00:00:00Z'; x.rehash(); },
    (x: any) => { x.report.digest = 'e'.repeat(64); },
  ])('rejects incomplete, stale, foreign or incompatible evidence (case %#)', change => { const x = fixture(); change(x); expect(x.assess()).toEqual(expect.any(String)); });
  it.each([false, true])('reads one bounded in-memory report (deflate=%s)', compressed => { const x = fixture(); expect(readCompatibilityArchive(archive(x.report, 'report.json', compressed))).toEqual(x.report); });
  it('rejects traversal, CRC corruption, trailing bytes, wrong member count and expansion bombs', () => {
    expect(() => readCompatibilityArchive(archive({}, '../report.json'))).toThrow();
    const damaged = archive({ good: true }); damaged.writeUInt8(damaged.readUInt8(42) ^ 1, 42); expect(() => readCompatibilityArchive(damaged)).toThrow();
    expect(() => readCompatibilityArchive(Buffer.concat([archive({}), Buffer.from('trailing')]))).toThrow();
    const multiple = archive({}); multiple.writeUInt16LE(2, multiple.length - 12); expect(() => readCompatibilityArchive(multiple)).toThrow();
    expect(() => readCompatibilityArchive(archive('x'.repeat(70000), 'report.json', true))).toThrow();
  });
});
