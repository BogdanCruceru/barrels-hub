import type { WebBaseline } from './devtest-approval-store';
import { COMMERCIAL_IPHONE } from './commercial-iphone-preparation';
import { COMMERCIAL_CONFIG_PATCH } from './commercial-web-config-migration';
import { APPROVED_READ_ONLY_TARGETS, approvedWebOnlyTarget } from "./approved-read-only-targets";
import { commercialTarget,commercialBaseline,commercialPrivateNetwork,commercialConfigurationDigest,inspectCommercialIphoneConfiguration,isExactCommercialIphoneRelease,type CommercialIphoneRelease,type CommercialInternalRouteEvidence } from './commercial-iphone-policy';
import { collectCommercialIphoneRouteHealth } from './https-health-collector';
import { request as httpsRequest } from "node:https";
import { DEVTEST_MIGRATION_ADDITIONS, DEVTEST_MIGRATION_TARGET, MigrationFailure, inspectSavedDevtestConfiguration, type SavedConfigurationObservation, type MigrationProvider } from "./devtest-web-config-migration";

import { CLIENT_IPHONE, clientPrivateNetwork, inspectClientIphoneConfiguration, clientTarget, isExactClientIphoneRelease, type ClientIphoneRelease, type ClientInternalRouteEvidence, type ClientConfigurationDiagnostic, type ClientTransportDiagnostic } from './client-iphone-policy';
import { collectClientIphoneRouteHealth } from './https-health-collector';
const clientConfigurationProofs = new WeakSet<object>();
export const isTrustedClientIphoneConfiguration = (v: unknown) => !!v && typeof v === 'object' && clientConfigurationProofs.has(v);
const TOKEN_URL = "https://backboard.railway.com/oauth/token";
const API_URL = "https://backboard.railway.com/graphql/v2";
// All identities come from the approved registry, never from the caller.
const QUERY = `query ActiveDeployments($serviceId: String!, $environmentId: String!) {
  service(id: $serviceId) { id projectId }
  environment(id: $environmentId) { id projectId }
  serviceInstance(serviceId: $serviceId, environmentId: $environmentId) {
    serviceId environmentId activeDeployments { id status meta }
  }
}`;
// These are service settings, not the deployment's effective config-as-code snapshot.
const WEB_SETTINGS_QUERY = `query DevtestWebSettings($serviceId: String!, $environmentId: String!) {
  service(id: $serviceId) { id projectId }
  environment(id: $environmentId) { id projectId }
  serviceInstance(serviceId: $serviceId, environmentId: $environmentId) {
    serviceId environmentId buildCommand startCommand preDeployCommand rootDirectory healthcheckPath healthcheckTimeout restartPolicyType restartPolicyMaxRetries builder dockerfilePath railwayConfigFile
  }
}`;
// This metadata query requests names and scope only.
const WEB_VARIABLE_NAMES_QUERY = `query DevtestWebVariableNames($environmentId: String!) {
  environment(id: $environmentId) { id projectId variables(first: 100) { edges { node { name serviceId } } pageInfo { hasNextPage } } }
}`;
// Railway's scalar returns all rendered variables. Only the fixed Dockerfile
// comparison and deployment identity leave the private response projection.
const WEB_VARIABLE_VALUE_QUERY = `query DevtestWebDockerfileValue($projectId: String!, $environmentId: String!, $serviceId: String!) {
  service(id: $serviceId) { id projectId }
  environment(id: $environmentId) { id projectId }
  serviceInstance(serviceId: $serviceId, environmentId: $environmentId) {
    serviceId environmentId buildCommand startCommand preDeployCommand rootDirectory healthcheckPath builder dockerfilePath railwayConfigFile
    activeDeployments { id status meta }
  }
  variablesForServiceDeployment(projectId: $projectId, environmentId: $environmentId, serviceId: $serviceId)
}`;
// Read only when the legacy custom file is unset. These remain service settings,
// not a provider attestation of the effective configuration of a future build.
const WEB_SUPPORTED_SETTINGS_QUERY = `query DevtestSupportedWebSettings($serviceId: String!, $environmentId: String!) {
  service(id: $serviceId) { id projectId }
  environment(id: $environmentId) { id projectId }
  environmentStagedChanges(environmentId: $environmentId)
  serviceInstance(serviceId: $serviceId, environmentId: $environmentId) {
    serviceId environmentId buildCommand startCommand preDeployCommand rootDirectory healthcheckPath healthcheckTimeout restartPolicyType restartPolicyMaxRetries builder dockerfilePath railwayConfigFile
    activeDeployments { id status meta }
  }
}`;
// Additional provenance only: `meta` is an untyped provider scalar, while
// resolvedFileConfig describes the most recent deployment that read a file.
// Neither establishes the full effective configuration of a future deploy.
const WEB_DEPLOYMENT_EVIDENCE_QUERY = `query DevtestWebDeploymentEvidence($serviceId: String!, $environmentId: String!) {
  service(id: $serviceId) { id projectId }
  environment(id: $environmentId) { id projectId }
  environmentStagedChanges(environmentId: $environmentId)
  serviceInstance(serviceId: $serviceId, environmentId: $environmentId) {
    serviceId environmentId
    activeDeployments { id projectId environmentId serviceId status meta snapshotId }
    resolvedFileConfig { deploymentId commitHash configFile fileManifest }
  }
}`;
// Railway documents this as the project-scoped OAuth grant inventory. No
// project data or variable values are requested when checking consent scope.
const DEVTEST_GRANT_QUERY = `query DevtestProjectGrant { externalWorkspaces { projects { id } } }`;
const WEB_HISTORY_QUERY = `query DevtestWebHistory($serviceId: String!, $environmentId: String!, $input: DeploymentListInput!) {
  service(id: $serviceId) { id projectId }
  environment(id: $environmentId) { id projectId }
  serviceInstance(serviceId: $serviceId, environmentId: $environmentId) { serviceId environmentId activeDeployments { id status meta } }
  deployments(input: $input, first: 50) { edges { node { id status createdAt meta canRollback } } pageInfo { hasNextPage } }
}`;
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const sha = /^[a-f0-9]{40}$/;
// A progressing Client Web receipt is an observation, never installation or
// reconciliation success. Other targets/SHAs and API states retain their gates.
const clientWebDeploying = (targetId: string, status: unknown, commit: unknown, progressingSha?: string) =>
  status==='DEPLOYING' && (typeof progressingSha === "string" && sha.test(progressingSha) && commit === progressingSha || targetId==='client-production'&&commit===CLIENT_IPHONE.candidate||targetId==='commercial'&&commit===COMMERCIAL_IPHONE.candidate);
