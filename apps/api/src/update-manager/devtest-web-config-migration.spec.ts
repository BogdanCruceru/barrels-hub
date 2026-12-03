import { describe, expect, it, vi } from "vitest";
import { createDevtestConfigMigration, DEVTEST_MIGRATION_ADDITIONS, DEVTEST_MIGRATION_TARGET as t, MigrationFailure, inspectSavedDevtestConfiguration, sanitizeSavedConfigurationDiagnostic, inspectReadonlyStagedChanges } from "./devtest-web-config-migration";
import { createDevtestMigrationProvider, readSavedDevtestConfiguration, isTrustedSavedDevtestConfiguration } from "./railway-oauth-transport";

const patchId = "70c07655-366c-46ad-b305-0c5cee74bb99";
const apiId = "c6533ca0-b50c-483d-9dee-a1c47fd2bf47";
const webId = "6295f3fd-6144-4455-a10b-a34a9009f9bc";
const webSha = "b11f5ff60486771beafc87734e4f55bef94d020d";
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
describe('shared target-bound read-only staged interpretation',()=>{
  it.each([t.environmentId,'864f7470-3b98-467a-9f60-e0042c87df99'])('binds the supplied verified environment %s without importing DevTest identity',environmentId=>{
    const envelope=(patch:any,status='STAGED')=>({environmentStagedChanges:{id:'opaque:patch/+_=-.case',environmentId,status,patch}});
    expect(inspectReadonlyStagedChanges({environmentStagedChanges:null},environmentId)).toBe('EMPTY');
    expect(inspectReadonlyStagedChanges(envelope({services:{},sharedVariables:{},volumes:{},buckets:{},groups:{}},'COMMITTED'),environmentId)).toBe('EMPTY');
    expect(inspectReadonlyStagedChanges(envelope({services:{foreign:{}}}),environmentId)).toBe('PRESENT');
    for(const data of [{},envelope(null)])expect(()=>inspectReadonlyStagedChanges(data,environmentId)).toThrow(MigrationFailure);
    for(const patch of [{services:null},{services:false},{unknown:{}}])expect(inspectReadonlyStagedChanges(envelope(patch),environmentId)).toBe('PRESENT');
    expect(()=>inspectReadonlyStagedChanges(envelope({},'APPLYING'),environmentId)).toThrow();
    expect(()=>inspectReadonlyStagedChanges(envelope({services:{foreign:{}}},'COMMITTED'),environmentId)).toThrow();
    expect(()=>inspectReadonlyStagedChanges(envelope({}), 'foreign-environment')).toThrow();
  });
});
function fixture() {
  const patch = { services: { [t.webServiceId]: { source: { rootDirectory: "/" }, build: { buildCommand: "" }, configFile: "" } } };
  const active = (id: string, serviceId: string, hash: string) => ({ serviceId, environmentId: t.environmentId, restartPolicyType: "ON_FAILURE", activeDeployments: [{ id, status: "SUCCESS", meta: { commitHash: hash } }] });
  return { data: {
    environment: { id: t.environmentId, projectId: t.projectId, config: { services: {
      [t.webServiceId]: { source: { repo: "synthetic/repository", branch: "reviewed", commitSha: "a".repeat(40) }, build: { builder: "RAILPACK", watchPatterns: ["/apps/web/**"], buildCommand: "pnpm --filter @barrels/web build" }, deploy: { startCommand: "pnpm --filter @barrels/web dev", multiRegionConfig: { ams: { numReplicas: 1 } } }, configFile: "/apps/web/railway.toml", variables: { PRIVATE: { value: "synthetic-opaque-provider-value" } } },
      [t.apiServiceId]: { deploy: { startCommand: "synthetic-api" } },
    } } },
    service: { id: t.webServiceId, projectId: t.projectId }, apiService: { id: t.apiServiceId, projectId: t.projectId },
    web: active(webId, t.webServiceId, webSha), api: active(apiId, t.apiServiceId, "a".repeat(40)),
    environmentStagedChanges: { id: patchId, environmentId: t.environmentId, status: "STAGED", patch },
    deployments: { edges: [webId, apiId].map((id, i) => ({ node: { id, environmentId: t.environmentId, serviceId: i ? t.apiServiceId : t.webServiceId, status: "SUCCESS", createdAt: new Date(Date.UTC(2026, 10, 12) - i * 1000).toISOString() } })) },
  } };
}
function setup() {
  let state: any = fixture(), now = 1000, valid = true;
  const provider = {
    read: vi.fn(async () => copy(state)),
    stage: vi.fn(async () => {
      const web = state.data.environmentStagedChanges.patch.services[t.webServiceId];
      Object.assign(web.build, copy(DEVTEST_MIGRATION_ADDITIONS.build)); web.deploy = copy(DEVTEST_MIGRATION_ADDITIONS.deploy);
      return { data: { environmentStageChanges: { id: state.data.environmentStagedChanges.id, status: "STAGED" } } };
    }),
    commit: vi.fn(async () => {
      const patch = state.data.environmentStagedChanges.patch.services[t.webServiceId], web = state.data.environment.config.services[t.webServiceId];
      for (const key of ["source", "build", "deploy"]) web[key] = { ...web[key], ...patch[key] };
      web.configFile = patch.configFile; state.data.environmentStagedChanges = null;
      return { data: { environmentPatchCommitStaged: "synthetic-workflow" } };
    }),
  };
  const control = createDevtestConfigMigration(provider, () => valid, () => now);
  return { provider, control, get state() { return state; }, set state(v: any) { state = v; }, set valid(v: boolean) { valid = v; }, set now(v: number) { now = v; } };
}
function persistDockerfile(x: ReturnType<typeof setup>, change: (state: any) => void = () => {}) {
  const apply = x.provider.commit.getMockImplementation()!;
  x.provider.commit.mockImplementationOnce(async () => {
    const receipt = await apply();
    x.state.data.environment.config.services[t.webServiceId].build.builder = "DOCKERFILE";
    change(x.state);
    return receipt;
  });
}
function savedFixture(): any {
  const s: any = fixture(), w = s.data.environment.config.services[t.webServiceId];
  w.source.rootDirectory = "/"; Object.assign(w.build, { builder: "DOCKERFILE", buildCommand: "", dockerfilePath: "Dockerfile.web" });
  w.deploy = { ...w.deploy, ...copy(DEVTEST_MIGRATION_ADDITIONS.deploy) }; delete w.deploy.restartPolicyType;
  w.configFile = ""; s.data.environmentStagedChanges = null; return s;
}

