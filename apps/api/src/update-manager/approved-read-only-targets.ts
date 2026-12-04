import { COMMERCIAL_IPHONE } from './commercial-iphone-preparation';
import { COMMERCIAL_API_BEGIN } from './api-release-profile';
export type ApprovedTarget = Readonly<{ id: string; projectId: string; environmentId: string; apiServiceId: string; webServiceId: string }>;
const entries: ApprovedTarget[] = [
  { id: "development-test", projectId: "a7e9f609-19e0-43c6-bb00-0f2b0f3e6941", environmentId: "d1e67287-4880-47c7-aae5-f98f48141298", apiServiceId: "c1bb2912-88df-49d1-9d47-d8de2338050c", webServiceId: "424378c4-f2a9-48b1-a95c-620871339aa8" },
  { id: "client-production", projectId: "a8c01a79-56d9-4e44-a50b-b9f5d406b381", environmentId: "864f7470-3b98-467a-9f60-e0042c87df99", apiServiceId: "c0e77764-8416-4994-8c87-d42384cc60f8", webServiceId: "e0d6b60a-98f9-443a-a48d-e12c2acf970e" },
  { id: "commercial", projectId: "e46cb947-e96d-4fbe-8812-cefb98b64425", environmentId: "05f0f479-ad4a-4594-a747-465f008784bb", apiServiceId: "bd5c00ad-aaef-4c6f-b81b-9842d07dcd1d", webServiceId: "a1c2b06e-bf2a-4ed2-bf83-d741bcd991c1" },
];
export function validateApprovedTargets(input: readonly ApprovedTarget[]): boolean {
  const ids = new Set<string>(), uuids = new Set<string>();
  if (input.length !== 3) return false;
  for (const row of input) {
    if (!/^[a-z]+(?:-[a-z]+)*$/.test(row.id) || ids.has(row.id)) return false;
    ids.add(row.id);
    for (const value of [row.projectId, row.environmentId, row.apiServiceId, row.webServiceId]) {
      if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value) || uuids.has(value)) return false;
      uuids.add(value);
    }
  }
  return true;
}
if (!validateApprovedTargets(entries)) throw new Error("INVALID_APPROVED_TARGETS");
export const APPROVED_READ_ONLY_TARGETS: readonly ApprovedTarget[] = Object.freeze(entries.map(entry => Object.freeze(entry)));
/** Fixed release targets; each still requires its independent policy. Never accept raw IDs. */
export type WebOnlyTargetId = "development-test" | "client-production" | "commercial";
export function approvedWebOnlyTarget(id: unknown): ApprovedTarget | null {
  if (id !== "development-test" && id !== "client-production" && id !== "commercial") return null;
  return APPROVED_READ_ONLY_TARGETS.find(value => value.id === id) ?? null;
}
/** A target without an explicit source approval cannot discover a release candidate. */
export const APPROVED_GITHUB_SOURCE_REFS: Readonly<Record<string, string | null>> = Object.freeze({
  "development-test": "refs/heads/codex/approval-no-self-20261030",
  "client-production": "refs/heads/client/approval-safety-20261030",
  commercial: "refs/heads/commercial/v20-tls-release-20261105",
});
/** Candidate keys are fixed identifiers, never browser-supplied branch names. */
export const APPROVED_GITHUB_CANDIDATE_REFS: Readonly<Record<string, Readonly<Record<string, string>>>> = Object.freeze({
  "development-test": Object.freeze({ "devtest-web-readiness-b11f5ff": "refs/heads/candidate/devtest-web-readiness-b11f5ff" }),
  "client-production": Object.freeze({ "client-web-ios-2bdd6989": "refs/heads/candidate/client-web-ios-2bdd6989" }),
  commercial: Object.freeze({ [COMMERCIAL_IPHONE.selection]: COMMERCIAL_IPHONE.ref }),
});
export const devtestCssCatalogSelection = "devtest-css-catalog-pilot";
export const devtestCssCatalogRef = "refs/heads/codex/devtest-css-pilot";
export const passiveCatalogSelection = "web-catalog-passive";
export function passiveCatalogSource(ref: unknown) {
  if (typeof ref !== "string") return null;
  const match = /^refs\/heads\/candidate\/web\/(development-test|commercial|client-production)\/([a-z0-9][a-z0-9-]{0,80})$/.exec(ref);
  return match ? { targetId: match[1]!, name: match[2]! } : null;
}
export function approvedGitHubRef(instanceId: string, selection = "source", catalogRef?: string): string | null {
  if (selection === passiveCatalogSelection)
    return catalogRef && passiveCatalogSource(catalogRef)?.targetId === instanceId ? catalogRef : null;
  if (instanceId === "development-test" && selection === devtestCssCatalogSelection) return devtestCssCatalogRef;
  if (instanceId === COMMERCIAL_API_BEGIN.targetId && selection === COMMERCIAL_API_BEGIN.id) return COMMERCIAL_API_BEGIN.ref;
  if (!Object.hasOwn(APPROVED_GITHUB_SOURCE_REFS, instanceId)) return null;
  if (selection === "source") return APPROVED_GITHUB_SOURCE_REFS[instanceId] ?? null;
  const refs = APPROVED_GITHUB_CANDIDATE_REFS[instanceId];
  return refs && Object.hasOwn(refs, selection) ? refs[selection] ?? null : null;
}

/** Catalog sources use only reviewed selections, separate from metadata. */
export function catalogSourceForTarget(targetId: string, ref: string) {
  if (targetId === "development-test" && ref === devtestCssCatalogRef)
    return { selection: devtestCssCatalogSelection, ref };
  return passiveCatalogSource(ref)?.targetId === targetId ? { selection: passiveCatalogSelection, ref } : null;
}

/** Named discovery choices are configuration, not proof of publication or release approval. */
const namedCandidates = Object.freeze([
  Object.freeze({instanceId:'commercial',selection:COMMERCIAL_IPHONE.selection,label:'Corecție zoom iPhone',scope:'WEB_ONLY' as const,sha:COMMERCIAL_IPHONE.candidate,sourcePatchSha:COMMERCIAL_IPHONE.candidate}),
  Object.freeze({
    instanceId: "client-production", selection: "client-web-ios-2bdd6989",
    label: "Corecție zoom iPhone", scope: "WEB_ONLY" as const,
    sha: "2bdd69898676d6129fb0fd9cca08e9769fcc5f91",
    sourcePatchSha: "f2b73e6992f38c5693dbb401bc4f339f3b630551",
  }),
]);
export function namedReleaseCandidates(instanceId: string, includeApi = false) {
  const web = namedCandidates.filter(candidate => candidate.instanceId === instanceId).map(candidate => ({
    ...candidate, ref: approvedGitHubRef(candidate.instanceId, candidate.selection),
  })).filter(candidate => candidate.ref !== null);
  return [...web, ...(includeApi && instanceId === COMMERCIAL_API_BEGIN.targetId ? [{instanceId,
    selection:COMMERCIAL_API_BEGIN.id,label:'Corecție API BEGIN și loguri sigure',scope:'API_ONLY' as const,
    sha:COMMERCIAL_API_BEGIN.candidate,sourcePatchSha:COMMERCIAL_API_BEGIN.candidate,ref:COMMERCIAL_API_BEGIN.ref}] : [])];
}