type Fetcher = typeof fetch;
type Active = { id: string; sha: string; state: string };
export const OAUTH_DIAGNOSTICS = ["CALLBACK_REJECTED", "CALLBACK_TIMED_OUT", "TOKEN_EXCHANGE_FAILED", "TOKEN_VALIDATION_FAILED", "TOKEN_MISSING", "TOKEN_TYPE_INVALID", "TOKEN_SCOPE_INVALID", "TOKEN_EXPIRATION_INVALID", "REFRESH_TOKEN_UNEXPECTED", "PERMISSION_DENIED", "GRAPHQL_FAILED", "IDENTITY_MISMATCH", "INCOMPLETE_RESPONSE"] as const;
export type OAuthDiagnostic = typeof OAUTH_DIAGNOSTICS[number];
export const DEVTEST_GRANT_STATUSES = ["DEVTEST_GRANTED", "DEVTEST_NOT_GRANTED", "INSUFFICIENT_PERMISSION", "TOKEN_UNAUTHENTICATED", "API_ERROR", "INVALID_RESPONSE"] as const;
export type DevtestGrantStatus = typeof DEVTEST_GRANT_STATUSES[number];
export const COMMERCIAL_GRANT_STATUSES = ['COMMERCIAL_GRANTED','COMMERCIAL_NOT_GRANTED','INSUFFICIENT_PERMISSION','TOKEN_UNAUTHENTICATED','API_ERROR','INVALID_RESPONSE'] as const;
export type CommercialGrantStatus = typeof COMMERCIAL_GRANT_STATUSES[number];
export type ConfigurationGrantStatus = DevtestGrantStatus | CommercialGrantStatus;
export type ActiveReport = { status: "UNKNOWN" | "BLOCKED"; provenance: "UNVERIFIED"; authorizedToDeploy: false; observedAt: string | null; diagnostics: OAuthDiagnostic[]; services: { api: Active | null; web: Active | null } };
class PermissionDenied extends Error { constructor(readonly statusCode: 401 | 403) { super("PROVIDER_ACCESS_DENIED"); } }
type ProviderReadReason = "TIMEOUT" | "HTTP_ERROR" | "RESPONSE_TOO_LARGE" | "INVALID_JSON";
class ProviderReadFailure extends Error { constructor(readonly reason: ProviderReadReason, readonly httpStatus: number | null = null) { super(reason); } }
class ProviderTransportFailure extends Error {
  readonly diagnostic: ClientTransportDiagnostic;
  constructor(phase: ClientTransportDiagnostic['phase'], code: ClientTransportDiagnostic['code']) {
    super('PROVIDER_UNAVAILABLE');
    this.diagnostic = Object.freeze({ phase, code });
  }
}
const transportErrorCodes: readonly ClientTransportDiagnostic['code'][] = ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'ENETUNREACH', 'EHOSTUNREACH', 'EACCES', 'EPERM', 'EPROTO', 'CERT_HAS_EXPIRED', 'CERT_NOT_YET_VALID', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'ERR_TLS_CERT_ALTNAME_INVALID', 'ABORT_ERR'];
function transportErrorCode(error: unknown): ClientTransportDiagnostic['code'] {
  // Bounded code-only projection; never retain exception text, addresses or causes.
  let value: any = error;
  try {
    for (let depth = 0; depth < 3 && value && typeof value === 'object'; depth++, value = value.cause) {
      if (typeof value.code === 'string' && transportErrorCodes.includes(value.code)) return value.code;
    }
  } catch { /* Unreadable error properties remain unknown. */ }
  return 'UNKNOWN';
}
// Private capability: only the fixed HTTPS collector can mark the exact frozen result.
const trustedReports = new WeakMap<ActiveReport, string>();
type FieldPresence = "PRESENT" | "NULL" | "NOT_PROVIDED" | "UNREADABLE";
const manifestFields = {
  builder: ["build", "builder"], dockerfilePath: ["build", "dockerfilePath"], buildCommand: ["build", "buildCommand"], rootDirectory: ["rootDirectory"],
  startCommand: ["deploy", "startCommand"], preDeployCommand: ["deploy", "preDeployCommand"], healthcheckPath: ["deploy", "healthcheckPath"], healthcheckTimeout: ["deploy", "healthcheckTimeout"], restartPolicyType: ["deploy", "restartPolicyType"], restartPolicyMaxRetries: ["deploy", "restartPolicyMaxRetries"],
} as const;
type ManifestFields = Readonly<Record<keyof typeof manifestFields, FieldPresence>>;
type DeploymentEvidence = Readonly<{ status: "OBSERVED" | "UNKNOWN"; provenance: "UNVERIFIED"; readStatus: "OBSERVED" | "ACCESS_DENIED" | "READ_FAILED" | "INVALID_RESPONSE" | "TARGET_UNVERIFIED" | ProviderReadReason; httpStatus: number | null; deploymentId: string | null; deploymentSha: string | null; metadata: "SOURCE_SHA_BOUND" | "UNKNOWN"; metadataPresence: "PRESENT" | "NOT_PROVIDED" | "UNREADABLE"; manifestPresence: "PRESENT" | "NOT_PROVIDED" | "UNREADABLE"; manifestFields: ManifestFields; fileEvidence: "BOUND" | "NOT_PROVIDED" | "NOT_BOUND" | "UNREADABLE"; fileManifestPresence: "HAS_ENTRIES" | "EMPTY" | "UNREADABLE"; sufficiency: "INCOMPLETE" | "UNVERIFIED" | "UNREADABLE"; configFile: "ACTIVE_LEGACY_FILE" | "ACTIVE_NO_FILE" | "ACTIVE_OTHER_FILE" | "UNKNOWN"; snapshot: "IDENTIFIER_ONLY" | "UNKNOWN"; stagedChanges: "NONE" | "PRESENT" | "UNKNOWN"; effectiveDeploymentConfiguration: "UNKNOWN"; authorizedToDeploy: false }>;
type WebSettings = { status: "OBSERVED" | "UNKNOWN"; provenance: "UNVERIFIED"; observedAt: string | null; build: "EXPECTED_WEB_BUILD" | "OTHER_OR_MISSING" | "UNKNOWN"; start: "DEV_SERVER_SETTING" | "OTHER_OR_MISSING" | "UNKNOWN"; preDeploy: "NONE" | "PRESENT" | "UNKNOWN"; root: "ROOT" | "OTHER" | "UNKNOWN"; builder: "RAILPACK" | "OTHER" | "UNKNOWN"; dockerfile: "EXPECTED_SERVICE_PATH" | "OTHER_SERVICE_PATH" | "UNSET" | "UNKNOWN"; dockerfileOverride: "ABSENT" | "PRESENT" | "VERIFIED_EXPECTED" | "UNKNOWN"; overrideDeploymentId: string | null; overrideDeploymentSha: string | null; configFile: "EXPECTED_SERVICE_FILE" | "OTHER_SERVICE_FILE" | "UNSET" | "UNKNOWN"; supportedServiceSettings: "MATCH" | "UNKNOWN"; supportedDeploymentId: string | null; supportedDeploymentSha: string | null; stagedChanges: "NONE" | "PRESENT" | "UNKNOWN"; deploymentEvidence?: DeploymentEvidence; effectiveDeploymentConfiguration: "UNKNOWN"; authorizedToDeploy: false };
type WebHistory = { status: "OBSERVED" | "UNKNOWN"; provenance: "UNVERIFIED"; observedAt: string | null; current: { id: string; sha: string; canRollback: boolean } | null; previous: { id: string; sha: string; createdAt: string } | null; recent: { id: string; sha: string | null; status: string; createdAt: string }[]; historyCoverage: "ORDERED_PREFIX" | "UNKNOWN"; authorizedToDeploy: false };
const trustedSettings = new WeakSet<object>();
const trustedSavedConfigurations = new WeakSet<object>();
export const isTrustedSavedDevtestConfiguration = (value: unknown): value is SavedConfigurationObservation => !!value && typeof value === "object" && trustedSavedConfigurations.has(value);
const trustedHistory = new WeakMap<object, string>();
export const isTrustedDevtestWebSettings = (value: unknown): value is WebSettings => !!value && typeof value === "object" && trustedSettings.has(value);
export const isTrustedWebOnlyHistory = (value: unknown, targetId: unknown): value is WebHistory => !!value && typeof value === "object" && typeof targetId === "string" && trustedHistory.get(value) === targetId;
export const isTrustedDevtestWebHistory = (value: unknown): value is WebHistory => isTrustedWebOnlyHistory(value, "development-test");
const fixedHttpsRequest = httpsRequest;
export const isTrustedRailwayReport = (value: ActiveReport, instanceId: string): boolean => trustedReports.get(value) === instanceId;

const fixedFetch: Fetcher = (input, init) => fixedApiFetch(input, init, false);
// Private capability: only the Client configuration collector selects this
// adapter; the shared OAuth adapter remains Bearer-only.
const fixedClientProjectFetch: Fetcher = (input, init) => fixedApiFetch(input, init, true);
const fixedCommercialProjectFetch: Fetcher = (input,init)=>fixedApiFetch(input,init,'commercial');
async function fixedApiFetch(input: Parameters<Fetcher>[0], init: Parameters<Fetcher>[1], clientProject: boolean | 'commercial' | 'devtest' | 'commercial-web' | 'client-web', clientDeploymentId?: string): Promise<Response> {
  if (input !== API_URL || !init || init.method !== "POST" || typeof init.body !== "string" || !init.headers || typeof init.headers !== "object" || init.redirect !== "error") throw new ProviderTransportFailure('REQUEST_VALIDATION', 'REQUEST_SHAPE_REJECTED');
  const headers = init.headers as Record<string, string>;
  if (clientProject) {
    if (Object.keys(headers).sort().join(',') !== 'Project-Access-Token,content-type' || !/^[\x21-\x7e]{1,8192}$/.test(headers['Project-Access-Token'] ?? '') || headers['content-type'] !== 'application/json') throw new ProviderTransportFailure('REQUEST_VALIDATION', 'REQUEST_HEADERS_REJECTED');
    const allowed = clientProject === 'devtest' ? devtestProjectReadBodies().includes(init.body)
      : clientProject === 'commercial' ? isCommercialConfigurationBody(init.body)
      : clientProject === 'commercial-web' || clientProject === 'client-web'
        ? projectWebReadBodies(clientProject === 'commercial-web' ? "commercial" : "client-production").includes(init.body)
        : CLIENT_PROJECT_CONFIGURATION_BODIES.includes(init.body) || isClientEndpointBody(init.body) ||
          !!clientDeploymentId && uuid.test(clientDeploymentId) &&
            init.body === JSON.stringify({ query: CLIENT_INTERNAL_API, variables: { ...clientInternalVariables, deploymentId: clientDeploymentId } });
    if (!allowed) throw new ProviderTransportFailure('REQUEST_VALIDATION', 'REQUEST_SHAPE_REJECTED');
  } else if (Object.keys(headers).sort().join(",") !== "authorization,content-type" || !/^Bearer [^\r\n]{1,8192}$/.test(headers.authorization ?? "") || headers["content-type"] !== "application/json") throw new ProviderTransportFailure('REQUEST_VALIDATION', 'REQUEST_HEADERS_REJECTED');
  try { return await new Promise<Response>((resolve, reject) => {
    const req = fixedHttpsRequest(API_URL, { method: "POST", headers, signal: init.signal ?? undefined, timeout: 10_000, rejectUnauthorized: true, minVersion: "TLSv1.2" }, res => {
      const chunks: Buffer[] = []; let size = 0;
      res.on("data", (chunk: Buffer) => { size += chunk.length; if (size > 131_072) { reject(new ProviderReadFailure("RESPONSE_TOO_LARGE")); req.destroy(); } else chunks.push(chunk); });
      res.on("error", error => reject(init.signal?.aborted ? new ProviderReadFailure("TIMEOUT") : new ProviderTransportFailure('RESPONSE_READ', transportErrorCode(error))));
      res.on("end", () => { try { const status = res.statusCode ?? 500; resolve(new Response([204, 205, 304].includes(status) ? null : Buffer.concat(chunks), { status })); } catch { reject(new ProviderTransportFailure('RESPONSE_BUILD', 'RESPONSE_BUILD_FAILED')); } });
    });
    req.on("timeout", () => { reject(new ProviderReadFailure("TIMEOUT")); req.destroy(); });
    req.on("error", (error: NodeJS.ErrnoException) => reject(init.signal?.aborted || error?.code === "ETIMEDOUT" ? new ProviderReadFailure("TIMEOUT") : new ProviderTransportFailure('REQUEST', transportErrorCode(error))));
    req.end(init.body as string);
  }); } catch (error) {
    if (error instanceof ProviderReadFailure || error instanceof ProviderTransportFailure) throw error;
    throw new ProviderTransportFailure('REQUEST', transportErrorCode(error));
  }
}

// The persistent viewer flow uses a fixed TLS endpoint and never follows a
// redirect. It is separate from the privileged, short-lived configuration flow.
const fixedTokenFetch: Fetcher = async (input, init) => {
  if (input !== TOKEN_URL || !init || init.method !== "POST" || typeof init.body !== "string" || !init.headers || typeof init.headers !== "object" || init.redirect !== "error") throw new Error("INVALID_REQUEST");
  const headers = init.headers as Record<string, string>;
  if (Object.keys(headers).join(",") !== "content-type" || headers["content-type"] !== "application/x-www-form-urlencoded") throw new Error("INVALID_REQUEST");
  return await new Promise<Response>((resolve, reject) => {
    const req = fixedHttpsRequest(TOKEN_URL, { method: "POST", headers, signal: init.signal ?? undefined, timeout: 10_000, rejectUnauthorized: true, minVersion: "TLSv1.2" }, res => {
      const chunks: Buffer[] = []; let size = 0;
      res.on("data", (chunk: Buffer) => { size += chunk.length; if (size > 131_072) req.destroy(); else chunks.push(chunk); });
      res.on("error", () => reject(new Error("PROVIDER_UNAVAILABLE")));
      res.on("end", () => { try { resolve(new Response(Buffer.concat(chunks), { status: res.statusCode ?? 500 })); } catch { reject(new Error("PROVIDER_UNAVAILABLE")); } });
    });
    req.on("timeout", () => req.destroy()); req.on("error", () => reject(new Error("PROVIDER_UNAVAILABLE")));
    req.end(init.body as string);
  });
};