describe("read-only recognition of saved DevTest configuration", () => {
  it("can establish that the exact scoped Web and API deployment list is settled", () => {
    const raw = savedFixture();
    expect(inspectSavedDevtestConfiguration(raw, new Date().toISOString(), true)).toMatchObject({
      deploymentsSettled: true, staged: "EMPTY",
    });
    raw.data.deployments.edges[1].node.status = "QUEUED";
    expect(inspectSavedDevtestConfiguration(raw, new Date().toISOString(), true)).toMatchObject({
      status: "UNKNOWN", staged: "UNKNOWN", diagnostic: { field: "data.deployments" },
    });
    expect(inspectSavedDevtestConfiguration(raw)).toMatchObject({ status: "MATCH", staged: "EMPTY" });
  });
  it.each(["STAGED", "COMMITTED"])("recognizes verified empty %s patches as zero changes", status => {
    for (const patch of [{}, { services: {} }, { sharedVariables: {}, volumes: {} }, { services: {}, sharedVariables: {}, volumes: {}, buckets: {}, groups: {} }]) {
      const raw = savedFixture(); raw.data.environmentStagedChanges = { ...fixture().data.environmentStagedChanges, status, patch };
      const original = JSON.stringify(raw);
      expect(inspectSavedDevtestConfiguration(raw)).toMatchObject({ status: "MATCH", staged: "EMPTY", reasons: [], authorizedToDeploy: false });
      expect(JSON.stringify(raw)).toBe(original);
    }
  });
  it.each([
    { services: { [t.webServiceId]: { build: { buildCommand: null } } } },
    { services: { [t.apiServiceId]: { deploy: { startCommand: "synthetic-other-start" } } } },
    { sharedVariables: { PRIVATE: "synthetic-private-value" } },
    { volumes: { [patchId]: { isDeleted: true } } },
    { services: {}, privateNetworkDisabled: false },
    { services: {}, unknownField: {} },
    { services: { [t.webServiceId]: {} } },
  ])("never discards real entries, scalar changes or unrecognized nested data", patch => {
    const raw = savedFixture(); raw.data.environmentStagedChanges = { ...fixture().data.environmentStagedChanges, id: "synthetic-opaque-patch", patch };
    expect(inspectSavedDevtestConfiguration(raw)).toMatchObject({ status: "MISMATCH", staged: "PRESENT", reasons: ["STAGED_CHANGES"] });
    expect(JSON.stringify(inspectSavedDevtestConfiguration(raw))).not.toMatch(/synthetic-private-value|synthetic-other-start/);
    raw.data.environmentStagedChanges.status = "COMMITTED";
    expect(inspectSavedDevtestConfiguration(raw)).toMatchObject({ status: "UNKNOWN", staged: "UNKNOWN", reasons: ["INCOMPLETE_RESPONSE"], authorizedToDeploy: false });
  });
  it.each([
    (p: any) => { delete p.patch; }, (p: any) => { p.patch = null; }, (p: any) => { p.patch = []; }, (p: any) => { p.patch = "{}"; },
    (p: any) => { delete p.id; }, (p: any) => { p.id = 123; }, (p: any) => { delete p.status; },
    (p: any) => { p.status = "UNKNOWN"; }, (p: any) => { p.status = "APPLYING"; },
    (p: any) => { p.environmentId = apiId; }, (p: any) => { delete p.environmentId; },
  ])("keeps incomplete, unknown or wrong-scope staged evidence UNKNOWN", change => {
    for (const status of ["STAGED", "COMMITTED"]) {
      const raw = savedFixture(), p: any = { ...fixture().data.environmentStagedChanges, id: "synthetic-opaque-patch", status, patch: {} }; change(p); raw.data.environmentStagedChanges = p;
      expect(inspectSavedDevtestConfiguration(raw)).toMatchObject({ status: "UNKNOWN", staged: "UNKNOWN", authorizedToDeploy: false });
    }
  });
  it("still rejects invalid saved settings when the normalized staged patch is empty", () => {
    const raw = savedFixture(); raw.data.environmentStagedChanges = { ...fixture().data.environmentStagedChanges, patch: { services: {} } };
    raw.data.environment.config.services[t.webServiceId].build.dockerfilePath = "Dockerfile.other";
    expect(inspectSavedDevtestConfiguration(raw)).toMatchObject({ status: "MISMATCH", staged: "EMPTY", reasons: ["DOCKERFILE_PATH"] });
  });
  it("recognizes an already saved configuration without a migration baseline or mutation", () => {
    const raw = savedFixture(), original = JSON.stringify(raw);
    raw.data.web.activeDeployments[0].id = patchId; raw.data.web.activeDeployments[0].meta.commitHash = "f".repeat(40);
    const report = inspectSavedDevtestConfiguration(raw);
    expect(report).toMatchObject({ status: "MATCH", reasons: [], staged: "EMPTY", webDeploymentId: patchId, webSha: "f".repeat(40), authorizedToDeploy: false, effectiveDeploymentConfiguration: "UNKNOWN" });
    expect(JSON.stringify(report)).not.toContain("synthetic-opaque-provider-value");
    expect(inspectSavedDevtestConfiguration(JSON.parse(original)).status).toBe("MATCH");
  });
  it.each([
    ["BUILDER", (s: any) => { s.data.environment.config.services[t.webServiceId].build.builder = "RAILPACK"; }],
    ["DOCKERFILE_PATH", (s: any) => { delete s.data.environment.config.services[t.webServiceId].build.dockerfilePath; }],
    ["ROOT_DIRECTORY", (s: any) => { s.data.environment.config.services[t.webServiceId].source.rootDirectory = "/other"; }],
    ["BUILD_COMMAND", (s: any) => { s.data.environment.config.services[t.webServiceId].build.buildCommand = "synthetic-build"; }],
    ["START_COMMAND", (s: any) => { s.data.environment.config.services[t.webServiceId].deploy.startCommand = "synthetic-start"; }],
    ["HEALTHCHECK_PATH", (s: any) => { s.data.environment.config.services[t.webServiceId].deploy.healthcheckPath = "/other"; }],
    ["HEALTHCHECK_TIMEOUT", (s: any) => { s.data.environment.config.services[t.webServiceId].deploy.healthcheckTimeout = 61; }],
    ["RESTART_POLICY", (s: any) => { delete s.data.web.restartPolicyType; }],
    ["RESTART_POLICY", (s: any) => { s.data.environment.config.services[t.webServiceId].deploy.restartPolicyType = "NEVER"; }],
    ["RESTART_RETRIES", (s: any) => { s.data.environment.config.services[t.webServiceId].deploy.restartPolicyMaxRetries = 4; }],
    ["PRE_DEPLOY_COMMAND", (s: any) => { s.data.environment.config.services[t.webServiceId].deploy.preDeployCommand = ["synthetic-command"]; }],
    ["LEGACY_CONFIG_FILE", (s: any) => { s.data.environment.config.services[t.webServiceId].configFile = "/apps/web/railway.toml"; }],
    ["STAGED_CHANGES", (s: any) => { s.data.environmentStagedChanges = fixture().data.environmentStagedChanges; }],
  ] as const)("reports %s without leaking the provider setting", (reason, change) => {
    const raw = savedFixture(); change(raw);
    expect(inspectSavedDevtestConfiguration(raw)).toMatchObject({ status: "MISMATCH", reasons: [reason], authorizedToDeploy: false });
    expect(JSON.stringify(inspectSavedDevtestConfiguration(raw))).not.toMatch(/synthetic-command|synthetic-start|synthetic-build|synthetic-opaque/);
    if (reason !== "STAGED_CHANGES") {
      raw.data.environmentStagedChanges = { ...fixture().data.environmentStagedChanges, id: "synthetic-opaque-patch", status: "COMMITTED", patch: {} };
      expect(inspectSavedDevtestConfiguration(raw)).toMatchObject({ status: "MISMATCH", staged: "EMPTY", reasons: [reason], authorizedToDeploy: false });
    }
  });
  it.each([
    (s: any) => { s.data.environment.projectId = apiId; }, (s: any) => { s.data.environment.id = apiId; },
    (s: any) => { s.data.service.id = t.apiServiceId; }, (s: any) => { s.data.api.serviceId = t.webServiceId; },
    (s: any) => { s.data.api.activeDeployments[0].id = s.data.web.activeDeployments[0].id; },
    (s: any) => { delete s.data.environmentStagedChanges; }, (s: any) => { s.errors = [{ message: "synthetic-private" }]; },
  ])("never recognizes incomplete or wrong-target evidence", change => {
    const raw = savedFixture(); change(raw); expect(inspectSavedDevtestConfiguration(raw).status).toBe("UNKNOWN");
  });
  it("performs only the existing fixed snapshot query; injected transports cannot attest reports", async () => {
    const fetcher = vi.fn(async (_url: any, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)); expect(body.query.trim()).toMatch(/^query /); expect(body.query).not.toMatch(/mutation|environmentStageChanges|environmentPatchCommitStaged/);
      expect(body.variables).toMatchObject({ environmentId: t.environmentId, web: t.webServiceId, api: t.apiServiceId });
      return new Response(JSON.stringify(savedFixture()));
    });
    const report = await readSavedDevtestConfiguration("synthetic-private-token", fetcher);
    expect(report.status).toBe("MATCH"); expect(fetcher).toHaveBeenCalledOnce(); expect(isTrustedSavedDevtestConfiguration(report)).toBe(false);
  });
  it("sanitizes read failures without mutation or retry", async () => {
    const fetcher = vi.fn(async () => { throw Error("synthetic-private-token"); });
    const report = await readSavedDevtestConfiguration("synthetic-private-token", fetcher);
    expect(report).toMatchObject({ status: "UNKNOWN", reasons: ["READ_FAILED"], diagnostic: null, staged: "UNKNOWN" }); expect(fetcher).toHaveBeenCalledOnce();
    expect(JSON.stringify(report)).not.toContain("synthetic-private-token");
  });
});

