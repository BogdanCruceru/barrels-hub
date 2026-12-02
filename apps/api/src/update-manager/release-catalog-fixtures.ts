import { approvedGitHubRef } from "./approved-read-only-targets";
import { readStaticPresentation } from "./catalog-static-presentation";
import { catalogFilesDigest, catalogLocation, catalogTarget, createSyntheticReleaseCatalog, type SyntheticCatalogSources } from "./release-catalog";
import { createGitHubCatalogReader, gitBlobSha } from "./release-catalog-github";
import { createSyntheticWebLab, type CatalogLabOptions, type LabScenario } from "./release-catalog-lab";
import { releaseDigest, repository, type ReleaseManifest } from "./release-manifest";

export const catalogScenarios = ["first", "second", "installed", "uncertain", "presentation",
  "presentation-timeout", "presentation-failure", "presentation-uncertain"] as const;
export type CatalogScenario = typeof catalogScenarios[number];

const versions = {
  first: { id: "demo-card-spacing", title: "Spațiere fișe DevTest", sha: "3".repeat(40),
    before: ".demo-card { padding: 8px; }", after: ".demo-card { padding: 12px; }", revision: "a".repeat(40) },
  second: { id: "demo-label-contrast", title: "Contrast etichete DevTest", sha: "4".repeat(40),
    before: ".demo-label { color: #777777; }", after: ".demo-label { color: #334455; }", revision: "b".repeat(40) },
  presentation: { id: "demo-presentation-card", title: "Card de prezentare DevTest", sha: "5".repeat(40),
    before: ".catalog-card { padding: 8px; }", after: ".catalog-card { padding: 12px; }", revision: "c".repeat(40) },
} as const;
const labScenarios: Partial<Record<CatalogScenario, LabScenario>> = {
  presentation: "success", "presentation-timeout": "timeout-applied", "presentation-failure": "failed",
  "presentation-uncertain": "ambiguous",
};
const componentPath = "apps/web/src/components/presentation/OverviewCard.tsx";
const previousComponent = 'export default function OverviewCard() { return <article className="catalog-card"><h2>Sinteză</h2></article>; }';
const candidateComponent = 'export default function OverviewCard() { return <article className="catalog-card"><header><h2>Privire de ansamblu</h2></header><p>Rezumatul activității.</p></article>; }';
const modify = (filename: string, before: string, after: string) => ({
  filename, status: "modified" as const, additions: 1, deletions: 1, patch: "@@ -1 +1 @@\n-" + before + "\n+" + after,
});
const schema = { origin: "LEGACY", version: 23 } as const;
const oldDeployment = "10000000-0000-4000-8000-000000000001";
const newDeployment = "10000000-0000-4000-8000-000000000002";
const targetRef = approvedGitHubRef(catalogTarget)!;