async function projectedJson<T>(fetcher: Fetcher, url: string, init: RequestInit, project: (value: unknown) => T): Promise<T> {
  const signal = AbortSignal.timeout(10_000);
  let response: Response;
  try { response = await fetcher(url, { ...init, redirect: "error", signal }); }
  catch (error) {
    if (error instanceof ProviderReadFailure) throw error;
    if (signal.aborted || error instanceof Error && error.name === "TimeoutError") throw new ProviderReadFailure("TIMEOUT");
    throw error;
  }
  if (response.status === 401 || response.status === 403) throw new PermissionDenied(response.status);
  if (!response.ok) throw new ProviderReadFailure("HTTP_ERROR", response.status >= 300 && response.status <= 599 ? response.status : null);
  if (!response.body) throw new ProviderReadFailure("INVALID_JSON");
  const reader = response.body.getReader(); let size = 0; const parts: Uint8Array[] = [];
  try {
    while (true) { const item = await reader.read(); if (item.done) break; size += item.value.byteLength; if (size > 131_072) throw new ProviderReadFailure("RESPONSE_TOO_LARGE"); parts.push(item.value); }
  } catch (error) {
    if (error instanceof ProviderReadFailure) throw error;
    if (signal.aborted || error instanceof Error && error.name === "TimeoutError") throw new ProviderReadFailure("TIMEOUT");
    throw error;
  } finally { await reader.cancel().catch(() => undefined); }
  // Parse transiently in process memory; the caller receives only its projection.
  let value: unknown;
  try { value = JSON.parse(Buffer.concat(parts).toString("utf8")) as unknown; } catch { throw new ProviderReadFailure("INVALID_JSON"); }
  return project(value);
}
async function json(fetcher: Fetcher, url: string, init: RequestInit): Promise<unknown> { return projectedJson(fetcher, url, init, value => value); }

const MIGRATION_SNAPSHOT = `query DevtestConfigurationMigrationSnapshot($environmentId: String!, $web: String!, $api: String!, $input: DeploymentListInput!) {
  environment(id: $environmentId) { id projectId config(decryptVariables: false) }
  service(id: $web) { id projectId }
  apiService: service(id: $api) { id projectId }
  web: serviceInstance(serviceId: $web, environmentId: $environmentId) { serviceId environmentId restartPolicyType activeDeployments { id status meta } }
  api: serviceInstance(serviceId: $api, environmentId: $environmentId) { serviceId environmentId activeDeployments { id status meta } }
  environmentStagedChanges(environmentId: $environmentId) { id environmentId status patch(decryptVariables: false) }
  deployments(input: $input, first: 50) { edges { node { id serviceId environmentId status createdAt } } }
}`;
const CLIENT_IPHONE_SNAPSHOT = MIGRATION_SNAPSHOT.replace("query DevtestConfigurationMigrationSnapshot(", "query ClientIphoneConfigurationSnapshot($projectId: String!, ").replace(/}\s*$/, "variablesForServiceDeployment(projectId: $projectId, environmentId: $environmentId, serviceId: $web) }");
const CLIENT_INTERNAL_API = `query ClientInternalApiRoute($environmentId: String!, $api: String!, $deploymentId: String!) {
  environment(id: $environmentId) { id projectId }
  apiService: service(id: $api) { id projectId }
  api: serviceInstance(serviceId: $api, environmentId: $environmentId) { id serviceId environmentId domains { serviceDomains { domain targetPort } } activeDeployments { id status meta snapshotId } }
  apiSnapshot: deploymentSnapshot(deploymentId: $deploymentId) { id variables }
  privateNetworks(environmentId: $environmentId) { publicId projectId environmentId dnsName deletedAt }
}`;
const CLIENT_INTERNAL_ENDPOINT = `query ClientInternalApiEndpoint($environmentId: String!, $api: String!, $privateNetworkId: String!) {
  privateNetworkEndpoint(environmentId: $environmentId, serviceId: $api, privateNetworkId: $privateNetworkId) { publicId serviceInstanceId dnsName newDnsName syncStatus deletedAt }
}`;
const clientInternalVariables = Object.freeze({ environmentId: clientTarget.environmentId, api: clientTarget.apiServiceId, deploymentId: CLIENT_IPHONE.apiId });
function isClientEndpointBody(body: string) {
  try {
    const q = JSON.parse(body), v = q?.variables;
    return q?.query === CLIENT_INTERNAL_ENDPOINT && Object.keys(q).sort().join(',') === 'query,variables'
      && v?.environmentId === clientTarget.environmentId && v.api === clientTarget.apiServiceId && Object.keys(v).sort().join(',') === 'api,environmentId,privateNetworkId'
      && typeof v?.privateNetworkId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v.privateNetworkId)
      && body === JSON.stringify({ query: CLIENT_INTERNAL_ENDPOINT, variables: { environmentId: clientTarget.environmentId, api: clientTarget.apiServiceId, privateNetworkId: v.privateNetworkId } });
  } catch { return false; }
}
// Exact serialized read-only requests bind the Project Token capability to the
// approved Client project/environment/Web/API. No caller-supplied query or scope.
const CLIENT_PROJECT_CONFIGURATION_BODIES = Object.freeze([
  JSON.stringify({ query: CLIENT_IPHONE_SNAPSHOT, variables: { projectId: clientTarget.projectId, environmentId: clientTarget.environmentId, web: clientTarget.webServiceId, api: clientTarget.apiServiceId, input: { projectId: clientTarget.projectId, environmentId: clientTarget.environmentId } } }),
  JSON.stringify({ query: WEB_SETTINGS_QUERY, variables: { serviceId: clientTarget.webServiceId, environmentId: clientTarget.environmentId } }),
  JSON.stringify({ query: CLIENT_INTERNAL_API, variables: clientInternalVariables }),
]);
export async function readClientIphoneConfiguration(token: string, fetcher: Fetcher = fixedFetch, credentialKind: "bearer" | "project" = "bearer", release?: ClientIphoneRelease, expected?: WebBaseline) {
  const t = clientTarget, observedAt = new Date().toISOString();
  const internalVariables = expected ? { ...clientInternalVariables, deploymentId: expected.apiDeploymentId } : clientInternalVariables;
  let report: ReturnType<typeof inspectClientIphoneConfiguration>;
  const failed = (diagnostics: ClientConfigurationDiagnostic[]) => Object.freeze({ ...inspectClientIphoneConfiguration(null, null, observedAt), diagnostics: Object.freeze(diagnostics.map(v => Object.freeze(v))) });
  if (!/^[\x21-\x7e]{1,8192}$/.test(token)) {
    report = failed([{ request: 'CREDENTIAL', field: null, reason: 'CREDENTIAL_UNAVAILABLE', httpStatus: null }]);
  } else {
    const reader: Fetcher = fetcher === fixedFetch && credentialKind === 'project'
      ? expected ? (input, init) => fixedApiFetch(input, init, true, expected.apiDeploymentId) : fixedClientProjectFetch
      : fetcher;
    const get = (query: string, variables: object) => json(reader, API_URL, { method: 'POST', headers: { ...(credentialKind === 'project' ? { 'Project-Access-Token': token } : { authorization: 'Bearer ' + token }), 'content-type': 'application/json' }, body: JSON.stringify({ query, variables }) });
    const reads = await Promise.allSettled([get(CLIENT_IPHONE_SNAPSHOT, { projectId: t.projectId, environmentId: t.environmentId, web: t.webServiceId, api: t.apiServiceId, input: { projectId: t.projectId, environmentId: t.environmentId } }), get(WEB_SETTINGS_QUERY, { serviceId: t.webServiceId, environmentId: t.environmentId })]);
    const diagnostics: ClientConfigurationDiagnostic[] = [];
    reads.forEach((read, i) => {
      if (read.status !== 'rejected') return;
      const error = read.reason;
      diagnostics.push({ request: i === 0 ? 'SNAPSHOT' : 'SETTINGS', field: null,
        reason: error instanceof PermissionDenied ? 'ACCESS_DENIED' : error instanceof ProviderReadFailure ? error.reason : 'READ_FAILED',
        httpStatus: error instanceof PermissionDenied ? error.statusCode : error instanceof ProviderReadFailure ? error.httpStatus : null,
        ...(error instanceof PermissionDenied || error instanceof ProviderReadFailure ? {} : { transport: error instanceof ProviderTransportFailure ? error.diagnostic : Object.freeze({ phase: 'UNKNOWN' as const, code: transportErrorCode(error) }) }) });
    });
    let internalRouteEvidence: ClientInternalRouteEvidence | undefined;
    if (!diagnostics.length) {
      const snapshot: any = (reads[0] as PromiseFulfilledResult<unknown>).value;
      const proxy = snapshot?.data?.variablesForServiceDeployment?.API_PROXY_UPSTREAM;
      if (typeof proxy === 'string' && proxy.length <= 2048 && /^http:\/\/[a-z0-9-]+\.railway\.internal:[1-9][0-9]{0,4}\/?$/.test(proxy)) {
        try {
          const raw = await get(CLIENT_INTERNAL_API, internalVariables), network = clientPrivateNetwork(raw);
          if (network) internalRouteEvidence = { raw, endpoint: await get(CLIENT_INTERNAL_ENDPOINT, { environmentId: t.environmentId, api: t.apiServiceId, privateNetworkId: network.publicId }) };
          const vars = (raw as any)?.data?.apiSnapshot?.variables;
          if (internalRouteEvidence && fetcher === fixedFetch && isExactClientIphoneRelease(release) && vars && typeof vars === 'object' && !Array.isArray(vars) && !Object.hasOwn(vars, 'PORT')) {
            const health = await collectClientIphoneRouteHealth();
            if (health.status === 'PASS') {
              // Re-read the complete configuration and identities once after
              // the GET. Any error/drift leaves the missing-PORT route blocked.
              const after = await Promise.all([
                get(CLIENT_IPHONE_SNAPSHOT, { projectId: t.projectId, environmentId: t.environmentId, web: t.webServiceId, api: t.apiServiceId, input: { projectId: t.projectId, environmentId: t.environmentId } }),
                get(WEB_SETTINGS_QUERY, { serviceId: t.webServiceId, environmentId: t.environmentId }),
                get(CLIENT_INTERNAL_API, internalVariables),
                get(CLIENT_INTERNAL_ENDPOINT, { environmentId: t.environmentId, api: t.apiServiceId, privateNetworkId: network.publicId }),
              ]);
              internalRouteEvidence.fallback = { release: Object.freeze({ ...release! }), health, after: { snapshot: after[0], settings: after[1], raw: after[2], endpoint: after[3] } };
            }
          }
        } catch { /* Missing/denied evidence blocks the route; no retry or raw error. */ }
      }
    }
    report = diagnostics.length ? failed(diagnostics) : inspectClientIphoneConfiguration((reads[0] as PromiseFulfilledResult<unknown>).value, (reads[1] as PromiseFulfilledResult<unknown>).value, observedAt, internalRouteEvidence, expected);
  }
  if (fetcher === fixedFetch) clientConfigurationProofs.add(report);
  return report;
}
const MIGRATION_STAGE = `mutation StageDevtestWebConfiguration($environmentId: String!, $input: EnvironmentConfig!) {
  environmentStageChanges(environmentId: $environmentId, input: $input, merge: true) { id status }
}`;
const MIGRATION_SAVE = `mutation SaveDevtestWebConfigurationWithoutDeploy($environmentId: String!) {
  environmentPatchCommitStaged(environmentId: $environmentId, commitMessage: "Migrate DevTest Web native configuration without deployment", skipDeploys: true)
}`;

