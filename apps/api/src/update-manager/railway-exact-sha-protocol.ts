import { APPROVED_READ_ONLY_TARGETS, approvedWebOnlyTarget } from "./approved-read-only-targets";
import { COMMERCIAL_IPHONE } from './commercial-iphone-preparation';

// Contract: https://docs.railway.com/integrations/api/manage-services
const URL = "https://backboard.railway.com/graphql/v2";
const MUTATION = "mutation serviceInstanceDeployV2($serviceId: String!, $environmentId: String!, $commitSha: String!) { serviceInstanceDeployV2(serviceId: $serviceId, environmentId: $environmentId, commitSha: $commitSha) }";
const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
type FakeReply = { kind: "response"; status: number; body: string } | { kind: "timeout" | "network-error" };
type Request = Readonly<{ url: string; method: "POST"; contentType: "application/json"; body: string }>;
const serialize = (serviceId: string, environmentId: string, commitSha: string): Request => Object.freeze({ url: URL, method: "POST", contentType: "application/json", body: JSON.stringify({ query: MUTATION, variables: { serviceId, environmentId, commitSha } }) });
export function buildExactShaRequest(input: { projectId: unknown; environmentId: unknown; serviceId: unknown; sha: unknown }): Request | null {
  if (input.projectId !== target.projectId || input.environmentId !== target.environmentId || (input.serviceId !== target.apiServiceId && input.serviceId !== target.webServiceId) || typeof input.sha !== "string" || !/^[a-f0-9]{40}$/.test(input.sha)) return null;
  return serialize(input.serviceId as string, target.environmentId, input.sha);
}

/** Web-only path: registry identity is selected server-side and cannot name an API. */
export function buildWebOnlyExactShaRequest(input: { targetId: unknown; projectId: unknown; environmentId: unknown; serviceId: unknown; sha: unknown }): Request | null {
  if(input.targetId==='commercial'&&input.sha!==COMMERCIAL_IPHONE.candidate)return null;
  return buildRegistryWebExactShaRequest(input);
}

export function buildRegistryWebExactShaRequest(input: { targetId: unknown; projectId: unknown; environmentId: unknown; serviceId: unknown; sha: unknown }): Request | null {
  const fixed = approvedWebOnlyTarget(input.targetId);
  if (!fixed || input.projectId !== fixed.projectId || input.environmentId !== fixed.environmentId || input.serviceId !== fixed.webServiceId || typeof input.sha !== "string" || !/^[a-f0-9]{40}$/.test(input.sha)) return null;
  return serialize(fixed.webServiceId, fixed.environmentId, input.sha);
}

export function parseExactShaReply(status: number, body: string): { reason: string; deploymentId: string | null } {
  if (!Number.isInteger(status) || status !== 200) return { reason: "HTTP_UNKNOWN", deploymentId: null };
  if (typeof body !== "string" || Buffer.byteLength(body, "utf8") > 131072) return { reason: "RESPONSE_INVALID", deploymentId: null };
  let data: unknown; try { data = JSON.parse(body); } catch { return { reason: "RESPONSE_INVALID", deploymentId: null }; }
  if (!object(data) || Object.hasOwn(data, "errors") || !object(data.data) || Object.keys(data.data).length !== 1 || typeof data.data.serviceInstanceDeployV2 !== "string" || !uuid.test(data.data.serviceInstanceDeployV2)) return { reason: "GRAPHQL_UNKNOWN", deploymentId: null };
  return { reason: "ACCEPTED_UNVERIFIED", deploymentId: data.data.serviceInstanceDeployV2 };
}
type FakeHttp = Readonly<{ calls: () => readonly Request[] }>;
const fakes = new WeakMap<FakeHttp, { reply: FakeReply; calls: Request[] }>();

/** Only this sealed, in-memory fake is accepted; it has no callback or network capability. */
export function createInMemoryRailwayHttp(reply: FakeReply): FakeHttp {
  const calls: Request[] = [], fake = Object.freeze({ calls: () => calls.slice() });
  fakes.set(fake, { reply, calls }); return fake;
}

/** Contract test harness only. No credentials, actual HTTP client or production entry point. */
export function exerciseExactShaProtocol(input: { projectId: unknown; environmentId: unknown; serviceId: unknown; sha: unknown }, http: FakeHttp) {
  const fake = fakes.get(http);
  const blocked = (reason: string) => ({ mode: "SIMULATED_UNVERIFIED" as const, authorizedToDeploy: false as const, outcome: "UNKNOWN" as const, reason, deploymentId: null, retry: false as const });
  if (!fake) return blocked("UNTRUSTED_TRANSPORT");
  const request = buildExactShaRequest(input);
  if (!request) return blocked("INVALID_TARGET_OR_SHA");
  fake.calls.push(request);
  const reply = fake.reply;
  if (reply.kind !== "response") return blocked(reply.kind === "timeout" ? "TIMEOUT_UNKNOWN" : "NETWORK_UNKNOWN");
  const parsed = parseExactShaReply(reply.status, reply.body);
  if (!parsed.deploymentId) return blocked(parsed.reason);
  return { mode: "SIMULATED_UNVERIFIED" as const, authorizedToDeploy: false as const, outcome: "SIMULATED_ACCEPTED" as const, reason: "FAKE_RESPONSE_ONLY" as const, deploymentId: parsed.deploymentId, retry: false as const };
}
