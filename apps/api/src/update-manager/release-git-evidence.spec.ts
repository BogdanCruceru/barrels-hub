import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import compact from "./fixtures/release-phase1/compact-chat-devtest.json";
import { runCli } from "./cli";
import { evaluateRelease } from "./release-evidence";
import { collectFromCheckout } from "./release-git-evidence";
import { type ReleaseManifest, type ReleaseMode } from "./release-manifest";

const current = "CURRENT_RELEASE_PREPARATION";
const restoredProfile = { origin: "LEGACY", version: 20 } as const;

function inGitFixture<T>(run: (fixture: ReturnType<typeof gitFixture>) => Promise<T> | T) {
  const parent = realpathSync(tmpdir());
  const root = mkdtempSync(join(parent, "um-phase11-git-"));
  function clean() {
    const resolved = realpathSync(root);
    if (!/^um-phase11-git-[a-zA-Z0-9]+$/.test(relative(parent, resolved))) throw Error("Unexpected test cleanup target");
    rmSync(resolved, { recursive: true, force: true });
  }
  return Promise.resolve().then(() => run(gitFixture(root))).finally(clean);
}

function gitFixture(root: string) {
  const executable = process.platform === "win32" ?
    join(process.env.ProgramFiles || "C:\\Program Files", "Git", "cmd", "git.exe") : "git";
  const git = (...args: string[]) => {
    const result = spawnSync(executable, ["-c", "user.name=Release Test", "-c", "user.email=synthetic@example.invalid",
      "-c", "commit.gpgsign=false", ...args], {
      cwd: root, encoding: "utf8", timeout: 10000, shell: false,
      env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0" },
    });
    if (result.status !== 0) throw Error("Local Git fixture setup failed");
    return result.stdout.trim();
  };
  const write = (path: string, value: string) => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, value);
  };
  const commit = (title: string) => {
    git("add", "--all");
    git("commit", "--quiet", "--no-gpg-sign", "-m", title);
    return git("rev-parse", "HEAD");
  };
  const track = (name: string, sha: string) => git("update-ref", "refs/remotes/origin/" + name, sha);
  git("init", "--quiet");
  git("remote", "add", "origin", "https://github.com/BogdanCruceru/barrels-hub.git");
  write("docs/README.md", "Baseline.");
  write("apps/api/src/database/schema-v20.ts", "export const version20 = 20;\n");
  write("apps/api/src/logic.ts", "export const result = 5;\n");
  const base = commit("Base");
  return { root, git, write, commit, track, base };
}

function manifest(base: string, sourceSha: string, ref = "candidate"): ReleaseManifest {
  const baseline = { apiSha: base, webSha: base, schema: restoredProfile };
  return {
    ...compact.manifest as ReleaseManifest,
    releaseId: "test-local-release", baseline, sourceSha, candidate: { ...baseline },
    ref: "refs/heads/" + ref, affectedServices: [], compatibilityProfile: "DOCS_REVIEW_V1",
    updateClass: "DOCUMENTATION_ONLY", recoveryProfile: "NONE", rollback: null, postChecks: [], evidenceRefs: {},
  };
}
const evaluate = (input: ReleaseManifest, checkout: string) => {
  const git = collectFromCheckout(input, current, checkout);
  return evaluateRelease(compact.registry, input, null, new Date("2026-12-02T12:00:00.000Z"), { git });
};
const stream = (input: unknown) => Readable.from([Buffer.from(JSON.stringify(input))]);

