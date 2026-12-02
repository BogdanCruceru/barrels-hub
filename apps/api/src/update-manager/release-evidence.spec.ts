import { describe, expect, it } from "vitest";
import compact from "./fixtures/release-phase1/compact-chat-devtest.json";
import commercial from "./fixtures/release-phase1/release-b-commercial.json";
import { classifyRelease, type Comparison } from "./release-classification";
import { evaluateRelease } from "./release-evidence";
import { releaseDigest } from "./release-manifest";

const now = new Date("2026-12-02T11:30:00.000Z");
const api = "a".repeat(40);
const web = "b".repeat(40);
type FixtureEvidence = typeof compact.evidence;
type Receipt = Omit<FixtureEvidence["receipts"][number], "expiresAt"> & { expiresAt: string | null };
type Fixture = Omit<typeof compact, "evidence"> & {
  evidence: Omit<FixtureEvidence, "receipts"> & { receipts: Receipt[] };
};
const clone = (): Fixture => structuredClone(compact);

function receipt(input: Fixture, kind: string): Receipt {
  const match = input.evidence.receipts.find(row => row.kind === kind);
  if (!match) throw Error("Missing test receipt " + kind);
  return match;
}
function resign(item: Receipt) {
  const { digest: ignored, ...payload } = item;
  item.digest = releaseDigest(payload);
}
function reseal(input: Fixture) {
  const manifestDigest = releaseDigest(input.manifest);
  const { repository, ref, sourceSha, targetId, baseline, candidate } = input.manifest;
  input.evidence.binding = { manifestDigest, repository, ref, sourceSha, targetId, baseline, candidate };
  for (const item of input.evidence.receipts) {
    item.manifestDigest = manifestDigest;
    resign(item);
  }
}
function report(input: Fixture = clone()) {
  return evaluateRelease(input.registry, input.manifest, input.evidence, now);
}
function comparison(paths: string[], status: Comparison["changes"][number]["status"] = "M"): Comparison[] {
  return [{ baseSha: api, candidateSha: web, changes: paths.map(path => ({ path, status })) }];
}

describe("historical offline replays", () => {
  it.each([
    [compact, "WEB_ONLY", "NOT_EXECUTED", { passed: 18, total: 18 }],
    [commercial, "PROTECTED_MIGRATION_OR_DATA_CHANGE", "PASS", { passed: 26, total: 26 }],
  ] as const)("validates the recorded case %# without live authority", (input, scope, migration, acceptance) => {
    const result = evaluateRelease(input.registry, input.manifest, input.evidence, now);
    expect(result.errors).toBeUndefined();
    expect(result.release?.classification.updateClass).toBe(scope);
    expect(result.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "target", status: "PASS" }),
      expect.objectContaining({ id: "classification", status: "PASS" }),
      expect.objectContaining({ id: "schema", status: "PASS" }),
      expect.objectContaining({ id: "deployment_receipt", status: "PASS" }),
      expect.objectContaining({ id: "provider_authenticity", status: "NOT_EXECUTED" }),
      expect.objectContaining({ id: "execution_authorization", status: "BLOCKED" }),
    ]));
    expect(result.evidence?.find(row => row.stage === "migration")?.recordedOutcome).toBe(migration);
    expect(result.evidence?.find(row => row.stage === "physicalAcceptance")?.details).toEqual(acceptance);
    expect(result.status).toBe("BLOCKED");
    expect(result.execution).toBe("NOT_EXECUTED");
    expect(result.authorizedToDeploy).toBe(false);
  });

  it("keeps historical coverage gaps even when the recorded outcome is PASS", () => {
    const result = evaluateRelease(commercial.registry, commercial.manifest, commercial.evidence, now);
    expect(result.checks.find(row => row.id === "compatibility_coverage")?.status).toBe("BLOCKED");
    expect(result.checks.find(row => row.id === "post_check_coverage")?.status).toBe("BLOCKED");
    expect(result.evidence?.find(row => row.stage === "compatibility")?.recordedOutcome).toBe("PASS");
    expect(result.evidence?.find(row => row.stage === "authorization")?.recordedOutcome).toBeNull();
    expect(result.evidence?.find(row => row.stage === "recovery")?.details).toMatchObject({
      databaseDatasets: 64, privateObjects: 4,
    });
  });
});

