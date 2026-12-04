import { approvedWebOnlyTarget } from "./approved-read-only-targets";
import { changedServices } from "./release-classification";
import { digestPattern, isChoice, isSchema, releaseDigest, type ReleaseManifest, type Schema } from "./release-manifest";
import { id, sha, shape, text } from "./validator";

const dataProjects = {
  "development-test": "ogjorcenpvkrknjvarve",
  "commercial": "iejwixsxkesqyfrwscdr",
  "client-production": "hvpvodjhmmqklrgshwsw",
} as const;
export function approvedReleaseTarget(targetId: string) {
  const railway = approvedWebOnlyTarget(targetId);
  if (!railway || !Object.hasOwn(dataProjects, targetId)) return null;
  return { ...railway, supabaseProjectId: dataProjects[targetId as keyof typeof dataProjects] };
}
export type Target = NonNullable<ReturnType<typeof approvedReleaseTarget>>;

export const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const project = /^[a-z]{20}$/;
const utcPattern = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
export function utc(value: unknown): value is string {
  return text(value, utcPattern) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value;
}
export function whole(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}
export type Timed = { durationMs: number | null };
export function duration(value: unknown): boolean {
  return value === null || whole(value, 0, Number.MAX_SAFE_INTEGER);
}

type Inventory = { datasets: { id: string; sha256: string }[]; objects: { id: string; sha256: string; bytes: number }[] };
type RecoveryInventory = {
  checkpoint: Inventory & { id: string; archiveSha256: string; scope: "POSTGRES_AND_PRIVATE_STORAGE" } &
    ({ supabaseProjectId: string } | { targetProfileId: string });
  independentCopy: { id: string; checkpointId: string; archiveSha256: string };
  restore: Inventory & { checkpointId: string; copyId: string; archiveSha256: string; isolated: boolean; outcome: "PASS" | "PARTIAL" | "FAILED" };
};
export type Recovery = Timed & {
  archiveSha256: string;
  databaseDatasets: number;
  privateObjects: number;
  inventory?: RecoveryInventory;
  environment?: "LABORATORY";
};

const inventoryId = /^[a-zA-Z0-9_.:/-]{1,250}$/;
const checkpointId = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{1,127}$/;
function inventory(value: Record<string, unknown>): boolean {
  return Array.isArray(value.datasets) && value.datasets.length > 0 && value.datasets.length <= 10_000 &&
    value.datasets.every(item => shape(item, ["id", "sha256"]) && text(item.id, inventoryId) && text(item.sha256, digestPattern)) &&
    new Set(value.datasets.map(item => item.id)).size === value.datasets.length &&
    Array.isArray(value.objects) && value.objects.length <= 10_000 &&
    value.objects.every(item => shape(item, ["id", "sha256", "bytes"]) && text(item.id, inventoryId) &&
      text(item.sha256, digestPattern) && whole(item.bytes, 0, Number.MAX_SAFE_INTEGER)) &&
    new Set(value.objects.map(item => item.id)).size === value.objects.length;
}
export function isRecovery(value: unknown): value is Recovery {
  const baseKeys = ["durationMs", "archiveSha256", "databaseDatasets", "privateObjects"];
  if (shape(value, baseKeys)) return duration(value.durationMs) && text(value.archiveSha256, digestPattern) &&
    whole(value.databaseDatasets, 1, 100_000) && whole(value.privateObjects, 0, Number.MAX_SAFE_INTEGER);
  const laboratory = shape(value, [...baseKeys, "inventory", "environment"]) && value.environment === "LABORATORY";
  if ((!laboratory && !shape(value, [...baseKeys, "inventory"])) ||
      !isRecovery({ durationMs: value.durationMs, archiveSha256: value.archiveSha256, databaseDatasets: value.databaseDatasets, privateObjects: value.privateObjects })) return false;
  const bundle = value.inventory;
  if (!shape(bundle, ["checkpoint", "independentCopy", "restore"])) return false;
  const { checkpoint, independentCopy, restore } = bundle;
  const locationKey = laboratory ? "targetProfileId" : "supabaseProjectId";
  return shape(checkpoint, ["id", "archiveSha256", locationKey, "scope", "datasets", "objects"]) &&
    text(checkpoint.id, checkpointId) && text(checkpoint.archiveSha256, digestPattern) &&
    text(checkpoint[locationKey], laboratory ? id : project) &&
    checkpoint.scope === "POSTGRES_AND_PRIVATE_STORAGE" && inventory(checkpoint) &&
    shape(independentCopy, ["id", "checkpointId", "archiveSha256"]) && text(independentCopy.id, checkpointId) &&
    text(independentCopy.checkpointId, checkpointId) && text(independentCopy.archiveSha256, digestPattern) &&
    shape(restore, ["checkpointId", "copyId", "archiveSha256", "isolated", "outcome", "datasets", "objects"]) &&
    text(restore.checkpointId, checkpointId) && text(restore.copyId, checkpointId) && text(restore.archiveSha256, digestPattern) &&
    typeof restore.isolated === "boolean" && isChoice(restore.outcome, ["PASS", "PARTIAL", "FAILED"]) && inventory(restore);
}
export type Consistency = "PASS" | "BLOCKED" | "UNKNOWN" | "NOT_EXECUTED";
export function recoveryConsistency(recovery: Recovery | null, target: Target | null): Consistency {
  if (!recovery?.inventory || !target) return "UNKNOWN";
  const { checkpoint, independentCopy, restore } = recovery.inventory;
  const same = (left: Inventory["datasets"], right: Inventory["datasets"]) => {
    const expected = new Map(left.map(item => [item.id, releaseDigest(item)]));
    return left.length === right.length && right.every(item => expected.get(item.id) === releaseDigest(item));
  };
  const isLaboratory = recovery.environment === "LABORATORY";
  const locationMatches = isLaboratory ? "targetProfileId" in checkpoint && checkpoint.targetProfileId === target.id :
    "supabaseProjectId" in checkpoint && checkpoint.supabaseProjectId === target.supabaseProjectId;
  const complete = locationMatches &&
    checkpoint.id === independentCopy.checkpointId && checkpoint.id === restore.checkpointId &&
    independentCopy.id === restore.copyId && checkpoint.archiveSha256 === recovery.archiveSha256 &&
    independentCopy.archiveSha256 === checkpoint.archiveSha256 && restore.archiveSha256 === independentCopy.archiveSha256 &&
    restore.outcome === "PASS" && restore.isolated &&
    checkpoint.datasets.length === recovery.databaseDatasets && checkpoint.objects.length === recovery.privateObjects &&
    same(checkpoint.datasets, restore.datasets) && same(checkpoint.objects, restore.objects);
  return !complete ? "BLOCKED" : isLaboratory ? "UNKNOWN" : "PASS";
}

