import { createHash } from 'node:crypto';
import { request } from 'node:https';
import { inflateRawSync } from 'node:zlib';
import { passiveCatalogSource } from './approved-read-only-targets';
import { readGitHubApiJson as get } from './github-candidate';
import {
  evidenceArchivePath, isApprovedEvidenceRef, legacyDevtestCandidateRef as CANDIDATE_REF, readPolicyData, readVerifierPolicy,
  verifierRepository as REPO, verifierRepositoryId as ID, verifierWorkflowPath as WORKFLOW,
  type GitHubJsonReader,
} from './github-verifier-policy';

const ROOT = '/repos/' + REPO, BRANCH = 'codex/devtest-web-compatibility-ci';
const runTitle = (candidate: string, ref: string) => {
  const target = passiveCatalogSource(ref)?.targetId;
  const instance = target === 'commercial' ? 'Commercial' : target === 'client-production' ? 'Client Production' : 'DevTest';
  return `${instance} Web compatibility: ${candidate}`;
};
const TESTS = ['web-vitest', 'api-contracts', 'postgres-first-administrator', 'real-web-api-read-only', 'real-web-api-write-permissions'];
const STEPS = ['Check nonsecret approved revisions', 'Validate verifier bundle', 'Run isolated compatibility checks', 'Publish trusted report'];
const object = (v: any): v is Record<string, any> => v !== null && typeof v === 'object' && !Array.isArray(v);
const sha = (v: any) => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v);
const integer = (v: any) => Number.isSafeInteger(v) && v > 0;
const hash = (v: Buffer | string) => createHash('sha256').update(v).digest('hex');
const capabilities = new WeakSet<object>();
export const isTrustedGitHubCompatibility = (v: unknown) => !!v && typeof v === 'object' && capabilities.has(v);
export type CompatibilityObservation = Readonly<{ status: 'VERIFIED' | 'BLOCKED'; reason: string; candidateSha: string; candidateRef: string; apiSha: string; webBaselineSha?: string; runId: number | null; reportDigest: string | null; coverage: readonly string[]; observedAt: string; source: 'GITHUB_ACTIONS'; authorizedToDeploy: false }>;

const approvedRun = (run: any, candidate: string, ref: string) => object(run) && integer(run.id) && integer(run.workflow_id) && run.repository?.id === ID && run.repository?.full_name === REPO && run.head_repository?.id === ID && run.head_repository?.full_name === REPO && sha(run.head_sha) && run.head_branch === BRANCH && run.path === WORKFLOW && run.event === 'workflow_dispatch' && run.display_title === runTitle(candidate, ref) && integer(run.run_attempt);

// The title is set by the pinned workflow from its sole exact-SHA input. It is
// only a lookup hint until the workflow bytes and authenticated GitHub result are
// verified; a failed newer run for this candidate must never be skipped.
function latestCandidateRun(runs: any, candidate: string, ref: string): any {
  if (!Array.isArray(runs?.workflow_runs) || runs.workflow_runs.length > 100) throw Error('WORKFLOW_INVENTORY_INVALID');
  // An unidentified newer run cannot be assumed to belong to another candidate.
  if (runs.workflow_runs.some((run: any) => !object(run) || !integer(run.id) || typeof run.display_title !== 'string' || !/^(?:DevTest|Commercial|Client Production) Web compatibility: [a-f0-9]{40}$/.test(run.display_title))) throw Error('WORKFLOW_INVENTORY_INVALID');
  const matches = runs.workflow_runs.filter((run: any) => run?.display_title === runTitle(candidate, ref));
  if (!matches.length || matches.some((run: any) => !integer(run?.id))) return null;
  return matches.reduce((latest: any, run: any) => run.id > latest.id ? run : latest);
}

// The archive can outlive the first page of Actions runs. Consider every
// visible run created since the archived one or fail closed on a partial list.
async function newestCandidateRun(read: GitHubJsonReader, path: string, candidate: string, created: string | null, ref: string) {
  const size = 100;
  const limit = 1000; // GitHub's search-result limit
  const filter = created ? '&created=' + encodeURIComponent('>=' + created) : '';
  const page = (number: number) => read(path + filter + '&page=' + number, 2 * 1024 * 1024) as Promise<any>;
  const first = await page(1);
  let latest = latestCandidateRun(first, candidate, ref);
  if (!created) return latest;
  const count = first.total_count;
  if (!Number.isSafeInteger(count) || count < 0 || count >= limit) throw Error('WORKFLOW_INVENTORY_INVALID');
  const seen = new Set<number>();
  for (let number = 1; number <= Math.max(1, Math.ceil(count / size)); number++) {
    const current = number === 1 ? first : await page(number);
    const match = latestCandidateRun(current, candidate, ref);
    const entries = current.workflow_runs as any[];
    for (const run of entries) seen.add(run.id);
    if (current.total_count !== count || entries.length !== Math.min(size, count - (number - 1) * size) ||
        seen.size !== (number - 1) * size + entries.length) throw Error('WORKFLOW_INVENTORY_INVALID');
    if (match && (!latest || match.id > latest.id)) latest = match;
  }
  return latest;
}