describe("opaque Railway environment patch identifiers", () => {
  it.each([patchId, "123", "a", "invalid", "synthetic-opaque-patch", "Opaque:Patch/+_=-.Case", "RW52aXJvbm1lbnRQYXRjaDoxMjM0==", "patch-é-😀", "x".repeat(1024), "é".repeat(512)])("accepts a bounded opaque ID without changing it (case %#)", id => {
    for (const status of ["STAGED", "COMMITTED"]) {
      const raw = savedFixture(); raw.data.environmentStagedChanges = { id, environmentId: t.environmentId, status, patch: {} };
      const report = inspectSavedDevtestConfiguration(raw);
      expect(report).toMatchObject({ status: "MATCH", staged: "EMPTY", reasons: [], diagnostic: null, authorizedToDeploy: false });
      expect(raw.data.environmentStagedChanges.id).toBe(id);
      expect(report).not.toHaveProperty("patchId"); expect(report).not.toHaveProperty("id");
    }
  });
  it.each([
    [undefined, "EXPECTED_STRING"], [null, "NULL_VALUE"], [0, "EXPECTED_STRING"], [false, "EXPECTED_STRING"], [[], "EXPECTED_STRING"], [{ value: "synthetic-private-id" }, "EXPECTED_STRING"],
    ["", "EMPTY_ID"], [" ", "INVALID_ID_CHARACTERS"], ["patch id", "INVALID_ID_CHARACTERS"], ["patch\tid", "INVALID_ID_CHARACTERS"], ["patch\nid", "INVALID_ID_CHARACTERS"],
    ["patch\u0000id", "INVALID_ID_CHARACTERS"], ["patch\u007fid", "INVALID_ID_CHARACTERS"], ["patch\u0080id", "INVALID_ID_CHARACTERS"], ["patch\u200bid", "INVALID_ID_CHARACTERS"], ["patch\ud800id", "INVALID_ID_CHARACTERS"],
    ["x".repeat(1025), "ID_TOO_LONG"], ["é".repeat(513), "ID_TOO_LONG"],
  ] as const)("rejects malformed IDs in both readers without echoing them (case %#)", async (id, reason) => {
    const raw = savedFixture(); raw.data.environmentStagedChanges = { id, environmentId: t.environmentId, status: "STAGED", patch: {} };
    const report = inspectSavedDevtestConfiguration(raw);
    expect(report).toMatchObject({ status: "UNKNOWN", staged: "UNKNOWN", reasons: ["INCOMPLETE_RESPONSE"], diagnostic: { field: "data.environmentStagedChanges.id", reason }, authorizedToDeploy: false });
    expect(JSON.stringify(report)).not.toMatch(/synthetic-private/);
    const x = setup(); x.state.data.environmentStagedChanges.id = id;
    await expect(x.control.inspect()).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    expect(x.provider.stage).not.toHaveBeenCalled(); expect(x.provider.commit).not.toHaveBeenCalled();
  });
  it("still rejects an absent patch ID instead of fabricating one", async () => {
    const raw = savedFixture(); raw.data.environmentStagedChanges = { environmentId: t.environmentId, status: "STAGED", patch: {} };
    expect(inspectSavedDevtestConfiguration(raw)).toMatchObject({ status: "UNKNOWN", diagnostic: { field: "data.environmentStagedChanges.id", reason: "MISSING_FIELD" } });
    const x = setup(); delete x.state.data.environmentStagedChanges.id;
    await expect(x.control.inspect()).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    expect(x.provider.stage).not.toHaveBeenCalled(); expect(x.provider.commit).not.toHaveBeenCalled();
  });
  it("preserves opaque patch identity throughout the synthetic review/stage/save flow", async () => {
    const x = setup(), id = "Opaque:Patch/+_=-.Case"; x.state.data.environmentStagedChanges.id = id;
    const review = await x.control.inspect(); expect(review.patchId).toBe(id);
    const save = await x.control.stage(review.reviewId); expect(save.patchId).toBe(id);
    expect(await x.control.save(save.reviewId)).toMatchObject({ state: "SAVED_WITHOUT_DEPLOYMENT", staged: "EMPTY", newDeployments: 0, api: "UNCHANGED", authorizedToDeploy: false });
    expect(x.provider.stage).toHaveBeenCalledOnce(); expect(x.provider.commit).toHaveBeenCalledOnce();
  });
  it.each(["stage", "save"] as const)("still blocks an exact opaque ID change before %s", async action => {
    const x = setup(); x.state.data.environmentStagedChanges.id = "Opaque:Patch/+_=-.Case";
    let review = await x.control.inspect(); if (action === "save") review = await x.control.stage(review.reviewId);
    x.state.data.environmentStagedChanges.id = "opaque:patch/+_=-.case";
    await expect(x.control[action](review.reviewId)).rejects.toMatchObject({ code: "CHANGESET_CHANGED" });
    expect(x.provider.commit).not.toHaveBeenCalled(); expect(x.provider.stage).toHaveBeenCalledTimes(action === "save" ? 1 : 0);
  });
});

