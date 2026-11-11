import { APPROVED_READ_ONLY_TARGETS, approvedGitHubRef, approvedWebOnlyTarget } from "./approved-read-only-targets";
import { createHash } from "node:crypto";
import { assessBackupRecovery, isKnownDevtestChecksum } from "./backup-recovery-evidence";
import { isTrustedGithubCandidate, isTrustedDevtestWebDiff } from "./github-candidate";
import { isTrustedBrowserObservation, isTrustedBrowserWebHistory, isTrustedBrowserWebSettings } from "./browser-oauth";
import { isTrustedDevtestWebSmoke } from "./https-health-collector";
import { assessSchemaCompatibilityDeclaration } from "./pre-release-safety";
import { isFullGitSha } from "./github-railway-comparison";

const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!;
const obj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const names = ["candidateSha", "instanceId", "projectId", "environmentId", "observedAt", "kind", "backup", "schemaCompatible"];
// A capability marks a locally assembled, target-bound assessment, never a
// declaration, complete backup, successful restore or deployment authority.
const verifiedRecovery = new WeakSet<object>();
export const isTrustedDevtestRecovery = (value: unknown) => !!value && typeof value === "object" && verifiedRecovery.has(value);
export const isTrustedWebOnlyRecovery = isTrustedDevtestRecovery;

