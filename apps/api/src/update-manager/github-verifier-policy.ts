import { createHash } from 'node:crypto';
import { passiveCatalogSource, devtestCssCatalogRef } from './approved-read-only-targets';
import { obj, sha, text } from './validator';

export const verifierRepository = 'BogdanCruceru/barrels-hub';
export const verifierRepositoryId = 1332089315;
export const verifierWorkflowPath = '.github/workflows/devtest-web-compatibility.yml';
export const legacyDevtestCandidateRef = 'refs/heads/codex/approval-no-self-20261030';
const policyBranch = 'codex/devtest-web-verifier-policy';
const directory = 'devtest-web-evidence';
function evidenceScope(ref: unknown) {
  if (ref === legacyDevtestCandidateRef) return 'legacy';
  if (ref === devtestCssCatalogRef) return 'css';
  return passiveCatalogSource(ref)?.targetId;
}
export const isApprovedEvidenceRef = (ref: unknown): ref is string => !!evidenceScope(ref);
const root = '/repos/' + verifierRepository;
const branchPath = root + '/branches/' + encodeURIComponent(policyBranch);
const digest = /^[a-f0-9]{64}$/;
export type GitHubJsonReader = (path: string, limit?: number, allowMissing?: boolean) => Promise<unknown>;
type Pins = Record<string, string>;
type Profile = { candidateRef: string; workflowSha256: string; files: Pins; trees: Pins };
type PairedProfile = { workflowSha256: string; checkoutTree: string; runnerSha256: string };
const testRoot = 'tools/devtest-web-evidence/';
const testFiles = ['check-vitest.mjs', 'container-runner.mjs', 'Dockerfile', 'local-run.mjs', 'policy.json',
  'probe.mjs', 'run.mjs', 'sandbox.sh', 'server.spec.ts'].map(name => testRoot + name);
const buildFiles = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'tsconfig.base.json', 'apps/api/package.json'];
const safeFile = /^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/;
const keys = (value: Record<string, unknown>, expected: string) => Object.keys(value).sort().join(',') === expected;
const pinMap = (value: unknown, pattern: RegExp): value is Pins => obj(value) &&
  Object.keys(value).length <= 64 && Object.entries(value).every(([path, hash]) =>
    safeFile.test(path) && !path.split('/').some(part => part === '.' || part === '..') &&
    typeof hash === 'string' && pattern.test(hash));
const sameProfile = (profile: Profile) => profile.candidateRef + ':' + profile.workflowSha256;

export function parseVerifierPolicy(value: unknown) {
  if (!obj(value) || !keys(value, Object.hasOwn(value, 'pairedProfiles') ?
    'legacySourceFiles,pairedProfiles,profiles,revokedRuns,schemaVersion' : 'legacySourceFiles,profiles,revokedRuns,schemaVersion') || value.schemaVersion !== 1 ||
      !Array.isArray(value.profiles) || value.profiles.length > 64 ||
      !Array.isArray(value.revokedRuns) ||
      !value.revokedRuns.every((id: unknown) => typeof id === 'number' && Number.isSafeInteger(id) && id > 0) ||
      !pinMap(value.legacySourceFiles, digest) ||
      !Object.keys(value.legacySourceFiles).every(path => path === verifierWorkflowPath || path.startsWith(testRoot))) return null;

  const profiles = new Map<string, Profile>();
  for (const profile of value.profiles) {
    if (!obj(profile) || !keys(profile, 'candidateRef,files,trees,workflowSha256')) return null;
    const { files, trees } = profile;
    if (typeof profile.candidateRef !== 'string' || !(isApprovedEvidenceRef(profile.candidateRef) ||
        /^refs\/heads\/candidate\/web\/(development-test|commercial|client-production)\/\*$/.test(profile.candidateRef)) ||
        typeof profile.workflowSha256 !== 'string' || !digest.test(profile.workflowSha256) ||
        !pinMap(files, digest) || Object.hasOwn(files, verifierWorkflowPath) ||
        ![...testFiles, ...buildFiles].every(path => Object.hasOwn(files, path)) ||
        !pinMap(trees, /^[a-f0-9]{40}$/) ||
        !['apps/web', 'packages/contracts'].every(path => Object.hasOwn(trees, path))) return null;
    const parsed: Profile = { candidateRef: profile.candidateRef, workflowSha256: profile.workflowSha256, files, trees };
    const key = sameProfile(parsed);
    if (profiles.has(key)) return null;
    profiles.set(key, parsed);
  }
  const pairedProfiles = new Map<string, PairedProfile>();
  const paired = Object.hasOwn(value, 'pairedProfiles') ? value.pairedProfiles : [];
  if (!Array.isArray(paired) || paired.length > 32) return null;
  for (const profile of paired) {
    if (!obj(profile) || !keys(profile, 'checkoutTree,runnerSha256,workflowSha256') ||
      !text(profile.workflowSha256, digest) || !text(profile.checkoutTree, sha) || !text(profile.runnerSha256, digest) ||
      pairedProfiles.has(profile.workflowSha256)) return null;
    pairedProfiles.set(profile.workflowSha256, {
      workflowSha256: profile.workflowSha256, checkoutTree: profile.checkoutTree, runnerSha256: profile.runnerSha256,
    });
  }
  return {
    legacySourceFiles: value.legacySourceFiles,
    pairedPinsFor: (workflowSha256: string) => pairedProfiles.get(workflowSha256),
    revokedRuns: new Set<number>(value.revokedRuns),
    pinsFor: (ref: string, digest: unknown) => {
      if (typeof digest !== 'string') return undefined;
      const scope = passiveCatalogSource(ref);
      return profiles.get(ref + ':' + digest) ??
        (scope ? profiles.get(`refs/heads/candidate/web/${scope.targetId}/*:${digest}`) : undefined);
    },
  };
}