describe("sanitized saved-configuration rejection details", () => {
  it.each([
    ["errors", "GRAPHQL_ERRORS_FIELD_PRESENT", (s: any) => { s.errors = [{ message: "synthetic-private-error", path: ["synthetic-private-path"] }]; }],
    ["errors", "GRAPHQL_ERRORS_FIELD_PRESENT", (s: any) => { s.errors = []; }],
    ["data", "MISSING_FIELD", (s: any) => { delete s.data; }],
    ["data", "NULL_VALUE", (s: any) => { s.data = null; }],
    ["data", "EXPECTED_OBJECT", (s: any) => { s.data = []; }],
    ["data.environment", "MISSING_FIELD", (s: any) => { delete s.data.environment; }],
    ["data.environment.id", "TARGET_MISMATCH", (s: any) => { s.data.environment.id = apiId; }],
    ["data.environment.projectId", "MISSING_FIELD", (s: any) => { delete s.data.environment.projectId; }],
    ["data.service", "NULL_VALUE", (s: any) => { s.data.service = null; }],
    ["data.service.id", "TARGET_MISMATCH", (s: any) => { s.data.service.id = apiId; }],
    ["data.service.projectId", "TARGET_MISMATCH", (s: any) => { s.data.service.projectId = apiId; }],
    ["data.apiService", "EXPECTED_OBJECT", (s: any) => { s.data.apiService = "synthetic-private-object"; }],
    ["data.apiService.id", "NULL_VALUE", (s: any) => { s.data.apiService.id = null; }],
    ["data.apiService.projectId", "TARGET_MISMATCH", (s: any) => { s.data.apiService.projectId = apiId; }],
    ["data.environment.config", "MISSING_FIELD", (s: any) => { delete s.data.environment.config; }],
    ["data.environment.config", "NULL_VALUE", (s: any) => { s.data.environment.config = null; }],
    ["data.environment.config.services", "EXPECTED_OBJECT", (s: any) => { s.data.environment.config.services = []; }],
    [`data.environment.config.services.${t.webServiceId}`, "NULL_VALUE", (s: any) => { s.data.environment.config.services[t.webServiceId] = null; }],
    [`data.environment.config.services.${t.apiServiceId}`, "MISSING_FIELD", (s: any) => { delete s.data.environment.config.services[t.apiServiceId]; }],
    ...(["api", "web"] as const).flatMap(key => [
      [`data.${key}`, "MISSING_FIELD", (s: any) => { delete s.data[key]; }],
      [`data.${key}.serviceId`, "TARGET_MISMATCH", (s: any) => { s.data[key].serviceId = patchId; }],
      [`data.${key}.environmentId`, "TARGET_MISMATCH", (s: any) => { s.data[key].environmentId = patchId; }],
      [`data.${key}.activeDeployments`, "EXPECTED_ARRAY", (s: any) => { s.data[key].activeDeployments = {}; }],
      [`data.${key}.activeDeployments`, "EXPECTED_SINGLE_ACTIVE_DEPLOYMENT", (s: any) => { s.data[key].activeDeployments = []; }],
      [`data.${key}.activeDeployments`, "EXPECTED_SINGLE_ACTIVE_DEPLOYMENT", (s: any) => { s.data[key].activeDeployments.push(copy(s.data[key].activeDeployments[0])); }],
      [`data.${key}.activeDeployments[0]`, "NULL_VALUE", (s: any) => { s.data[key].activeDeployments[0] = null; }],
      [`data.${key}.activeDeployments[0].id`, "INVALID_UUID", (s: any) => { s.data[key].activeDeployments[0].id = "synthetic-private-id"; }],
      [`data.${key}.activeDeployments[0].status`, "DEPLOYMENT_NOT_SUCCESS", (s: any) => { s.data[key].activeDeployments[0].status = "synthetic-private-status"; }],
      [`data.${key}.activeDeployments[0].meta`, "EXPECTED_OBJECT", (s: any) => { s.data[key].activeDeployments[0].meta = "synthetic-private-meta"; }],
      [`data.${key}.activeDeployments[0].meta.commitHash`, "INVALID_SHA", (s: any) => { s.data[key].activeDeployments[0].meta.commitHash = "synthetic-private-sha"; }],
    ] as const),
    ["data.web.activeDeployments[0].id", "DUPLICATE_ACTIVE_DEPLOYMENT", (s: any) => { s.data.web.activeDeployments[0].id = s.data.api.activeDeployments[0].id; }],
    ["data.environmentStagedChanges", "MISSING_FIELD", (s: any) => { delete s.data.environmentStagedChanges; }],
    ["data.environmentStagedChanges", "EXPECTED_OBJECT", (s: any) => { s.data.environmentStagedChanges = []; }],
    ["data.environmentStagedChanges.environmentId", "TARGET_MISMATCH", (s: any) => { s.data.environmentStagedChanges.environmentId = apiId; }],
    ["data.environmentStagedChanges.id", "MISSING_FIELD", (s: any) => { delete s.data.environmentStagedChanges.id; }],
    ["data.environmentStagedChanges.id", "NULL_VALUE", (s: any) => { s.data.environmentStagedChanges.id = null; }],
    ["data.environmentStagedChanges.id", "EXPECTED_STRING", (s: any) => { s.data.environmentStagedChanges.id = { privateValue: "synthetic-private-id" }; }],
    ["data.environmentStagedChanges.status", "MISSING_FIELD", (s: any) => { delete s.data.environmentStagedChanges.status; }],
    ["data.environmentStagedChanges.status", "NULL_VALUE", (s: any) => { s.data.environmentStagedChanges.status = null; }],
    ["data.environmentStagedChanges.status", "UNSUPPORTED_STATUS", (s: any) => { s.data.environmentStagedChanges.status = "synthetic-private-status"; }],
    ["data.environmentStagedChanges.status", "IN_PROGRESS", (s: any) => { s.data.environmentStagedChanges.status = "APPLYING"; }],
    ["data.environmentStagedChanges.patch", "MISSING_FIELD", (s: any) => { delete s.data.environmentStagedChanges.patch; }],
    ["data.environmentStagedChanges.patch", "NULL_VALUE", (s: any) => { s.data.environmentStagedChanges.patch = null; }],
    ["data.environmentStagedChanges.patch", "EXPECTED_OBJECT", (s: any) => { s.data.environmentStagedChanges.patch = "synthetic-private-patch"; }],
    ["data.environmentStagedChanges.patch", "EXPECTED_OBJECT", (s: any) => { s.data.environmentStagedChanges.patch = []; }],
    ["data.environmentStagedChanges.patch", "COMMITTED_PATCH_NOT_EMPTY", (s: any) => { s.data.environmentStagedChanges.status = "COMMITTED"; s.data.environmentStagedChanges.patch = { sharedVariables: { PRIVATE: "synthetic-private-value" } }; }],
  ] as const)("identifies %s / %s without returning the rejected value", (field, reason, change) => {
    const raw = savedFixture(); raw.data.environmentStagedChanges = { ...fixture().data.environmentStagedChanges, patch: {} }; change(raw);
    const report = inspectSavedDevtestConfiguration(raw);
    expect(report).toMatchObject({ status: "UNKNOWN", staged: "UNKNOWN", diagnostic: { field, reason }, webDeploymentId: null, apiDeploymentId: null, authorizedToDeploy: false });
    expect(JSON.stringify(report)).not.toMatch(/synthetic-private|PRIVATE/);
  });
  it.each([null, [], "synthetic-private-response"])("identifies an invalid response root without reflecting its content", raw => {
    expect(inspectSavedDevtestConfiguration(raw).diagnostic).toEqual({ field: "$", reason: raw === null ? "NULL_VALUE" : "EXPECTED_OBJECT" });
  });
  it("locates the malformed deploy object rejected by normalization", () => {
    const raw = savedFixture(); raw.data.environment.config.services[t.webServiceId].deploy = "synthetic-private-malformed";
    expect(inspectSavedDevtestConfiguration(raw)).toMatchObject({ status: "UNKNOWN", reasons: ["INCOMPLETE_RESPONSE"], diagnostic: { field: `data.environment.config.services.${t.webServiceId}.deploy`, reason: "EXPECTED_OBJECT" } });
  });
  it("keeps unexpected processing errors sanitized and identifies their evaluation context", () => {
    const raw = savedFixture(); raw.data.environment.config.syntheticPrivateCycle = raw.data.environment.config;
    expect(inspectSavedDevtestConfiguration(raw)).toMatchObject({ status: "UNKNOWN", reasons: ["INCOMPLETE_RESPONSE"], diagnostic: { field: "data.environment.config", reason: "VALIDATION_FAILED" } });
  });
  it("projects only allowlisted field and reason pairs, discarding all extra properties", () => {
    expect(sanitizeSavedConfigurationDiagnostic({ field: "data.environmentStagedChanges.id", reason: "INVALID_UUID", value: "synthetic-private-value", message: "synthetic-private-message" })).toEqual({ field: "data.environmentStagedChanges.id", reason: "INVALID_UUID" });
    expect(sanitizeSavedConfigurationDiagnostic({ field: "synthetic-private-field", reason: "INVALID_UUID" })).toBeNull();
    expect(sanitizeSavedConfigurationDiagnostic({ field: "data.environmentStagedChanges.id", reason: "synthetic-private-reason" })).toBeNull();
  });
});