/** Read-only plan: declarations never become evidence; trusted observations remain partial. */
export function createDevtestRecoveryPlan(candidateSha: unknown, declaration: unknown = null, now = new Date(), localObservation: unknown = null, context: unknown = null) {
  const candidate = isFullGitSha(candidateSha) ? candidateSha : null;
  let invalid = !candidate || !(now instanceof Date) || !Number.isFinite(now.getTime());
  let data: Record<string, unknown> | null = null;
  if (declaration !== null) {
    if (!obj(declaration) || Object.keys(declaration).length !== names.length || !names.every(k => Object.hasOwn(declaration, k))) invalid = true;
    else {
      data = declaration;
      const at = typeof data.observedAt === "string" ? Date.parse(data.observedAt) : NaN;
      if (data.candidateSha !== candidate || data.instanceId !== target.id || data.projectId !== target.projectId || data.environmentId !== target.environmentId || !["MANUAL", "SIMULATED"].includes(String(data.kind)) || !Number.isFinite(at) || new Date(at).toISOString() !== data.observedAt || at > now.getTime()) invalid = true;
    }
  }
  const backup = assessBackupRecovery(target.id, invalid ? null : data?.backup ?? null, { maxBackupAgeMs: null, maxRestoreAgeMs: null }, now);
  const allBlocked = invalid || backup.checks.some(c => ["target", "identity", "input", "policy"].includes(c.id) && c.status === "BLOCKED");
  const artifact = backup.checks.filter(c => c.id.startsWith("artifact:"));
  const blocked = (checks: typeof backup.checks, predicate: (message: string) => boolean = () => true) => checks.some(c => c.status === "BLOCKED" && predicate(c.message));
  const gate = (value: boolean) => allBlocked || value ? "BLOCKED" as const : "UNKNOWN" as const;
  const age = isKnownDevtestChecksum(localObservation) ? now.getTime() - Date.parse(localObservation.observedAt) : NaN;
  const localBackup = isKnownDevtestChecksum(localObservation) && Number.isFinite(age) && age >= 0 && age <= 30000 ? localObservation : null;
  // This profile projects independently authenticated observations; it is not an
  // authority to bypass restore until every Web-only policy condition is proven.
  let webOnlyPolicy: null | { profile: "DEVTEST_WEB_ONLY"; source: "PASS" | "UNKNOWN"; files: "PASS" | "BLOCKED" | "UNKNOWN"; sourceConfiguration: "UNCHANGED_AUTHENTICATED_DIFF" | "UNKNOWN"; rollback: "PROVIDER_AVAILABLE" | "UNKNOWN"; storage: "EXCLUDED_DEVTEST_ACCEPTED" | "UNKNOWN"; restore: "NOT_TESTED"; restorePolicy: "DEVTEST_WEB_ONLY_EXCEPTION" | "UNKNOWN"; schema: "UNCHANGED_STATIC_MARKER" | "UNKNOWN"; configuration: "PASS" | "UNKNOWN"; configurationReasons: readonly string[]; healthMechanism: "PUBLIC_TLS_SHELL_ASSET" | "UNKNOWN"; postChecks: "UNKNOWN"; verdict: "BLOCKED"; authorizedToDeploy: false } = null;
  let verifiedPartial: null | { digest: string; expiresAt: string } = null;
  if (obj(context)) {
    const g = context.github as Record<string, any> | undefined, r = context.railway as Record<string, any> | undefined, d = context.diff as Record<string, any> | undefined, h = context.history as Record<string, any> | undefined, settings = context.settings as Record<string, any> | undefined, after = context.afterRailway as Record<string, any> | undefined, smoke = context.smoke as Record<string, any> | undefined;
    const sessionEnd = typeof context.sessionExpiresAt === "number" ? context.sessionExpiresAt : NaN, current = now.getTime();
    const fresh = (v: Record<string, any> | undefined) => { const start=Date.parse(v?.observedAt), end=Date.parse(v?.expiresAt); return Number.isFinite(start) && Number.isFinite(end) && start <= current && end > current && end > start && end-start <= 30000 && end <= sessionEnd; };
    const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
    const selection = typeof context.selection === "string" ? context.selection : "", ref = approvedGitHubRef(target.id, selection);
    const source = !!(!invalid && context.sessionConnected === true && Number.isSafeInteger(sessionEnd) && sessionEnd > current && ref && g && isTrustedGithubCandidate(g) && g.instanceId === target.id && g.repository === "BogdanCruceru/barrels-hub" && g.ref === ref && g.sha === candidate && g.status === "VERIFIED_SOURCE" && g.approvedForRelease === false && g.authorizedToDeploy === false && fresh(g) && r && isTrustedBrowserObservation(r, target.id) && r.instanceId === target.id && r.projectId === target.projectId && r.environmentId === target.environmentId && r.source === "RAILWAY_OAUTH" && r.provenance === "VERIFIED" && r.authorizedToDeploy === false && r.services?.web?.serviceId === target.webServiceId && r.services?.api?.serviceId === target.apiServiceId && r.services?.web?.state === "SUCCESS" && r.services?.api?.state === "SUCCESS" && uuid.test(r.services?.web?.id ?? "") && uuid.test(r.services?.api?.id ?? "") && r.services.web.id !== r.services.api.id && isFullGitSha(r.services?.web?.sha) && isFullGitSha(r.services?.api?.sha) && fresh(r));
    const diff = !!(source && d && isTrustedDevtestWebDiff(d) && d.targetId === target.id && d.projectId === target.projectId && d.environmentId === target.environmentId && d.webServiceId === target.webServiceId && d.apiServiceId === target.apiServiceId && d.baseSha === r!.services.web.sha && d.candidateSha === candidate && d.ref === ref && d.source === "GITHUB_API" && d.authorizedToDeploy === false && fresh(d));
    // Compatibility describes the next build's inputs, not runtime success.
    // The exact reviewed source diff fixes Dockerfile/Caddy/railway.toml; a
    // fresh provider observation must prove either the service path with no
    // override, or the override's actual value. A name alone is not a value;
    // contradictory service paths remain unknown. The legacy cutoff applies.
    const servicePath = settings?.scope === "SERVICE_SETTINGS_ONLY" && settings?.dockerfile === "EXPECTED_SERVICE_PATH" && settings?.dockerfileOverride === "ABSENT";
    const verifiedOverride = settings?.scope === "SERVICE_SETTINGS_AND_VERIFIED_OVERRIDE" && settings?.dockerfileOverride === "VERIFIED_EXPECTED" && (settings?.dockerfile === "UNSET" || settings?.dockerfile === "EXPECTED_SERVICE_PATH") && settings?.overrideDeploymentId === r?.services?.web?.id && settings?.overrideDeploymentSha === r?.services?.web?.sha;
    const configurationSelection = servicePath ? "FIXED_DOCKERFILE_NO_OVERRIDE" : verifiedOverride ? "FIXED_DOCKERFILE_VERIFIED_OVERRIDE" : "UNKNOWN";
    const settingsTrusted = !!(settings && isTrustedBrowserWebSettings(settings) && settings.targetId === target.id && settings.projectId === target.projectId && settings.environmentId === target.environmentId && settings.serviceId === target.webServiceId && settings.source === "RAILWAY_OAUTH" && settings.provenance === "VERIFIED" && settings.authorizedToDeploy === false && fresh(settings));
    // These fixed diagnostic codes expose neither provider variables nor raw
    // values. A verified Dockerfile alone is not the full configuration.
    const configurationReasons: string[] = [];
    if (!source) configurationReasons.push("SOURCE_OR_ACTIVE_DEPLOYMENTS_UNVERIFIED");
    if (!diff || d!.status !== "WEB_FILES_ONLY" || d!.staticReadinessMarkerOnly !== true) configurationReasons.push("CANDIDATE_CONFIGURATION_DIFF_UNVERIFIED");
    if (!settingsTrusted) configurationReasons.push("WEB_SETTINGS_UNVERIFIED_OR_STALE");
    else {
      if (settings!.dockerfile === "OTHER_SERVICE_PATH") configurationReasons.push("DOCKERFILE_PATH_CONFLICT");
      else if (source && settings!.dockerfileOverride === "VERIFIED_EXPECTED" && (settings!.overrideDeploymentId !== r!.services.web.id || settings!.overrideDeploymentSha !== r!.services.web.sha)) configurationReasons.push("DOCKERFILE_DEPLOYMENT_MISMATCH");
      else if (configurationSelection === "UNKNOWN") configurationReasons.push("DOCKERFILE_SELECTION_UNVERIFIED");
      if (settings!.preDeploy !== "NONE") configurationReasons.push("PREDEPLOY_UNVERIFIED_OR_PRESENT");
      if (settings!.root !== "ROOT") configurationReasons.push("WEB_ROOT_UNVERIFIED_OR_UNSUPPORTED");
      if (settings!.builder !== "RAILPACK" && settings!.builder !== "DOCKERFILE") configurationReasons.push("WEB_BUILDER_UNVERIFIED_OR_UNSUPPORTED");
      if (settings!.configFile !== "EXPECTED_SERVICE_FILE") configurationReasons.push("CONFIG_AS_CODE_UNVERIFIED_OR_UNSUPPORTED");
    }
    if (current >= Date.parse("2026-12-01T00:00:00.000Z")) configurationReasons.push("CONFIG_AS_CODE_LEGACY_CUTOFF_REACHED");
    const configuration = configurationReasons.length === 0;
    const history = !!(source && h && isTrustedBrowserWebHistory(h) && h.targetId === target.id && h.projectId === target.projectId && h.environmentId === target.environmentId && h.serviceId === target.webServiceId && h.source === "RAILWAY_OAUTH" && h.provenance === "VERIFIED" && h.rollback === "PROVIDER_AVAILABILITY_ONLY" && h.authorizedToDeploy === false && h.current?.id === r!.services.web.id && h.current?.sha === r!.services.web.sha && h.current?.canRollback === true && fresh(h));
    const afterValid = !!(source && after && isTrustedBrowserObservation(after,target.id) && after.instanceId===target.id && after.projectId===target.projectId && after.environmentId===target.environmentId && after.source==="RAILWAY_OAUTH" && after.provenance==="VERIFIED" && after.authorizedToDeploy===false && fresh(after) && after.services?.api?.serviceId===target.apiServiceId && after.services?.web?.serviceId===target.webServiceId && after.services.api.id===r!.services.api.id && after.services.api.sha===r!.services.api.sha && after.services.api.state==="SUCCESS" && after.services.web.id===r!.services.web.id && after.services.web.sha===r!.services.web.sha && after.services.web.state==="SUCCESS");
    const smokeValid = !!(afterValid && smoke && isTrustedDevtestWebSmoke(smoke) && smoke.targetId===target.id && smoke.source==="FIXED_HTTPS_TLS" && smoke.status==="PUBLIC_WEB_SMOKE_OK" && smoke.authorizedToDeploy===false && fresh(smoke) && Date.parse(r!.observedAt)<=Date.parse(smoke.observedAt) && Date.parse(smoke.observedAt)<=Date.parse(after!.observedAt));
    const backupAge = current - Date.parse("2026-11-10T11:39:26.973Z");
    const partial = !!(source && diff && d!.status === "WEB_FILES_ONLY" && history && localBackup?.status === "MATCH" && Number.isFinite(backupAge) && backupAge >= 0 && backupAge <= 24 * 60 * 60_000 && declaration === null);
    webOnlyPolicy = { profile: "DEVTEST_WEB_ONLY", source: source ? "PASS" : "UNKNOWN", files: diff ? d!.status === "WEB_FILES_ONLY" ? "PASS" : "BLOCKED" : "UNKNOWN", sourceConfiguration: diff && d!.status === "WEB_FILES_ONLY" && d!.staticReadinessMarkerOnly === true ? "UNCHANGED_AUTHENTICATED_DIFF" : "UNKNOWN", rollback: history ? "PROVIDER_AVAILABLE" : "UNKNOWN", storage: partial ? "EXCLUDED_DEVTEST_ACCEPTED" : "UNKNOWN", restore: "NOT_TESTED", restorePolicy: partial ? "DEVTEST_WEB_ONLY_EXCEPTION" : "UNKNOWN", schema: partial && d!.staticReadinessMarkerOnly===true ? "UNCHANGED_STATIC_MARKER" : "UNKNOWN", configuration: configuration ? "PASS" : "UNKNOWN", configurationReasons: Object.freeze(configurationReasons), healthMechanism: partial && smokeValid ? "PUBLIC_TLS_SHELL_ASSET" : "UNKNOWN", postChecks: "UNKNOWN", verdict: "BLOCKED", authorizedToDeploy: false };
    if (partial) {
      const expiry = Math.min(sessionEnd, ...[g!, r!, d!, h!, ...(configuration ? [settings!] : []), ...(smokeValid ? [after!,smoke!] : [])].map(value => Date.parse(value.expiresAt)), Date.parse(localBackup!.observedAt) + 30000, Date.parse("2026-11-10T11:39:26.973Z") + 24 * 60 * 60_000);
      const identity = { profile: "DEVTEST_WEB_ONLY", repository: "BogdanCruceru/barrels-hub", ref, candidate, targetId: target.id, projectId: target.projectId, environmentId: target.environmentId, apiServiceId: target.apiServiceId, webServiceId: target.webServiceId, apiId: r!.services.api.id, apiSha: r!.services.api.sha, webId: r!.services.web.id, webSha: r!.services.web.sha, checkpoint: "8278a553efbe6aa765500526c74cc96c76777f24bfadd472d96ea97704f6abad", storage: "DEVTEST_17_DISPOSABLE_OBJECTS", restore: "NOT_TESTED_EXCEPTION", staticMarkerOnly: d!.staticReadinessMarkerOnly===true, configuration: configuration ? configurationSelection : "UNKNOWN", healthMechanism: smokeValid ? "PUBLIC_TLS_SHELL_ASSET" : "UNKNOWN" };
      if (Number.isFinite(expiry) && expiry > current) verifiedPartial = { digest: createHash("sha256").update(JSON.stringify(identity)).digest("hex"), expiresAt: new Date(expiry).toISOString() };
    }
  }
  const checks = [
    { id: "backup_coverage", status: verifiedPartial ? "PARTIAL_DEVTEST_ACCEPTED" as const : gate(blocked(artifact, m => m.includes("missing"))), detail: verifiedPartial ? "Known DevTest database archive checksum verified; Storage is intentionally excluded. This is not a complete backup." : "Database, files, object storage, Auth and manifest coverage require independent evidence." },
    { id: "backup_integrity", status: verifiedPartial ? "LOCAL_CHECKSUM_MATCH" as const : gate(localBackup?.status === "MISMATCH" || blocked(artifact, m => m.includes("checksum"))), detail: localBackup?.status === "MATCH" ? "Known local dump bytes match the recorded SHA-256; restore remains unverified and coverage is partial." : localBackup?.status === "MISMATCH" ? "Known local dump checksum differs from the recorded SHA-256." : "Checksum and manifest declarations do not establish physical integrity or provenance." },
    { id: "object_storage", status: verifiedPartial ? "EXCLUDED_DEVTEST_ACCEPTED" as const : gate(blocked(artifact.filter(c => c.id === "artifact:objectStorage"))), detail: verifiedPartial ? "The operator accepted exclusion of the 17 disposable DevTest objects only; no Storage backup is claimed." : "Current object bytes, identity, coverage and consistency are not independently verified." },
    { id: "restore_test", status: verifiedPartial ? "EXEMPT_DEVTEST_WEB_ONLY" as const : gate(blocked(backup.checks.filter(c => c.id.startsWith("restore")))), detail: verifiedPartial ? "Restore NOT_TESTED; the operator accepted this exception only for the constrained DevTest Web-only policy." : "An isolated restore and its scope require separate evidence; backup existence is insufficient." },
    { id: "schema_compatibility", status: verifiedPartial && webOnlyPolicy?.schema === "UNCHANGED_STATIC_MARKER" ? "NO_SCHEMA_CHANGE_STATIC_MARKER" as const : gate(assessSchemaCompatibilityDeclaration(data?.schemaCompatible) === "BLOCKED"), detail: "Only the exact authenticated one-line diagnostic marker proves no application/API/schema source change for this candidate; live schema and general compatibility remain unverified." },
    { id: "web_configuration", status: !allBlocked && webOnlyPolicy?.configuration === "PASS" ? "PASS" as const : gate(false), detail: !allBlocked && webOnlyPolicy?.configuration === "PASS" ? "The authenticated static-only diff preserves the reviewed configuration, and fresh provider evidence establishes the expected Dockerfile selection. Recovery remains a separate mandatory gate; runtime success is checked after deployment." : "Candidate build compatibility is unverified; see the fixed configuration diagnostic codes." },
    { id: "recovery_and_rollback", status: verifiedPartial ? "PROVIDER_ROLLBACK_REPORTED" as const : gate(blocked(backup.checks.filter(c => c.id === "recovery-plan" || c.id === "rollback-compatibility"))), detail: verifiedPartial ? "Railway reports rollback available for the current Web deployment. The documented target-specific recovery and configuration gates remain separate; rollback is not a database restore." : "Recovery and rollback compatibility remain unverified; code rollback is not data recovery." },
    { id: "health_verification", status: gate(false), detail: "A fixed-origin TLS shell and asset check is not an authenticated application session; authenticated application smoke remains unverified." },
  ];
  const evidenceObservedAt = !invalid && typeof data?.observedAt === "string" ? data.observedAt : null;
  const evidenceFreshness = evidenceObservedAt === null ? "UNKNOWN" : now.getTime() - Date.parse(evidenceObservedAt) > 60000 ? "STALE" : "WITHIN_WINDOW_UNVERIFIED";
  const result = { targetId: target.id, projectId: target.projectId, environmentId: target.environmentId, apiServiceId: target.apiServiceId, webServiceId: target.webServiceId, candidateSha: candidate, observedAt: Number.isFinite(now.getTime()) ? now.toISOString() : null, expiresAt: verifiedPartial?.expiresAt ?? null, evidenceDigest: verifiedPartial?.digest ?? null, evidenceObservedAt, evidenceFreshness, localBackup, webOnlyPolicy: webOnlyPolicy ? Object.freeze(webOnlyPolicy) : null, storageExclusion: verifiedPartial ? Object.freeze({ scope: "DEVTEST_17_DISPOSABLE_OBJECTS", databaseSha256: "8278a553efbe6aa765500526c74cc96c76777f24bfadd472d96ea97704f6abad" }) : null, provenance: verifiedPartial ? "VERIFIED_PARTIAL" as const : "UNVERIFIED" as const, declarationKind: data?.kind === "MANUAL" || data?.kind === "SIMULATED" ? data.kind : "NONE", checks: Object.freeze(checks.map(check => Object.freeze(check))), verdict: "BLOCKED" as const, authorizedToDeploy: false as const };
  Object.freeze(result); if (verifiedPartial) verifiedRecovery.add(result); return result;
}

