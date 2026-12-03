import { createHash } from 'node:crypto';
import { request } from 'node:https';
import { inflateRawSync } from 'node:zlib';
import {
  DEVTEST_CSS_FIXTURE_EVIDENCE_FILES, DEVTEST_CSS_FIXTURE_EVIDENCE_TREES, DEVTEST_CSS_PILOT_EVIDENCE_FILES,
  DEVTEST_EVIDENCE_FILES, DEVTEST_EVIDENCE_TREES,
  DEVTEST_V23_CSS_EVIDENCE_FILES, DEVTEST_V23_CSS_EVIDENCE_TREES, DEVTEST_V23_LEGACY_EVIDENCE_FILES,
} from './github-evidence-pins';
import { devtestCssCatalogRef } from './approved-read-only-targets';
import { readGitHubApiJson as get } from './github-candidate';

const REPO = 'BogdanCruceru/barrels-hub', ID = 1332089315, ROOT = `/repos/${REPO}`;
const WORKFLOW = '.github/workflows/devtest-web-compatibility.yml', BRANCH = 'codex/devtest-web-compatibility-ci';
const CANDIDATE_REF = 'refs/heads/codex/approval-no-self-20261030';

function evidencePins(ref: string, workflowDigest: unknown) {
  const legacy = ref === CANDIDATE_REF;
  if (!legacy && ref !== devtestCssCatalogRef) return null;
  if (workflowDigest === DEVTEST_V23_LEGACY_EVIDENCE_FILES[WORKFLOW]) {
    return legacy
      ? { files: DEVTEST_V23_LEGACY_EVIDENCE_FILES, trees: DEVTEST_EVIDENCE_TREES }
      : { files: DEVTEST_V23_CSS_EVIDENCE_FILES, trees: DEVTEST_V23_CSS_EVIDENCE_TREES };
  }
  if (workflowDigest === DEVTEST_CSS_FIXTURE_EVIDENCE_FILES[WORKFLOW]) {
    return {
      files: DEVTEST_CSS_FIXTURE_EVIDENCE_FILES,
      trees: legacy ? DEVTEST_EVIDENCE_TREES : DEVTEST_CSS_FIXTURE_EVIDENCE_TREES,
    };
  }
  if (workflowDigest === DEVTEST_CSS_PILOT_EVIDENCE_FILES[WORKFLOW])
    return { files: DEVTEST_CSS_PILOT_EVIDENCE_FILES, trees: DEVTEST_EVIDENCE_TREES };
  if (legacy && workflowDigest === DEVTEST_EVIDENCE_FILES[WORKFLOW])
    return { files: DEVTEST_EVIDENCE_FILES, trees: DEVTEST_EVIDENCE_TREES };
  return null;
}
const runTitle = (candidate: string) => `DevTest Web compatibility: ${candidate}`;
const TESTS = ['web-vitest', 'api-contracts', 'postgres-first-administrator', 'real-web-api-read-only', 'real-web-api-write-permissions'];
const object = (v: any): v is Record<string, any> => v !== null && typeof v === 'object' && !Array.isArray(v);
const sha = (v: any) => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v);
const integer = (v: any) => Number.isSafeInteger(v) && v > 0;
const hash = (v: Buffer | string) => createHash('sha256').update(v).digest('hex');
const capabilities = new WeakSet<object>();
export const isTrustedGitHubCompatibility = (v: unknown) => !!v && typeof v === 'object' && capabilities.has(v);
export type CompatibilityObservation = Readonly<{ status: 'VERIFIED' | 'BLOCKED'; reason: string; candidateSha: string; apiSha: string; runId: number | null; reportDigest: string | null; coverage: readonly string[]; observedAt: string; expiresAt: string; source: 'GITHUB_ACTIONS'; authorizedToDeploy: false }>;

const approvedRun = (run: any, candidate: string) => object(run) && integer(run.id) && integer(run.workflow_id) && run.repository?.id === ID && run.repository?.full_name === REPO && run.head_repository?.id === ID && run.head_repository?.full_name === REPO && sha(run.head_sha) && run.head_branch === BRANCH && run.path === WORKFLOW && run.event === 'workflow_dispatch' && run.display_title === runTitle(candidate) && integer(run.run_attempt);

