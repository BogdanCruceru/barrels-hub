import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { readRailwayStatus } from "./railway-read-only";
import { simulateDesktopOAuth } from "./desktop-oauth-mock";

type Reader = typeof readRailwayStatus;
/** Stdio boundary: caller can select only an approved logical instance, not a command or path. */
export async function readDesktopStatus(input: unknown, reader: Reader = readRailwayStatus): Promise<unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input) || Object.keys(input).length !== 1 || !Object.hasOwn(input, "instanceId")) return { status: "BLOCKED", authorizedToDeploy: false };
  const id = (input as { instanceId?: unknown }).instanceId;
  if (typeof id !== "string" || !APPROVED_READ_ONLY_TARGETS.some(target => target.id === id)) return { status: "BLOCKED", authorizedToDeploy: false };
  try {
    const report = await reader({ instanceId: id });
    const service = (role: "api" | "web") => { const row = report.services[role]; const last = row.latest; return { serviceId: row.serviceId, active: null, latest: last ? { id: last.id, state: last.state, createdAt: last.createdAt, sha: last.sha } : null }; };
    return { instanceId: id, status: report.status, source: report.source, observedAt: report.observedAt, diagnostics: report.reasons.filter(reason => /^(?:IDENTITY_UNVERIFIED|(?:IDENTITY|API|WEB)_(?:CLI_LAUNCH_UNAVAILABLE|CLI_LAUNCH_DENIED|CLI_TIMEOUT|PROVIDER_ACCESS_DENIED|CLI_EXECUTION_FAILED|JSON_INVALID|RESPONSE_INCOMPLETE))$/.test(reason)), authorizedToDeploy: false, services: { api: service("api"), web: service("web") } };
  } catch { return { status: "UNKNOWN", authorizedToDeploy: false }; }
}
export async function readDesktopOAuthSimulation(input: unknown): Promise<unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input) || Object.keys(input).length !== 2 || !Object.hasOwn(input, "instanceId") || !Object.hasOwn(input, "operation")) return { status: "BLOCKED", authorizedToDeploy: false, liveOAuthEnabled: false };
  const request = input as { operation?: unknown; instanceId?: unknown };
  if (request.operation !== "SIMULATE_OAUTH" || typeof request.instanceId !== "string" || !APPROVED_READ_ONLY_TARGETS.some(target => target.id === request.instanceId)) return { status: "BLOCKED", authorizedToDeploy: false, liveOAuthEnabled: false };
  return simulateDesktopOAuth(request.instanceId);
}
if (require.main === module) {
  let input = "", overflow = false;
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (part: string) => { if (Buffer.byteLength(input, "utf8") + Buffer.byteLength(part, "utf8") > 1024) { overflow = true; input = ""; } else if (!overflow) input += part; });
  process.stdin.on("end", async () => { let data: unknown = null; try { if (!overflow) data = JSON.parse(input); } catch { /* Reject malformed input. */ } const result = typeof data === "object" && data !== null && "operation" in data ? await readDesktopOAuthSimulation(data) : await readDesktopStatus(data); process.stdout.write(JSON.stringify(result)); });
}
