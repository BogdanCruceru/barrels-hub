import { approvedGitHubRef } from "./approved-read-only-targets";
import { catalogLocation, catalogTarget, createSyntheticReleaseCatalog, type SyntheticCatalogSources } from "./release-catalog";
import { releaseDigest, repository, type ReleaseManifest } from "./release-manifest";

export const catalogScenarios = ["first", "second", "installed", "uncertain"] as const;
export type CatalogScenario = typeof catalogScenarios[number];

const versions = {
  first: { id: "demo-card-spacing", title: "Spațiere fișe DevTest", sha: "3".repeat(40),
    before: ".demo-card { padding: 8px; }", after: ".demo-card { padding: 12px; }", revision: "a".repeat(40) },
  second: { id: "demo-label-contrast", title: "Contrast etichete DevTest", sha: "4".repeat(40),
    before: ".demo-label { color: #777777; }", after: ".demo-label { color: #334455; }", revision: "b".repeat(40) },
} as const;
const schema = { origin: "LEGACY", version: 23 } as const;
const oldDeployment = "10000000-0000-4000-8000-000000000001";
const newDeployment = "10000000-0000-4000-8000-000000000002";
const targetRef = approvedGitHubRef(catalogTarget)!;

export function makeCatalogFixture(scenario: CatalogScenario, generatedAt = Date.now()) {
  const item = versions[scenario === "second" ? "second" : "first"];
  const baseline = { apiSha: "1".repeat(40), webSha: "2".repeat(40), schema: { ...schema } };
  const manifest: ReleaseManifest = {
    version: 2, releaseId: item.id, title: item.title, description: "Modificare CSS pasivă sintetică.",
    repository, ref: targetRef, sourceSha: item.sha, targetId: catalogTarget,
    baseline, candidate: { ...baseline, webSha: item.sha },
    affectedServices: ["WEB"], migration: null, updateClass: "WEB_ONLY", compatibilityProfile: "WEB_REVIEW_V1",
    evidenceRefs: { compatibility: item.id + "-compatibility" }, recoveryProfile: "WEB_IMAGE_V1", rollback: baseline,
    postChecks: ["WEB_ASSETS", "PROXIED_READY"],
  };
  const manifestDigest = releaseDigest(manifest);
  const binding = { manifestDigest, repository, ref: targetRef, sourceSha: item.sha, targetId: catalogTarget,
    baseline, candidate: manifest.candidate };
  const receipt = {
    id: manifest.evidenceRefs.compatibility!, kind: "compatibility", manifestDigest, sourceSha: item.sha, targetId: catalogTarget,
    observedAt: new Date(generatedAt).toISOString(), expiresAt: new Date(generatedAt + 60 * 60_000).toISOString(),
    provenance: { kind: "LOCAL_ARTIFACT", commitSha: item.sha, path: "fixtures/css-compatibility.json", sha256: releaseDigest(item.after) },
    outcome: "PASS", data: { profile: manifest.compatibilityProfile, coverage: ["WEB_BUILD", "API_CONTRACT"] },
  };
  const evidence = { version: 1, binding, receipts: [{ ...receipt, digest: releaseDigest(receipt) }] };
  const file = {
    filename: "apps/web/src/styles.css", status: "modified" as const, additions: 1, deletions: 1,
    patch: "@@ -1 +1 @@\n-" + item.before + "\n+" + item.after,
  };
  const comparison = { status: "ahead", base_commit: { sha: baseline.webSha }, merge_base_commit: { sha: baseline.webSha },
    total_commits: 1, ahead_by: 1, behind_by: 0, commits: [{ sha: item.sha }], files: [file] };
  const candidateProof = {
    repository, ref: targetRef, refSha: item.sha, apiSourceSha: baseline.apiSha, buildInputs: "MATCH" as const,
    coverage: "CSS_ONLY" as const, comparison, files: [{ ...file, contents: item.after }], evidence,
  };
  const contents = JSON.stringify({ version: 1, offers: [{ id: item.id, manifest }] });
  const blob = { ...catalogLocation, revision: item.revision, contents };
  const installed = scenario === "installed", uncertain = scenario === "uncertain";
  const operation = { id: "10000000-0000-4000-8000-000000000003", targetId: catalogTarget, state: "RECONCILIATION_REQUIRED",
    sha: item.sha, createdAt: new Date(generatedAt).toISOString(), approvalExpiresAt: new Date(generatedAt + 120_000).toISOString() };
  const sources: SyntheticCatalogSources = {
    readCatalog: async location => location.repository === blob.repository && location.ref === blob.ref && location.path === blob.path ?
      structuredClone(blob) : null,
    readCandidate: async (ref, commit) => ref === targetRef && commit === item.sha ? structuredClone(candidateProof) : null,
    readTarget: () => {
      const now = Date.now();
      return { targetId: catalogTarget, revision: structuredClone(installed ? manifest.candidate : baseline), webDeploymentId: installed ? newDeployment : oldDeployment,
        apiState: "SUCCESS", webState: "SUCCESS", observedAt: now, expiresAt: now + 30_000 };
    },
    readJournal: () => ({
      status: "AVAILABLE", operations: uncertain ? [operation] : [], authorizedToDeploy: false,
      confirmed: installed ? [{ targetId: catalogTarget, scope: "WEB_ONLY", sha: item.sha, deploymentId: newDeployment }] : [],
      unresolvedApiTargets: [], unresolvedWebTargets: uncertain ? [catalogTarget] : [],
    }),
  };
  return { blob, manifest, candidateProof, sources };
}

export function previewCatalog(scenario: CatalogScenario) {
  return createSyntheticReleaseCatalog(makeCatalogFixture(scenario).sources);
}