// The title is set by the pinned workflow from its sole exact-SHA input. It is
// only a lookup hint until the workflow bytes and authenticated GitHub result are
// verified; a failed newer run for this candidate must never be skipped.
function latestCandidateRun(runs: any, candidate: string): any {
  if (!Array.isArray(runs?.workflow_runs) || runs.workflow_runs.length > 100) return null;
  // An unidentified newer run cannot be assumed to belong to another candidate.
  if (runs.workflow_runs.some((run: any) => !object(run) || !integer(run.id) || typeof run.display_title !== 'string' || !/^DevTest Web compatibility: [a-f0-9]{40}$/.test(run.display_title))) return null;
  const matches = runs.workflow_runs.filter((run: any) => run?.display_title === runTitle(candidate));
  if (!matches.length || matches.some((run: any) => !integer(run?.id))) return null;
  return matches.reduce((latest: any, run: any) => run.id > latest.id ? run : latest);
}

/** Pure shape/binding validation is not a trust capability. */
export function validateCompatibilityReport(report: any, run: any, jobs: any, artifact: any, candidate: string, apiSha: string, now: number, ref = CANDIDATE_REF, operation = false): string | null {
  if (!sha(candidate) || !sha(apiSha) || !approvedRun(run, candidate) || run.status !== 'completed' || run.conclusion !== 'success') return 'WORKFLOW_UNAPPROVED_OR_UNSUCCESSFUL';
  if (!object(jobs) || jobs.total_count !== 1 || !Array.isArray(jobs.jobs) || jobs.jobs.length !== 1 || jobs.jobs[0].name !== 'verify' || jobs.jobs[0].run_id !== run.id || jobs.jobs[0].head_sha !== run.head_sha || jobs.jobs[0].status !== 'completed' || jobs.jobs[0].conclusion !== 'success') return 'REQUIRED_JOB_INCOMPLETE';
  const steps = jobs.jobs[0].steps;
  if (!Array.isArray(steps) || !['Check nonsecret approved revisions', 'Validate verifier bundle', 'Run isolated compatibility checks', 'Publish trusted report'].every(name => steps.filter((s: any) => s.name === name && s.status === 'completed' && s.conclusion === 'success').length === 1)) return 'REQUIRED_STEPS_INCOMPLETE';
  if (!object(artifact) || !integer(artifact.id) || artifact.name !== 'devtest-web-compatibility-v1' || artifact.expired !== false || artifact.workflow_run?.id !== run.id || artifact.workflow_run?.repository_id !== ID || artifact.workflow_run?.head_repository_id !== ID || artifact.workflow_run?.head_sha !== run.head_sha || !/^sha256:[a-f0-9]{64}$/.test(artifact.digest) || !integer(artifact.size_in_bytes) || artifact.size_in_bytes > 262144 || Date.parse(artifact.expires_at) <= now) return 'ARTIFACT_UNVERIFIED';
  const p = report?.payload;
  if (!object(p) || Object.keys(p).sort().join(',') !== 'apiSha,candidateRef,candidateSha,coverage,generatedAt,repository,repositoryId,restore,runAttempt,runId,tests,verifierSha,version,workflowPath,workflowSha,workflowSha256' || report.digest !== hash(JSON.stringify(p)) || p.version !== 'DEVTEST_WEB_API_V3' || p.repository !== REPO || p.repositoryId !== ID || p.candidateSha !== candidate || p.candidateRef !== ref || p.apiSha !== apiSha || !sha(p.verifierSha) || p.workflowSha !== run.head_sha || p.workflowPath !== WORKFLOW || !evidencePins(ref, p.workflowSha256) || p.runId !== run.id || p.runAttempt !== run.run_attempt || p.restore !== 'NOT_TESTED') return 'REPORT_BINDING_OR_DIGEST_MISMATCH';
  const generated = Date.parse(p.generatedAt), completed = Date.parse(jobs.jobs[0].completed_at), started = Date.parse(run.run_started_at);
  if (![generated, completed, started, now].every(Number.isFinite) || generated < started || generated > completed || generated > now || !operation && now - generated > 72 * 3600000 || completed > now) return 'EVIDENCE_EXPIRED_OR_INVALID_TIME';
  if (!Array.isArray(p.coverage) || p.coverage.length !== 2 || p.coverage[0] !== 'CSS_ONLY' || p.coverage[1] !== 'REQUEST_CREATION_BASIC_V1' || !Array.isArray(p.tests) || p.tests.length !== TESTS.length || !TESTS.every(id => p.tests.filter((t: any) => object(t) && t.id === id && Object.keys(t).sort().join(',') === 'failed,id,passed,skipped' && integer(t.passed) && t.failed === 0 && t.skipped === 0).length === 1)) return 'REQUIRED_TEST_COVERAGE_MISSING';
  return null;
}

