import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
import { createLocalOAuthSession } from "./railway-oauth-local";
import { createHmac } from "node:crypto";
import { createRailwayOAuthTransport, isTrustedRailwayReport, readTrustedActiveDeployments, OAUTH_DIAGNOSTICS, type OAuthDiagnostic } from "./railway-oauth-transport";

const CLIENT_ID = "rlwy_oaci_1Ctdu75q041U6rBfUOjuoPnr";
const verifyTrustedReport = isTrustedRailwayReport;
type Session = ReturnType<typeof createLocalOAuthSession>;
type Hooks = { createSession: () => Session; send: (value: unknown) => void; seal?: (payload: string) => string };
const failure = (instanceId: string | null = null, diagnostics: OAuthDiagnostic[] = []) => ({ type: "RESULT", instanceId, status: "UNKNOWN", provenance: "UNVERIFIED", authorizedToDeploy: false, diagnostics, services: { api: null, web: null } });

/** One process, one approved target. Never emits a credential or raw provider response. */
export async function runDesktopOAuth(input: unknown, hooks: Hooks): Promise<void> {
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).length !== 1 || !Object.hasOwn(input, "instanceId") || typeof (input as { instanceId?: unknown }).instanceId !== "string" || !APPROVED_READ_ONLY_TARGETS.some(t => t.id === (input as { instanceId: string }).instanceId)) { hooks.send(failure()); return; }
  const target = (input as { instanceId: string }).instanceId;
  let session: Session;
  try { session = hooks.createSession(); } catch { hooks.send(failure()); return; }
  try {
    const flow = await session.begin();
    hooks.send({ type: "OPEN_BROWSER", authorizationUrl: flow.authorizationUrl });
    if (!await flow.completed) { const diagnostic = session.diagnostic(); hooks.send(failure(target, diagnostic && OAUTH_DIAGNOSTICS.includes(diagnostic) ? [diagnostic] : [])); return; }
    const report = await session.read(target);
    if (report.authorizedToDeploy !== false || !("provenance" in report) || report.provenance !== "UNVERIFIED") { hooks.send(failure()); return; }
    const project = (role: "api" | "web") => { const item = report.services[role]; return item && typeof item.id === "string" && /^[a-f0-9-]{36}$/.test(item.id) && typeof item.sha === "string" && /^[a-f0-9]{40}$/.test(item.sha) && item.state === "SUCCESS" ? { id: item.id, sha: item.sha, state: "SUCCESS" } : null; };
    const observedAt = typeof report.observedAt === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(report.observedAt) ? report.observedAt : null;
    const diagnostics = Array.isArray(report.diagnostics) ? report.diagnostics.filter((value): value is OAuthDiagnostic => OAUTH_DIAGNOSTICS.includes(value)) : [];
    const services = { api: project("api"), web: project("web") };
    const time = observedAt === null ? NaN : Date.parse(observedAt);
    if (verifyTrustedReport(report, target) && hooks.seal && services.api && services.web && Number.isFinite(time) && time <= Date.now() && Date.now() - time <= 30_000) {
      const payload = Buffer.from(JSON.stringify({ instanceId: target, status: "UNKNOWN", provenance: "VERIFIED", authorizedToDeploy: false, observedAt, services }), "utf8").toString("base64");
      hooks.send({ type: "VERIFIED_RESULT", payload, mac: hooks.seal(payload) });
    } else hooks.send({ type: "RESULT", instanceId: target, status: "UNKNOWN", provenance: "UNVERIFIED", authorizedToDeploy: false, observedAt, diagnostics, services });
  } catch { hooks.send(failure(target)); }
  finally { await session.close(); }
}

if (require.main === module) {
  let input = "", overflow = false;
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (part: string) => { if (Buffer.byteLength(input, "utf8") + Buffer.byteLength(part, "utf8") > 1024) { overflow = true; input = ""; } else if (!overflow) input += part; });
  process.stdin.on("end", () => { let value: unknown = null; try { if (!overflow) value = JSON.parse(input); } catch { /* reject */ } input = "";
    if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 2 || typeof (value as { instanceId?: unknown }).instanceId !== "string" || typeof (value as { proofKey?: unknown }).proofKey !== "string" || !/^[a-f0-9]{64}$/.test((value as { proofKey: string }).proofKey)) { process.stdout.write(JSON.stringify(failure()) + "\n"); return; }
    const { instanceId, proofKey } = value as { instanceId: string; proofKey: string }; const key = Buffer.from(proofKey, "hex");
    void runDesktopOAuth({ instanceId }, { createSession: () => createLocalOAuthSession(CLIENT_ID, createRailwayOAuthTransport(), Date.now, readTrustedActiveDeployments), seal: payload => createHmac("sha256", key).update(payload).digest("hex"), send: event => process.stdout.write(JSON.stringify(event) + "\n") }).finally(() => key.fill(0));
  });
}