type DeploymentIds = { apiDeploymentId: string; webDeploymentId: string };
type DataLocation = {
  postgresProjectId: string;
  storageProjectId: string;
  postgresTls: "verify-full";
  storageVisibility: "PRIVATE";
};
export type Infrastructure = DeploymentIds & {
  projectId: string; environmentId: string; apiServiceId: string; webServiceId: string; stagedChanges: boolean | null;
  configurationDigest?: string;
  dataLocation?: DataLocation;
};
export function isInfrastructure(value: unknown): value is Infrastructure {
  const keys = ["projectId", "environmentId", "apiServiceId", "webServiceId", "apiDeploymentId", "webDeploymentId", "stagedChanges"];
  if (shape(value, [...keys, "configurationDigest", "dataLocation"])) {
    const { configurationDigest, dataLocation, ...base } = value;
    return isInfrastructure(base) && text(configurationDigest, digestPattern) &&
      shape(dataLocation, ["postgresProjectId", "storageProjectId", "postgresTls", "storageVisibility"]) &&
      text(dataLocation.postgresProjectId, project) && text(dataLocation.storageProjectId, project) &&
      dataLocation.postgresTls === "verify-full" && dataLocation.storageVisibility === "PRIVATE";
  }
  return shape(value, keys) && ["projectId", "environmentId", "apiServiceId", "webServiceId"].every(key => text(value[key], uuid)) &&
    deploymentIds(value) && (value.stagedChanges === null || typeof value.stagedChanges === "boolean");
}
export function infrastructureConsistency(value: Infrastructure | null, target: Target | null): Consistency {
  if (!value || !target) return "UNKNOWN";
  if (value.projectId !== target.projectId || value.environmentId !== target.environmentId || value.apiServiceId !== target.apiServiceId ||
      value.webServiceId !== target.webServiceId || value.stagedChanges === true) return "BLOCKED";
  if (value.dataLocation && (value.dataLocation.postgresProjectId !== target.supabaseProjectId ||
      value.dataLocation.storageProjectId !== target.supabaseProjectId)) return "BLOCKED";
  return value.stagedChanges === false && value.dataLocation && value.configurationDigest ? "PASS" : "UNKNOWN";
}

type ServiceReceipt = {
  targetId: string; serviceId: string; deploymentId: string; candidateSha: string; baselineDeploymentId: string;
  baselineSha: string; configurationDigest: string; baselineObservationDigest: string;
};
type SchemaObservation = { schema: Schema; ledger: number[] };
export type Deployment = DeploymentIds & Timed & {
  services?: { API: ServiceReceipt; WEB: ServiceReceipt };
  schemaObservation?: SchemaObservation;
  startedAt?: string;
};
function deploymentIds(value: Record<string, unknown>): boolean {
  return text(value.apiDeploymentId, uuid) && text(value.webDeploymentId, uuid) &&
    value.apiDeploymentId !== value.webDeploymentId;
}
function serviceReceipt(value: unknown): value is ServiceReceipt {
  return shape(value, ["targetId", "serviceId", "deploymentId", "candidateSha", "baselineDeploymentId", "baselineSha",
    "configurationDigest", "baselineObservationDigest"]) && text(value.targetId, id) && text(value.serviceId, uuid) &&
    text(value.deploymentId, uuid) && text(value.baselineDeploymentId, uuid) && text(value.candidateSha, sha) &&
    text(value.baselineSha, sha) && text(value.configurationDigest, digestPattern) && text(value.baselineObservationDigest, digestPattern);
}
function schemaObservation(value: unknown): value is SchemaObservation {
  return shape(value, ["schema", "ledger"]) && isSchema(value.schema) &&
    Array.isArray(value.ledger) && value.ledger.length > 0 && value.ledger.length <= 100_000 &&
    value.ledger.every(version => whole(version, 1, 100_000));
}
export function isDeployment(value: unknown): value is Deployment {
  const keys = ["apiDeploymentId", "webDeploymentId", "durationMs"];
  if (shape(value, [...keys, "services", "schemaObservation", "startedAt"])) {
    const { services, schemaObservation: observed, startedAt, ...base } = value;
    return isDeployment(base) && shape(services, ["API", "WEB"]) && serviceReceipt(services.API) &&
      serviceReceipt(services.WEB) && schemaObservation(observed) && utc(startedAt);
  }
  return shape(value, keys) && deploymentIds(value) && duration(value.durationMs);
}

