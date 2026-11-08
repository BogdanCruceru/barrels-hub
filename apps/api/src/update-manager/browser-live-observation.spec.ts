import { describe, expect, it, vi } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";

// Test-only capability: production uses the collector's private WeakMap.
const proof = vi.hoisted(() => new WeakMap<object, string>());
vi.mock("./railway-oauth-transport", () => ({
  createRailwayOAuthTransport: () => async () => null,
  readTrustedActiveDeployments: async () => { throw new Error("NO_NETWORK"); },
  isTrustedRailwayReport: (value: object, id: string) => proof.get(value) === id,
  readActiveDeployments: async () => { throw new Error("NO_NETWORK"); },
}));
import { createBrowserOAuth } from "./browser-oauth";
import { createLocalOAuthSession } from "./railway-oauth-local";

const id = "development-test";
const sample = () => ({ status: "UNKNOWN" as const, provenance: "UNVERIFIED" as const, authorizedToDeploy: false as const, observedAt: new Date().toISOString(), diagnostics: [], services: { api: { id: "11111111-1111-1111-1111-111111111111", sha: "a".repeat(40), state: "SUCCESS" }, web: { id: "22222222-2222-2222-2222-222222222222", sha: "b".repeat(40), state: "SUCCESS" } } });
function setup(value: ReturnType<typeof sample>, options: { valid?: () => boolean; expiry?: number; read?: () => Promise<ReturnType<typeof sample>> } = {}) {
  const valid = options.valid ?? (() => true), expiry = options.expiry ?? Date.now() + 60_000;
  const fake = { begin: async () => ({ authorizationUrl: "synthetic", completed: Promise.resolve(true) }), close: async () => {}, isAuthenticated: () => valid(), expiresAt: () => valid() ? expiry : null, diagnostic: () => null, read: options.read ?? (async () => value) } as unknown as ReturnType<typeof createLocalOAuthSession>;
  return { oauth: createBrowserOAuth(() => fake), valid };
}

describe("browser live observation trust boundary", () => {
  it("projects only a fresh marked result for its exact target and caps its lifetime", async () => {
    const row = sample(); proof.set(row, id); const { oauth, valid } = setup(row); await oauth.begin(valid); await Promise.resolve();
    const result = await oauth.read(id, valid, Date.now() + 10_000) as Record<string, unknown>;
    expect(result).toMatchObject({ instanceId: id, provenance: "VERIFIED", source: "RAILWAY_OAUTH", authorizedToDeploy: false, projectId: APPROVED_READ_ONLY_TARGETS.find(t => t.id === id)!.projectId, services: { api: { sha: "a".repeat(40) }, web: { sha: "b".repeat(40) } } });
    expect(Date.parse(result.expiresAt as string) - Date.now()).toBeLessThanOrEqual(10_000); oauth.close();
  });
  it("rejects missing proof, wrong targets, stale or incomplete results", async () => {
    for (const scenario of ["unmarked", "wrong-target", "stale", "missing"]) {
      const row = sample(); if (scenario !== "unmarked") proof.set(row, scenario === "wrong-target" ? "commercial" : id);
      if (scenario === "stale") row.observedAt = new Date(Date.now() - 31_000).toISOString();
      if (scenario === "missing") (row.services as { api: unknown }).api = null;
      const { oauth, valid } = setup(row); await oauth.begin(valid); await Promise.resolve();
      expect(await oauth.read(id, valid, Date.now() + 60_000)).toMatchObject({ provenance: "UNVERIFIED", status: "UNKNOWN", services: { api: null, web: null }, authorizedToDeploy: false });
      expect(await oauth.read("not-approved", valid, Date.now() + 60_000)).toMatchObject({ provenance: "UNVERIFIED" }); oauth.close();
    }
  });
  it("fails closed for transport errors and session replacement during a read", async () => {
    const row = sample(); proof.set(row, id); let validNow = true; const valid = () => validNow;
    let finish!: (v: ReturnType<typeof sample>) => void;
    const pending = setup(row, { valid, read: () => new Promise(resolve => { finish = resolve; }) });
    await pending.oauth.begin(valid); await Promise.resolve(); const result = pending.oauth.read(id, valid, Date.now() + 60_000); validNow = false; finish(row);
    expect(await result).toMatchObject({ provenance: "UNVERIFIED", status: "UNKNOWN" }); pending.oauth.close();
    const failure = setup(row, { read: async () => { throw new Error("synthetic-private"); } }); await failure.oauth.begin(failure.valid); await Promise.resolve();
    const unknown = await failure.oauth.read(id, failure.valid, Date.now() + 60_000); expect(unknown).toMatchObject({ provenance: "UNVERIFIED", status: "UNKNOWN" }); expect(JSON.stringify(unknown)).not.toContain("synthetic-private"); failure.oauth.close();
  });
});