/** Shared policy entry point. Client declarations never become verified recovery. */
export function createWebOnlyRecoveryPlan(targetId: unknown, candidateSha: unknown, now = new Date(), localObservation: unknown = null, context: unknown = null) {
  if (targetId === "development-test") return createDevtestRecoveryPlan(candidateSha, null, now, localObservation, context);
  const fixed = approvedWebOnlyTarget(targetId);
  const observedAt = now instanceof Date && Number.isFinite(now.getTime()) ? now.toISOString() : null;
  const checks = ["backup_coverage", "backup_integrity", "object_storage", "restore_test", "schema_compatibility", "web_configuration", "recovery_and_rollback"].map(id => Object.freeze({ id, status: "UNKNOWN" as const, detail: "Client Production requires independently verified, target-bound evidence." }));
  return Object.freeze({ targetId: fixed?.id ?? null, projectId: fixed?.projectId ?? null, environmentId: fixed?.environmentId ?? null, candidateSha: isFullGitSha(candidateSha) ? candidateSha : null, observedAt, expiresAt: null, evidenceDigest: null, provenance: "UNVERIFIED" as const, webOnlyPolicy: Object.freeze({ profile: "CLIENT_WEB_ONLY_STRICT", source: "UNKNOWN", files: "UNKNOWN", rollback: "UNKNOWN" }), checks: Object.freeze(checks), verdict: "BLOCKED" as const, authorizedToDeploy: false as const });
}