/** Single small ZIP member, no filesystem extraction, encryption, descriptors,
 * ZIP64, symlinks, traversal or trailing members; decompression is bounded. */
export function readCompatibilityArchive(zip: Buffer): unknown {
  if (zip.length < 100 || zip.length > 262144) throw Error('ARTIFACT_INVALID');
  const e = zip.length - 22;
  if (zip.readUInt32LE(e) !== 0x06054b50 || zip.readUInt16LE(e + 4) || zip.readUInt16LE(e + 6) || zip.readUInt16LE(e + 8) !== 1 || zip.readUInt16LE(e + 10) !== 1 || zip.readUInt16LE(e + 20)) throw Error('ARTIFACT_INVALID');
  const c = zip.readUInt32LE(e + 16), centralSize = zip.readUInt32LE(e + 12);
  if (c < 30 || c + centralSize !== e || zip.readUInt32LE(c) !== 0x02014b50 || zip.readUInt32LE(c + 42) !== 0 || zip.readUInt16LE(c + 8) & ~0x808 || zip.readUInt16LE(c + 34)) throw Error('ARTIFACT_INVALID');
  const flags = zip.readUInt16LE(c + 8), method = zip.readUInt16LE(c + 10), size = zip.readUInt32LE(c + 20), plain = zip.readUInt32LE(c + 24), n = zip.readUInt16LE(c + 28), extra = zip.readUInt16LE(c + 30), comment = zip.readUInt16LE(c + 32);
  if (46 + n + extra + comment !== centralSize || zip.subarray(c + 46, c + 46 + n).toString() !== 'report.json' || ![0, 8].includes(method) || plain < 1 || plain > 65536 || size < 1 || zip.readUInt32LE(0) !== 0x04034b50 || zip.readUInt16LE(6) !== flags || zip.readUInt16LE(8) !== method || zip.readUInt16LE(26) !== n) throw Error('ARTIFACT_INVALID');
  const start = 30 + n + zip.readUInt16LE(28), end = start + size;
  if (zip.subarray(30, 30 + n).toString() !== 'report.json' || end > c || (!(flags & 8) && end !== c) || ((flags & 8) && ![12, 16].includes(c - end))) throw Error('ARTIFACT_INVALID');
  const data = method === 8 ? inflateRawSync(zip.subarray(start, end), { maxOutputLength: 65536 }) : zip.subarray(start, end);
  let crc = 0xffffffff;
  for (const b of data) { crc ^= b; for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1)); }
  if (data.length !== plain || ((crc ^ 0xffffffff) >>> 0) !== zip.readUInt32LE(c + 16)) throw Error('ARTIFACT_INVALID');
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
}

/** First request uses GitHub credentials; signed storage request never does.
 * Reject arbitrary redirects and bound both response size and duration. */