export function schemaMatches(observation: SchemaObservation, target: Schema): boolean {
  const first = target.origin === "LEGACY" ? 1 : 17;
  return observation.schema.origin === target.origin && observation.schema.version === target.version &&
    observation.ledger.length === target.version - first + 1 &&
    observation.ledger.every((version, index) => version === first + index);
}
export function deploymentConsistency(
  deployment: Deployment | null, baseline: Infrastructure | null, baselineDigest: string | null, manifest: ReleaseManifest,
): Consistency {
  if (!deployment || !baseline) return "UNKNOWN";
  const changed = changedServices(manifest);
  if (deployment.apiDeploymentId === baseline.webDeploymentId || deployment.webDeploymentId === baseline.apiDeploymentId ||
      (deployment.apiDeploymentId !== baseline.apiDeploymentId) !== changed.includes("API") ||
      (deployment.webDeploymentId !== baseline.webDeploymentId) !== changed.includes("WEB")) return "BLOCKED";
  if (!deployment.services || !deployment.schemaObservation || !baseline.configurationDigest || !baselineDigest) return "UNKNOWN";
  if (!schemaMatches(deployment.schemaObservation, manifest.candidate.schema)) return "BLOCKED";
  for (const service of ["API", "WEB"] as const) {
    const api = service === "API";
    const receipt = deployment.services[service];
    if (receipt.targetId !== manifest.targetId || receipt.serviceId !== (api ? baseline.apiServiceId : baseline.webServiceId) ||
        receipt.deploymentId !== (api ? deployment.apiDeploymentId : deployment.webDeploymentId) ||
        receipt.baselineDeploymentId !== (api ? baseline.apiDeploymentId : baseline.webDeploymentId) ||
        receipt.candidateSha !== manifest.candidate[api ? "apiSha" : "webSha"] ||
        receipt.baselineSha !== manifest.baseline[api ? "apiSha" : "webSha"] ||
        receipt.configurationDigest !== baseline.configurationDigest ||
        receipt.baselineObservationDigest !== baselineDigest) return "BLOCKED";
  }
  return "PASS";
}

export type Migration = Timed & { committedAt?: string; schemaObservation?: SchemaObservation };
export function isMigration(value: unknown): value is Migration {
  if (shape(value, ["durationMs", "committedAt", "schemaObservation"])) {
    return duration(value.durationMs) && utc(value.committedAt) && schemaObservation(value.schemaObservation);
  }
  return shape(value, ["durationMs"]) && duration(value.durationMs);
}
export function migrationConsistency(
  manifest: ReleaseManifest,
  migration: { outcome: Consistency; data: Migration | null; observedAt: string } | undefined,
  deployment: { outcome: Consistency; data: Deployment | null; observedAt: string } | undefined,
  baselineObservedAt: string | undefined,
): Consistency {
  if (manifest.migration === null) {
    return migration?.outcome === "PASS" ? "BLOCKED" : migration?.outcome ?? "NOT_EXECUTED";
  }
  if (deployment?.outcome === "PASS" && migration?.outcome === "NOT_EXECUTED") return "BLOCKED";
  if (migration?.outcome === "PASS" && migration.data?.schemaObservation &&
      !schemaMatches(migration.data.schemaObservation, manifest.candidate.schema)) return "BLOCKED";
  if (migration?.outcome !== "PASS" || deployment?.outcome !== "PASS" ||
      !migration.data?.committedAt || !deployment.data?.startedAt ||
      !migration.data.schemaObservation || !deployment.data.schemaObservation || !baselineObservedAt) return "UNKNOWN";
  return schemaMatches(deployment.data.schemaObservation, manifest.candidate.schema) &&
    baselineObservedAt <= migration.data.committedAt && migration.data.committedAt <= migration.observedAt &&
    migration.data.committedAt <= deployment.data.startedAt && migration.observedAt <= deployment.observedAt &&
    deployment.data.startedAt <= deployment.observedAt ? "PASS" : "BLOCKED";
}
