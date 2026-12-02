import { createHash } from "node:crypto";
import { existsSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { TextDecoder } from "node:util";
import { createOfflineGitRun } from "./offline-git";
import { changedServices, type Comparison } from "./release-classification";
import { isReleaseManifest, releaseDigest, type ReleaseManifest, type ReleaseMode, type Service } from "./release-manifest";

export type GitComparison = Comparison & { service: Service | "DOCUMENTATION"; ddl: boolean };
export type ReleaseGitEvidence = {
  status: "VERIFIED" | "UNKNOWN" | "BLOCKED";
  reason: string;
  manifestDigest?: string;
  comparisons: readonly GitComparison[];
  historicalReceipts: ReadonlyMap<string, string>;
};

const archivedProjection = "bd878789755e9e634b86d769c8415547b8d1c12c";
const historicalDocuments = "ca764dd80bc48d2efedbd8fde5af89eaaeea49b4";
const replays = {
  "compact-chat-devtest": "compact-chat-devtest.json",
  "release-b-commercial": "release-b-commercial.json",
} as const;
const origin = "https://github.com/BogdanCruceru/barrels-hub.git";
const decoder = new TextDecoder("utf-8", { fatal: true });
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const unavailable = (reason: string, status: ReleaseGitEvidence["status"] = "UNKNOWN"): ReleaseGitEvidence =>
  ({ reason, status, comparisons: [], historicalReceipts: new Map() });

type Run = ReturnType<typeof createOfflineGitRun>;
function output(run: Run, ...args: string[]): Buffer | null {
  const result = run(...args);
  return result.status === 0 && !result.error && result.stderr?.length === 0 ? result.stdout : null;
}
function line(run: Run, ...args: string[]): string | null {
  const bytes = output(run, ...args);
  return bytes === null ? null : decoder.decode(bytes).trim();
}

function archivedReceipts(run: Run, manifest: ReleaseManifest): ReadonlyMap<string, string> {
  const accepted = new Map<string, string>();
  if (!Object.hasOwn(replays, manifest.releaseId)) return accepted;
  const file = replays[manifest.releaseId as keyof typeof replays];
  const bytes = output(run, "cat-file", "blob", archivedProjection + ":apps/api/src/update-manager/fixtures/release-phase1/" + file);
  if (!bytes) return accepted;
  // This projection and its canonical documents are selected by code and pinned to reviewed Git objects.
  const snapshot = JSON.parse(decoder.decode(bytes));
  if (releaseDigest(snapshot.manifest) !== releaseDigest(manifest)) return accepted;
  const checked = new Map<string, string | null>();
  for (const receipt of snapshot.evidence.receipts) {
    const source = receipt.provenance;
    if (source.kind === "GIT_DIFF" && receipt.kind === "changes") { accepted.set(receipt.kind, receipt.digest); continue; }
    if (source.kind !== "DOCUMENTED_HISTORY" || source.commitSha !== historicalDocuments) continue;
    if (!checked.has(source.path)) {
      const blob = output(run, "cat-file", "blob", historicalDocuments + ":" + source.path);
      checked.set(source.path, blob && sha256(blob));
    }
    if (checked.get(source.path) === source.sha256) accepted.set(receipt.kind, receipt.digest);
  }
  return accepted;
}

const noTransforms = ["--no-ext-diff", "--no-textconv", "--no-color", "--ignore-submodules=none"];
function treeDiff(run: Run, base: string, candidate: string): Comparison["changes"] | null {
  const bytes = output(run, "diff", ...noTransforms, "--find-renames=50%", "-l1000", "--name-status", "-z", base, candidate, "--");
  if (bytes === null) return null;
  if (!bytes.length) return [];
  const columns = decoder.decode(bytes).split("\0");
  if (columns.pop() !== "") return null;
  const changes: Comparison["changes"] = [];
  for (let i = 0; i < columns.length;) {
    const kind = columns[i++];
    const path = columns[i++];
    if (!path || path.length > 1024 || /[\u0000-\u001f\u007f]/.test(path) || changes.length === 1000) return null;
    if (kind === "A" || kind === "M" || kind === "D" || kind === "T") {
      changes.push({ status: kind, path });
    } else if (kind && /^R\d{1,3}$/.test(kind)) {
      const to = columns[i++];
      if (!to || to.length > 1024 || /[\u0000-\u001f\u007f]/.test(to)) return null;
      changes.push({ status: "R", previousPath: path, path: to });
    } else return null;
  }
  return changes;
}

function hasDdl(run: Run, base: string, candidate: string, changes: Comparison["changes"]): boolean | null {
  const paths = [...new Set(changes.flatMap(change => [change.path, change.previousPath].filter((path): path is string => !!path)))];
  const sources = paths.filter(path => (/^apps\/api\/src\/.*\.[cm]?[jt]sx?$/i.test(path) || /\.sql$/i.test(path)) &&
    !/(?:\.(?:spec|test)\.[^/]+$|\/(?:fixtures|secrets?|credentials?)\/)/i.test(path));
  if (!sources.length) return false;
  const patch = output(run, "--literal-pathspecs", "diff", ...noTransforms, "--unified=3", "--no-renames", base, candidate, "--", ...sources);
  if (!patch) return null;
  const source = decoder.decode(patch);
  if (/^(?:Binary files .* differ|GIT binary patch|Submodule |(?:new file mode|deleted file mode) 160000)/m.test(source)) return null;
  // Examine hunks only. Preserve up to three lines of SQL context around a change.
  return source.split(/^diff --git /m).some(file => file.split(/^@@ /m).slice(1).some(hunk => {
    const lines = hunk.split("\n").slice(1).map(value => value.slice(1)).join("\n");
    return /\b(?:(?:CREATE(?:\s+OR\s+REPLACE)?(?:\s+(?:TEMP(?:ORARY)?|UNLOGGED|UNIQUE|MATERIALIZED))?|ALTER|DROP)\s+(?:TABLE|SCHEMA|INDEX|VIEW|TYPE|FUNCTION|PROCEDURE|POLICY|TRIGGER|EXTENSION|SEQUENCE|ROLE|DATABASE|DOMAIN)|TRUNCATE\s+(?:TABLE\s+)?\w|GRANT\s+\w[^;\r\n]{0,80}\s+ON|REVOKE\s+\w[^;\r\n]{0,80}\s+ON)\b/i.test(lines);
  }));
}

export function collectReleaseGit(manifest: ReleaseManifest, mode: ReleaseMode): ReleaseGitEvidence {
  // Package layout places both dist/update-manager and src/update-manager four levels below the trusted checkout.
  return collectFromCheckout(manifest, mode, resolve(__dirname, "../../../.."));
}

/** The checkout argument belongs to the calling process, never to the stdin envelope. */
export function collectFromCheckout(manifest: ReleaseManifest, mode: ReleaseMode, checkout: string): ReleaseGitEvidence {
  if (!isReleaseManifest(manifest)) return unavailable("INVALID_MANIFEST", "BLOCKED");
  return { ...collectVerifiedCheckout(manifest, mode, checkout), manifestDigest: releaseDigest(manifest) };
}

function sameCheckout(actual: string, expected: string): boolean {
  if (realpathSync(actual) === realpathSync(expected)) return true;
  if (process.platform !== "win32") return false;
  // Git for Windows and Node can preserve different casing for a sandbox directory.
  const left = statSync(actual, { bigint: true });
  const right = statSync(expected, { bigint: true });
  return left.isDirectory() && right.isDirectory() && left.ino !== 0n && left.ino === right.ino && left.dev === right.dev;
}

function collectVerifiedCheckout(manifest: ReleaseManifest, mode: ReleaseMode, checkout: string): ReleaseGitEvidence {
  const run = createOfflineGitRun(checkout, 4 * 1024 * 1024);
  const top = line(run, "rev-parse", "--show-toplevel");
  if (!top || !sameCheckout(top, checkout) ||
      !output(run, "config", "--local", "--null", "--get-all", "remote.origin.url")?.equals(Buffer.from(origin + "\0"))) return unavailable("TRUSTED_CHECKOUT_UNAVAILABLE");
  if (line(run, "rev-parse", "--is-shallow-repository") !== "false") return unavailable("SHALLOW_OR_UNAVAILABLE_CHECKOUT");
  const graftPath = line(run, "rev-parse", "--git-path", "info/grafts");
  if (!graftPath || existsSync(isAbsolute(graftPath) ? graftPath : resolve(checkout, graftPath))) return unavailable("GRAFTED_OR_UNAVAILABLE_HISTORY");

  const historicalReceipts = mode === "HISTORICAL_REPLAY" ? archivedReceipts(run, manifest) : new Map<string, string>();
  const changed = changedServices(manifest);
  const revisions = new Map<string, string>([[manifest.ref, manifest.sourceSha]]);
  const comparisons: Omit<GitComparison, "changes" | "ddl">[] = [];
  for (const service of changed) {
    const key = service === "API" ? "apiSha" : "webSha";
    const candidateSha = manifest.candidate[key];
    const ref = manifest.serviceRefs?.[service] ?? manifest.ref;
    if (revisions.has(ref) && revisions.get(ref) !== candidateSha) return unavailable("SERVICE_SHA_HAS_NO_MATCHING_REF", "BLOCKED");
    revisions.set(ref, candidateSha);
    comparisons.push({ service, baseSha: manifest.baseline[key], candidateSha });
  }
  if (changed.length && !comparisons.some(pair => pair.candidateSha === manifest.sourceSha)) return unavailable("SOURCE_SHA_OUTSIDE_CHANGED_SERVICES", "BLOCKED");
  if (!comparisons.length) comparisons.push({ service: "DOCUMENTATION", baseSha: manifest.baseline.webSha, candidateSha: manifest.sourceSha });

  function checkRefs(): ReleaseGitEvidence | null {
    if (historicalReceipts.size > 1) return null;
    for (const [ref, expected] of revisions) {
      const trackingRef = "refs/remotes/origin/" + ref.slice("refs/heads/".length);
      const actual = line(run, "show-ref", "--hash", "--verify", trackingRef);
      if (actual === null) return unavailable("REF_UNCONFIRMED_IN_LOCAL_ORIGIN");
      if (actual !== expected) return unavailable("CANDIDATE_SHA_DIFFERS_FROM_LOCAL_ORIGIN_REF", "BLOCKED");
    }
    return null;
  }

  const refFailure = checkRefs();
  if (refFailure) return { ...refFailure, historicalReceipts };
  const gitComparisons: GitComparison[] = [];
  const collected = new Map<string, Pick<GitComparison, "changes" | "ddl">>();
  const verifiedTrees = new Set<string>();
  for (const pair of comparisons) {
    const key = pair.baseSha + ":" + pair.candidateSha;
    let contents = collected.get(key);
    if (!contents) {
      for (const id of [pair.baseSha, pair.candidateSha]) {
        if (verifiedTrees.has(id)) continue;
        if (line(run, "cat-file", "-t", id) !== "commit" || line(run, "cat-file", "-t", id + "^{tree}") !== "tree") {
          return { ...unavailable("COMMIT_OR_TREE_UNAVAILABLE"), historicalReceipts };
        }
        // Verify even unchanged subtrees whose objects the diff could otherwise skip.
        if (output(run, "rev-list", "--objects", "--no-object-names", "--missing=error", "--quiet", id + "^{tree}", "--") === null) {
          return { ...unavailable("INCOMPLETE_TREE_OBJECTS"), historicalReceipts };
        }
        verifiedTrees.add(id);
      }
      const changes = treeDiff(run, pair.baseSha, pair.candidateSha);
      if (changes === null) return { ...unavailable("FULL_TREE_DIFF_UNAVAILABLE"), historicalReceipts };
      const ddl = hasDdl(run, pair.baseSha, pair.candidateSha, changes);
      if (ddl === null) return { ...unavailable("SOURCE_EFFECT_SCAN_UNAVAILABLE"), historicalReceipts };
      contents = { changes, ddl };
      collected.set(key, contents);
    }
    gitComparisons.push({ ...pair, ...contents });
  }
  const drift = checkRefs();
  return drift ? { ...drift, historicalReceipts } :
    { status: "VERIFIED", reason: "EXACT_LOCAL_GIT_TREES", comparisons: gitComparisons, historicalReceipts };
}