describe("fixed DevTest configuration migration", () => {
  it("does not reuse read-only COMMITTED recognition to authorize a migration mutation", async () => {
    const x = setup();
    x.state.data.environmentStagedChanges = { ...x.state.data.environmentStagedChanges, status: "COMMITTED", patch: {} };
    await expect(x.control.inspect()).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    expect(x.provider.stage).not.toHaveBeenCalled(); expect(x.provider.commit).not.toHaveBeenCalled();
  });
  it("preserves the three changes, reviews again, saves without a deployment and consumes confirmations", async () => {
    const x = setup(), initial = copy(x.state.data.environmentStagedChanges.patch);
    const review = await x.control.inspect(); expect(review.action).toBe("STAGE"); expect(x.provider.stage).not.toHaveBeenCalled();
    const staged = await x.control.stage(review.reviewId); expect(staged.action).toBe("SAVE");
    expect(x.state.data.environmentStagedChanges.patch.services[t.webServiceId]).toMatchObject(initial.services[t.webServiceId]);
    const saved = await x.control.save(staged.reviewId);
    expect(saved).toMatchObject({ state: "SAVED_WITHOUT_DEPLOYMENT", webDeploymentId: webId, webSha, api: "UNCHANGED", newDeployments: 0, staged: "EMPTY", authorizedToDeploy: false });
    await expect(x.control.save(staged.reviewId)).rejects.toBeInstanceOf(MigrationFailure);
    expect(x.provider.commit).toHaveBeenCalledOnce(); expect(x.provider.stage).toHaveBeenCalledOnce();
    expect(JSON.stringify([review, staged, saved])).not.toContain("synthetic-opaque-provider-value");
  });
  it.each([
    (s: any) => { s.data.environmentStagedChanges.patch.services[t.apiServiceId] = { deploy: { startCommand: "unauthorized" } }; },
    (s: any) => { s.data.environmentStagedChanges.patch.sharedVariables = { PRIVATE: "synthetic-secret" }; },
    (s: any) => { s.data.environmentStagedChanges.patch.volumes = { synthetic: { isDeleted: true } }; },
    (s: any) => { s.data.environmentStagedChanges.patch.services[t.webServiceId].variables = { PRIVATE: "synthetic-secret" }; },
    (s: any) => { delete s.data.environmentStagedChanges.patch.services[t.webServiceId].configFile; },
    (s: any) => { s.data.environmentStagedChanges.patch.services[t.webServiceId].source.branch = "changed"; },
    (s: any) => { s.data.environmentStagedChanges.patch.services[t.webServiceId].deploy = { preDeployCommand: ["unexpected"] }; },
  ])("blocks an unauthorized or incomplete environment patch without any mutation", async change => {
    const x = setup(); change(x.state);
    await expect(x.control.inspect()).rejects.toMatchObject({ code: "UNAUTHORIZED_CHANGESET" });
    expect(x.provider.stage).not.toHaveBeenCalled(); expect(x.provider.commit).not.toHaveBeenCalled();
  });
  it.each([
    (s: any) => { s.data.service.projectId = apiId; },
    (s: any) => { s.data.environment.id = apiId; },
    (s: any) => { s.data.web.serviceId = t.apiServiceId; },
    (s: any) => { delete s.data.environmentStagedChanges; },
    (s: any) => { s.errors = [{ message: "synthetic-secret" }]; },
    (s: any) => { s.data.web.activeDeployments[0].meta.commitHash = "f".repeat(40); },
    (s: any) => { s.data.deployments.edges[0].node.status = "DEPLOYING"; },
    (s: any) => { s.data.deployments.edges.reverse(); },
  ])("fails closed for wrong identity, partial responses or an unexpected deployment", async change => {
    const x = setup(); change(x.state);
    await expect(x.control.inspect()).rejects.toBeInstanceOf(MigrationFailure); expect(x.provider.stage).not.toHaveBeenCalled();
  });
  it("detects drift immediately before staging and before saving", async () => {
    const x = setup(), review = await x.control.inspect();
    x.state.data.environment.config.services[t.webServiceId].build.watchPatterns.push("unreviewed");
    await expect(x.control.stage(review.reviewId)).rejects.toMatchObject({ code: "CHANGESET_CHANGED" }); expect(x.provider.stage).not.toHaveBeenCalled();
    const staged = await x.control.stage((await x.control.inspect()).reviewId);
    x.state.data.environmentStagedChanges.patch.services[t.webServiceId].deploy.healthcheckTimeout = 61;
    await expect(x.control.save(staged.reviewId)).rejects.toMatchObject({ code: "CHANGESET_CHANGED" }); expect(x.provider.commit).not.toHaveBeenCalled();
  });
  it("blocks before commit when the API or deployment history changes", async () => {
    const x = setup(), staged = await x.control.stage((await x.control.inspect()).reviewId);
    x.state.data.api.activeDeployments[0].meta.commitHash = "c".repeat(40);
    await expect(x.control.save(staged.reviewId)).rejects.toMatchObject({ code: "CHANGESET_CHANGED" }); expect(x.provider.commit).not.toHaveBeenCalled();
  });
  it("checks confirmation expiry after the final network read", async () => {
    const x = setup(), review = await x.control.inspect();
    x.provider.read.mockImplementationOnce(async () => { x.now = review.expiresAt; return copy(x.state); });
    await expect(x.control.stage(review.reviewId)).rejects.toMatchObject({ code: "REVIEW_EXPIRED" }); expect(x.provider.stage).not.toHaveBeenCalled();
  });
  it("blocks expired sessions and rejects a concurrent second action", async () => {
    const x = setup(); let release!: () => void;
    x.provider.read.mockImplementationOnce(async () => { await new Promise<void>(r => { release = r; }); return copy(x.state); });
    const pending = x.control.inspect(); await expect(x.control.inspect()).rejects.toMatchObject({ code: "BUSY" });
    release(); const review = await pending; x.valid = false;
    await expect(x.control.stage(review.reviewId)).rejects.toMatchObject({ code: "SESSION_REQUIRED" }); expect(x.provider.stage).not.toHaveBeenCalled();
  });
  it("rejects mutation replay and requires a fresh action-specific review", async () => {
    const x = setup(), review = await x.control.inspect();
    await expect(x.control.save(review.reviewId)).rejects.toMatchObject({ code: "REVIEW_EXPIRED" });
    await expect(x.control.stage(review.reviewId)).rejects.toMatchObject({ code: "REVIEW_EXPIRED" });
    expect(x.provider.stage).not.toHaveBeenCalled(); expect(x.provider.commit).not.toHaveBeenCalled();
  });
  it("detects lost initial changes or additions to another service after staging", async () => {
    const x = setup(), review = await x.control.inspect();
    x.provider.stage.mockImplementationOnce(async () => { x.state.data.environmentStagedChanges.patch = { services: { [t.webServiceId]: copy(DEVTEST_MIGRATION_ADDITIONS) } }; return { data: { environmentStageChanges: { id: patchId, status: "STAGED" } } }; });
    await expect(x.control.stage(review.reviewId)).rejects.toMatchObject({ code: "UNAUTHORIZED_CHANGESET" });
    await expect(x.control.inspect()).rejects.toMatchObject({ code: "RESULT_UNCERTAIN" }); expect(x.provider.commit).not.toHaveBeenCalled();
  });
  it("never retries a mutation after a timeout or GraphQL error", async () => {
    const x = setup(), review = await x.control.inspect();
    x.provider.stage.mockRejectedValueOnce(new Error("synthetic-secret-request-detail"));
    await expect(x.control.stage(review.reviewId)).rejects.toMatchObject({ code: "RESULT_UNCERTAIN", message: "RESULT_UNCERTAIN" });
    await expect(x.control.stage(review.reviewId)).rejects.toMatchObject({ code: "RESULT_UNCERTAIN" }); expect(x.provider.stage).toHaveBeenCalledOnce();
  });
  it("does not report success for a new deployment or changed secrets after commit", async () => {
    const x = setup(), staged = await x.control.stage((await x.control.inspect()).reviewId);
    x.provider.commit.mockImplementationOnce(async () => { x.state.data.web.activeDeployments[0].id = patchId; return { data: { environmentPatchCommitStaged: "synthetic-workflow" } }; });
    await expect(x.control.save(staged.reviewId)).rejects.toBeInstanceOf(MigrationFailure); expect(x.provider.commit).toHaveBeenCalledOnce();
  });
  it("accepts an already completed patch for review without repeating staging", async () => {
    const x = setup(); await x.provider.stage();
    expect((await x.control.inspect()).action).toBe("SAVE"); expect(x.provider.commit).not.toHaveBeenCalled();
  });
  it.each([undefined, null, "ON_FAILURE"])("saves the existing nine-field patch with native policy %s only when ServiceInstance proves ON_FAILURE", async nativePolicy => {
    const x = setup(); await x.provider.stage(); x.provider.stage.mockClear();
    delete x.state.data.environmentStagedChanges.patch.services[t.webServiceId].deploy.restartPolicyType;
    if (nativePolicy !== undefined) x.state.data.environment.config.services[t.webServiceId].deploy.restartPolicyType = nativePolicy;
    const review = await x.control.inspect(); expect(review.action).toBe("SAVE");
    expect((await x.control.save(review.reviewId)).state).toBe("SAVED_WITHOUT_DEPLOYMENT");
    expect(x.provider.stage).not.toHaveBeenCalled(); expect(x.provider.commit).toHaveBeenCalledOnce();
  });
  it.each([undefined, null, "ALWAYS", "NEVER"])("does not infer ON_FAILURE from omission when resolved policy is %s", async resolvedPolicy => {
    const x = setup(); await x.provider.stage(); x.provider.stage.mockClear();
    delete x.state.data.environmentStagedChanges.patch.services[t.webServiceId].deploy.restartPolicyType;
    x.state.data.web.restartPolicyType = resolvedPolicy;
    await expect(x.control.inspect()).rejects.toBeInstanceOf(MigrationFailure);
    expect(x.provider.stage).not.toHaveBeenCalled(); expect(x.provider.commit).not.toHaveBeenCalled();
  });
  it.each(["ALWAYS", "NEVER"])("rejects a conflicting native override %s even if the legacy instance resolves ON_FAILURE", async nativePolicy => {
    const x = setup(); await x.provider.stage();
    delete x.state.data.environmentStagedChanges.patch.services[t.webServiceId].deploy.restartPolicyType;
    x.state.data.environment.config.services[t.webServiceId].deploy.restartPolicyType = nativePolicy;
    await expect(x.control.inspect()).rejects.toMatchObject({ code: "UNAUTHORIZED_CHANGESET" });
    expect(x.provider.commit).not.toHaveBeenCalled();
  });
  it.each([null, "ALWAYS", "NEVER"])("does not normalize an explicit staged policy %s", async stagedPolicy => {
    const x = setup(); await x.provider.stage();
    x.state.data.environmentStagedChanges.patch.services[t.webServiceId].deploy.restartPolicyType = stagedPolicy;
    await expect(x.control.inspect()).rejects.toMatchObject({ code: "UNAUTHORIZED_CHANGESET" }); expect(x.provider.commit).not.toHaveBeenCalled();
  });
  it("detects resolved policy drift on the immediate precommit read", async () => {
    const x = setup(); await x.provider.stage();
    delete x.state.data.environmentStagedChanges.patch.services[t.webServiceId].deploy.restartPolicyType;
    const review = await x.control.inspect(); x.state.data.web.restartPolicyType = "NEVER";
    await expect(x.control.save(review.reviewId)).rejects.toMatchObject({ code: "CHANGESET_CHANGED" }); expect(x.provider.commit).not.toHaveBeenCalled();
  });
  it.each([undefined, "NEVER"])("requires resolved ON_FAILURE after commit, not just a matching raw config (%s)", async resolvedPolicy => {
    const x = setup(); await x.provider.stage();
    const review = await x.control.inspect(), apply = x.provider.commit.getMockImplementation()!;
    x.provider.commit.mockImplementationOnce(async () => { const receipt = await apply(); x.state.data.web.restartPolicyType = resolvedPolicy; return receipt; });
    await expect(x.control.save(review.reviewId)).rejects.toMatchObject({ code: "RESULT_UNCERTAIN" });
    await expect(x.control.save(review.reviewId)).rejects.toMatchObject({ code: "RESULT_UNCERTAIN" }); expect(x.provider.commit).toHaveBeenCalledOnce();
  });
  it("does not hide a conflicting saved policy or any other postcommit change", async () => {
    const x = setup(); await x.provider.stage();
    delete x.state.data.environmentStagedChanges.patch.services[t.webServiceId].deploy.restartPolicyType;
    const review = await x.control.inspect(), apply = x.provider.commit.getMockImplementation()!;
    x.provider.commit.mockImplementationOnce(async () => { const receipt = await apply(); x.state.data.environment.config.services[t.webServiceId].deploy.restartPolicyType = "NEVER"; return receipt; });
    await expect(x.control.save(review.reviewId)).rejects.toMatchObject({ code: "RESULT_UNCERTAIN" }); expect(x.provider.commit).toHaveBeenCalledOnce();
  });
  it("accepts provider default elision after staging only with the resolved proof", async () => {
    const x = setup(), review = await x.control.inspect(), stage = x.provider.stage.getMockImplementation()!;
    x.provider.stage.mockImplementationOnce(async () => { const receipt = await stage(); delete x.state.data.environmentStagedChanges.patch.services[t.webServiceId].deploy.restartPolicyType; return receipt; });
    expect((await x.control.stage(review.reviewId)).action).toBe("SAVE"); expect(x.provider.stage).toHaveBeenCalledOnce();
  });
  it.each([false, true])("recognizes the migrated Dockerfile configuration after save (default restart omitted: %s)", async omitDefault => {
    const x = setup(); await x.provider.stage(); x.provider.stage.mockClear();
    if (omitDefault) delete x.state.data.environmentStagedChanges.patch.services[t.webServiceId].deploy.restartPolicyType;
    const review = await x.control.inspect(); expect(review.action).toBe("SAVE"); persistDockerfile(x);
    const saved = await x.control.save(review.reviewId);
    expect(saved).toMatchObject({ state: "SAVED_WITHOUT_DEPLOYMENT", webDeploymentId: webId, webSha, api: "UNCHANGED", newDeployments: 0, staged: "EMPTY", authorizedToDeploy: false });
    await expect(x.control.save(review.reviewId)).rejects.toMatchObject({ code: "ALREADY_SAVED" });
    expect(x.provider.stage).not.toHaveBeenCalled(); expect(x.provider.commit).toHaveBeenCalledOnce();
    expect(JSON.stringify(saved)).not.toContain("synthetic-opaque-provider-value");
  });
  it.each([
    ["wrong Dockerfile", (w: any) => { w.build.dockerfilePath = "Dockerfile.other"; }],
    ["missing Dockerfile", (w: any) => { delete w.build.dockerfilePath; }],
    ["wrong root", (w: any) => { w.source.rootDirectory = "/apps/web"; }],
    ["missing root", (w: any) => { delete w.source.rootDirectory; }],
    ["extra build command", (w: any) => { w.build.buildCommand = "synthetic-build"; }],
    ["legacy file", (w: any) => { w.configFile = "/apps/web/railway.toml"; }],
    ["wrong start", (w: any) => { w.deploy.startCommand = "synthetic-start"; }],
    ["wrong healthcheck", (w: any) => { w.deploy.healthcheckPath = "/other"; }],
    ["missing healthcheck", (w: any) => { delete w.deploy.healthcheckPath; }],
    ["wrong health timeout", (w: any) => { w.deploy.healthcheckTimeout = 61; }],
    ["missing health timeout", (w: any) => { delete w.deploy.healthcheckTimeout; }],
    ["wrong restart policy", (w: any) => { w.deploy.restartPolicyType = "NEVER"; }],
    ["wrong retry count", (w: any) => { w.deploy.restartPolicyMaxRetries = 4; }],
    ["missing retry count", (w: any) => { delete w.deploy.restartPolicyMaxRetries; }],
    ["pre-deploy command", (w: any) => { w.deploy.preDeployCommand = ["synthetic-predeploy"]; }],
  ] as const)("rejects Dockerfile normalization with %s", async (_name, change) => {
    const x = setup(), review = await x.control.stage((await x.control.inspect()).reviewId);
    persistDockerfile(x, s => change(s.data.environment.config.services[t.webServiceId]));
    await expect(x.control.save(review.reviewId)).rejects.toMatchObject({ code: "RESULT_UNCERTAIN" });
    await expect(x.control.save(review.reviewId)).rejects.toMatchObject({ code: "RESULT_UNCERTAIN" }); expect(x.provider.commit).toHaveBeenCalledOnce();
  });
  it.each([
    ["API settings", (s: any) => { s.data.environment.config.services[t.apiServiceId].deploy.startCommand = "other-synthetic-api"; }],
    ["Web protected value", (s: any) => { s.data.environment.config.services[t.webServiceId].variables.PRIVATE.value = "other-synthetic-value"; }],
    ["shared variables", (s: any) => { s.data.environment.config.sharedVariables = { PRIVATE: "synthetic-private-value" }; }],
    ["watch patterns", (s: any) => { s.data.environment.config.services[t.webServiceId].build.watchPatterns.push("/other/**"); }],
    ["source branch", (s: any) => { s.data.environment.config.services[t.webServiceId].source.branch = "other-synthetic-branch"; }],
    ["replicas", (s: any) => { s.data.environment.config.services[t.webServiceId].deploy.multiRegionConfig.ams.numReplicas = 2; }],
    ["unresolved restart", (s: any) => { s.data.web.restartPolicyType = null; }],
    ["wrong identity", (s: any) => { s.data.service.projectId = apiId; }],
  ] as const)("does not hide changed %s alongside Dockerfile normalization", async (_name, change) => {
    const x = setup(), review = await x.control.stage((await x.control.inspect()).reviewId); persistDockerfile(x, change);
    await expect(x.control.save(review.reviewId)).rejects.toBeInstanceOf(MigrationFailure); expect(x.provider.commit).toHaveBeenCalledOnce();
  });
  it.each(["NIXPACKS", null])("does not normalize an unapproved expected builder %s to DOCKERFILE", async builder => {
    const x = setup(); x.state.data.environment.config.services[t.webServiceId].build.builder = builder;
    const review = await x.control.stage((await x.control.inspect()).reviewId); persistDockerfile(x);
    await expect(x.control.save(review.reviewId)).rejects.toMatchObject({ code: "RESULT_UNCERTAIN" });
  });
  it("does not accept RAILPACK in place of an expected DOCKERFILE builder", async () => {
    const x = setup(); x.state.data.environment.config.services[t.webServiceId].build.builder = "DOCKERFILE";
    const review = await x.control.stage((await x.control.inspect()).reviewId);
    persistDockerfile(x, s => { s.data.environment.config.services[t.webServiceId].build.builder = "RAILPACK"; });
    await expect(x.control.save(review.reviewId)).rejects.toMatchObject({ code: "RESULT_UNCERTAIN" });
  });
  it("does not normalize precommit builder drift", async () => {
    const x = setup(), review = await x.control.stage((await x.control.inspect()).reviewId);
    x.state.data.environment.config.services[t.webServiceId].build.builder = "DOCKERFILE";
    await expect(x.control.save(review.reviewId)).rejects.toMatchObject({ code: "CHANGESET_CHANGED" }); expect(x.provider.commit).not.toHaveBeenCalled();
  });
  it("still requires an empty patch after saving Dockerfile settings", async () => {
    const x = setup(), review = await x.control.stage((await x.control.inspect()).reviewId), patch = copy(x.state.data.environmentStagedChanges);
    persistDockerfile(x, s => { s.data.environmentStagedChanges = patch; });
    await expect(x.control.save(review.reviewId)).rejects.toMatchObject({ code: "RESULT_UNCERTAIN" }); expect(x.provider.commit).toHaveBeenCalledOnce();
  });
  it("still rejects a new deployment when the saved Dockerfile settings match", async () => {
    const x = setup(), review = await x.control.stage((await x.control.inspect()).reviewId);
    persistDockerfile(x, s => { s.data.deployments.edges.unshift({ node: { ...s.data.deployments.edges[0].node, id: patchId, createdAt: new Date(Date.UTC(2026, 10, 13)).toISOString() } }); });
    await expect(x.control.save(review.reviewId)).rejects.toMatchObject({ code: "DEPLOYMENT_CHANGED" }); expect(x.provider.commit).toHaveBeenCalledOnce();
  });
  it("waits for an applying commit using reads only", async () => {
    const x = setup(), staged = await x.control.stage((await x.control.inspect()).reviewId), apply = x.provider.commit.getMockImplementation()!;
    x.provider.commit.mockImplementationOnce(async () => {
      x.state.data.environmentStagedChanges.status = "APPLYING";
      x.provider.read.mockImplementationOnce(async () => copy(x.state)).mockImplementationOnce(async () => { await apply(); return copy(x.state); });
      return { data: { environmentPatchCommitStaged: "synthetic-workflow" } };
    });
    expect((await x.control.save(staged.reviewId)).state).toBe("SAVED_WITHOUT_DEPLOYMENT"); expect(x.provider.commit).toHaveBeenCalledOnce();
    await expect(x.control.inspect()).rejects.toMatchObject({ code: "ALREADY_SAVED" });
  });
  it("does not repeat a commit after GraphQL errors", async () => {
    const x = setup(), staged = await x.control.stage((await x.control.inspect()).reviewId);
    x.provider.commit.mockResolvedValueOnce({ errors: [{ message: "synthetic-private-detail" }] } as any);
    await expect(x.control.save(staged.reviewId)).rejects.toMatchObject({ code: "RESULT_UNCERTAIN", message: "RESULT_UNCERTAIN" });
    await expect(x.control.save(staged.reviewId)).rejects.toMatchObject({ code: "RESULT_UNCERTAIN" }); expect(x.provider.commit).toHaveBeenCalledOnce();
  });
  it("rejects a postcommit change to a protected provider value", async () => {
    const x = setup(), staged = await x.control.stage((await x.control.inspect()).reviewId), apply = x.provider.commit.getMockImplementation()!;
    x.provider.commit.mockImplementationOnce(async () => { const result = await apply(); x.state.data.environment.config.services[t.webServiceId].variables.PRIVATE.value = "other-synthetic-value"; return result; });
    await expect(x.control.save(staged.reviewId)).rejects.toMatchObject({ code: "RESULT_UNCERTAIN" }); expect(x.provider.commit).toHaveBeenCalledOnce();
  });
  it("invalidates an in-flight stage when its operator logs out during the final read", async () => {
    const x = setup(), review = await x.control.inspect();
    x.provider.read.mockImplementationOnce(async () => { x.valid = false; return copy(x.state); });
    await expect(x.control.stage(review.reviewId)).rejects.toMatchObject({ code: "SESSION_REQUIRED" }); expect(x.provider.stage).not.toHaveBeenCalled();
  });
});

