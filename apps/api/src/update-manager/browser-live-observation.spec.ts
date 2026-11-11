import { describe, expect, it, vi } from "vitest";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";

// Test-only capability: production uses the collector's private WeakMap.
const proof = vi.hoisted(() => new WeakMap<object, string>());
const settingsProof = vi.hoisted(() => new WeakSet<object>());
vi.mock("./railway-oauth-transport", () => ({
  createRailwayOAuthTransport: () => async () => null,
  readTrustedActiveDeployments: async () => { throw new Error("NO_NETWORK"); },
  isTrustedRailwayReport: (value: object, id: string) => proof.get(value) === id,
  isTrustedDevtestWebSettings: (value: object) => settingsProof.has(value),
  readTrustedDevtestWebSettings: async () => { throw new Error("NO_NETWORK"); },
  readActiveDeployments: async () => { throw new Error("NO_NETWORK"); },
}));
import { createBrowserOAuth } from "./browser-oauth";
import { createLocalOAuthSession } from "./railway-oauth-local";

const id = "development-test";
const sample = () => ({ status: "UNKNOWN" as const, provenance: "UNVERIFIED" as const, authorizedToDeploy: false as const, observedAt: new Date().toISOString(), diagnostics: [], services: { api: { id: "11111111-1111-1111-1111-111111111111", sha: "a".repeat(40), state: "SUCCESS" }, web: { id: "22222222-2222-2222-2222-222222222222", sha: "b".repeat(40), state: "SUCCESS" } } });
function setup(value: ReturnType<typeof sample>, options: { valid?: () => boolean; expiry?: number; read?: () => Promise<ReturnType<typeof sample>>; settings?: () => Promise<unknown> } = {}) {
  const valid = options.valid ?? (() => true), expiry = options.expiry ?? Date.now() + 60_000;
  const fake = { begin: async () => ({ authorizationUrl: "synthetic", completed: Promise.resolve(true) }), close: async () => {}, isAuthenticated: () => valid(), expiresAt: () => valid() ? expiry : null, diagnostic: () => null, read: options.read ?? (async () => value), readSettings: options.settings ?? (async () => null) } as unknown as ReturnType<typeof createLocalOAuthSession>;
  return { oauth: createBrowserOAuth(() => fake), valid };
}

describe("browser live observation trust boundary", () => {
  it("projects only trusted session-bound override evidence, with capped freshness", async () => {
    const settings={status:'OBSERVED',observedAt:new Date().toISOString(),dockerfileOverride:'VERIFIED_EXPECTED',overrideDeploymentId:'22222222-2222-2222-2222-222222222222',overrideDeploymentSha:'b'.repeat(40),dockerfile:'UNSET',builder:'RAILPACK',preDeploy:'NONE',root:'ROOT',configFile:'EXPECTED_SERVICE_FILE',build:'UNKNOWN',start:'UNKNOWN'};
    settingsProof.add(settings);const {oauth,valid}=setup(sample(),{settings:async()=>settings});await oauth.begin(valid);await Promise.resolve();
    const result=await oauth.readWebSettings!(valid,Date.now()+10_000) as Record<string,unknown>;
    expect(result).toMatchObject({scope:'SERVICE_SETTINGS_AND_VERIFIED_OVERRIDE',source:'RAILWAY_OAUTH',provenance:'VERIFIED',targetId:id,serviceId:APPROVED_READ_ONLY_TARGETS[0]!.webServiceId,overrideDeploymentId:settings.overrideDeploymentId,overrideDeploymentSha:settings.overrideDeploymentSha,authorizedToDeploy:false});
    expect(Date.parse(result.expiresAt as string)-Date.now()).toBeLessThanOrEqual(10_000);oauth.close();
    const untrusted=setup(sample(),{settings:async()=>({...settings})});await untrusted.oauth.begin(untrusted.valid);await Promise.resolve();
    expect(await untrusted.oauth.readWebSettings!(untrusted.valid,Date.now()+10_000)).toBeNull();untrusted.oauth.close();
  });
  it("discards settings when the operator session changes during the provider request", async () => {
    let validNow=true,finish!:(v:unknown)=>void;const valid=()=>validNow;
    const pending=setup(sample(),{valid,settings:()=>new Promise(resolve=>{finish=resolve})});await pending.oauth.begin(valid);await Promise.resolve();
    const result=pending.oauth.readWebSettings!(valid,Date.now()+10_000);validNow=false;finish({});expect(await result).toBeNull();pending.oauth.close();
  });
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
