import { createHash } from 'node:crypto';
import type { WebBaseline } from './devtest-approval-store';
import { approvedWebOnlyTarget } from './approved-read-only-targets';
import { inspectReadonlyStagedChanges } from './devtest-web-config-migration';
import { isTrustedClientIphoneRouteHealth } from './https-health-collector';

// Product Owner approval applies to this exact CSS/test patch and Web rollback,
// never to general Client releases, data restoration or DevTest credentials.
export const CLIENT_IPHONE = Object.freeze({
  candidate: '2bdd69898676d6129fb0fd9cca08e9769fcc5f91',
  baseline: '155039f0f8dc0459cdfb87ae109901376e760b7f',
  webId: '9837981a-fa9b-4bac-8a1b-78d7e598b463', apiId: '538f3377-84e6-41e0-b1d6-b254f1b0ba5a',
  ref: 'refs/heads/candidate/client-web-ios-2bdd6989',
  sourceBranch: 'client/approval-safety-20261030',
  files: Object.freeze({
    'apps/web/src/styles.css': { sha: '2ceec1e370b2e2728c0e8ff80e4cd608775aa7de', status: 'modified', additions: 25, deletions: 0 },
    'apps/web/src/ios-input-zoom.browser.spec.ts': { sha: 'b85bad922a160835d1399fe78fde697cb86515be', status: 'added', additions: 204, deletions: 0 },
  }),
});
const historicalConfigurationBaseline: WebBaseline = {
  webSha: CLIENT_IPHONE.baseline, apiSha: CLIENT_IPHONE.baseline,
  webDeploymentId: CLIENT_IPHONE.webId, apiDeploymentId: CLIENT_IPHONE.apiId,
};
export const clientTarget = approvedWebOnlyTarget('client-production')!;
const object = (v: any): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const CLIENT_API_HOST = 'balanced-solace-production-8717.up.railway.app';
const clientHttpsProxy = new RegExp('^https://' + CLIENT_API_HOST.replace(/\./g, '\\.') + '(?::443)?/?$', 'i');
function normalizeClientProxy(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048 || /[^\x21-\x7e]/.test(value)) return null;
  // Preserve the separately allowed legacy authority without claiming HTTPS.
  if (value === CLIENT_API_HOST + ':443') return Object.freeze({ kind: 'LEGACY_AUTHORITY', canonical: value });
  return clientHttpsProxy.test(value) ? Object.freeze({ kind: 'HTTPS', canonical: 'https://' + CLIENT_API_HOST + '/' }) : null;
}
const proofId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);
export type ClientIphoneRelease = Readonly<{ baseline: string; candidate: string }>;
export const isExactClientIphoneRelease = (v: ClientIphoneRelease | undefined) => v?.baseline === CLIENT_IPHONE.baseline && v.candidate === CLIENT_IPHONE.candidate;
export type ClientInternalRouteEvidence = { raw: unknown; endpoint: unknown; fallback?: { release: ClientIphoneRelease; health: unknown; after: { snapshot: unknown; settings: unknown; raw: unknown; endpoint: unknown } } };
// Provider objects stay in memory. Only their canonical digest enters the
// fingerprint; response ordering alone must not invalidate a confirmation.
function evidenceDigest(value: unknown): string {
  const sorted = (v: any): any => Array.isArray(v) ? v.map(sorted) : object(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v;
  return createHash('sha256').update(JSON.stringify(sorted(value))).digest('hex');
}
function missingPortProof(raw: any, settings: any, evidence: ClientInternalRouteEvidence | undefined, observedAt: string) {
  const f = evidence?.fallback, health = f?.health;
  if (!f || !isExactClientIphoneRelease(f.release) || !isTrustedClientIphoneRouteHealth(health) || health.status !== 'PASS') return null;
  const start = Date.parse(observedAt), sampled = Date.parse(health.observedAt), expiry = Date.parse(health.expiresAt), now = Date.now();
  if (![start, sampled, expiry].every(Number.isFinite) || start > sampled || sampled > now || now - start > 30000 || now >= expiry || expiry - sampled !== 30000) return null;
  const before = { snapshot: raw, settings, raw: evidence.raw, endpoint: evidence.endpoint };
  try {
    if (evidenceDigest(before) !== evidenceDigest(f.after)) return null;
    return Object.freeze({ source: 'AUTHENTICATED_RAILWAY_TARGET_PORT_AND_WEB_READY' as const, baseline: f.release.baseline, candidate: f.release.candidate, stableConfigurationDigest: evidenceDigest(before), health: Object.freeze({ source: health.source, path: health.path, httpStatus: health.httpStatus, contract: health.contract, noStore: health.noStore, runtimeAttribution: health.runtimeAttribution }) });
  } catch { return null; }
}
/** Only this authenticated, fixed-scope read may select an endpoint lookup.
 * The returned identifier never supplies a service/project/environment target. */
export function clientPrivateNetwork(raw: any) {
  const d = object(raw) && !Object.hasOwn(raw, 'errors') ? raw.data : null, t = clientTarget;
  if (d?.environment?.id !== t.environmentId || d.environment.projectId !== t.projectId || d?.apiService?.id !== t.apiServiceId || d.apiService.projectId !== t.projectId) return null;
  if (!Array.isArray(d.privateNetworks) || d.privateNetworks.length !== 1) return null;
  const n = d.privateNetworks[0];
  return n?.projectId === t.projectId && n.environmentId === t.environmentId && n.dnsName === 'railway' && n.deletedAt === null && proofId(n.publicId) ? n : null;
}
function normalizeClientPrivateProxy(value: unknown, snapshot: any, evidence: any, fallback: ReturnType<typeof missingPortProof>, expected: WebBaseline) {
  if (typeof value !== 'string' || value.length > 2048 || !/^http:\/\/[a-z0-9-]+\.railway\.internal:[1-9][0-9]{0,4}\/?$/.test(value)) return null;
  const network = clientPrivateNetwork(evidence?.raw), d = evidence?.raw?.data, endpointRaw = evidence?.endpoint;
  if (!network || !object(endpointRaw) || Object.hasOwn(endpointRaw, 'errors')) return null;
  const t = clientTarget, api = d.api, active = api?.activeDeployments, original = snapshot.api?.activeDeployments;
  if (api?.serviceId !== t.apiServiceId || api.environmentId !== t.environmentId || !proofId(api.id) || !Array.isArray(active) || active.length !== 1 || !Array.isArray(original) || original.length !== 1) return null;
  const deployment = active[0], baseline = original[0], vars = d.apiSnapshot?.variables;
  if (deployment?.id !== expected.apiDeploymentId || deployment.status !== 'SUCCESS' || deployment.meta?.commitHash !== expected.apiSha || baseline?.id !== deployment.id || baseline.status !== deployment.status || baseline.meta?.commitHash !== deployment.meta.commitHash) return null;
  if (!proofId(deployment.snapshotId) || d.apiSnapshot?.id !== deployment.snapshotId || !object(vars)) return null;
  // Snapshot variables are deployment-bound, unlike variables for a future deploy.
  for (const [key, value] of Object.entries({ RAILWAY_PROJECT_ID: t.projectId, RAILWAY_ENVIRONMENT_ID: t.environmentId, RAILWAY_SERVICE_ID: t.apiServiceId, RAILWAY_DEPLOYMENT_ID: deployment.id, RAILWAY_GIT_COMMIT_SHA: expected.apiSha })) if (Object.hasOwn(vars, key) && vars[key] !== value) return null;
  const e = endpointRaw.data?.privateNetworkEndpoint;
  if (!object(e) || !proofId(e.publicId) || e.serviceInstanceId !== api.id || e.syncStatus !== 'ACTIVE' || e.deletedAt !== null || !(e.newDnsName === null || e.newDnsName === e.dnsName) || typeof e.dnsName !== 'string' || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(e.dnsName)) return null;
  const host = e.dnsName + '.' + network.dnsName + '.internal';
  if (Object.hasOwn(vars, 'RAILWAY_PRIVATE_DOMAIN') && vars.RAILWAY_PRIVATE_DOMAIN !== host) return null;
  let port: string, portProof: object | undefined;
  if (Object.hasOwn(vars, 'PORT')) {
    // Present null/malformed/contradictory values never use the exception.
    if (typeof vars.PORT !== 'string' || !/^[1-9][0-9]{0,4}$/.test(vars.PORT) || Number(vars.PORT) > 65535) return null;
    port = vars.PORT;
  } else {
    const domains = api.domains?.serviceDomains;
    if (!fallback || !Array.isArray(domains) || domains.length !== 1 || domains[0]?.domain !== CLIENT_API_HOST || !Number.isSafeInteger(domains[0].targetPort) || domains[0].targetPort < 1 || domains[0].targetPort > 65535) return null;
    port = String(domains[0].targetPort);
    // This immutable API also recognizes API_PORT when PORT is absent. Never
    // hide a contradictory explicit listener behind successful Web readiness.
    if (Object.hasOwn(vars, 'API_PORT') && vars.API_PORT !== port) return null;
    portProof = Object.freeze({ ...fallback, apiDomain: CLIENT_API_HOST, targetPort: domains[0].targetPort });
  }
  const canonical = 'http://' + host + ':' + port + '/';
  if (value !== canonical && value + '/' !== canonical) return null;
  return Object.freeze({ kind: 'RAILWAY_PRIVATE_HTTP', canonical, projectId: t.projectId, environmentId: t.environmentId, apiServiceId: t.apiServiceId, apiDeploymentId: deployment.id, apiSha: expected.apiSha, apiSnapshotId: deployment.snapshotId, apiInstanceId: api.id, privateNetworkId: network.publicId, endpointId: e.publicId, ...(portProof ? { portProof } : {}) });
}
export type ClientRejectedUriDiagnostic = Readonly<{
  form: 'HTTPS_URL' | 'HTTP_URL' | 'OTHER_SCHEME' | 'AUTHORITY' | 'SCHEME_RELATIVE' | 'UNKNOWN';
  host: 'APPROVED_PUBLIC' | 'RAILWAY_INTERNAL' | 'OTHER' | 'UNKNOWN';
  port: 'DEFAULT' | 'PORT_443' | 'OTHER' | 'UNKNOWN';
  issue: 'EMPTY' | 'TOO_LONG' | 'INVALID_CHARACTERS' | 'BACKSLASH' | 'UNPARSABLE' | 'USERINFO' | 'QUERY_OR_FRAGMENT' | 'NON_ROOT_PATH' | 'SCHEME' | 'HOST' | 'PORT' | 'AUTHORITY_NOT_ALLOWED' | 'ENCODING' | 'SYNTAX';
}>;
/** Classification only: no network, raw URI, hostname, path, port number or
 * parser error leaves this function. Admission remains normalizeClientProxy. */
function rejectedClientUri(value: string): ClientRejectedUriDiagnostic {
  const unknown = (issue: ClientRejectedUriDiagnostic['issue']) => Object.freeze({ form: 'UNKNOWN' as const, host: 'UNKNOWN' as const, port: 'UNKNOWN' as const, issue });
  if (!value.length) return unknown('EMPTY');
  if (value.length > 2048) return unknown('TOO_LONG');
  if (/[^\x21-\x7e]/.test(value)) return unknown('INVALID_CHARACTERS');
  if (value.includes('\\')) return unknown('BACKSLASH');
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(value);
  const relative = value.startsWith('//');
  const otherScheme = !scheme && /^[a-z][a-z0-9+.-]*:/i.test(value) && !/^[^/?#]+:\d+(?:[/?#]|$)/.test(value);
  const form: ClientRejectedUriDiagnostic['form'] = scheme ? scheme[1]!.toLowerCase() === 'https' ? 'HTTPS_URL' : scheme[1]!.toLowerCase() === 'http' ? 'HTTP_URL' : 'OTHER_SCHEME' : relative ? 'SCHEME_RELATIVE' : otherScheme ? 'OTHER_SCHEME' : 'AUTHORITY';
  const rest = scheme ? value.slice(scheme[0].length) : relative ? value.slice(2) : value;
  const authority = rest.split(/[/?#]/, 1)[0]!;
  let parsed: URL;
  try { parsed = new URL(scheme || otherScheme ? value : 'http://' + (relative ? value.slice(2) : value)); }
  catch { return Object.freeze({ ...unknown('UNPARSABLE'), form }); }
  const hostname = parsed.hostname.toLowerCase();
  const host: ClientRejectedUriDiagnostic['host'] = !hostname ? 'UNKNOWN' : hostname === CLIENT_API_HOST ? 'APPROVED_PUBLIC' : hostname.endsWith('.railway.internal') ? 'RAILWAY_INTERNAL' : 'OTHER';
  const port: ClientRejectedUriDiagnostic['port'] = !parsed.host ? 'UNKNOWN' : parsed.port === '' ? 'DEFAULT' : parsed.port === '443' ? 'PORT_443' : 'OTHER';
  const path = rest.slice(authority.length).split(/[?#]/, 1)[0];
  const issue: ClientRejectedUriDiagnostic['issue'] = authority.includes('@') ? 'USERINFO'
    : /[?#]/.test(value) ? 'QUERY_OR_FRAGMENT' : path && path !== '/' ? 'NON_ROOT_PATH'
    : authority.includes('%') ? 'ENCODING' : form === 'HTTP_URL' || form === 'OTHER_SCHEME' || form === 'SCHEME_RELATIVE' ? 'SCHEME'
    : host !== 'APPROVED_PUBLIC' ? 'HOST' : port === 'OTHER' ? 'PORT' : form === 'AUTHORITY' ? 'AUTHORITY_NOT_ALLOWED' : 'SYNTAX';
  return Object.freeze({ form, host, port, issue });
}
const validHealthTimeout = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 300;
export type ClientTimeoutFallbackDiagnostic = Readonly<{
  check: 'WEB_SERVICE' | 'ENVIRONMENT' | 'ACTIVE_DEPLOYMENTS' | 'DEPLOYMENT_ID' | 'DEPLOYMENT_STATUS' | 'METADATA_OBJECT' | 'COMMIT_SHA' | 'SERVICE_MANIFEST_OBJECT' | 'MANIFEST_DEPLOY_OBJECT' | 'MANIFEST_HEALTHCHECK_PATH' | 'MANIFEST_HEALTHCHECK_TIMEOUT' | 'NATIVE_DEPLOY_OBJECT' | 'NATIVE_TIMEOUT_MATCH';
  reason: 'MISSING' | 'NULL' | 'INVALID_TYPE' | 'MISMATCH' | 'NOT_SINGLE_ACTIVE' | 'NOT_SUCCESS' | 'UNEXPECTED_PATH' | 'NOT_INTEGER' | 'OUT_OF_RANGE' | 'CONFLICT';
}>;
/** Narrow evidence for this field, not certification of the entire runtime.
 * The authenticated transport seals the report; caller JSON alone cannot. */
function clientMetadataTimeout(data: any, web: Record<string, any>, expected: WebBaseline) {
  const fail = (check: ClientTimeoutFallbackDiagnostic['check'], reason: ClientTimeoutFallbackDiagnostic['reason']) => Object.freeze({ evidence: null, failure: Object.freeze({ check, reason }) });
  const invalid = (value: unknown, type: 'string' | 'number' | 'object' = 'string', otherwise: ClientTimeoutFallbackDiagnostic['reason'] = 'MISMATCH'): ClientTimeoutFallbackDiagnostic['reason'] => value === undefined ? 'MISSING' : value === null ? 'NULL' : (type === 'object' ? !object(value) : typeof value !== type) ? 'INVALID_TYPE' : otherwise;
  const t = clientTarget, instance = data.web;
  if (instance?.serviceId !== t.webServiceId) return fail('WEB_SERVICE', invalid(instance?.serviceId));
  if (instance.environmentId !== t.environmentId) return fail('ENVIRONMENT', invalid(instance.environmentId));
  if (!Array.isArray(instance.activeDeployments)) return fail('ACTIVE_DEPLOYMENTS', instance.activeDeployments === undefined ? 'MISSING' : instance.activeDeployments === null ? 'NULL' : 'INVALID_TYPE');
  if (instance.activeDeployments.length !== 1) return fail('ACTIVE_DEPLOYMENTS', 'NOT_SINGLE_ACTIVE');
  const deployment = instance.activeDeployments[0], meta = deployment?.meta;
  if (deployment?.id !== expected.webDeploymentId) return fail('DEPLOYMENT_ID', invalid(deployment?.id));
  if (deployment.status !== 'SUCCESS') return fail('DEPLOYMENT_STATUS', invalid(deployment.status, 'string', 'NOT_SUCCESS'));
  if (!object(meta)) return fail('METADATA_OBJECT', invalid(meta, 'object'));
  if (meta.commitHash !== expected.webSha) return fail('COMMIT_SHA', invalid(meta.commitHash));
  if (!object(meta.serviceManifest)) return fail('SERVICE_MANIFEST_OBJECT', invalid(meta.serviceManifest, 'object'));
  const deploy = meta.serviceManifest.deploy;
  if (!object(deploy)) return fail('MANIFEST_DEPLOY_OBJECT', invalid(deploy, 'object'));
  if (deploy.healthcheckPath !== '/') return fail('MANIFEST_HEALTHCHECK_PATH', invalid(deploy.healthcheckPath, 'string', 'UNEXPECTED_PATH'));
  if (!validHealthTimeout(deploy.healthcheckTimeout)) return fail('MANIFEST_HEALTHCHECK_TIMEOUT', invalid(deploy.healthcheckTimeout, 'number', Number.isSafeInteger(deploy.healthcheckTimeout) ? 'OUT_OF_RANGE' : 'NOT_INTEGER'));
  if (web.deploy != null && !object(web.deploy)) return fail('NATIVE_DEPLOY_OBJECT', 'INVALID_TYPE');
  if (object(web.deploy) && Object.hasOwn(web.deploy, 'healthcheckTimeout') && web.deploy.healthcheckTimeout !== null && web.deploy.healthcheckTimeout !== deploy.healthcheckTimeout) return fail('NATIVE_TIMEOUT_MATCH', 'CONFLICT');
  return Object.freeze({ evidence: Object.freeze({ source: 'ACTIVE_DEPLOYMENT_META' as const, projectId: t.projectId, environmentId: t.environmentId, serviceId: t.webServiceId, deploymentId: deployment.id as string, sha: meta.commitHash as string, path: '/' as const, value: deploy.healthcheckTimeout }), failure: null });
}
export type ClientTransportDiagnostic = Readonly<{
  phase: 'REQUEST_VALIDATION' | 'REQUEST' | 'RESPONSE_READ' | 'RESPONSE_BUILD' | 'UNKNOWN';
  code: 'REQUEST_SHAPE_REJECTED' | 'REQUEST_HEADERS_REJECTED' | 'RESPONSE_BUILD_FAILED' | 'ENOTFOUND' | 'EAI_AGAIN' | 'ECONNREFUSED' | 'ECONNRESET' | 'EPIPE' | 'ENETUNREACH' | 'EHOSTUNREACH' | 'EACCES' | 'EPERM' | 'EPROTO' | 'CERT_HAS_EXPIRED' | 'CERT_NOT_YET_VALID' | 'DEPTH_ZERO_SELF_SIGNED_CERT' | 'SELF_SIGNED_CERT_IN_CHAIN' | 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' | 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' | 'ERR_TLS_CERT_ALTNAME_INVALID' | 'ABORT_ERR' | 'UNKNOWN';
}>;
export type ClientConfigurationDiagnostic = Readonly<{
  request: 'SNAPSHOT' | 'SETTINGS' | 'CREDENTIAL';
  field: 'response' | 'errors' | 'data' | 'data.environment' | 'data.environment.id' | 'data.environment.projectId' | 'data.service' | 'data.service.id' | 'data.service.projectId' | 'data.apiService' | 'data.apiService.id' | 'data.apiService.projectId' | 'data.variablesForServiceDeployment' | 'data.variablesForServiceDeployment.API_PROXY_UPSTREAM' | 'data.variablesForServiceDeployment.VITE_API_URL' | 'data.serviceInstance.healthcheckPath' | 'data.serviceInstance.healthcheckTimeout' | null;
  reason: 'MISSING' | 'NULL' | 'INVALID_TYPE' | 'MISMATCH' | 'GRAPHQL_ERROR' | 'INVALID_RESPONSE' | 'TIMEOUT' | 'HTTP_ERROR' | 'ACCESS_DENIED' | 'RESPONSE_TOO_LARGE' | 'INVALID_JSON' | 'READ_FAILED' | 'CREDENTIAL_UNAVAILABLE' | 'UNAPPROVED_ROUTE' | 'UNEXPECTED_PATH' | 'NOT_INTEGER' | 'OUT_OF_RANGE';
  httpStatus: number | null;
  transport?: ClientTransportDiagnostic;
  uri?: ClientRejectedUriDiagnostic;
  timeoutFallback?: ClientTimeoutFallbackDiagnostic;
}>;
// Only static paths and categorical reasons leave the private provider response.
function identityDiagnostic(raw: any, request: 'SNAPSHOT' | 'SETTINGS'): ClientConfigurationDiagnostic | null {
  const issue = (field: ClientConfigurationDiagnostic['field'], reason: ClientConfigurationDiagnostic['reason']) => Object.freeze({ request, field, reason, httpStatus: null });
  const missing = (v: any) => v === undefined ? 'MISSING' as const : v === null ? 'NULL' as const : 'INVALID_TYPE' as const;
  if (!object(raw)) return issue('response', missing(raw));
  if (Object.hasOwn(raw, 'errors')) return issue('errors', 'GRAPHQL_ERROR');
  if (!object(raw.data)) return issue('data', missing(raw.data));
  const scopes = request === 'SNAPSHOT' ? ['environment', 'service', 'apiService'] as const : ['environment', 'service'] as const;
  for (const scope of scopes) {
    const value = raw.data[scope];
    if (!object(value)) return issue(`data.${scope}`, missing(value));
    for (const key of ['id', 'projectId'] as const) {
      const expected = key === 'projectId' ? clientTarget.projectId : scope === 'environment' ? clientTarget.environmentId : scope === 'service' ? clientTarget.webServiceId : clientTarget.apiServiceId;
      if (value[key] !== expected) return issue(`data.${scope}.${key}`, typeof value[key] === 'string' ? 'MISMATCH' : missing(value[key]));
    }
  }
  return null;
}
export function matchesClientIphoneDiff(compare: any, base: string, candidate: string): boolean {
  return base === CLIENT_IPHONE.baseline && candidate === CLIENT_IPHONE.candidate
    && compare?.base_commit?.sha === base && compare?.merge_base_commit?.sha === base
    && compare.status === 'ahead' && compare.ahead_by === 1 && compare.behind_by === 0 && compare.total_commits === 1
    && Array.isArray(compare.commits) && compare.commits.length === 1 && compare.commits[0]?.sha === candidate
    && Array.isArray(compare.files) && compare.files.length === 2
    && Object.entries(CLIENT_IPHONE.files).every(([path, expected]) => compare.files.filter((f: any) => object(f) && f.filename === path && !f.previous_filename && Object.entries(expected).every(([key, value]) => f[key] === value)).length === 1);
}

/** Sanitized inspection only. The authenticated transport, not caller JSON,
 * seals its result. Required response fields cannot be inferred from absence. */
export function inspectClientIphoneConfiguration(raw: any, settingsRaw: any, observedAt = new Date().toISOString(), internalRouteEvidence?: ClientInternalRouteEvidence,
  expected = historicalConfigurationBaseline) {
  const t = clientTarget, reasons: string[] = [], diagnostics: ClientConfigurationDiagnostic[] = [];
  const result = (digest: string | null = null) => Object.freeze({ targetId: t.id, projectId: t.projectId, environmentId: t.environmentId, serviceId: t.webServiceId, status: reasons.length ? 'UNKNOWN' as const : 'MATCH' as const, reasons: Object.freeze([...reasons]), diagnostics: Object.freeze([...diagnostics]), observedAt, configurationDigest: digest, ...expected, staged: reasons.includes('STAGED_CHANGES') ? 'UNKNOWN' : 'EMPTY', authorizedToDeploy: false as const });
  const d = raw?.data, s = settingsRaw?.data;
  const scope = (v: any) => v?.environment?.id === t.environmentId && v.environment.projectId === t.projectId && v?.service?.id === t.webServiceId && v.service.projectId === t.projectId;
  if (!object(raw) || Object.hasOwn(raw, 'errors') || !object(settingsRaw) || Object.hasOwn(settingsRaw, 'errors') || !scope(d) || !scope(s) || d?.apiService?.id !== t.apiServiceId || d.apiService.projectId !== t.projectId) {
    reasons.push('IDENTITY_UNVERIFIED');
    for (const issue of [identityDiagnostic(raw, 'SNAPSHOT'), identityDiagnostic(settingsRaw, 'SETTINGS')]) if (issue) diagnostics.push(issue);
    if (!diagnostics.length) diagnostics.push(Object.freeze({ request: 'SNAPSHOT', field: 'response', reason: 'INVALID_RESPONSE', httpStatus: null }));
    return result();
  }
  for (const [role, serviceId, id, revision] of [['web', t.webServiceId, expected.webDeploymentId, expected.webSha], ['api', t.apiServiceId, expected.apiDeploymentId, expected.apiSha]]) {
    const v = d[role!];
    if (v?.serviceId !== serviceId || v.environmentId !== t.environmentId || !Array.isArray(v.activeDeployments) || v.activeDeployments.length !== 1 || v.activeDeployments[0]?.id !== id || v.activeDeployments[0]?.status !== 'SUCCESS' || v.activeDeployments[0]?.meta?.commitHash !== revision) reasons.push('BASELINE_CHANGED');
  }
  try { if (inspectReadonlyStagedChanges(d, t.environmentId) !== 'EMPTY') reasons.push('STAGED_CHANGES'); }
  catch { reasons.push('STAGED_CHANGES'); }
  const issue = (request: 'SNAPSHOT' | 'SETTINGS', field: ClientConfigurationDiagnostic['field'], reason: ClientConfigurationDiagnostic['reason'], detail: Pick<ClientConfigurationDiagnostic, 'uri' | 'timeoutFallback'> = {}) => diagnostics.push(Object.freeze({ request, field, reason, httpStatus: null, ...detail }));
  const fieldIssue = (parent: Record<string, any>, key: string, expected: 'string' | 'number', other: ClientConfigurationDiagnostic['reason']): ClientConfigurationDiagnostic['reason'] => !Object.hasOwn(parent, key) ? 'MISSING' : parent[key] === null ? 'NULL' : typeof parent[key] !== expected ? 'INVALID_TYPE' : other;
  const rendered = d.variablesForServiceDeployment;
  const apiHost = CLIENT_API_HOST;
  const apiProxy = object(rendered) && typeof rendered.API_PROXY_UPSTREAM === 'string' ? rendered.API_PROXY_UPSTREAM : null;
  const normalizedProxy = normalizeClientProxy(apiProxy) ?? normalizeClientPrivateProxy(apiProxy, d, internalRouteEvidence, missingPortProof(raw, settingsRaw, internalRouteEvidence, observedAt), expected), proxyMatches = normalizedProxy !== null;
  const apiUrl = object(rendered) ? rendered.VITE_API_URL : null;
  const apiUrlMatches = apiUrl === '/api/v1' || apiUrl === 'https://' + apiHost + '/api/v1' || apiUrl === 'https://romantic-respect-production-2bb8.up.railway.app/api/v1' || apiUrl === 'https://hub.foodstation.ro/api/v1';
  if (!proxyMatches || !apiUrlMatches) {
    reasons.push('CLIENT_API_ROUTE_UNVERIFIED');
    if (!object(rendered)) issue('SNAPSHOT', 'data.variablesForServiceDeployment', rendered === undefined ? 'MISSING' : rendered === null ? 'NULL' : 'INVALID_TYPE');
    else {
      if (!proxyMatches) issue('SNAPSHOT', 'data.variablesForServiceDeployment.API_PROXY_UPSTREAM', fieldIssue(rendered, 'API_PROXY_UPSTREAM', 'string', 'UNAPPROVED_ROUTE'), typeof apiProxy === 'string' ? { uri: rejectedClientUri(apiProxy) } : {});
      if (!apiUrlMatches) issue('SNAPSHOT', 'data.variablesForServiceDeployment.VITE_API_URL', fieldIssue(rendered, 'VITE_API_URL', 'string', 'UNAPPROVED_ROUTE'));
    }
  }
  if (object(rendered) && Object.hasOwn(rendered, 'RAILWAY_DOCKERFILE_PATH')) reasons.push('DOCKERFILE_OVERRIDE_UNVERIFIED');
  const config = d.environment.config, web = config?.services?.[t.webServiceId], settings = s.serviceInstance;
  if (!object(web) || settings?.serviceId !== t.webServiceId || settings.environmentId !== t.environmentId) { reasons.push('CONFIGURATION_UNREADABLE'); return result(); }
  const empty = (v: any) => v === null || v === '';
  const canonical = (v: any) => v === 'Dockerfile.web' || v === '/Dockerfile.web';
  // Only an explicit null override may inherit proven active-deployment data.
  // Missing, malformed and out-of-range explicit settings never use a fallback.
  const timeoutFallback = Object.hasOwn(settings, 'healthcheckTimeout') && settings.healthcheckTimeout === null && settings.healthcheckPath === '/' ? clientMetadataTimeout(d, web, expected) : null;
  const timeoutEvidence = validHealthTimeout(settings.healthcheckTimeout)
    ? Object.freeze({ source: 'SERVICE_INSTANCE' as const, value: settings.healthcheckTimeout })
    : timeoutFallback?.evidence ?? null;
  const effectiveTimeout = timeoutEvidence?.value ?? settings.healthcheckTimeout;
  if (web.source?.rootDirectory != null && web.source.rootDirectory !== '/') reasons.push('ROOT_DIRECTORY');
  if (web.source?.commitSha != null && web.source.commitSha !== expected.webSha) reasons.push('SOURCE_CHANGED');
  if (web.source?.repo !== 'BogdanCruceru/barrels-hub' || web.source?.branch !== CLIENT_IPHONE.sourceBranch) reasons.push('SOURCE_CHANGED');
  if (web.build?.builder !== 'DOCKERFILE' || !canonical(web.build?.dockerfilePath)) reasons.push('DOCKERFILE_SELECTION_UNVERIFIED');
  for (const name of ['rootDirectory', 'buildCommand', 'startCommand', 'preDeployCommand', 'healthcheckPath', 'healthcheckTimeout', 'restartPolicyType', 'restartPolicyMaxRetries', 'railwayConfigFile']) if (!Object.hasOwn(settings, name)) reasons.push('CONFIGURATION_INCOMPLETE');
  if (!(settings.rootDirectory === '/' || settings.rootDirectory === null)) reasons.push('ROOT_DIRECTORY');
  if (!empty(settings.buildCommand) || web.build?.buildCommand != null && web.build.buildCommand !== '') reasons.push('BUILD_COMMAND');
  if (!(empty(settings.startCommand) || settings.startCommand === 'caddy run --config /etc/caddy/Caddyfile --adapter caddyfile')) reasons.push('START_COMMAND');
  if (!(settings.preDeployCommand === null || Array.isArray(settings.preDeployCommand) && settings.preDeployCommand.length === 0)) reasons.push('PRE_DEPLOY_COMMAND');
  if (settings.healthcheckPath !== '/' || !validHealthTimeout(effectiveTimeout)) {
    reasons.push('HEALTHCHECK');
    if (settings.healthcheckPath !== '/') issue('SETTINGS', 'data.serviceInstance.healthcheckPath', fieldIssue(settings, 'healthcheckPath', 'string', 'UNEXPECTED_PATH'));
    if (!validHealthTimeout(effectiveTimeout)) issue('SETTINGS', 'data.serviceInstance.healthcheckTimeout', fieldIssue(settings, 'healthcheckTimeout', 'number', Number.isSafeInteger(settings.healthcheckTimeout) ? 'OUT_OF_RANGE' : 'NOT_INTEGER'), timeoutFallback?.failure ? { timeoutFallback: timeoutFallback.failure } : {});
  }
  if (!['ON_FAILURE', 'ALWAYS', 'NEVER'].includes(settings.restartPolicyType) || !Number.isSafeInteger(settings.restartPolicyMaxRetries) || settings.restartPolicyMaxRetries < 0 || settings.restartPolicyMaxRetries > 100) reasons.push('RESTART_POLICY');
  if (!empty(settings.railwayConfigFile) || web.configFile != null || config?.configFile != null) reasons.push('LEGACY_CONFIG_FILE');
  for (const vars of [web.variables, config?.sharedVariables]) if (object(vars) && Object.hasOwn(vars, 'RAILWAY_DOCKERFILE_PATH')) reasons.push('DOCKERFILE_OVERRIDE_UNVERIFIED');
  // Native overrides must agree with the effective service fields if present.
  for (const [key, value] of Object.entries(web.deploy ?? {})) {
    const provenInheritedTimeout = key === 'healthcheckTimeout' && settings.healthcheckTimeout === null && timeoutEvidence?.source === 'ACTIVE_DEPLOYMENT_META' && value === effectiveTimeout;
    if (Object.hasOwn(settings, key) && JSON.stringify(value) !== JSON.stringify(settings[key]) && !provenInheritedTimeout) reasons.push('CONFIGURATION_CONFLICT');
  }
  const policy = normalizedProxy?.kind === 'RAILWAY_PRIVATE_HTTP' ? 'portProof' in normalizedProxy ? 'CLIENT_IPHONE_CONFIGURATION_V4' : 'CLIENT_IPHONE_CONFIGURATION_V3' : 'CLIENT_IPHONE_CONFIGURATION_V2';
  const fingerprint = { policy, target: t, baseline: expected.webSha, webDeploymentId: expected.webDeploymentId, apiDeploymentId: expected.apiDeploymentId,
    ...(expected !== historicalConfigurationBaseline && { apiSha: expected.apiSha }), web, settings, apiRoute: { source: 'RENDERED_VARIABLES', proxy: normalizedProxy, apiUrl }, healthcheckTimeout: timeoutEvidence };
  const digest = reasons.length ? null : policy === 'CLIENT_IPHONE_CONFIGURATION_V4' ? evidenceDigest(fingerprint) : createHash('sha256').update(JSON.stringify(fingerprint)).digest('hex');
  return result(digest);
}
