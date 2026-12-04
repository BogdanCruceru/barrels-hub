import { mkdtempSync, rmSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { approvedWebOnlyTarget, catalogSourceForTarget } from "./approved-read-only-targets";
import { CLIENT_IPHONE } from "./client-iphone-policy";
import { COMMERCIAL_IPHONE } from "./commercial-iphone-preparation";
import { DevtestApprovalStore, readDevtestPendingOperations } from "./devtest-approval-store";
import { createLocalStatusServer, type LiveOptions } from "./local-status-server";
import { createOperationalReleaseCatalog } from "./operational-release-catalog";
import { makeCatalogFixture } from "./release-catalog-fixtures";

const f = vi.hoisted(() => ({ github: {} as any, batch: {} as any, diff: {} as any, smoke: {} as any,
  authenticated: {} as any, trusted: new WeakSet<object>(), sends: 0, tokenReads: 0, appReads: 0, uncertain: false }));
const sealed = (value: object) => { f.trusted.add(value); return value; };
vi.mock("./github-candidate", () => ({
  isTrustedGithubCandidate: (value: object) => f.trusted.has(value), isTrustedDevtestWebDiff: (value: object) => f.trusted.has(value),
  isTrustedWebOnlyDiff: (value: object) => f.trusted.has(value), readVerifiedGitHubCandidate: async () => f.github,
  readVerifiedWebOnlyDiff: async () => f.diff,
}));
vi.mock("./backup-recovery-evidence", () => ({ collectKnownDevtestChecksum: async () => null }));
vi.mock("./github-compatibility-evidence", () => ({ isTrustedGitHubCompatibility: (value: object) => f.trusted.has(value) }));
vi.mock("./browser-oauth", () => ({
  isTrustedBrowserObservation: (value: any, id: string) => f.trusted.has(value) && value.instanceId === id,
  isTrustedBrowserWebHistory: (value: object) => f.trusted.has(value),
  isTrustedBrowserSavedConfiguration: (value: object) => f.trusted.has(value),
  collectDevtestProjectObservations: async (token: string, _purpose: string, _check: boolean, id: string) => {
    expect(token).toBe("synthetic-" + id);
    expect(f.batch.railway.instanceId).toBe(id);
    return f.batch;
  },
}));
vi.mock("./https-health-collector", async original => ({
  ...await original<typeof import("./https-health-collector")>(),
  collectWebOnlySmoke: async () => f.smoke, collectAuthenticatedWebSmoke: async () => f.authenticated,
  isTrustedDevtestWebSmoke: (value: object) => f.trusted.has(value),
  isTrustedAuthenticatedWebSmoke: (value: object) => f.trusted.has(value),
}));
const receipt = "33333333-3333-4333-8333-333333333333";
vi.mock("./railway-exact-sha-http", async original => ({
  ...await original<typeof import("./railway-exact-sha-http")>(),
  dispatchWebOnlyExactSha: async (target: { targetId: string; sha: string }, credential: () => Promise<string>, claim: () => Promise<boolean>) => {
    expect(target.targetId).toBe(f.batch.railway.instanceId);
    expect(target.sha).toBe(f.github.sha);
    expect(await credential()).toBe("synthetic-" + target.targetId);
    if (!await claim()) return { reason: "NOT_SENT", deploymentId: null };
    f.sends++;
    return { reason: "ACCEPTED_UNVERIFIED", deploymentId: f.uncertain ? null : receipt };
  },
}));
const roots: string[] = [], servers = new Set<ReturnType<typeof createLocalStatusServer>>();
async function close(server: ReturnType<typeof createLocalStatusServer>) {
  await new Promise<void>(resolve => server.close(() => resolve()));
  servers.delete(server);
}
afterEach(async () => {
  vi.useRealTimers();
  await Promise.all([...servers].map(close));
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

async function setup(id: "commercial" | "client-production", file: string) {
  const target = approvedWebOnlyTarget(id)!, { selection, ref } = catalogSourceForTarget(id)!;
  const profile = id === "commercial" ? COMMERCIAL_IPHONE : CLIENT_IPHONE;
  const apiId = "apiId" in profile ? profile.apiId : "11111111-1111-4111-8111-111111111111";
  const webId = "webId" in profile ? profile.webId : "22222222-2222-4222-8222-222222222222";
  const observedAt = new Date(Date.now() - 3).toISOString();
  const scope = { targetId: id, projectId: target.projectId, environmentId: target.environmentId,
    source: "RAILWAY_PROJECT_TOKEN", provenance: "VERIFIED", authorizedToDeploy: false, observedAt };
  const manifest = makeCatalogFixture("first").manifest;
  Object.assign(manifest, { targetId: id, ref, sourceSha: profile.candidate });
  manifest.baseline = { ...manifest.baseline, apiSha: profile.baseline, webSha: profile.baseline };
  manifest.candidate = { ...manifest.baseline, webSha: profile.candidate };
  manifest.rollback = manifest.baseline;
  manifest.evidenceRefs.compatibility = "github-actions-42";
  f.github = sealed({ instanceId: id, repository: "BogdanCruceru/barrels-hub", ref, sha: profile.candidate,
    observedAt, status: "VERIFIED_SOURCE", approvedForRelease: false, authorizedToDeploy: false });
  f.diff = sealed({ ...scope, ref, status: "WEB_FILES_ONLY", source: "GITHUB_API", baseSha: profile.baseline,
    candidateSha: profile.candidate, apiServiceId: target.apiServiceId, webServiceId: target.webServiceId,
    clientIphone: id === "client-production", commercialIphone: id === "commercial", reviewedCiFiles: 0,
    reviewedBuildInputs: "MATCH", apiSourceParity: "MATCH", apiSourceSha: profile.baseline, apiSourceDeploymentId: apiId,
    compatibility: sealed({ status: "VERIFIED", candidateRef: ref, candidateSha: profile.candidate,
      apiSha: profile.baseline, coverage: ["CSS_ONLY"], runId: 42 }) });
  f.batch = {
    railway: sealed({ ...scope, instanceId: id, services: {
      api: { id: apiId, serviceId: target.apiServiceId, sha: profile.baseline, state: "SUCCESS" },
      web: { id: webId, serviceId: target.webServiceId, sha: profile.baseline, state: "SUCCESS" },
    } }),
    history: sealed({ ...scope, serviceId: target.webServiceId, historyCoverage: "ORDERED_PREFIX",
      current: { id: webId, sha: profile.baseline, canRollback: true }, recent: [] }),
    savedConfiguration: sealed({ ...scope, serviceId: target.webServiceId, status: "MATCH", staged: "EMPTY", reasons: [],
      apiDeploymentId: apiId, apiSha: profile.baseline, webDeploymentId: webId, webSha: profile.baseline,
      configurationDigest: "a".repeat(64) }),
  };
  f.smoke = sealed({ ...scope, expiresAt: observedAt, status: "PUBLIC_WEB_SMOKE_OK", source: "FIXED_HTTPS_TLS" });
  const control = {
    acquireExisting: async () => { f.tokenReads++; return "synthetic-" + id; },
    acquire: async () => { throw Error("PROMPT_NOT_ALLOWED"); },
    replace: async () => { throw Error("PROMPT_NOT_ALLOWED"); }, remove: async () => { throw Error("REMOVE_NOT_ALLOWED"); },
  };
  const instance: LiveOptions = { enabled: true, clientIphone: true, commercialIphone: true, projectCredentials: control,
    projectCredentialCheck: async () => {}, appSession: async () => { f.appReads++; return { token: "synthetic", userId: "synthetic" }; } };
  const devtest = { ...control, acquireExisting: async () => { throw Error("WRONG_TARGET"); } };
  const live: LiveOptions = { enabled: true, devtestProjectWeb: true, projectCredentials: devtest,
    ...(id === "commercial" ? { commercial: instance } : { client: instance }) };
  const catalog = createOperationalReleaseCatalog(async location => ({ ...location, revision: "f".repeat(40),
    contents: JSON.stringify({ version: 1, offers: [{ id: manifest.releaseId, manifest }] }) }));
  const password = "A".repeat(43);
  const server = createLocalStatusServer(password, "<html>Synthetic</html>", undefined, undefined, { strong: true },
    () => new DevtestApprovalStore(file, { newVersion: 5 }), () => readDevtestPendingOperations(file), undefined, live, undefined, catalog);
  servers.add(server);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw Error("BIND_FAILED");
  const origin = "http://127.0.0.1:" + address.port;
  const raw = (path: string, method: string, headers: Record<string, string>) => new Promise<{
    status: number; data: any; cookie: string;
  }>((resolve, reject) => {
    const req = request(origin + path, { method, headers }, res => {
      let body = "";
      res.setEncoding("utf8").on("data", chunk => { body += chunk; });
      res.on("end", () => resolve({ status: res.statusCode!, data: res.headers["content-type"]?.includes("json") ? JSON.parse(body) : body,
        cookie: res.headers["set-cookie"]?.[0]?.split(";")[0] ?? "" }));
    });
    req.on("error", reject).end();
  });
  const login = await raw("/", "GET", { authorization: "Basic " + Buffer.from("operator:" + password).toString("base64"),
    "sec-fetch-site": "none", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" });
  expect(login.status).toBe(200);
  const send = (path: string, method = "GET", headers: Record<string, string> = {}) => raw(path, method, {
    "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty", cookie: login.cookie,
    ...(method === "POST" ? { origin, "x-update-manager-request": "1", "content-length": "0" } : {}), ...headers,
  });
  return { send, server, apiId, webId, profile, selection };
}

it.each(["commercial", "client-production"] as const)("scopes approval, proof and restart reconciliation to %s", async id => {
  const root = mkdtempSync(join(tmpdir(), "web-catalog-"));
  roots.push(root);
  const file = join(root, "lab.sqlite");
  f.sends = f.tokenReads = f.appReads = 0;
  f.uncertain = false;
  const first = await setup(id, file);
  const list = await first.send("/release-catalog-operational?target=" + id);
  expect(list.data.offers).toHaveLength(1);
  const other = await first.send("/release-catalog-operational?target=development-test");
  expect(other.data.offers).toHaveLength(0);
  const path = "/web-only-oneclick?offer=" + list.data.offers[0].id;
  f.diff.compatibility.candidateRef = "refs/heads/codex/devtest-css-pilot";
  expect((await first.send(path)).data).toMatchObject({ ready: false, reason: "CATALOG_CI_EVIDENCE_MISMATCH" });
  f.diff.compatibility.candidateRef = first.profile.ref;
  f.batch.history.current.canRollback = false;
  expect((await first.send(path)).data).toMatchObject({ ready: false, stops: expect.arrayContaining(["WEB_ROLLBACK_UNVERIFIED"]) });
  f.batch.history.current.canRollback = true;
  const review = (await first.send(path)).data;
  expect(review).toMatchObject({ target: { id }, ready: true, durableConfirmation: true });
  vi.setSystemTime(new Date(Date.now() + 2 * 60 * 60 * 1000));
  const sent = await first.send("/web-only-oneclick", "POST", { "x-update-manager-review": review.reviewId });
  expect(sent.status, JSON.stringify(sent.data)).toBe(200);
  const dispatch = sent.data;
  expect(dispatch.state, JSON.stringify(dispatch)).toBe("DISPATCH_RECORDED");
  const journal = readDevtestPendingOperations(file).operations[0]!;
  expect(journal).toMatchObject({ projectWeb: true, targetId: id, id: dispatch.operationId });
  expect(f.sends).toBe(1);
  await close(first.server);
  const restarted = await setup(id, file);
  const { profile, webId } = restarted;
  const observedAt = new Date().toISOString();
  f.batch.railway.observedAt = observedAt;
  Object.assign(f.batch.railway.services.web, { id: receipt, sha: profile.candidate });
  Object.assign(f.batch.history, { observedAt, current: { id: receipt, sha: profile.candidate }, recent: [
    { id: receipt, sha: profile.candidate, status: "SUCCESS", createdAt: journal.dispatchAt },
    { id: webId, sha: profile.baseline, status: "REMOVED", createdAt: new Date(Date.parse(journal.dispatchAt!) - 60000).toISOString() },
  ] });
  f.smoke.observedAt = observedAt;
  f.authenticated = sealed({ observedAt, expiresAt: observedAt, targetId: id, source: "FIXED_HTTPS_APP_SESSION",
    status: "AUTHENTICATED_SMOKE_OK", authorizedToDeploy: false });
  const result = await restarted.send("/web-only-result?id=" + journal.id);
  expect(result.data).toMatchObject({ targetId: id, baselineProvenance: "PROVIDER_CORROBORATED", authenticatedSmoke: "VERIFIED" });
  expect((await restarted.send("/web-only-reconcile?id=" + journal.id, "POST")).data).toMatchObject({ state: "VERIFIED_SUCCESS" });
  expect(f.sends).toBe(1);
  expect(f.appReads).toBe(1);
  expect(f.tokenReads).toBe(5);
});

it.each(["commercial", "client-production"] as const)("keeps an uncertain %s dispatch fenced after restart", async id => {
  const root = mkdtempSync(join(tmpdir(), "web-catalog-"));
  roots.push(root);
  f.sends = f.tokenReads = f.appReads = 0;
  f.uncertain = true;
  const setupReview = async (server: Awaited<ReturnType<typeof setup>>) => {
    const list = await server.send("/release-catalog-operational?target=" + id);
    return server.send("/web-only-oneclick?offer=" + list.data.offers[0].id);
  };
  const file = join(root, "lab.sqlite");
  const first = await setup(id, file), reviewed = await setupReview(first);
  const sent = await first.send("/web-only-oneclick", "POST", {"x-update-manager-review":reviewed.data.reviewId});
  expect(sent.data).toMatchObject({state:"RECONCILIATION_REQUIRED"});
  await close(first.server);
  const restarted = await setup(id, file), reopened = await setupReview(restarted);
  expect(reopened.data).toMatchObject({ready:false,stops:["RECONCILIATION_REQUIRED"],reconcileId:sent.data.operationId});
  expect((await restarted.send("/web-only-result?id=" + sent.data.operationId)).data).toMatchObject({
    state:"RECONCILIATION_REQUIRED",administrativeReview:null,
  });
  expect(f.sends).toBe(1);
  expect(f.appReads).toBe(0);
});