async function downloadArtifact(id: number, token: string): Promise<Buffer> {
  const get = (url: URL, auth: boolean): Promise<Buffer | URL> => new Promise((resolve, reject) => {
    const req = request(url, { method: 'GET', rejectUnauthorized: true, minVersion: 'TLSv1.2', timeout: 10000, headers: { 'user-agent': 'Update-Manager-Read-Only', ...(auth ? { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' } : {}) } }, res => {
      if (auth && res.statusCode === 302) { res.resume(); try { const next = new URL(res.headers.location!); if (next.protocol !== 'https:' || next.port || next.username || next.password || next.hash || !/^(?:[a-z0-9-]+\.)*(?:blob\.core\.windows\.net|actions\.githubusercontent\.com)$/.test(next.hostname)) throw Error(); resolve(next); } catch { reject(Error('ARTIFACT_REDIRECT_REJECTED')); } return; }
      if (res.statusCode !== 200) { res.resume(); reject(Error('ARTIFACT_READ_FAILED')); return; }
      let n = 0; const chunks: Buffer[] = []; res.on('data', (b: Buffer) => { n += b.length; if (n > 262144) req.destroy(); else chunks.push(b); }); res.on('error', () => reject(Error('ARTIFACT_READ_FAILED'))); res.on('end', () => resolve(Buffer.concat(chunks)));
    }); req.on('timeout', () => req.destroy()); req.on('error', () => reject(Error('ARTIFACT_READ_FAILED'))); req.end();
  });
  const first = await get(new URL(`https://api.github.com${ROOT}/actions/artifacts/${id}/zip`), true);
  if (Buffer.isBuffer(first)) return first;
  const second = await get(first, false); if (!Buffer.isBuffer(second)) throw Error('ARTIFACT_READ_FAILED'); return second;
}

/** Called only by the existing authenticated fixed-repository transport. Tokens
 * stay in that request, and neither injected transports nor JSON mint proof. */
export async function collectGitHubCompatibility(candidate: string, apiSha: string, token: string, valid: () => boolean, ref = CANDIDATE_REF, operation = false): Promise<CompatibilityObservation> {
  const observed = Date.now();
  let runId: number | null = null;
  const result = (status: 'VERIFIED' | 'BLOCKED', reason: string, digest: string | null = null): CompatibilityObservation => { const value: CompatibilityObservation = Object.freeze({ status, reason, candidateSha: candidate, apiSha, runId, reportDigest: digest, coverage: Object.freeze(status === 'VERIFIED' ? ['CSS_ONLY', 'REQUEST_CREATION_BASIC_V1'] : []), observedAt: new Date(observed).toISOString(), expiresAt: new Date(observed + 30000).toISOString(), source: 'GITHUB_ACTIONS', authorizedToDeploy: false }); capabilities.add(value); return value; };
  try {
    if (!sha(candidate) || !sha(apiSha) || !valid()) return result('BLOCKED', 'EVIDENCE_SESSION_EXPIRED');
    if (ref !== CANDIDATE_REF && ref !== devtestCssCatalogRef) return result('BLOCKED', 'WORKFLOW_UNAPPROVED_OR_UNSUCCESSFUL');
    const workflow = await get(`${ROOT}/actions/workflows/devtest-web-compatibility.yml`, token);
    if (!integer(workflow?.id) || workflow.path !== WORKFLOW || workflow.state !== 'active') return result('BLOCKED', 'WORKFLOW_NOT_ACTIVATED');
    const runsPath = `${ROOT}/actions/workflows/${workflow.id}/runs?branch=${encodeURIComponent(BRANCH)}&event=workflow_dispatch&per_page=100&page=1`;
    const runs = await get(runsPath, token, 2 * 1024 * 1024);
    // Latest attempt only: never fall back from a later failed run to old PASS.
    const run = latestCandidateRun(runs, candidate);
    if (!run) return result('BLOCKED', 'WORKFLOW_EVIDENCE_MISSING');
    runId = run.id;
    if (run.workflow_id !== workflow.id || !approvedRun(run, candidate) || run.status !== 'completed' || run.conclusion !== 'success') return result('BLOCKED', 'WORKFLOW_UNAPPROVED_OR_UNSUCCESSFUL');
    const [jobs, artifacts] = await Promise.all([get(`${ROOT}/actions/runs/${runId}/attempts/${run.run_attempt}/jobs?per_page=100`, token), get(`${ROOT}/actions/runs/${runId}/artifacts?per_page=100`, token)]);
    if (artifacts.total_count !== 1 || artifacts.artifacts?.length !== 1) return result('BLOCKED', 'ARTIFACT_UNVERIFIED');
    const artifact = artifacts.artifacts[0];
    if (!integer(artifact.id) || !/^sha256:[a-f0-9]{64}$/.test(artifact.digest) || !valid()) return result('BLOCKED', 'ARTIFACT_UNVERIFIED');
    const bytes = await downloadArtifact(artifact.id, token);
    if (bytes.length !== artifact.size_in_bytes || `sha256:${hash(bytes)}` !== artifact.digest) return result('BLOCKED', 'ARTIFACT_DIGEST_MISMATCH');
    const report: any = readCompatibilityArchive(bytes);
    const reason = validateCompatibilityReport(report, run, jobs, artifact, candidate, apiSha, Date.now(), ref, operation);
    if (reason) return result('BLOCKED', reason);
    // All executable verifier inputs (including manifests/lock) are pinned to
    // reviewed bytes. A changed repo variable cannot replace the trusted code.
    const pins = evidencePins(ref, report.payload.workflowSha256);
    if (!pins || Object.keys(pins.files).length < 10) return result('BLOCKED', 'VERIFIER_VERSION_UNAPPROVED');
    const verifierCommit = await get(`${ROOT}/git/commits/${report.payload.verifierSha}`, token);
    if (verifierCommit.sha !== report.payload.verifierSha || !sha(verifierCommit.tree?.sha)) return result('BLOCKED', 'VERIFIER_VERSION_UNAPPROVED');
    const tree = await get(`${ROOT}/git/trees/${verifierCommit.tree.sha}?recursive=1`, token, 2 * 1024 * 1024);
    if (tree.sha !== verifierCommit.tree.sha || tree.truncated !== false || !Array.isArray(tree.tree) || !Object.entries(pins.trees).every(([path, expected]) => tree.tree.filter((entry: any) => entry.path === path && entry.type === 'tree' && entry.mode === '040000' && entry.sha === expected).length === 1)) return result('BLOCKED', 'VERIFIER_VERSION_UNAPPROVED');
    const verifiedFiles = await Promise.all(Object.entries(pins.files).map(async ([path, expected]) => {
      if (!valid()) return result('BLOCKED', 'EVIDENCE_SESSION_EXPIRED');
      const revision = path === WORKFLOW ? run.head_sha : report.payload.verifierSha;
      const file = await get(`${ROOT}/contents/${path}?ref=${revision}`, token, 2 * 1024 * 1024);
      return file?.type === 'file' && file.encoding === 'base64' && typeof file.content === 'string' && hash(Buffer.from(file.content.replace(/\n/g, ''), 'base64')) === expected;
    }));
    if (!verifiedFiles.every(v => v === true)) return result('BLOCKED', 'VERIFIER_VERSION_UNAPPROVED');
    const after = await get(`${ROOT}/actions/runs/${runId}`, token);
    const latest = latestCandidateRun(await get(runsPath, token, 2 * 1024 * 1024), candidate);
    if (!valid() || !operation && Date.now() >= observed + 30000 || after.run_attempt !== run.run_attempt || after.head_sha !== run.head_sha || after.workflow_id !== workflow.id || !approvedRun(latest, candidate) || latest.id !== runId || latest.run_attempt !== run.run_attempt || latest.head_sha !== run.head_sha || latest.status !== 'completed' || latest.conclusion !== 'success' || validateCompatibilityReport(report, after, jobs, artifact, candidate, apiSha, Date.now(), ref, operation)) return result('BLOCKED', 'EVIDENCE_CHANGED_OR_SESSION_EXPIRED');
    const proof = result('VERIFIED', 'COMPATIBILITY_CSS_ONLY_VERIFIED', report.digest);
    capabilities.add(proof); return proof;
  } catch { return result('BLOCKED', 'GITHUB_COMPATIBILITY_READ_FAILED'); }
}