/** No caller-supplied target, patch, query, deployment switch or credential export. */
export function createDevtestMigrationProvider(token: string, valid: () => boolean, fetcher: Fetcher = fixedFetch): MigrationProvider {
  const t = DEVTEST_MIGRATION_TARGET;
  const request = async (query: string, variables: object) => {
    if (!valid() || !/^[\x21-\x7e]{1,8192}$/.test(token)) throw new MigrationFailure("SESSION_REQUIRED");
    try {
      return await json(fetcher, API_URL, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ query, variables }) });
    } catch { throw new MigrationFailure("PROVIDER_UNAVAILABLE"); }
  };
  return Object.freeze({
    read: () => request(MIGRATION_SNAPSHOT, { environmentId: t.environmentId, web: t.webServiceId, api: t.apiServiceId, input: { projectId: t.projectId, environmentId: t.environmentId } }),
    stage: () => request(MIGRATION_STAGE, { environmentId: t.environmentId, input: { services: { [t.webServiceId]: DEVTEST_MIGRATION_ADDITIONS } } }),
    commit: () => request(MIGRATION_SAVE, { environmentId: t.environmentId }),
  });
}

/** Member OAuth only, supplied by the separate Commercial configuration session.
 * Fixed queries and target; never accepts Project-Access-Token or deploy flags. */
export function createCommercialMigrationProvider(token:string,valid:()=>boolean,fetcher:Fetcher=fixedFetch):MigrationProvider {
  const t=commercialTarget;
  const request=async(query:string,variables:object)=>{
    if(!valid()||!/^[\x21-\x7e]{1,8192}$/.test(token))throw new MigrationFailure('SESSION_REQUIRED');
    try{return await json(fetcher,API_URL,{method:'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({query,variables})});}
    catch{throw new MigrationFailure('PROVIDER_UNAVAILABLE');}
  };
  const query=MIGRATION_SNAPSHOT.replace('DevtestConfigurationMigrationSnapshot','CommercialConfigurationMigrationSnapshot').replace('restartPolicyType activeDeployments','restartPolicyType rootDirectory startCommand healthcheckPath healthcheckTimeout restartPolicyMaxRetries builder dockerfilePath buildCommand preDeployCommand railwayConfigFile activeDeployments');
  return Object.freeze({
    read:()=>request(query,{environmentId:t.environmentId,web:t.webServiceId,api:t.apiServiceId,input:{projectId:t.projectId,environmentId:t.environmentId}}),
    stage:()=>request(`mutation StageCommercialWebConfiguration($environmentId: String!, $input: EnvironmentConfig!) { environmentStageChanges(environmentId: $environmentId, input: $input, merge: true) { id status } }`,{environmentId:t.environmentId,input:COMMERCIAL_CONFIG_PATCH}),
    commit:()=>request(`mutation SaveCommercialWebConfigurationWithoutDeploy($environmentId: String!) { environmentPatchCommitStaged(environmentId: $environmentId, commitMessage: "Save approved Commercial Web iPhone settings without deployment", skipDeploys: true) }`,{environmentId:t.environmentId}),
  });
}

/** Uses only the existing fixed snapshot query; never stage/commit or CLI credentials. */
export async function readSavedDevtestConfiguration(token: string, fetcher: Fetcher = fixedFetch, checkDeployments = false): Promise<SavedConfigurationObservation> {
  const observedAt = new Date().toISOString();
  let report: SavedConfigurationObservation;
  try { report = inspectSavedDevtestConfiguration(await createDevtestMigrationProvider(token, () => true, fetcher).read(), observedAt, checkDeployments); }
  catch { report = Object.freeze({ ...inspectSavedDevtestConfiguration(null, observedAt), diagnostic: null, reasons: Object.freeze(["READ_FAILED" as const]) }); }
  if (fetcher === fixedFetch) trustedSavedConfigurations.add(report);
  return report;
}

function devtestProjectReadBodies() {
  const { projectId, environmentId, webServiceId: web, apiServiceId: api } = DEVTEST_MIGRATION_TARGET;
  const webScope = { serviceId: web, environmentId };
  const body = (query: string, variables: object) => JSON.stringify({ query, variables });
  return [
    body(QUERY, { serviceId: api, environmentId }),
    body(QUERY, webScope),
    body(WEB_SETTINGS_QUERY, webScope),
    body(WEB_VARIABLE_VALUE_QUERY, { projectId, environmentId, serviceId: web }),
    body(WEB_HISTORY_QUERY, { ...webScope, input: { projectId, environmentId, serviceId: web } }),
    body(MIGRATION_SNAPSHOT, { environmentId, web, api, input: { projectId, environmentId } }),
  ];
}

/** Collect the exact existing read-only evidence with the environment-bound token.
 * The private adapter cannot send a mutation or a request for another target.
 */
export async function readDevtestProjectEvidence(token: string, purpose: "release" | "active" | "history" | "reconciliation" = "release", checkDeployments = false, progressingSha?: string) {
  const fetcher: Fetcher = (input, init) => fixedApiFetch(input, {
    ...init, headers: { "Project-Access-Token": token, "content-type": "application/json" },
  }, "devtest");
  const [active, history, settings, saved] = await Promise.all([
    purpose !== "history" ? readActiveDeployments(token, "development-test", fetcher, progressingSha) : null,
    purpose !== "active" ? readWebOnlyHistory(token, "development-test", fetcher, progressingSha) : null,
    purpose === "release" ? readDevtestWebSettingsInternal(token, fetcher, true, true) : null,
    purpose === "release" || purpose === "reconciliation"
      ? readSavedDevtestConfiguration(token, fetcher, purpose === "reconciliation" || checkDeployments) : null,
  ]);
  return { active, history, settings, saved };
}

function projectWebReadBodies(targetId: "commercial" | "client-production") {
  const target = approvedWebOnlyTarget(targetId)!;
  const { projectId, environmentId } = target;
  const web = { serviceId: target.webServiceId, environmentId };
  return [web, { serviceId: target.apiServiceId, environmentId }].map(variables => JSON.stringify({ query: QUERY, variables }))
    .concat(JSON.stringify({ query: WEB_HISTORY_QUERY, variables: { ...web, input: { projectId, environmentId, serviceId: web.serviceId } } }));
}

export async function readProjectWebEvidence(token: string, targetId: "commercial" | "client-production",
  purpose: "release" | "active" | "history" | "reconciliation", catalogBaseline?: Pick<WebBaseline, "apiSha" | "webSha">,
  progressingSha?: string) {
  const fetcher: Fetcher = (input, init) => fixedApiFetch(input, {
    ...init, headers: { "Project-Access-Token": token, "content-type": "application/json" },
  }, targetId === "commercial" ? "commercial-web" : "client-web");
  const [active, history] = await Promise.all([
    purpose !== "history" ? readActiveDeployments(token, targetId, fetcher, progressingSha) : null,
    purpose !== "active" ? readWebOnlyHistory(token, targetId, fetcher, progressingSha) : null,
  ]);
  const api = active?.services.api, web = active?.services.web;
  const expected = catalogBaseline && active?.diagnostics.length === 0 && api?.state === "SUCCESS" && web?.state === "SUCCESS" &&
    api.sha === catalogBaseline.apiSha && web.sha === catalogBaseline.webSha
    ? { apiSha: api.sha, webSha: web.sha, apiDeploymentId: api.id, webDeploymentId: web.id } : undefined;
  const saved = purpose === "release" && (!catalogBaseline || expected) ?
    targetId === "commercial" ? await readCommercialIphoneConfiguration(token, undefined, expected ? undefined : COMMERCIAL_IPHONE, expected)
      : await readClientIphoneConfiguration(token, undefined, "project", expected ? undefined : CLIENT_IPHONE, expected) : null;
  return { active, history, saved, settings: null };
}

/** Inspect only the fixed DevTest Web deployment. Provider metadata binds a
 * SHA and possibly a file to that deployment; it does not attest effective
 * build/start settings. Staged values and manifest contents never leave here. */
export async function readDevtestWebDeploymentEvidence(token: string, fetcher: Fetcher = fetch): Promise<DeploymentEvidence> {
  const fields = (manifest: unknown, absent: boolean): ManifestFields => Object.freeze(Object.fromEntries(Object.entries(manifestFields).map(([name, path]) => {
    if (absent) return [name, "NOT_PROVIDED"];
    let value: unknown = manifest;
    for (const key of path) {
      if (value === null) return [name, "NOT_PROVIDED"];
      if (!object(value)) return [name, "UNREADABLE"];
      if (!Object.hasOwn(value, key)) return [name, "NOT_PROVIDED"];
      value = value[key];
    }
    return [name, value === null ? "NULL" : "PRESENT"];
  })) as ManifestFields);
  const unknown = (readStatus: DeploymentEvidence["readStatus"] = "READ_FAILED", httpStatus: number | null = null): DeploymentEvidence => Object.freeze({ status: "UNKNOWN", provenance: "UNVERIFIED", readStatus, httpStatus, deploymentId: null, deploymentSha: null, metadata: "UNKNOWN", metadataPresence: "UNREADABLE", manifestPresence: "UNREADABLE", manifestFields: fields(undefined, false), fileEvidence: "UNREADABLE", fileManifestPresence: "UNREADABLE", sufficiency: "UNREADABLE", configFile: "UNKNOWN", snapshot: "UNKNOWN", stagedChanges: "UNKNOWN", effectiveDeploymentConfiguration: "UNKNOWN", authorizedToDeploy: false });
  const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!;
  if (typeof token !== "string" || !token || token.length > 8192) return unknown();
  try {
    return await projectedJson<DeploymentEvidence>(fetcher, API_URL, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ query: WEB_DEPLOYMENT_EVIDENCE_QUERY, variables: { serviceId: target.webServiceId, environmentId: target.environmentId } }) }, raw => {
      if (!object(raw) || Object.hasOwn(raw, "errors") || !object(raw.data)) return unknown("INVALID_RESPONSE");
      const { service, environment, serviceInstance: instance } = raw.data;
      if (!object(service) || !object(environment) || !object(instance) || service.id !== target.webServiceId || service.projectId !== target.projectId || environment.id !== target.environmentId || environment.projectId !== target.projectId || instance.serviceId !== target.webServiceId || instance.environmentId !== target.environmentId || !Array.isArray(instance.activeDeployments) || instance.activeDeployments.length !== 1) return unknown("TARGET_UNVERIFIED");
      const active = instance.activeDeployments[0];
      if (!object(active) || typeof active.id !== "string" || !uuid.test(active.id) || active.projectId !== target.projectId || active.environmentId !== target.environmentId || active.serviceId !== target.webServiceId || active.status !== "SUCCESS") return unknown("TARGET_UNVERIFIED");
      const hasMeta = Object.hasOwn(active, "meta"), meta = active.meta;
      const metadataPresence = !hasMeta ? "UNREADABLE" as const : meta === null ? "NOT_PROVIDED" as const : object(meta) ? "PRESENT" as const : "UNREADABLE" as const;
      const hasManifest = object(meta) && Object.hasOwn(meta, "serviceManifest"), manifest = object(meta) ? meta.serviceManifest : undefined;
      const manifestPresence = metadataPresence === "NOT_PROVIDED" || metadataPresence === "PRESENT" && (!hasManifest || manifest === null) ? "NOT_PROVIDED" as const : object(manifest) ? "PRESENT" as const : "UNREADABLE" as const;
      const manifestFieldPresence = fields(manifest, manifestPresence === "NOT_PROVIDED");
      const sufficiency = manifestPresence === "UNREADABLE" || Object.values(manifestFieldPresence).includes("UNREADABLE") ? "UNREADABLE" as const : manifestPresence === "NOT_PROVIDED" || Object.values(manifestFieldPresence).includes("NOT_PROVIDED") ? "INCOMPLETE" as const : "UNVERIFIED" as const;
      const stagedChanges = !Object.hasOwn(raw.data, "environmentStagedChanges") ? "UNKNOWN" as const : raw.data.environmentStagedChanges === null ? "NONE" as const : "PRESENT" as const;
      const snapshot = typeof active.snapshotId === "string" && uuid.test(active.snapshotId) ? "IDENTIFIER_ONLY" as const : "UNKNOWN" as const;
      const file = instance.resolvedFileConfig;
      const hasFile = Object.hasOwn(instance, "resolvedFileConfig");
      const fileEvidence = !hasFile ? "UNREADABLE" as const : file === null ? "NOT_PROVIDED" as const : !object(file) || typeof file.deploymentId !== "string" || !uuid.test(file.deploymentId) || typeof file.commitHash !== "string" || !sha.test(file.commitHash) || !Object.hasOwn(file, "configFile") || file.configFile !== null && (typeof file.configFile !== "string" || file.configFile.length < 1 || file.configFile.length > 1024) || !object(file.fileManifest) || !object(meta) || typeof meta.commitHash !== "string" || !sha.test(meta.commitHash) ? "UNREADABLE" as const : file.deploymentId !== active.id || file.commitHash !== meta.commitHash ? "NOT_BOUND" as const : "BOUND" as const;
      if (!object(meta) || typeof meta.commitHash !== "string" || !sha.test(meta.commitHash)) return Object.freeze({ ...unknown("OBSERVED"), metadataPresence, manifestPresence, manifestFields: manifestFieldPresence, fileEvidence, sufficiency, stagedChanges, snapshot });
      let configFile: DeploymentEvidence["configFile"] = "UNKNOWN";
      if (fileEvidence === "BOUND" && object(file) && object(file.fileManifest)) {
        if (file.configFile === null && Object.keys(file.fileManifest).length === 0) configFile = "ACTIVE_NO_FILE";
        else if (file.configFile === "/apps/web/railway.toml" || file.configFile === "apps/web/railway.toml") configFile = "ACTIVE_LEGACY_FILE";
        else if (typeof file.configFile === "string" && file.configFile.length > 0 && file.configFile.length <= 1024) configFile = "ACTIVE_OTHER_FILE";
      }
      const fileManifestPresence = fileEvidence === "BOUND" && object(file) && object(file.fileManifest) ? Object.keys(file.fileManifest).length ? "HAS_ENTRIES" as const : "EMPTY" as const : "UNREADABLE" as const;
      return Object.freeze({ status: "OBSERVED" as const, provenance: "UNVERIFIED" as const, readStatus: "OBSERVED" as const, httpStatus: null, deploymentId: active.id, deploymentSha: meta.commitHash, metadata: "SOURCE_SHA_BOUND" as const, metadataPresence, manifestPresence, manifestFields: manifestFieldPresence, fileEvidence, fileManifestPresence, sufficiency, configFile, snapshot, stagedChanges, effectiveDeploymentConfiguration: "UNKNOWN" as const, authorizedToDeploy: false as const });
    });
  } catch (error) { return error instanceof PermissionDenied ? unknown("ACCESS_DENIED") : error instanceof ProviderReadFailure ? unknown(error.reason, error.httpStatus) : unknown("READ_FAILED"); }
}