describe("offline read-only Git collector", () => {
  it("finds independent DDL in the changed initializer", () => inGitFixture(f => {
    f.write("apps/api/src/database/database-initialization.ts", "export const ddl = 'CREATE TABLE local_only (id integer)';\n");
    const sha = f.commit("initializer");
    f.track("candidate", sha);
    const input = manifest(f.base, sha);
    input.candidate.apiSha = sha;
    input.affectedServices = ["API"];
    input.updateClass = "API_ONLY";
    const source = collectFromCheckout(input, current, f.root);
    expect(source).toMatchObject({ status: "VERIFIED", comparisons: [{ service: "API", ddl: true }] });
    const result = evaluate(input, f.root);
    expect(result.release?.classification).toMatchObject({ updateClass: "PROTECTED_MIGRATION_OR_DATA_CHANGE", schemaRisk: true });
    expect(result.checks.find(check => check.id === "classification")?.status).toBe("BLOCKED");
    expect(JSON.stringify(result)).not.toContain("local_only");
  }));

  it("detects DDL inside a changed API file outside the database directory", () => inGitFixture(f => {
    f.write("apps/api/src/logic.ts", "export const result = 'CREATE TABLE ddl_in_logic (id integer)';\n");
    const sha = f.commit("embedded DDL");
    f.track("candidate", sha);
    const input = manifest(f.base, sha);
    input.candidate.apiSha = sha;
    input.affectedServices = ["API"];
    expect(collectFromCheckout(input, current, f.root).comparisons[0]?.ddl).toBe(true);
    expect(evaluate(input, f.root).release?.classification.schemaRisk).toBe(true);
  }));

  it("keeps a modified schema with migration null protected and requests rehearsal and ledger", () => inGitFixture(f => {
    f.write("apps/api/src/database/schema-v20.ts", "export const version20 = 20; // reviewed note\n");
    const sha = f.commit("schema review");
    f.track("candidate", sha);
    const input = manifest(f.base, sha);
    input.candidate.apiSha = sha;
    input.affectedServices = ["API"];
    input.updateClass = "PROTECTED_MIGRATION_OR_DATA_CHANGE";
    input.compatibilityProfile = "PROTECTED_REVIEW_V1";
    input.recoveryProfile = "PROTECTED_CHECKPOINT_V1";
    input.rollback = input.baseline;
    const result = evaluate(input, f.root);
    expect(result.release).toMatchObject({
      classification: { updateClass: "PROTECTED_MIGRATION_OR_DATA_CHANGE", schemaRisk: true },
      requiredCoverage: expect.arrayContaining(["MIGRATION_REHEARSAL", "SCHEMA_COMPATIBILITY"]),
      requiredPostChecks: expect.arrayContaining(["SCHEMA_LEDGER"]),
    });
    expect(result.checks.find(row => row.id === "migration_scope")?.status).toBe("UNKNOWN");
    expect(result.checks.find(row => row.id === "post_check_coverage")?.status).toBe("BLOCKED");
  }));

  it("retains rename source and destination and detects additions, modifications and deletions", () => inGitFixture(f => {
    renameSync(join(f.root, "apps/api/src/database/schema-v20.ts"), join(f.root, "docs/schema.md"));
    f.write("apps/web/src/display.ts", "export const view = 1;\n");
    f.write("docs/README.md", "Updated documentation.");
    const sha = f.commit("rename and update");
    f.track("candidate", sha);
    const input = manifest(f.base, sha);
    input.candidate.webSha = sha;
    input.affectedServices = ["WEB"];
    const observed = collectFromCheckout(input, current, f.root);
    expect(observed.comparisons[0]?.changes).toEqual(expect.arrayContaining([
      { status: "R", previousPath: "apps/api/src/database/schema-v20.ts", path: "docs/schema.md" },
      { status: "A", path: "apps/web/src/display.ts" },
      { status: "M", path: "docs/README.md" },
    ]));
    expect(evaluate(input, f.root).release?.classification.schemaRisk).toBe(true);
    f.git("rm", "--quiet", "apps/api/src/logic.ts");
    const second = f.commit("delete");
    f.track("candidate", second);
    input.sourceSha = second;
    input.candidate.webSha = second;
    expect(collectFromCheckout(input, current, f.root).comparisons[0]?.changes).toContainEqual({ status: "D", path: "apps/api/src/logic.ts" });
  }));

  it("leaves classification UNKNOWN if an unchanged blob is missing from either tree", () => inGitFixture(f => {
    f.write("docs/README.md", "Updated documentation.");
    const sha = f.commit("Docs");
    f.track("candidate", sha);
    const blob = f.git("rev-parse", sha + ":apps/api/src/logic.ts");
    if (!/^[a-f0-9]{40}$/.test(blob)) throw Error("Unexpected synthetic blob identity");
    const objects = join(f.root, ".git", "objects");
    const item = realpathSync(join(objects, blob.slice(0, 2), blob.slice(2)));
    if (!/^[a-f0-9]{2}[\\/][a-f0-9]{38}$/.test(relative(realpathSync(objects), item))) {
      throw Error("Unexpected synthetic blob path");
    }
    unlinkSync(item);
    const input = manifest(f.base, sha);
    expect(collectFromCheckout(input, current, f.root)).toMatchObject({
      status: "UNKNOWN", reason: "INCOMPLETE_TREE_OBJECTS",
    });
    expect(evaluate(input, f.root).release?.classification.updateClass).toBe("UNKNOWN");
  }));

  it("independently binds both candidates to explicit origin refs", () => inGitFixture(f => {
    f.write("apps/api/src/logic.ts", "export const result = 6;\n");
    const apiSha = f.commit("API");
    f.track("candidate-api", apiSha);
    f.git("checkout", "--quiet", "--detach", f.base);
    f.write("apps/web/src/display.ts", "export const view = 2;\n");
    const webSha = f.commit("Web");
    f.track("candidate", webSha);
    const input = manifest(f.base, webSha);
    input.candidate = { ...input.candidate, apiSha, webSha };
    input.affectedServices = ["API", "WEB"];
    input.serviceRefs = { API: "refs/heads/candidate-api" };
    expect(collectFromCheckout(input, current, f.root)).toMatchObject({
      status: "VERIFIED", comparisons: [{ service: "API", candidateSha: apiSha }, { service: "WEB", candidateSha: webSha }],
    });
    input.serviceRefs.API = "refs/heads/candidate";
    expect(collectFromCheckout(input, current, f.root)).toMatchObject({
      status: "BLOCKED", reason: "SERVICE_SHA_HAS_NO_MATCHING_REF",
    });
  }));
});