export function makeCatalogFixture(scenario: CatalogScenario, generatedAt = Date.now(), options?: CatalogLabOptions) {
  const labScenario = labScenarios[scenario];
  const item = versions[labScenario ? "presentation" : scenario === "second" ? "second" : "first"];
  const baseline = { apiSha: "1".repeat(40), webSha: "2".repeat(40), schema: { ...schema } };
  const manifest: ReleaseManifest = {
    version: 2, releaseId: item.id, title: item.title,
    description: labScenario ? "Modificare sintetică de prezentare TSX static și CSS pasiv." : "Modificare CSS pasivă sintetică.",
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
    provenance: { kind: "LOCAL_ARTIFACT", commitSha: item.sha,
      path: labScenario ? "fixtures/presentation-compatibility.json" : "fixtures/css-compatibility.json",
      sha256: labScenario ? releaseDigest([item.after, candidateComponent]) : releaseDigest(item.after) },
    outcome: "PASS", data: { profile: manifest.compatibilityProfile, coverage: ["WEB_BUILD", "API_CONTRACT"] },
  };
  const evidence = { version: 1, binding, receipts: [{ ...receipt, digest: releaseDigest(receipt) }] };
  const css = modify(labScenario ? "apps/web/src/components/presentation/overview-card.css" : "apps/web/src/styles.css", item.before, item.after);
  const tsx = modify(componentPath, previousComponent, candidateComponent);
  const files: { filename: string; contents: string; baselineContents?: string }[] = [{ filename: css.filename, contents: item.after }];
  const diff = [css];
  if (labScenario) {
    files[0]!.baselineContents = item.before;
    diff.push(tsx);
    files.push({ filename: tsx.filename, contents: candidateComponent, baselineContents: previousComponent });
  }
  const comparison = { status: "ahead", base_commit: { sha: baseline.webSha }, merge_base_commit: { sha: baseline.webSha },
    total_commits: 1, ahead_by: 1, behind_by: 0, commits: [{ sha: item.sha }], files: diff };
  const candidateProof = {
    repository, ref: targetRef, refSha: item.sha, apiSourceSha: baseline.apiSha, buildInputs: "MATCH" as const,
    coverage: labScenario ? "PRESENTATION_ONLY_V1" as const : "CSS_ONLY" as const, comparison,
    files: diff.map((file, index) => ({ ...files[index]!, ...file })), evidence,
  };
  const contents = JSON.stringify({ version: 1, offers: [{ id: item.id, manifest }] });
  const blob = { ...catalogLocation, revision: item.revision, contents };
  const installed = scenario === "installed", uncertain = scenario === "uncertain";
  const operation = { id: "10000000-0000-4000-8000-000000000003", targetId: catalogTarget, state: "RECONCILIATION_REQUIRED",
    sha: item.sha, createdAt: new Date(generatedAt).toISOString(), approvalExpiresAt: new Date(generatedAt + 120_000).toISOString() };
  const lab = labScenario ? createSyntheticWebLab(labScenario, {
    revision: baseline, markup: readStaticPresentation(componentPath, previousComponent)!.html, css: item.before,
    filesDigest: catalogFilesDigest([{ filename: css.filename, contents: item.before }, { filename: tsx.filename, contents: previousComponent }]),
  }, {
    revision: manifest.candidate, markup: readStaticPresentation(componentPath, candidateComponent)!.html, css: item.after,
    filesDigest: catalogFilesDigest(files),
  }, { offerId: manifest.releaseId, manifestDigest }, options) : undefined;
  const repoPath = "/repos/" + catalogLocation.repository;
  const [releases, web, entry] = catalogLocation.path.split("/");
  const [rootTree, releasesTree, webTree] = ["d".repeat(40), "e".repeat(40), "f".repeat(40)] as const;
  const tree = (sha: string, path: string, object: string, file = false) => ({
    sha, truncated: false, tree: [{ path, mode: file ? "100644" : "040000", type: file ? "blob" : "tree", sha: object }],
  });
  const sources: SyntheticCatalogSources = {
    readCatalog: createGitHubCatalogReader(async path => {
      if (path === repoPath) return { id: 1332089315, full_name: blob.repository, private: true };
      if (path === repoPath + "/git/ref/" + catalogLocation.ref.slice("refs/".length))
        return { ref: blob.ref, object: { type: "commit", sha: blob.revision } };
      if (path === repoPath + "/git/commits/" + blob.revision && blob.path === catalogLocation.path)
        return { sha: blob.revision, tree: { sha: rootTree } };
      if (path === repoPath + "/git/trees/" + rootTree) return tree(rootTree, releases!, releasesTree);
      if (path === repoPath + "/git/trees/" + releasesTree) return tree(releasesTree, web!, webTree);
      const bytes = Buffer.from(blob.contents), sha = gitBlobSha(bytes);
      if (path === repoPath + "/git/trees/" + webTree) return tree(webTree, entry!, sha, true);
      if (path === repoPath + "/git/blobs/" + sha) return { encoding: "base64", size: bytes.length, sha, content: bytes.toString("base64") };
      throw Error("SYNTHETIC_GITHUB_PATH_DENIED");
    }),
    readCandidate: async (ref, commit) => ref === targetRef && commit === item.sha ? structuredClone(candidateProof) : null,
    readTarget: lab?.readTarget ?? (() => {
      const now = Date.now();
      return { targetId: catalogTarget, revision: structuredClone(installed ? manifest.candidate : baseline), webDeploymentId: installed ? newDeployment : oldDeployment,
        apiState: "SUCCESS", webState: "SUCCESS", observedAt: now, expiresAt: now + 30_000 };
    }),
    readJournal: lab?.readJournal ?? (() => ({
      status: "AVAILABLE", operations: uncertain ? [operation] : [], authorizedToDeploy: false,
      confirmed: installed ? [{ targetId: catalogTarget, scope: "WEB_ONLY", sha: item.sha, deploymentId: newDeployment }] : [],
      unresolvedApiTargets: [], unresolvedWebTargets: uncertain ? [catalogTarget] : [],
    })),
  };
  return { blob, manifest, candidateProof, sources, lab };
}

export function previewCatalog(scenario: CatalogScenario, options?: CatalogLabOptions) {
  const { sources, lab } = makeCatalogFixture(scenario, Date.now(), options);
  return { ...createSyntheticReleaseCatalog(sources), lab };
}