/** Project only fixed diagnostic categories; never return provider identities. */
async function checkConfigurationProjectGrant(token: string, fetcher: Fetcher, commercial=false): Promise<ConfigurationGrantStatus> {
  if (typeof token !== "string" || !token || token.length > 8192) return "TOKEN_UNAUTHENTICATED";
  const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === (commercial ? 'commercial' : "development-test"))!;
  try {
    return await projectedJson<ConfigurationGrantStatus>(fetcher, API_URL, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ query: DEVTEST_GRANT_QUERY }) }, raw => {
      if (!object(raw)) return "INVALID_RESPONSE";
      if (Object.hasOwn(raw, "errors")) {
        if (Array.isArray(raw.errors) && raw.errors.length > 0 && raw.errors.every(error => object(error) && object(error.extensions) && error.extensions.code === "FORBIDDEN")) return "INSUFFICIENT_PERMISSION";
        if (Array.isArray(raw.errors) && raw.errors.length > 0 && raw.errors.every(error => object(error) && object(error.extensions) && error.extensions.code === "UNAUTHENTICATED")) return "TOKEN_UNAUTHENTICATED";
        return "API_ERROR";
      }
      if (!object(raw.data) || !Array.isArray(raw.data.externalWorkspaces) || raw.data.externalWorkspaces.length > 100) return "INVALID_RESPONSE";
      let foundDevtest = false, count = 0;
      for (const workspace of raw.data.externalWorkspaces) {
        if (!object(workspace) || !Array.isArray(workspace.projects) || workspace.projects.length > 100) return "INVALID_RESPONSE";
        for (const project of workspace.projects) {
          if (!object(project) || typeof project.id !== "string" || !uuid.test(project.id.toLowerCase()) || ++count > 10000) return "INVALID_RESPONSE";
          if (project.id.toLowerCase() === target.projectId.toLowerCase()) foundDevtest = true;
        }
      }
      return commercial ? foundDevtest ? 'COMMERCIAL_GRANTED' : 'COMMERCIAL_NOT_GRANTED' : foundDevtest ? "DEVTEST_GRANTED" : "DEVTEST_NOT_GRANTED";
    });
  } catch (error) { return error instanceof PermissionDenied ? error.statusCode === 401 ? "TOKEN_UNAUTHENTICATED" : "INSUFFICIENT_PERMISSION" : "API_ERROR"; }
}
export const checkDevtestProjectGrant = (token:string,fetcher:Fetcher=fetch):Promise<DevtestGrantStatus> => checkConfigurationProjectGrant(token,fetcher) as Promise<DevtestGrantStatus>;
export const checkTrustedDevtestProjectGrant = (token: string): Promise<DevtestGrantStatus> => checkDevtestProjectGrant(token, fixedFetch);
export const checkCommercialProjectGrant = (token:string,fetcher:Fetcher=fixedFetch):Promise<CommercialGrantStatus> => checkConfigurationProjectGrant(token,fetcher,true) as Promise<CommercialGrantStatus>;

/** Fixed endpoint and format; network errors never escape as raw provider errors. */
export function createRailwayOAuthTransport(fetcher: Fetcher = fetch) {
  return async (request: Readonly<{ endpoint: string; body: string }>): Promise<unknown> => {
    if (request.endpoint !== TOKEN_URL || typeof request.body !== "string" || request.body.length > 4096) throw new Error("INVALID_REQUEST");
    const body = new URLSearchParams(request.body), keys = [...body.keys()].sort().join(",");
    if (keys !== "client_id,code,code_verifier,grant_type,redirect_uri" || body.get("grant_type") !== "authorization_code" || body.get("redirect_uri") !== "http://127.0.0.1:43187/oauth/callback" || !/^rlwy_oaci_[A-Za-z0-9]+$/.test(body.get("client_id") ?? "") || !/^[A-Za-z0-9_-]{1,256}$/.test(body.get("code") ?? "") || !/^[A-Za-z0-9_-]{43,128}$/.test(body.get("code_verifier") ?? "")) throw new Error("INVALID_REQUEST");
    try {
      const raw = await json(fetcher, TOKEN_URL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: body.toString() });
      if (!object(raw)) return null;
      // Retain only fields needed for short-lived access; never return refresh or ID tokens.
      return { access_token: raw.access_token, token_type: raw.token_type, scope: raw.scope, expires_in: raw.expires_in };
    }
    catch { throw new Error("TOKEN_EXCHANGE_FAILED"); }
  };
}