function availableArtifact(artifact: any, run: any, now: number) {
  return object(artifact) && integer(artifact.id) && artifact.name === 'devtest-web-compatibility-v1' &&
    artifact.expired === false && artifact.workflow_run?.id === run.id &&
    artifact.workflow_run?.repository_id === ID && artifact.workflow_run?.head_repository_id === ID &&
    artifact.workflow_run?.head_sha === run.head_sha && /^sha256:[a-f0-9]{64}$/.test(artifact.digest) &&
    integer(artifact.size_in_bytes) && artifact.size_in_bytes <= 262144 && Date.parse(artifact.expires_at) > now;
}

/** Pure shape/binding validation is not a trust capability. */
export function validateCompatibilityReport(report: any, run: any, jobs: any, artifact: any, candidate: string, apiSha: string, now: number, ref: string, acceptsWorkflow: (ref: string, digest: unknown) => boolean, webBaselineSha?: string): string | null {
  if (!sha(candidate) || !sha(apiSha) || !approvedRun(run, candidate, ref) || run.status !== 'completed' || run.conclusion !== 'success') return 'WORKFLOW_UNAPPROVED_OR_UNSUCCESSFUL';
  if (!object(jobs) || jobs.total_count !== 1 || !Array.isArray(jobs.jobs) || jobs.jobs.length !== 1 || jobs.jobs[0].name !== 'verify' || jobs.jobs[0].run_id !== run.id || jobs.jobs[0].head_sha !== run.head_sha || jobs.jobs[0].status !== 'completed' || jobs.jobs[0].conclusion !== 'success') return 'REQUIRED_JOB_INCOMPLETE';
  const steps = jobs.jobs[0].steps;
  if (!Array.isArray(steps) || !STEPS.every(name => steps.filter((s: any) => s.name === name && s.status === 'completed' && s.conclusion === 'success').length === 1)) return 'REQUIRED_STEPS_INCOMPLETE';
  if (!availableArtifact(artifact, run, now)) return 'ARTIFACT_UNVERIFIED';
  const p = report?.payload, dynamic = !!passiveCatalogSource(ref);
  const fields = 'apiSha,candidateRef,candidateSha,coverage,generatedAt,repository,repositoryId,restore,runAttempt,runId,tests,verifierSha,version';
  if (!object(p) || Object.keys(p).sort().join(',') !== fields + (dynamic ? ',webBaselineSha' : '') + ',workflowPath,workflowSha,workflowSha256' ||
    report.digest !== hash(JSON.stringify(p)) || p.version !== (dynamic ? 'WEB_CATALOG_V1' : 'DEVTEST_WEB_API_V3') ||
    dynamic && (!sha(webBaselineSha) || p.webBaselineSha !== webBaselineSha)  || p.repository !== REPO || p.repositoryId !== ID || p.candidateSha !== candidate || p.candidateRef !== ref || p.apiSha !== apiSha || !sha(p.verifierSha) || p.workflowSha !== run.head_sha || p.workflowPath !== WORKFLOW || !acceptsWorkflow(ref, p.workflowSha256) || p.runId !== run.id || p.runAttempt !== run.run_attempt || p.restore !== 'NOT_TESTED') return 'REPORT_BINDING_OR_DIGEST_MISMATCH';
  const generated = Date.parse(p.generatedAt), completed = Date.parse(jobs.jobs[0].completed_at), started = Date.parse(run.run_started_at), created = Date.parse(run.created_at);
  if (![generated, completed, started, created, now].every(Number.isFinite) || started < created || generated < started || generated > completed || generated > now || completed > now) return 'EVIDENCE_TIME_INVALID';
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

function confirmedRun(value: any, expected: any, workflowId: number, candidate: string, ref: string) {
  return approvedRun(value, candidate, ref) && value.id === expected.id && value.run_attempt === expected.run_attempt &&
    value.head_sha === expected.head_sha && value.created_at === expected.created_at && value.workflow_id === workflowId && value.status === 'completed' && value.conclusion === 'success';
}

function checkedReport(bytes: Buffer, artifact: any) {
  if (bytes.length !== artifact?.size_in_bytes || `sha256:${hash(bytes)}` !== artifact.digest) throw Error('ARTIFACT_DIGEST_MISMATCH');
  return readCompatibilityArchive(bytes) as any;
}

function sanitizeReceipt(run: any, jobs: any, artifact: any, bytes: Buffer, now: number) {
  const identity = { id: ID, full_name: REPO };
  const job = jobs.jobs[0];
  return {
    schemaVersion: 1, archivedAt: new Date(now).toISOString(),
    run: { id: run.id, workflow_id: run.workflow_id, repository: identity, head_repository: identity,
      head_sha: run.head_sha, head_branch: BRANCH, path: WORKFLOW, event: 'workflow_dispatch',
      display_title: run.display_title, run_attempt: run.run_attempt, run_started_at: run.run_started_at, created_at: run.created_at,
      status: 'completed', conclusion: 'success' },
    jobs: { total_count: 1, jobs: [{ name: 'verify', run_id: run.id, head_sha: run.head_sha,
      status: 'completed', conclusion: 'success', completed_at: job.completed_at,
      steps: STEPS.map(name => ({ name, status: 'completed', conclusion: 'success' })) }] },
    artifact: { id: artifact.id, name: artifact.name, workflow_run: { id: run.id, repository_id: ID,
      head_repository_id: ID, head_sha: run.head_sha }, expired: false, digest: artifact.digest,
      size_in_bytes: artifact.size_in_bytes, expires_at: artifact.expires_at },
    zip: bytes.toString('base64'),
  };
}

type ArchiveOutput = { runId: number; save: (receipt: unknown) => void };

/** Only the existing fixed-repository, authenticated transport can seal proof. */
export async function collectGitHubCompatibility(candidate: string, apiSha: string, token: string, valid: () => boolean, ref = CANDIDATE_REF, archive?: ArchiveOutput, webBaselineSha?: string): Promise<CompatibilityObservation> {
  const observed = Date.now();
  let runId: number | null = null;
  const result = (status: 'VERIFIED' | 'BLOCKED', reason: string, digest: string | null = null): CompatibilityObservation => {
    const value: CompatibilityObservation = Object.freeze({ status, reason, candidateSha: candidate, candidateRef: ref, apiSha, ...(webBaselineSha && { webBaselineSha }), runId,
      reportDigest: digest, coverage: Object.freeze(status === 'VERIFIED' ? ['CSS_ONLY', 'REQUEST_CREATION_BASIC_V1'] : []),
      observedAt: new Date(observed).toISOString(), source: 'GITHUB_ACTIONS', authorizedToDeploy: false });
    capabilities.add(value);
    return value;
  };
  const read: GitHubJsonReader = (path, limit, missing) => get(path, token, limit, missing);
  try {
    if (!sha(candidate) || !sha(apiSha) || !valid()) return result('BLOCKED', 'EVIDENCE_SESSION_EXPIRED');
    if (!isApprovedEvidenceRef(ref)) return result('BLOCKED', 'WORKFLOW_UNAPPROVED_OR_UNSUCCESSFUL');
    const policy = await readVerifierPolicy(read);
    if (!policy) return result('BLOCKED', 'VERIFIER_POLICY_UNAVAILABLE');
    const workflow = await get(`${ROOT}/actions/workflows/devtest-web-compatibility.yml`, token);
    if (!integer(workflow?.id) || workflow.path !== WORKFLOW || workflow.state !== 'active') return result('BLOCKED', 'WORKFLOW_NOT_ACTIVATED');
    const runsPath = `${ROOT}/actions/workflows/${workflow.id}/runs?branch=${encodeURIComponent(BRANCH)}&event=workflow_dispatch&per_page=100`;
    const stored: any = archive ? null : await readPolicyData(read, evidenceArchivePath(candidate, ref), policy.revision, 384 * 1024, true);
    const archivedRunCreated = stored === null ? null : Date.parse(stored?.run?.created_at);
    if (archivedRunCreated !== null && !Number.isFinite(archivedRunCreated)) return result('BLOCKED', 'EVIDENCE_ARCHIVE_INVALID');
    const created = archivedRunCreated === null ? null : new Date(archivedRunCreated).toISOString();
    const recent = await newestCandidateRun(read, runsPath, candidate, created, ref);
    runId = recent?.id ?? null;
    if (recent && !confirmedRun(recent, recent, workflow.id, candidate, ref)) return result('BLOCKED', 'WORKFLOW_UNAPPROVED_OR_UNSUCCESSFUL');
    if (archive && recent?.id !== archive.runId) return result('BLOCKED', 'WORKFLOW_EVIDENCE_MISSING');

    const useArchive = stored !== null && (!recent || stored?.run?.id === recent.id);
    let run: any, jobs: any, artifact: any, bytes: Buffer, checkedAt: number;
    if (useArchive) {
      // The protected commit retains the exact artifact and the authenticated
      // provider metadata observed while it was available for download.
      run = stored.run;
      jobs = stored.jobs;
      artifact = stored.artifact;
      checkedAt = Date.parse(stored.archivedAt);
      if (stored.schemaVersion !== 1 || typeof stored.zip !== 'string' || checkedAt > Date.now() ||
          !confirmedRun(run, recent ?? run, workflow.id, candidate, ref)) return result('BLOCKED', 'EVIDENCE_ARCHIVE_INVALID');
      bytes = Buffer.from(stored.zip, 'base64');
      if (bytes.toString('base64') !== stored.zip) return result('BLOCKED', 'EVIDENCE_ARCHIVE_INVALID');
    } else {
      run = recent;
      if (run && policy.revokedRuns.has(run.id)) return result('BLOCKED', 'VERIFIER_EVIDENCE_REVOKED');
      if (!run) return result('BLOCKED', 'WORKFLOW_EVIDENCE_MISSING');
      const [runJobs, artifacts] = await Promise.all([
        get(`${ROOT}/actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`, token),
        get(`${ROOT}/actions/runs/${run.id}/artifacts?per_page=100`, token),
      ]);
      jobs = runJobs;
      if (artifacts.total_count !== 1 || artifacts.artifacts?.length !== 1) return result('BLOCKED', 'ARTIFACT_UNVERIFIED');
      artifact = artifacts.artifacts[0];
      if (!availableArtifact(artifact, run, Date.now()) || !valid()) return result('BLOCKED', 'ARTIFACT_UNVERIFIED');
      bytes = await downloadArtifact(artifact.id, token);
      checkedAt = Date.now();
    }
    runId = run.id;
    if (policy.revokedRuns.has(run.id)) return result('BLOCKED', 'VERIFIER_EVIDENCE_REVOKED');
    let report: any;
    try { report = checkedReport(bytes, artifact); }
    catch (error) { return result('BLOCKED', error instanceof Error && error.message === 'ARTIFACT_DIGEST_MISMATCH' ? error.message : 'ARTIFACT_INVALID'); }
    const reason = validateCompatibilityReport(report, run, jobs, artifact, candidate, apiSha, checkedAt, ref,
      (source, digest) => !!policy.pinsFor(source, digest), webBaselineSha);
    if (reason) return result('BLOCKED', reason);
    const pins = policy.pinsFor(ref, report.payload.workflowSha256)!;
    const verifierCommit = await get(`${ROOT}/git/commits/${report.payload.verifierSha}`, token);
    if (verifierCommit.sha !== report.payload.verifierSha || !sha(verifierCommit.tree?.sha)) return result('BLOCKED', 'VERIFIER_VERSION_UNAPPROVED');
    const tree = await get(`${ROOT}/git/trees/${verifierCommit.tree.sha}?recursive=1`, token, 2 * 1024 * 1024);
    if (tree.sha !== verifierCommit.tree.sha || tree.truncated !== false || !Array.isArray(tree.tree) ||
        !Object.entries(pins.trees).every(([path, expected]) => tree.tree.filter((entry: any) =>
          entry.path === path && entry.type === 'tree' && entry.mode === '040000' && entry.sha === expected).length === 1)) return result('BLOCKED', 'VERIFIER_VERSION_UNAPPROVED');
    const verifiedFiles = await Promise.all(Object.entries({ ...pins.files, [WORKFLOW]: pins.workflowSha256 }).map(async ([path, expected]) => {
      if (!valid()) return false;
      const revision = path === WORKFLOW ? run.head_sha : report.payload.verifierSha;
      const file = await get(`${ROOT}/contents/${path}?ref=${revision}`, token, 2 * 1024 * 1024);
      return file?.type === 'file' && file.encoding === 'base64' && typeof file.content === 'string' &&
        hash(Buffer.from(file.content.replace(/\n/g, ''), 'base64')) === expected;
    }));
    if (!verifiedFiles.every(Boolean)) return result('BLOCKED', 'VERIFIER_VERSION_UNAPPROVED');
    const [after, latest, samePolicy] = await Promise.all([
      get(`${ROOT}/actions/runs/${run.id}`, token, undefined, useArchive && !recent),
      newestCandidateRun(read, runsPath, candidate, created, ref),
      policy.isCurrent(),
    ]);
    if (!samePolicy) return result('BLOCKED', 'VERIFIER_POLICY_CHANGED');
    if (!valid() ||
        ((after !== null || !useArchive || recent) && !confirmedRun(after, run, workflow.id, candidate, ref)) ||
        ((latest || recent) && !confirmedRun(latest, run, workflow.id, candidate, ref))) return result('BLOCKED', 'EVIDENCE_CHANGED_OR_SESSION_EXPIRED');
    archive?.save(sanitizeReceipt(run, jobs, artifact, bytes, checkedAt));
    return result('VERIFIED', 'COMPATIBILITY_CSS_ONLY_VERIFIED', report.digest);
  } catch { return result('BLOCKED', 'GITHUB_COMPATIBILITY_READ_FAILED'); }
}