export function evidenceArchivePath(candidate: string, ref: string): string {
  const scope = evidenceScope(ref);
  if (!text(candidate, sha) || !scope) throw Error('EVIDENCE_SOURCE_UNAPPROVED');
  const name = passiveCatalogSource(ref)?.name;
  return `${directory}/archive/${scope}/${name ? name + '/' : ''}${candidate}.json`;
}

async function protectedRevision(read: GitHubJsonReader) {
  const branch = await read(branchPath);
  if (!obj(branch) || branch.name !== policyBranch || branch.protected !== true ||
      !obj(branch.commit) || !text(branch.commit.sha, sha)) return null;
  const rules = await read(root + '/rules/branches/' + encodeURIComponent(policyBranch));
  return Array.isArray(rules) && ['update', 'non_fast_forward', 'deletion'].every(type =>
    rules.some(rule => obj(rule) && rule.type === type)) ? branch.commit.sha : null;
}

export async function readPolicyData(read: GitHubJsonReader, path: string, revision: string, maxBytes: number, allowMissing = false): Promise<unknown> {
  const file = await read(root + '/contents/' + path + '?ref=' + revision, maxBytes * 2, allowMissing);
  if (file === null && allowMissing) return null;
  if (!obj(file) || file.type !== 'file' || file.path !== path || file.encoding !== 'base64' ||
      !text(file.sha, sha) || typeof file.content !== 'string' || typeof file.size !== 'number' ||
      !Number.isSafeInteger(file.size) || file.size < 1 || file.size > maxBytes) throw Error('VERIFIER_METADATA_INVALID');
  const encoded = file.content.replace(/\r?\n/g, '');
  const bytes = Buffer.from(encoded, 'base64');
  const gitSha = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
  if (bytes.length !== file.size || bytes.toString('base64') !== encoded || gitSha !== file.sha) throw Error('VERIFIER_METADATA_INVALID');
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}

/** The fixed protected metadata ref is independent of CI code, catalog and candidate refs. */
export async function readVerifierPolicy(read: GitHubJsonReader) {
  try {
    const repo = await read(root);
    if (!obj(repo) || repo.id !== verifierRepositoryId || repo.full_name !== verifierRepository || typeof repo.private !== 'boolean') return null;
    const revision = await protectedRevision(read);
    if (!revision) return null;
    const policy = parseVerifierPolicy(await readPolicyData(read, directory + '/policy.json', revision, 128 * 1024));
    return policy && { ...policy, revision, isCurrent: async () => await protectedRevision(read) === revision };
  } catch { return null; }
}