/** Viewer-only token exchange; refresh credentials stay inside the backend. */
export function createPersistentViewerOAuthTransport(fetcher: Fetcher = fixedTokenFetch) {
  return async (request: Readonly<{ endpoint: string; body: string }>): Promise<unknown> => {
    if (request.endpoint !== TOKEN_URL || typeof request.body !== "string" || request.body.length > 24000) throw new Error("INVALID_REQUEST");
    const body = new URLSearchParams(request.body), keys = [...body.keys()].sort().join(","), grant = body.get("grant_type"), client = body.get("client_id") ?? "";
    const code = grant === "authorization_code" && keys === "client_id,code,code_verifier,grant_type,redirect_uri" && body.get("redirect_uri") === "http://127.0.0.1:43187/oauth/callback" && /^[A-Za-z0-9_-]{1,256}$/.test(body.get("code") ?? "") && /^[A-Za-z0-9_-]{43,128}$/.test(body.get("code_verifier") ?? "");
    const refresh = body.get("refresh_token") ?? "";
    const renewal = grant === "refresh_token" && keys === "client_id,grant_type,refresh_token" && refresh.length > 0 && refresh.length <= 8000 && /^[\x21-\x7e]+$/.test(refresh);
    if (!/^rlwy_oaci_[A-Za-z0-9]+$/.test(client) || (!code && !renewal)) throw new Error("INVALID_REQUEST");
    try {
      const raw = await json(fetcher, TOKEN_URL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: body.toString() });
      if (!object(raw)) return null;
      return { access_token: raw.access_token, token_type: raw.token_type, scope: raw.scope, expires_in: raw.expires_in, refresh_token: raw.refresh_token };
    } catch { throw new Error("TOKEN_EXCHANGE_FAILED"); }
  };
}

/** Internal backend operation. Never returns raw provider output or credentials. */
export async function readActiveDeployments(token: string, instanceId: unknown, fetcher: Fetcher = fetch, progressingSha?: string): Promise<ActiveReport> {
  const startedAt = new Date().toISOString();
  const report: ActiveReport = { status: "UNKNOWN", provenance: "UNVERIFIED", authorizedToDeploy: false, observedAt: null, diagnostics: [], services: { api: null, web: null } };
  const add = (code: OAuthDiagnostic) => { if (!report.diagnostics.includes(code)) report.diagnostics.push(code); };
  const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === instanceId);
  if (!target || typeof token !== "string" || token.length < 1 || token.length > 8192) { report.status = "BLOCKED"; return report; }
  for (const role of ["api", "web"] as const) {
    const serviceId = role === "api" ? target.apiServiceId : target.webServiceId;
    try {
      const raw = await json(fetcher, API_URL, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ query: QUERY, variables: { serviceId, environmentId: target.environmentId } }) });
      if (!object(raw)) { add("GRAPHQL_FAILED"); continue; }
      if (Object.hasOwn(raw, "errors")) {
        const denied = Array.isArray(raw.errors) && raw.errors.some(item => object(item) && object(item.extensions) && (item.extensions.code === "FORBIDDEN" || item.extensions.code === "UNAUTHENTICATED"));
        add(denied ? "PERMISSION_DENIED" : "GRAPHQL_FAILED"); continue;
      }
      if (!object(raw.data)) { add("INCOMPLETE_RESPONSE"); continue; }
      const { service, environment, serviceInstance: instance } = raw.data;
      if (!object(service) || !object(environment) || !object(instance) || [service.id, service.projectId, environment.id, environment.projectId, instance.serviceId, instance.environmentId].some(value => typeof value !== "string")) { add("INCOMPLETE_RESPONSE"); continue; }
      if (service.id !== serviceId || service.projectId !== target.projectId || environment.id !== target.environmentId || environment.projectId !== target.projectId || instance.serviceId !== serviceId || instance.environmentId !== target.environmentId) { add("IDENTITY_MISMATCH"); continue; }
      if (!Array.isArray(instance.activeDeployments) || instance.activeDeployments.length !== 1) { add("INCOMPLETE_RESPONSE"); continue; }
      const dep = instance.activeDeployments[0];
      if (!object(dep) || typeof dep.id !== "string" || !uuid.test(dep.id) || typeof dep.status !== 'string' || !object(dep.meta) || typeof dep.meta.commitHash !== "string" || !sha.test(dep.meta.commitHash) || !(dep.status === "SUCCESS" || role === 'web' && clientWebDeploying(target.id, dep.status, dep.meta.commitHash, progressingSha))) { add("INCOMPLETE_RESPONSE"); continue; }
      report.services[role] = { id: dep.id, sha: dep.meta.commitHash, state: dep.status };
    } catch (error) { add(error instanceof PermissionDenied ? "PERMISSION_DENIED" : "GRAPHQL_FAILED"); }
  }
  if (report.services.api && report.services.web && report.services.api.id === report.services.web.id) { report.services = { api: null, web: null }; add("IDENTITY_MISMATCH"); }
  report.observedAt = startedAt;
  return report;
}

/** Production-only collector: no injectable transport and no provenance from JSON. */
export async function readTrustedActiveDeployments(token: string, instanceId: unknown): Promise<ActiveReport> {
  const report = await readActiveDeployments(token, instanceId, fixedFetch);
  const now = Date.now(), observed = report.observedAt === null ? NaN : Date.parse(report.observedAt);
  if (report.status === "UNKNOWN" && report.services.api && report.services.web && report.diagnostics.length === 0 && Number.isFinite(observed) && observed <= now && now - observed <= 30_000) {
    Object.freeze(report.services.api); Object.freeze(report.services.web); Object.freeze(report.services); Object.freeze(report.diagnostics); Object.freeze(report);
    trustedReports.set(report, instanceId as string);
  }
  return report;
}

const normalizeRailwayConfigFile = (value: unknown) => value === "" ? null : value;

function sameDevtestWebSettings(first: Record<string, unknown>, second: Record<string, unknown>, keys: readonly string[]): boolean {
  return keys.every(key => {
    if (!Object.hasOwn(first, key) || !Object.hasOwn(second, key)) return false;
    if (key === "railwayConfigFile") return normalizeRailwayConfigFile(first[key]) === normalizeRailwayConfigFile(second[key]);
    return JSON.stringify(first[key]) === JSON.stringify(second[key]);
  });
}