describe("fixed Railway migration transport", () => {
  it("sends literal merge/skip flags, fixed target and patch, without deploy operations or secret projection", async () => {
    const requests: any[] = [];
    const fetcher = vi.fn(async (url: any, init?: RequestInit) => {
      expect(url).toBe("https://backboard.railway.com/graphql/v2"); expect(init?.redirect).toBe("error"); expect(init?.signal).toBeInstanceOf(AbortSignal);
      requests.push(JSON.parse(String(init?.body))); return new Response(JSON.stringify({ data: {} }));
    });
    const provider = createDevtestMigrationProvider("synthetic-private-token", () => true, fetcher);
    await provider.read(); await provider.stage(); await provider.commit();
    expect(requests[0].query).toContain("config(decryptVariables: false)"); expect(requests[0].query).toContain("patch(decryptVariables: false)");
    expect(requests[0].query).toMatch(/web: serviceInstance\([^]*?serviceId environmentId restartPolicyType activeDeployments/);
    expect(requests[1].query).toMatch(/environmentStageChanges\([^]*merge: true\)/); expect(requests[2].query).toMatch(/environmentPatchCommitStaged\([^]*skipDeploys: true\)/);
    expect(requests[1].variables).toEqual({ environmentId: t.environmentId, input: { services: { [t.webServiceId]: DEVTEST_MIGRATION_ADDITIONS } } });
    expect(requests[2].variables).toEqual({ environmentId: t.environmentId });
    expect(JSON.stringify(requests)).not.toContain("synthetic-private-token"); expect(JSON.stringify(requests)).not.toMatch(/accept-deploy|serviceInstanceDeploy|serviceInstanceRedeploy/);
  });
  it("checks session validity and sanitizes provider errors without retries", async () => {
    const fetcher = vi.fn(async () => { throw Error("synthetic-private-token"); });
    await expect(createDevtestMigrationProvider("synthetic-private-token", () => false, fetcher).stage()).rejects.toMatchObject({ code: "SESSION_REQUIRED" }); expect(fetcher).not.toHaveBeenCalled();
    await expect(createDevtestMigrationProvider("synthetic-private-token", () => true, fetcher).commit()).rejects.toMatchObject({ message: "PROVIDER_UNAVAILABLE" }); expect(fetcher).toHaveBeenCalledOnce();
  });
});
