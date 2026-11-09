import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { request } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DevtestApprovalStore, readDevtestPendingOperations } from "./devtest-approval-store";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { createLocalStatusServer } from "./local-status-server";
const fixture = vi.hoisted(() => ({ github: null as unknown, railway: null as unknown }));
vi.mock("./github-candidate", () => ({ readVerifiedGitHubCandidate: async () => fixture.github, isTrustedGithubCandidate: (value: unknown) => value === fixture.github }));
vi.mock("./browser-oauth", () => ({ isTrustedBrowserObservation: (value: unknown) => value === fixture.railway }));
const t = APPROVED_READ_ONLY_TARGETS.find(x => x.id === "development-test")!, sha = "a".repeat(40), pass = "synthetic-operator-password-12345";
const servers: ReturnType<typeof createLocalStatusServer>[] = [];
afterEach(async () => { await Promise.all(servers.splice(0).map(s => new Promise<void>(resolve => s.close(() => resolve())))); });
async function setup(file: string) {
  const now = Date.now(), observedAt = new Date(now).toISOString(), expiresAt = new Date(now + 25000).toISOString();
  fixture.github = { status: "VERIFIED_SOURCE", repository: "BogdanCruceru/barrels-hub", ref: "refs/heads/codex/approval-no-self-20261030", sha, observedAt, expiresAt, approvedForRelease: false, authorizedToDeploy: false };
  fixture.railway = { instanceId: t.id, projectId: t.projectId, environmentId: t.environmentId, provenance: "VERIFIED", source: "RAILWAY_OAUTH", authorizedToDeploy: false, observedAt, expiresAt, services: { api: { serviceId: t.apiServiceId, id: "11111111-1111-1111-1111-111111111111", sha, state: "SUCCESS" }, web: { serviceId: t.webServiceId, id: "22222222-2222-2222-2222-222222222222", sha, state: "SUCCESS" } } };
  let connected = true;
  const oauth = { begin: async () => "", close: () => { connected = false; }, state: () => connected ? "CONNECTED" as const : "DISCONNECTED" as const, read: async () => fixture.railway };
  const server = createLocalStatusServer(pass, "synthetic", undefined, oauth, undefined, () => new DevtestApprovalStore(file), () => readDevtestPendingOperations(file)); servers.push(server);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve)); const a = server.address(); if (!a || typeof a === "string") throw Error(); const host = `127.0.0.1:${a.port}`;
  const send = (url: string, method: string, headers: Record<string,string> = {}) => new Promise<{ status: number; body: string; cookie: string }>((resolve, reject) => { const req = request({ hostname: "127.0.0.1", port: a.port, path: url, method, headers: { host, ...headers } }, res => { let body = ""; res.on("data", c => body += c); res.on("end", () => resolve({ status: res.statusCode!, body, cookie: res.headers["set-cookie"]?.[0]?.split(";")[0] ?? "" })); }); req.on("error", reject); req.end(); });
  const nav = { "sec-fetch-site": "none", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document", authorization: "Basic " + Buffer.from("operator:" + pass).toString("base64") };
  const cookie = (await send("/", "GET", nav)).cookie;
  // Local login invalidates any previous OAuth session; establish a new simulated one.
  connected = true;
  const get = (url: string) => send(url, "GET", { "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty", cookie });
  const post = (url: string) => send(url, "POST", { "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty", cookie, origin: `http://${host}`, "x-update-manager-request": "1", "content-length": "0" });
  const stop = async () => { await new Promise<void>(resolve => server.close(() => resolve())); const i=servers.indexOf(server); if(i>=0)servers.splice(i,1); };
  return { get, post, send, host, cookie, stop, disconnect: () => { connected = false; } };
}
describe("session-bound local approval", () => {
  it("finds unfinished operations after restart without restoring authority or repeating them", async () => {
    const file=join(mkdtempSync(join(process.cwd(),'.approval-restart-test-')),'journal.sqlite'), first=await setup(file);
    await first.get('/github-candidate'); await first.get('/live-status/development-test');
    const a=JSON.parse((await first.post('/devtest-approval?candidate='+sha)).body), url='/devtest-intent?candidate='+sha+'&approval='+a.id;
    const intent=JSON.parse((await first.post(url)).body);
    expect(JSON.parse((await first.get('/devtest-pending')).body)).toMatchObject({status:'AVAILABLE',operations:[{id:intent.id,state:'PREPARED_NOT_EXECUTED',sha}],authorizedToDeploy:false});
    await first.stop();
    const journal=new DevtestApprovalStore(file); journal.markUncertain(intent.id); journal.close();
    const second=await setup(file);
    expect((await second.send('/devtest-pending','GET',{ 'sec-fetch-site':'same-origin','sec-fetch-mode':'cors','sec-fetch-dest':'empty' })).status).toBe(401);
    expect(JSON.parse((await second.get('/devtest-pending')).body)).toMatchObject({status:'AVAILABLE',operations:[{id:intent.id,state:'RECONCILIATION_REQUIRED',sha}],authorizedToDeploy:false});
    expect((await second.post(url)).body).toBe('APPROVAL_INACTIVE');
    await second.get('/github-candidate');await second.get('/live-status/development-test');
    const next=JSON.parse((await second.post('/devtest-approval?candidate='+sha)).body);
    expect((await second.post('/devtest-intent?candidate='+sha+'&approval='+next.id)).status).toBe(409);
    expect(JSON.parse((await second.get('/devtest-pending')).body).operations[0].state).toBe('RECONCILIATION_REQUIRED');
  });
  it("compares only current session-bound authenticated DevTest observations", async () => {
    const s = await setup(join(mkdtempSync(join(process.cwd(), ".approval-session-test-")), "journal.sqlite"));
    const path = '/devtest-version-comparison?candidate='+sha;
    const workflow = '/devtest-workflow?candidate='+sha+'&scenario=success&intent=0';
    expect(JSON.parse((await s.get(workflow)).body).sourceEvidence.status).toBe('UNKNOWN');
    expect(JSON.parse((await s.get(path)).body)).toMatchObject({ status:'UNKNOWN', authorizedToDeploy:false });
    await s.get('/github-candidate'); await s.get('/live-status/development-test');
    expect(JSON.parse((await s.get(path)).body)).toMatchObject({ status:'NO_UPDATE_NECESSARY', authorizedToDeploy:false });
    expect(JSON.parse((await s.get(workflow)).body).sourceEvidence).toMatchObject({ status:'VERIFIED_SESSION_OBSERVATIONS', candidateSha:sha, apiSha:sha, webSha:sha, authorizedToDeploy:false });
    expect(JSON.parse((await s.get(workflow)).body).coordinator).toMatchObject({ verdict:'BLOCKED', authorizedToDeploy:false, evidence:{github:'VERIFIED',railway:'VERIFIED'}, networkRequest:'NOT_SENT' });
    (fixture.railway as { services: { api: { sha: string } } }).services.api.sha = 'b'.repeat(40);
    await s.get('/live-status/development-test');
    expect(JSON.parse((await s.get(path)).body).status).toBe('DIFFERENT_ORDER_UNKNOWN');
    expect(JSON.parse((await s.get('/devtest-version-comparison?candidate='+'b'.repeat(40))).body).status).toBe('UNKNOWN');
    const changed = JSON.parse((await s.get('/devtest-workflow?candidate='+'b'.repeat(40)+'&scenario=success&intent=0')).body); expect(changed.sourceEvidence.status).toBe('UNKNOWN'); expect(changed.coordinator.evidence.github).toBe('UNKNOWN');
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now()+30001);
    try { expect(JSON.parse((await s.get(path)).body).status).toBe('UNKNOWN'); expect(JSON.parse((await s.get(workflow)).body).sourceEvidence.status).toBe('UNKNOWN'); } finally { clock.mockRestore(); }
  });
  it("requires fresh evidence and prevents concurrent or restarted replay", async () => {
    const file = join(mkdtempSync(join(process.cwd(), ".approval-session-test-")), "journal.sqlite"), s = await setup(file);
    const context = JSON.parse((await s.get('/devtest-approval/context?candidate='+sha)).body);
    expect(context).toMatchObject({ repository: 'BogdanCruceru/barrels-hub', candidateSha: sha, target: t, action: 'DEPLOY_EXACT_SHA', authorizedToDeploy: false, stops: ['BACKUP_UNVERIFIED','RESTORE_UNVERIFIED','SCHEMA_UNVERIFIED','WEB_CONFIGURATION_UNVERIFIED'] });
    expect((await s.send('/devtest-approval/context?candidate='+sha,'GET',{ "sec-fetch-site":"same-origin", "sec-fetch-mode":"cors", "sec-fetch-dest":"empty" })).status).toBe(401);
    expect((await s.post('/devtest-approval?candidate='+sha)).body).toBe('FRESH_EVIDENCE_REQUIRED');
    await s.get('/github-candidate'); await s.get('/live-status/development-test');
    const approval = await s.post('/devtest-approval?candidate='+sha); expect(approval.status).toBe(200); const data = JSON.parse(approval.body);
    expect(data).toMatchObject({ state:'OPERATOR_APPROVAL_RECORDED', authorizedToDeploy:false, releaseVerdict:'BLOCKED' });
    const url = '/devtest-intent?candidate='+sha+'&approval='+data.id;
    const results = await Promise.all([s.post(url), s.post(url)]); expect(results.map(x=>x.status).sort()).toEqual([200,409]);
    const w = JSON.parse((await s.get('/devtest-workflow?candidate='+sha+'&scenario=success&intent=0')).body); expect(w.coordinator).toMatchObject({ intentState:'PREPARED_NOT_EXECUTED', evidence:{github:'VERIFIED',railway:'VERIFIED'}, authorizedToDeploy:false });
    await s.post('/logout'); expect((await s.get('/devtest-workflow?candidate='+sha+'&scenario=success&intent=0')).status).toBe(401);
    const again = await setup(file); expect((await again.post(url)).body).toBe('APPROVAL_INACTIVE');
  });
  it("rejects cross-origin and invalidates on evidence refresh", async () => {
    const s = await setup(join(mkdtempSync(join(process.cwd(), ".approval-session-test-")), "journal.sqlite"));
    expect((await s.send('/devtest-approval?candidate='+sha,'POST',{ "sec-fetch-site":"same-origin", "sec-fetch-mode":"cors", "sec-fetch-dest":"empty", cookie:s.cookie, origin:'https://evil.test', "x-update-manager-request":"1", "content-length":"0" })).status).toBe(403);
    await s.get('/github-candidate'); await s.get('/live-status/development-test'); const approval = JSON.parse((await s.post('/devtest-approval?candidate='+sha)).body);
    await s.get('/github-candidate'); expect((await s.post('/devtest-intent?candidate='+sha+'&approval='+approval.id)).body).toBe('APPROVAL_INACTIVE');
  });
  it("invalidates approval when the Railway session is lost", async () => {
    const s = await setup(join(mkdtempSync(join(process.cwd(), ".approval-session-test-")), "journal.sqlite"));
    await s.get('/github-candidate'); await s.get('/live-status/development-test');
    const approval = JSON.parse((await s.post('/devtest-approval?candidate='+sha)).body);
    s.disconnect();
    expect((await s.post('/devtest-intent?candidate='+sha+'&approval='+approval.id)).body).toBe('APPROVAL_INACTIVE');
  });
  it("revalidates against contradictory evidence before recording intent", async () => {
    const s = await setup(join(mkdtempSync(join(process.cwd(), ".approval-session-test-")), "journal.sqlite"));
    await s.get('/github-candidate'); await s.get('/live-status/development-test');
    const approval = JSON.parse((await s.post('/devtest-approval?candidate='+sha)).body);
    (fixture.railway as { services: { api: { sha: string } } }).services.api.sha = 'c'.repeat(40);
    const workflow = JSON.parse((await s.get('/devtest-workflow?candidate='+sha+'&scenario=success&intent=0')).body);
    expect(workflow.sourceEvidence.status).toBe('UNKNOWN'); expect(workflow.coordinator.evidence.railway).toBe('UNKNOWN');
    expect((await s.post('/devtest-intent?candidate='+sha+'&approval='+approval.id)).body).toBe('FRESH_EVIDENCE_REQUIRED');
  });
  it("blocks wrong target evidence and expired approvals", async () => {
    const s = await setup(join(mkdtempSync(join(process.cwd(), ".approval-session-test-")), "journal.sqlite"));
    await s.get('/github-candidate');
    (fixture.railway as { projectId: string }).projectId = 'wrong';
    await s.get('/live-status/development-test');
    expect((await s.post('/devtest-approval?candidate='+sha)).status).toBe(403);
    expect(JSON.parse((await s.get('/devtest-workflow?candidate='+sha+'&scenario=success&intent=0')).body).coordinator.evidence.railway).toBe('UNKNOWN');
    (fixture.railway as { projectId: string }).projectId = t.projectId;
    await s.get('/live-status/development-test');
    const approval = JSON.parse((await s.post('/devtest-approval?candidate='+sha)).body);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(approval.expiresAt) + 1);
    try { expect((await s.post('/devtest-intent?candidate='+sha+'&approval='+approval.id)).status).toBe(403); } finally { clock.mockRestore(); }
  });
});