/** Fixed DevTest Web service settings only. Injected JSON cannot create provider provenance. */
async function readDevtestWebSettingsInternal(token: string, fetcher: Fetcher, configOnly: boolean, selectionOnly = false): Promise<WebSettings> {
  const unknown = (): WebSettings => ({ status: "UNKNOWN", provenance: "UNVERIFIED", observedAt: null, build: "UNKNOWN", start: "UNKNOWN", preDeploy: "UNKNOWN", root: "UNKNOWN", builder: "UNKNOWN", dockerfile: "UNKNOWN", dockerfileOverride: "UNKNOWN", overrideDeploymentId: null, overrideDeploymentSha: null, configFile: "UNKNOWN", supportedServiceSettings: "UNKNOWN", supportedDeploymentId: null, supportedDeploymentSha: null, stagedChanges: "UNKNOWN", effectiveDeploymentConfiguration: "UNKNOWN", authorizedToDeploy: false });
  const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!;
  if (typeof token !== "string" || !token || token.length > 8192) return unknown();
  const observedAt = new Date().toISOString();
  try {
    const raw = await json(fetcher, API_URL, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ query: WEB_SETTINGS_QUERY, variables: { serviceId: target.webServiceId, environmentId: target.environmentId } }) });
    if (!object(raw) || Object.hasOwn(raw, "errors") || !object(raw.data)) return unknown();
    const { service, environment, serviceInstance: instance } = raw.data;
    if (!object(service) || !object(environment) || !object(instance) || service.id !== target.webServiceId || service.projectId !== target.projectId || environment.id !== target.environmentId || environment.projectId !== target.projectId || instance.serviceId !== target.webServiceId || instance.environmentId !== target.environmentId) return unknown();
    for (const key of ["buildCommand", "startCommand", "rootDirectory", "healthcheckPath", "dockerfilePath", "railwayConfigFile"]) if (!Object.hasOwn(instance, key) || !(instance[key] === null || typeof instance[key] === "string" && (instance[key] as string).length <= 8192)) return unknown();
    if (typeof instance.builder !== "string" || instance.builder.length > 80) return unknown();
    const path = instance.dockerfilePath, config = normalizeRailwayConfigFile(instance.railwayConfigFile);
    let dockerfileOverride: WebSettings["dockerfileOverride"] = "UNKNOWN";
    let overrideDeploymentId: string | null = null, overrideDeploymentSha: string | null = null;
    if (!configOnly) try {
      const names = await json(fetcher, API_URL, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ query: WEB_VARIABLE_NAMES_QUERY, variables: { environmentId: target.environmentId } }) });
      if (object(names) && !Object.hasOwn(names,"errors") && object(names.data) && object(names.data.environment)) {
        const env=names.data.environment, vars=env.variables;
        if (env.id===target.environmentId && env.projectId===target.projectId && object(vars) && object(vars.pageInfo) && vars.pageInfo.hasNextPage===false && Array.isArray(vars.edges) && vars.edges.length<=100 && vars.edges.every(edge=>object(edge) && object(edge.node) && typeof edge.node.name==="string" && edge.node.name.length<=256 && (edge.node.serviceId===null || typeof edge.node.serviceId==="string"))) {
          dockerfileOverride=vars.edges.some(edge=>edge.node.name==="RAILWAY_DOCKERFILE_PATH" && (edge.node.serviceId===null || edge.node.serviceId===target.webServiceId)) ? "PRESENT" : "ABSENT";
        }
      }
    } catch { /* Names unavailable: do not infer a value or absence. */ }
    if (configOnly || dockerfileOverride === "PRESENT") {
      try {
        const variables = { projectId: target.projectId, environmentId: target.environmentId, serviceId: target.webServiceId };
        const evidence = await projectedJson(fetcher, API_URL, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ query: WEB_VARIABLE_VALUE_QUERY, variables }) }, value => {
          if (!object(value) || Object.hasOwn(value, "errors") || !object(value.data)) return null;
          const { service: s, environment: e, serviceInstance: i, variablesForServiceDeployment: rendered } = value.data;
          if (!object(s) || !object(e) || !object(i) || !object(rendered) || s.id !== target.webServiceId || s.projectId !== target.projectId || e.id !== target.environmentId || e.projectId !== target.projectId || i.serviceId !== target.webServiceId || i.environmentId !== target.environmentId) return null;
          const keys = ["buildCommand", "startCommand", "preDeployCommand", "rootDirectory", "healthcheckPath", "builder", "dockerfilePath", "railwayConfigFile"];
          if (!sameDevtestWebSettings(instance, i, keys)) return null;
          if (!Object.hasOwn(rendered, "RAILWAY_DOCKERFILE_PATH") || rendered.RAILWAY_DOCKERFILE_PATH !== "Dockerfile.web" || !Array.isArray(i.activeDeployments) || i.activeDeployments.length !== 1) return null;
          const deployment = i.activeDeployments[0];
          if (!object(deployment) || typeof deployment.id !== "string" || !uuid.test(deployment.id) || deployment.status !== "SUCCESS" || !object(deployment.meta) || typeof deployment.meta.commitHash !== "string" || !sha.test(deployment.meta.commitHash)) return null;
          return { id: deployment.id, sha: deployment.meta.commitHash };
        });
        if (evidence) { dockerfileOverride = "VERIFIED_EXPECTED"; overrideDeploymentId = evidence.id; overrideDeploymentSha = evidence.sha; }
      } catch { /* Denial, redaction, timeout or malformed data remain unknown. */ }
    }
    let supportedDeploymentId: string | null = null, supportedDeploymentSha: string | null = null, stagedChanges: WebSettings["stagedChanges"] = "UNKNOWN";
    if (config === null && !selectionOnly) try {
      const result = await projectedJson(fetcher, API_URL, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ query: WEB_SUPPORTED_SETTINGS_QUERY, variables: { serviceId: target.webServiceId, environmentId: target.environmentId } }) }, value => {
        if (!object(value) || Object.hasOwn(value,"errors") || !object(value.data)) return null;
        const {service: s, environment: e, serviceInstance: i} = value.data;
        if (!object(s) || !object(e) || !object(i) || s.id !== target.webServiceId || s.projectId !== target.projectId || e.id !== target.environmentId || e.projectId !== target.projectId || i.serviceId !== target.webServiceId || i.environmentId !== target.environmentId) return null;
        // The scalar can contain staged variable values. Never return them.
        const staged: WebSettings["stagedChanges"] = !Object.hasOwn(value.data,"environmentStagedChanges") ? "UNKNOWN" : value.data.environmentStagedChanges === null ? "NONE" : "PRESENT";
        const keys = ["buildCommand", "startCommand", "preDeployCommand", "rootDirectory", "healthcheckPath", "healthcheckTimeout", "restartPolicyType", "restartPolicyMaxRetries", "builder", "dockerfilePath", "railwayConfigFile"];
        if (sameDevtestWebSettings(instance, i, keys) && i.buildCommand === null && i.startCommand === "caddy run --config /etc/caddy/Caddyfile --adapter caddyfile" && (i.preDeployCommand === null || Array.isArray(i.preDeployCommand) && i.preDeployCommand.length === 0) && (i.rootDirectory === null || i.rootDirectory === "/") && i.healthcheckPath === "/" && i.healthcheckTimeout === 60 && i.restartPolicyType === "ON_FAILURE" && i.restartPolicyMaxRetries === 3 && i.builder === "RAILPACK" && normalizeRailwayConfigFile(i.railwayConfigFile) === null && Array.isArray(i.activeDeployments) && i.activeDeployments.length === 1) {
          const active = i.activeDeployments[0];
          if (object(active) && typeof active.id === "string" && uuid.test(active.id) && active.status === "SUCCESS" && object(active.meta) && typeof active.meta.commitHash === "string" && sha.test(active.meta.commitHash)) {
            // RAILPACK is a provider service enum, not proof of the builder
            // actually used. Require the independently verified Dockerfile
            // path as well; the effective deployment gate remains UNKNOWN.
            const expectedPath = i.dockerfilePath === "Dockerfile.web" || i.dockerfilePath === "/Dockerfile.web";
            const selected = dockerfileOverride === "ABSENT" && expectedPath || dockerfileOverride === "VERIFIED_EXPECTED" && (i.dockerfilePath === null || expectedPath) && overrideDeploymentId === active.id && overrideDeploymentSha === active.meta.commitHash;
            if (selected) return {staged, id:active.id, sha:active.meta.commitHash};
          }
        }
        return {staged, id:null, sha:null};
      });
      if (result) { stagedChanges = result.staged; supportedDeploymentId = result.id; supportedDeploymentSha = result.sha; }
    } catch { /* Missing provider fields or permissions remain UNKNOWN. */ }
    // Reuse only the existing scoped configuration OAuth session; this is an
    // optional, sanitized diagnostic and cannot authorize a deployment.
    const deploymentEvidence = configOnly && !selectionOnly ? await readDevtestWebDeploymentEvidence(token, fetcher) : undefined;
    if (deploymentEvidence?.status === "OBSERVED") {
      if (stagedChanges !== "UNKNOWN" && deploymentEvidence.stagedChanges !== stagedChanges) stagedChanges = "UNKNOWN";
      if (supportedDeploymentId && (supportedDeploymentId !== deploymentEvidence.deploymentId || supportedDeploymentSha !== deploymentEvidence.deploymentSha)) { supportedDeploymentId = null; supportedDeploymentSha = null; stagedChanges = "UNKNOWN"; }
      if (overrideDeploymentId && (overrideDeploymentId !== deploymentEvidence.deploymentId || overrideDeploymentSha !== deploymentEvidence.deploymentSha)) { dockerfileOverride = "PRESENT"; overrideDeploymentId = null; overrideDeploymentSha = null; stagedChanges = "UNKNOWN"; }
    }
    const preDeploy = !Object.hasOwn(instance,"preDeployCommand") ? "UNKNOWN" as const : instance.preDeployCommand === null || Array.isArray(instance.preDeployCommand) && instance.preDeployCommand.length === 0 ? "NONE" as const : "PRESENT" as const;
    return { status: "OBSERVED", provenance: "UNVERIFIED", observedAt, build: instance.buildCommand === "pnpm --filter @barrels/web build" ? "EXPECTED_WEB_BUILD" : "OTHER_OR_MISSING", start: instance.startCommand === "pnpm --filter @barrels/web dev" ? "DEV_SERVER_SETTING" : "OTHER_OR_MISSING", preDeploy, root: instance.rootDirectory === null || instance.rootDirectory === "/" ? "ROOT" : "OTHER", builder: instance.builder === "RAILPACK" ? "RAILPACK" : "OTHER", dockerfile: path === null ? "UNSET" : path === "Dockerfile.web" || path === "/Dockerfile.web" ? "EXPECTED_SERVICE_PATH" : "OTHER_SERVICE_PATH", dockerfileOverride, overrideDeploymentId, overrideDeploymentSha, configFile: config === null ? "UNSET" : config === "apps/web/railway.toml" || config === "/apps/web/railway.toml" ? "EXPECTED_SERVICE_FILE" : "OTHER_SERVICE_FILE", supportedServiceSettings: supportedDeploymentId ? "MATCH" : "UNKNOWN", supportedDeploymentId, supportedDeploymentSha, stagedChanges, ...(deploymentEvidence ? { deploymentEvidence } : {}), effectiveDeploymentConfiguration: "UNKNOWN", authorizedToDeploy: false };
  } catch { return unknown(); }
}

export const readDevtestWebSettings = (token: string, fetcher: Fetcher = fetch): Promise<WebSettings> => readDevtestWebSettingsInternal(token, fetcher, false);
export const readDevtestWebConfigSettings = (token: string, fetcher: Fetcher = fetch): Promise<WebSettings> => readDevtestWebSettingsInternal(token, fetcher, true);

/** Only the fixed HTTPS transport may attest the service-settings response. */
export async function readTrustedDevtestWebSettings(token: string): Promise<WebSettings> {
  const report = await readDevtestWebSettings(token, fixedFetch), now = Date.now(), observed = report.observedAt ? Date.parse(report.observedAt) : NaN;
  if (report.status === "OBSERVED" && Number.isFinite(observed) && observed <= now && now - observed <= 30000) { Object.freeze(report); trustedSettings.add(report); }
  return report;
}

/** The elevated DevTest session never enumerates other services' variable names. */
export async function readTrustedDevtestConfigSettings(token: string): Promise<WebSettings> {
  const report = await readDevtestWebConfigSettings(token, fixedFetch), now = Date.now(), observed = report.observedAt ? Date.parse(report.observedAt) : NaN;
  if (report.status === "OBSERVED" && Number.isFinite(observed) && observed <= now && now - observed <= 30000) { Object.freeze(report); trustedSettings.add(report); }
  return report;
}

/** Release preparation reuses scoped Dockerfile/override proof. Native settings
 * are checked by the separate saved comparator, not legacy metadata queries. */
export async function readTrustedDevtestSelectionSettings(token: string): Promise<WebSettings> {
  const report = await readDevtestWebSettingsInternal(token, fixedFetch, true, true), now = Date.now(), observed = report.observedAt ? Date.parse(report.observedAt) : NaN;
  if (report.status === "OBSERVED" && Number.isFinite(observed) && observed <= now && now - observed <= 30000) { Object.freeze(report); trustedSettings.add(report); }
  return report;
}