describe("offline identity, policy and integrity", () => {
  it("accepts a complete manifest with independent evidence missing", () => {
    const result = evaluateRelease(compact.registry, compact.manifest, null, now);
    expect(result.errors).toBeUndefined();
    expect(result.release?.classification.updateClass).toBe("UNKNOWN");
    expect(result.evidence?.every(row => row.status === "UNKNOWN" && row.recordedOutcome === null)).toBe(true);
    expect(result.execution).toBe("NOT_EXECUTED");
    expect(result.authorizedToDeploy).toBe(false);
  });

  it("validates the reusable v2 shape and rejects executable fields without echo", () => {
    const { title: omitted, ...incomplete } = compact.manifest;
    expect(evaluateRelease(compact.registry, incomplete, null, now).errors).toContain("manifest_invalid");
    const result = evaluateRelease(compact.registry, {
      ...compact.manifest, command: "untrusted-example",
    }, null, now);
    expect(result.errors).toContain("manifest_invalid");
    expect(JSON.stringify(result)).not.toContain("untrusted-example");
    expect(evaluateRelease(compact.registry, {
      ...compact.manifest, rollback: { ...compact.manifest.rollback, url: "https://example.invalid" },
    }, null, now).errors).toContain("manifest_invalid");
  });

  it.each([
    ["candidate", (input: Fixture) => { input.evidence.binding.candidate.webSha = web; }],
    ["baseline", (input: Fixture) => { input.evidence.binding.baseline.apiSha = api; }],
    ["target", (input: Fixture) => { input.evidence.binding.targetId = "client-production"; }],
    ["schema", (input: Fixture) => { input.evidence.binding.baseline.schema.version = 22; }],
  ] as const)("blocks a different %s in the evidence bundle", (_, mutate) => {
    const input = clone();
    mutate(input);
    const result = report(input);
    expect(result.checks.find(row => row.id === "evidence_binding")?.status).toBe("BLOCKED");
    expect(result.evidence?.find(row => row.stage === "deployment")?.recordedOutcome).toBeNull();
  });

  it("checks source and SHA binding on each receipt even if it is rehashed", () => {
    const input = clone();
    const wrong = receipt(input, "compatibility");
    wrong.sourceSha = api;
    resign(wrong);
    expect(report(input).evidence?.find(row => row.stage === wrong.kind)?.status).toBe("BLOCKED");
  });

  it("rejects a rehashed comparison against a different baseline", () => {
    const input = clone();
    const changes = receipt(input, "changes");
    const diff = changes.data?.comparisons?.[0];
    if (!diff) throw Error("Missing comparison");
    diff.baseSha = api;
    changes.provenance.sha256 = releaseDigest(changes.data);
    resign(changes);
    const result = report(input);
    expect(result.evidence?.find(row => row.stage === "changes")?.status).toBe("BLOCKED");
    expect(result.release?.classification.updateClass).toBe("UNKNOWN");
  });

  it("checks approved registry IDs independently of the manifest bundle", () => {
    const input = clone();
    input.registry.instances[0]!.apiServiceId = "33333333-3333-4333-8333-333333333333";
    expect(report(input).checks.find(row => row.id === "target")?.status).toBe("BLOCKED");
  });

  it("blocks incompatible schema and incompatible post-commit rollback", () => {
    const input = clone();
    input.manifest.candidate.schema.version = 24;
    reseal(input);
    const result = report(input);
    expect(result.checks.find(row => row.id === "schema")?.status).toBe("BLOCKED");
    expect(result.checks.find(row => row.id === "rollback_schema")?.status).toBe("BLOCKED");
  });

  it("blocks an unapproved profile and independently detects a wrong declared class", () => {
    const input = clone();
    input.manifest.compatibilityProfile = "UNAPPROVED";
    expect(report(input).errors).toContain("manifest_invalid");
    input.manifest.compatibilityProfile = "API_REVIEW_V1";
    input.manifest.updateClass = "API_ONLY";
    reseal(input);
    const result = report(input);
    expect(result.release?.classification.updateClass).toBe("WEB_ONLY");
    expect(result.checks.find(row => row.id === "classification")?.status).toBe("BLOCKED");
    expect(result.checks.find(row => row.id === "compatibility_profile")?.status).toBe("BLOCKED");
  });

  it("separates expiry, absent freshness and receipt byte integrity", () => {
    const input = clone();
    const compat = receipt(input, "compatibility");
    compat.provenance.kind = "LOCAL_ARTIFACT";
    compat.observedAt = "2026-11-29T11:00:00.000Z";
    compat.expiresAt = "2026-11-30T11:00:00.000Z";
    resign(compat);
    const verify = () => report(input).evidence?.find(row => row.stage === "compatibility");
    expect(verify()).toMatchObject({ status: "BLOCKED", message: "Receipt has expired." });
    compat.expiresAt = null;
    resign(compat);
    expect(verify()).toMatchObject({ status: "BLOCKED", message: "Freshness required for this evidence window." });
    compat.outcome = "UNKNOWN";
    expect(verify()).toMatchObject({ status: "BLOCKED", message: "Receipt digest differs." });
  });

  it("canonicalizes object keys but preserves ordered arrays", () => {
    expect(releaseDigest({ a: true, b: [1, 2] })).toBe(releaseDigest({ b: [1, 2], a: true }));
    expect(releaseDigest({ b: [1, 2] })).not.toBe(releaseDigest({ b: [2, 1] }));
  });
});

describe("classification from the exact diff inventory and reviewed effects", () => {
  it.each([
    [["docs/README.md"], "DOCUMENTATION_ONLY"],
    [["apps/web/src/styles.css", "docs/README.md"], "WEB_ONLY"],
    [["apps/api/src/service.ts"], "API_ONLY"],
    [["packages/contracts/src/types.ts"], "API_AND_WEB"],
    [["apps/api/src/database/schema-v24.ts"], "PROTECTED_MIGRATION_OR_DATA_CHANGE"],
    [["apps/web/src/main.tsx", "config/outside.json"], "UNKNOWN"],
    [["docs/custom-script.sh"], "UNKNOWN"],
  ])("classifies %j conservatively", (paths, scope) => {
    expect(classifyRelease(comparison(paths), []).updateClass).toBe(scope);
  });

  it("records effects on stable schema and protects reviewed data changes", () => {
    const stable = classifyRelease(comparison(["apps/web/src/pwa-handoff.ts", "apps/web/src/LoginPage.tsx"]), []);
    expect(stable).toMatchObject({ updateClass: "WEB_ONLY", effects: ["AUTHENTICATION", "PWA"] });
    expect(classifyRelease(comparison(["apps/api/src/logic.ts"]), ["DATA_CHANGE"]).updateClass)
      .toBe("PROTECTED_MIGRATION_OR_DATA_CHANGE");
    expect(classifyRelease(comparison(["docs/README.md"], "T"), []).updateClass).toBe("UNKNOWN");
  });
});