describe("v2 CLI exit and output contract", () => {
  it("returns 0 for verified documentation-only offline checks and 1 when the independent ref is absent", () => inGitFixture(async f => {
    f.write("docs/README.md", "Documentation update.");
    const sha = f.commit("Docs");
    f.track("candidate", sha);
    const candidate = manifest(f.base, sha);
    const payload = { registry: compact.registry, manifest: candidate, evidence: null };
    const collect = (item: ReleaseManifest, mode: ReleaseMode) => collectFromCheckout(item, mode, f.root);
    const ok = await runCli([], stream(payload), collect);
    expect(ok.code).toBe(0);
    expect(JSON.parse(ok.output)).toMatchObject({
      result: "CHECKS_PASSED", mode: current, status: "PASS", execution: "NOT_EXECUTED", authorizedToDeploy: false, liveEligibility: "NOT_EVALUATED",
    });
    candidate.ref = "refs/heads/only-local";
    f.git("update-ref", "refs/heads/only-local", sha);
    const unknown = await runCli(["--v2"], stream(payload), collect);
    expect(unknown.code).toBe(1);
    expect(JSON.parse(unknown.output)).toMatchObject({ result: "CHECKS_UNMET", status: "UNKNOWN", authorizedToDeploy: false });
  }));

  it("returns 2 for invalid input and 3 for internal errors in JSON and Markdown, without leaking data", async () => {
    const payload = { registry: compact.registry, manifest: compact.manifest, evidence: compact.evidence };
    const failing = () => { throw Error("PRIVATE_SYNTHETIC_CAUSE"); };
    for (const flags of [["--v2"], ["--v2", "--markdown", "--historical-replay"]]) {
      const bad = await runCli(flags, Readable.from([Buffer.from("invalid secret input")]), failing);
      const err = await runCli(flags, stream(payload), failing);
      expect(bad.code).toBe(2);
      expect(err.code).toBe(3);
      expect(bad.output).toContain("INPUT_INVALID");
      expect(err.output).toContain("INTERNAL_ERROR");
      expect(err.output).toContain("NOT_EXECUTED");
      expect(bad.output).not.toContain("invalid secret input");
      expect(err.output).not.toContain("PRIVATE_SYNTHETIC_CAUSE");
      if (flags.includes("--markdown")) {
        expect(err.output).toMatch(/^# Raport de release offline/);
        expect(bad.output).toMatch(/^# Raport de release offline/);
      } else {
        expect(JSON.parse(bad.output)).toMatchObject({ authorizedToDeploy: false, execution: "NOT_EXECUTED", liveEligibility: "NOT_EVALUATED" });
        expect(JSON.parse(err.output)).toMatchObject({ authorizedToDeploy: false, execution: "NOT_EXECUTED", liveEligibility: "NOT_EVALUATED" });
      }
    }
    const differentRepo = await runCli(["--v2"], stream({ ...payload, repositoryPath: "C:\\untrusted" }), failing);
    expect(differentRepo.code).toBe(2);
    expect(differentRepo.output).not.toContain("untrusted");
  });
});