/** Provider-reported rollback availability, not a tested rollback or recovery approval. */
export async function readWebOnlyHistory(token: string, targetId: unknown, fetcher: Fetcher = fetch, progressingSha?: string): Promise<WebHistory> {
  const unknown = (): WebHistory => ({ status: "UNKNOWN", provenance: "UNVERIFIED", observedAt: null, current: null, previous: null, recent: [], historyCoverage: "UNKNOWN", authorizedToDeploy: false });
  const target = approvedWebOnlyTarget(targetId);
  if (!target || typeof token !== "string" || !token || token.length > 8192) return unknown();
  const observedAt = new Date().toISOString(), observed = Date.parse(observedAt);
  try {
    const variables = { serviceId: target.webServiceId, environmentId: target.environmentId, input: { projectId: target.projectId, environmentId: target.environmentId, serviceId: target.webServiceId } };
    const raw = await json(fetcher, API_URL, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ query: WEB_HISTORY_QUERY, variables }) });
    if (!object(raw) || Object.hasOwn(raw, "errors") || !object(raw.data)) return unknown();
    const { service, environment, serviceInstance: instance, deployments } = raw.data;
    if (!object(service) || !object(environment) || !object(instance) || !object(deployments) || service.id !== target.webServiceId || service.projectId !== target.projectId || environment.id !== target.environmentId || environment.projectId !== target.projectId || instance.serviceId !== target.webServiceId || instance.environmentId !== target.environmentId || !Array.isArray(instance.activeDeployments) || instance.activeDeployments.length !== 1 || !Array.isArray(deployments.edges) || deployments.edges.length < 1 || deployments.edges.length > 50) return unknown();
    const active = instance.activeDeployments[0];
    if (!object(active) || typeof active.id !== "string" || !uuid.test(active.id) || !object(active.meta) || typeof active.meta.commitHash !== "string" || !sha.test(active.meta.commitHash) || !(active.status === "SUCCESS" || clientWebDeploying(target.id, active.status, active.meta.commitHash, progressingSha))) return unknown();
    const nodes: { id: string; sha: string | null; status: string; createdAt: string; time: number; canRollback: boolean }[] = [];
    for (const edge of deployments.edges) {
      if (!object(edge) || !object(edge.node)) return unknown();
      const node = edge.node;
      if (typeof node.id !== "string" || !uuid.test(node.id) || typeof node.status !== "string" || typeof node.createdAt !== "string" || node.createdAt.length > 40 || typeof node.canRollback !== "boolean") return unknown();
      const time = Date.parse(node.createdAt);
      if (!Number.isFinite(time) || time > observed || nodes.some(item => item.id === node.id)) return unknown();
      const commit = object(node.meta) && typeof node.meta.commitHash === "string" && sha.test(node.meta.commitHash) ? node.meta.commitHash : null;
      nodes.push({ id: node.id, sha: commit, status: node.status, createdAt: new Date(time).toISOString(), time, canRollback: node.canRollback });
    }
    const current = nodes.find(node => node.id === active.id);
    if (!current || current.status !== active.status || current.sha !== active.meta.commitHash) return unknown();
    const prior = nodes.filter(node => node.id !== current.id && node.time < current.time && ["SUCCESS", "REMOVED"].includes(node.status) && node.canRollback && node.sha).sort((a, b) => b.time - a.time)[0];
    const knownStatuses = ["WAITING", "NEEDS_APPROVAL", "QUEUED", "INITIALIZING", "SKIPPED", "BUILDING", "DEPLOYING", "SUCCESS", "FAILED", "REMOVED", "CRASHED", "REMOVING", "SLEEPING"];
    // Keep every returned deployment, including unidentified ones, so a
    // competing newer deployment cannot disappear during reconciliation.
    const recent = nodes.map(node => ({ id: node.id, sha: node.sha, status: knownStatuses.includes(node.status) ? node.status : "UNKNOWN", createdAt: node.createdAt }));
    // Railway documents first:N as its recent-deployment list. A truncated
    // prefix is usable only through a baseline actually present in that prefix.
    const historyCoverage = object(deployments.pageInfo) && typeof deployments.pageInfo.hasNextPage === "boolean" && nodes.every((node,index) => index === 0 || nodes[index-1]!.time > node.time) ? "ORDERED_PREFIX" as const : "UNKNOWN" as const;
    return { status: "OBSERVED", provenance: "UNVERIFIED", observedAt, current: { id: active.id, sha: active.meta.commitHash, canRollback: current.canRollback }, previous: prior ? { id: prior.id, sha: prior.sha!, createdAt: prior.createdAt } : null, recent, historyCoverage, authorizedToDeploy: false };
  } catch { return unknown(); }
}

export function readDevtestWebHistory(token: string, fetcher: Fetcher = fetch) { return readWebOnlyHistory(token, "development-test", fetcher); }

export async function readTrustedWebOnlyHistory(token: string, targetId: unknown): Promise<WebHistory> {
  const fixed = approvedWebOnlyTarget(targetId), report = await readWebOnlyHistory(token, targetId, fixedFetch), now = Date.now(), observed = report.observedAt ? Date.parse(report.observedAt) : NaN;
  if (fixed && report.status === "OBSERVED" && Number.isFinite(observed) && observed <= now && now - observed <= 30000) { if (report.current) Object.freeze(report.current); if (report.previous) Object.freeze(report.previous); report.recent.forEach(Object.freeze); Object.freeze(report.recent); Object.freeze(report); trustedHistory.set(report, fixed.id); }
  return report;
}
export function readTrustedDevtestWebHistory(token: string) { return readTrustedWebOnlyHistory(token, "development-test"); }

const COMMERCIAL_SNAPSHOT=CLIENT_IPHONE_SNAPSHOT.replace('ClientIphoneConfigurationSnapshot','CommercialIphoneConfigurationSnapshot').replace('api: serviceInstance(serviceId: $api, environmentId: $environmentId) { serviceId environmentId activeDeployments', 'api: serviceInstance(serviceId: $api, environmentId: $environmentId) { serviceId environmentId domains { serviceDomains { domain targetPort } } activeDeployments');
const COMMERCIAL_INTERNAL=CLIENT_INTERNAL_API.replace('ClientInternalApiRoute','CommercialInternalApiRoute');
const COMMERCIAL_ENDPOINT=CLIENT_INTERNAL_ENDPOINT.replace('ClientInternalApiEndpoint','CommercialInternalApiEndpoint');
const commercialConfigurationProofs=new WeakSet<object>();
export const isTrustedCommercialIphoneConfiguration=(v:unknown)=>!!v&&typeof v==='object'&&commercialConfigurationProofs.has(v);
function isCommercialConfigurationBody(body:string){
  try{const q=JSON.parse(body),v=q.variables,t=commercialTarget;
    if(Object.keys(q).sort().join(',')!=='query,variables'||!v||typeof v!=='object')return false;
    if(q.query===COMMERCIAL_SNAPSHOT)return body===JSON.stringify({query:COMMERCIAL_SNAPSHOT,variables:{projectId:t.projectId,environmentId:t.environmentId,web:t.webServiceId,api:t.apiServiceId,input:{projectId:t.projectId,environmentId:t.environmentId}}});
    if(q.query===WEB_SETTINGS_QUERY)return body===JSON.stringify({query:WEB_SETTINGS_QUERY,variables:{serviceId:t.webServiceId,environmentId:t.environmentId}});
    if(v.environmentId!==t.environmentId||v.api!==t.apiServiceId)return false;
    if(q.query===COMMERCIAL_INTERNAL)return /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v.deploymentId??'')&&body===JSON.stringify({query:COMMERCIAL_INTERNAL,variables:{environmentId:t.environmentId,api:t.apiServiceId,deploymentId:v.deploymentId}});
    return q.query===COMMERCIAL_ENDPOINT&&/^[A-Za-z0-9_-]{1,128}$/.test(v.privateNetworkId??'')&&body===JSON.stringify({query:COMMERCIAL_ENDPOINT,variables:{environmentId:t.environmentId,api:t.apiServiceId,privateNetworkId:v.privateNetworkId}});
  }catch{return false;}
}
/** Fixed Commercial reads only; the missing-PORT policy is exact-release scoped. */
export async function readCommercialIphoneConfiguration(token:string,fetcher:Fetcher=fixedCommercialProjectFetch,release?:CommercialIphoneRelease,expected?:WebBaseline){
  const t=commercialTarget,observedAt=new Date().toISOString();let report=inspectCommercialIphoneConfiguration(null,null,observedAt);
  try{
    if(!/^[\x21-\x7e]{1,8192}$/.test(token)){report=Object.freeze({...report,reasons:Object.freeze(['CREDENTIAL_UNAVAILABLE'])});commercialConfigurationProofs.add(report);return report;}
    const get=(query:string,variables:object)=>json(fetcher,API_URL,{method:'POST',headers:{'Project-Access-Token':token,'content-type':'application/json'},body:JSON.stringify({query,variables})});
    const sample=async()=>{const [raw,settings]=await Promise.all([get(COMMERCIAL_SNAPSHOT,{projectId:t.projectId,environmentId:t.environmentId,web:t.webServiceId,api:t.apiServiceId,input:{projectId:t.projectId,environmentId:t.environmentId}}),get(WEB_SETTINGS_QUERY,{serviceId:t.webServiceId,environmentId:t.environmentId})]);let internal:{raw:any;endpoint:any}|undefined;
      const b=commercialBaseline(raw,expected),proxy=(raw as any)?.data?.variablesForServiceDeployment?.API_PROXY_UPSTREAM;
      if(b&&typeof proxy==='string'&&/^http:\/\/[a-z0-9-]+\.railway\.internal:[1-9][0-9]{0,4}\/?$/.test(proxy)){const route=await get(COMMERCIAL_INTERNAL,{environmentId:t.environmentId,api:t.apiServiceId,deploymentId:b.api.id}),network=commercialPrivateNetwork(route);if(network)internal={raw:route,endpoint:await get(COMMERCIAL_ENDPOINT,{environmentId:t.environmentId,api:t.apiServiceId,privateNetworkId:network.publicId})};}
      return {raw,settings,internal};};
    const before=await sample();
    const vars=before.internal?.raw?.data?.apiSnapshot?.variables;
    const missingPort=object(vars)&&!Object.hasOwn(vars,'PORT');
    const health=fetcher===fixedCommercialProjectFetch&&isExactCommercialIphoneRelease(release)&&before.internal&&missingPort?await collectCommercialIphoneRouteHealth():null;
    const after=await sample();
    if(commercialConfigurationDigest(before)!==commercialConfigurationDigest(after))report=Object.freeze({...report,reasons:Object.freeze(['CONFIGURATION_CHANGED'])});
    else {
      const internal:CommercialInternalRouteEvidence|undefined=before.internal?{...before.internal,...(health?.status==='PASS'?{fallback:{release:Object.freeze({baseline:release!.baseline,candidate:release!.candidate}),health,after}}:{})}:undefined;
      report=inspectCommercialIphoneConfiguration(before.raw,before.settings,observedAt,internal,expected);
    }
  }catch{report=Object.freeze({...report,reasons:Object.freeze(['READ_FAILED'])});}
  commercialConfigurationProofs.add(report);return report;
}
