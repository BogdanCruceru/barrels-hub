import { beforeEach, describe, expect, it, vi } from "vitest";
const fixture = vi.hoisted(() => ({ mode: "valid", requests: 0, spawns: 0, paths: [] as string[] }));
vi.mock("node:child_process", async () => {
  const { EventEmitter } = await import("node:events"); const { PassThrough } = await import("node:stream");
  return { spawn: () => { fixture.spawns++; const child = new EventEmitter() as any; child.stdout = new PassThrough(); child.stdin = new PassThrough(); child.kill = () => {}; child.stdin.on("finish", () => { child.stdout.write("protocol=https\nhost=github.com\nusername=synthetic\npassword=synthetic-secret\n\n"); child.stdout.end(); setImmediate(() => child.emit("close", 0)); }); return child; } };
});
vi.mock("node:https", async () => {
  const { EventEmitter } = await import("node:events");
  return { request: (options: { path: string }, callback: (r: any) => void) => { const req = new EventEmitter() as any; req.destroy = () => req.emit("error", new Error("synthetic-secret")); req.end = () => setImmediate(() => {
    fixture.requests++; fixture.paths.push(options.path); if (fixture.mode === "network") { req.emit("error", new Error("synthetic-secret")); return; }
    const res = new EventEmitter() as any; res.statusCode = fixture.mode === "expired" ? 401 : 200; callback(res);
    const body = options.path.endsWith("barrels-hub") ? { id: fixture.mode === "wrong-repo" ? 1 : 1332089315, full_name: "BogdanCruceru/barrels-hub", private: true } : options.path.includes('/git/commits/') ? { sha: fixture.mode === 'wrong-commit' ? 'b'.repeat(40) : 'a'.repeat(40) } : { ref: options.path.includes('/heads/commercial/') ? 'refs/heads/commercial/v20-tls-release-20261105' : options.path.includes('/heads/client/') ? 'refs/heads/client/approval-safety-20261030' : 'refs/heads/codex/approval-no-self-20261030', object: { type: "commit", sha: fixture.mode === "moved" && fixture.requests === 4 ? "b".repeat(40) : "a".repeat(40) } };
    res.emit("data", Buffer.from(fixture.mode === "incomplete" ? "{}" : JSON.stringify(body))); res.emit("end");
  }); return req; } };
});
import { readVerifiedGitHubCandidate } from "./github-candidate";
beforeEach(() => { fixture.mode = "valid"; fixture.requests = 0; fixture.spawns = 0; fixture.paths = []; });
describe("fixed GitHub transport with mocks only", () => {
  it("verifies a stable private repository ref and never returns the credential", async () => {
    const r = await readVerifiedGitHubCandidate(); expect(r).toMatchObject({ status: "VERIFIED_SOURCE", sha: "a".repeat(40), approvedForRelease: false, authorizedToDeploy: false });
    expect(fixture.spawns).toBe(1); expect(fixture.requests).toBe(4); expect(fixture.paths[1]).toBe('/repos/BogdanCruceru/barrels-hub/git/ref/heads/codex/approval-no-self-20261030'); expect(fixture.paths[2]).toBe('/repos/BogdanCruceru/barrels-hub/git/commits/'+'a'.repeat(40)); expect(fixture.paths[1]).toBe(fixture.paths[3]); expect(JSON.stringify(r)).not.toContain("synthetic-secret");
  });
  it.each(["wrong-repo", "wrong-commit", "moved", "expired", "incomplete", "network"])("keeps %s UNKNOWN", async mode => {
    fixture.mode = mode; const r = await readVerifiedGitHubCandidate(); expect(r).toMatchObject({ status: "UNKNOWN", sha: null, approvedForRelease: false, authorizedToDeploy: false }); expect(JSON.stringify(r)).not.toContain("synthetic-secret");
  });
  it('verifies the approved Commercial ref and its exact commit through the authenticated transport', async () => {
    const r=await readVerifiedGitHubCandidate('commercial'); expect(r).toMatchObject({instanceId:'commercial',status:'VERIFIED_SOURCE',ref:'refs/heads/commercial/v20-tls-release-20261105',sha:'a'.repeat(40),approvedForRelease:false,authorizedToDeploy:false});
    expect(fixture.paths[1]).toBe('/repos/BogdanCruceru/barrels-hub/git/ref/heads/commercial/v20-tls-release-20261105'); expect(fixture.paths[3]).toBe(fixture.paths[1]); expect(fixture.requests).toBe(4);
  });
  it.each(['moved','wrong-repo','wrong-commit','expired','incomplete','network'])("keeps Commercial %s UNKNOWN", async mode => {
    fixture.mode=mode; expect(await readVerifiedGitHubCandidate('commercial')).toMatchObject({status:'UNKNOWN',sha:null,approvedForRelease:false,authorizedToDeploy:false});
  });
  it("verifies only the fixed Client Production ref", async () => {
    expect(await readVerifiedGitHubCandidate('client-production')).toMatchObject({instanceId:'client-production',status:'VERIFIED_SOURCE',ref:'refs/heads/client/approval-safety-20261030',sha:'a'.repeat(40),approvedForRelease:false,authorizedToDeploy:false});
    expect(fixture.paths[1]).toBe('/repos/BogdanCruceru/barrels-hub/git/ref/heads/client/approval-safety-20261030'); expect(fixture.paths[3]).toBe(fixture.paths[1]);
  });
  it.each(['moved','wrong-repo','wrong-commit','expired','incomplete','network'])("keeps Client Production %s UNKNOWN", async mode => {
    fixture.mode=mode; expect(await readVerifiedGitHubCandidate('client-production')).toMatchObject({status:'UNKNOWN',sha:null,approvedForRelease:false,authorizedToDeploy:false});
  });
});
