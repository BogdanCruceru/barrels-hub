import { catalogCssEvidenceIssue, type OperationalCatalogOffer } from "./operational-release-catalog";
import { APPROVED_READ_ONLY_TARGETS, approvedGitHubRef, approvedWebOnlyTarget, passiveCatalogSelection, passiveCatalogSource } from "./approved-read-only-targets";
import { CLIENT_IPHONE, clientTarget } from "./client-iphone-policy";
import { COMMERCIAL_IPHONE } from './commercial-iphone-preparation';
import { createHash } from "node:crypto";
import { assessBackupRecovery, isKnownDevtestChecksum } from "./backup-recovery-evidence";
import { isTrustedGithubCandidate, isTrustedDevtestWebDiff } from "./github-candidate";
import { isTrustedBrowserObservation, isTrustedBrowserWebHistory, isTrustedBrowserWebSettings, isTrustedBrowserSavedConfiguration } from "./browser-oauth";
import { assessDevtestBehaviorEvidence } from "./devtest-web-behavior";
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
  // The DevTest exception is evidence of a narrowly scoped recovery policy,
  // never evidence of a current database backup or a successful restore.
  let webOnlyPolicy: null | { profile: "DEVTEST_WEB_ONLY"; recoveryStatus: "SATISFIED" | "BLOCKED"; source: "PASS" | "UNKNOWN"; files: "PASS" | "BLOCKED" | "UNKNOWN"; historicalMarker: boolean; staticIcons: "VERIFIED" | "NOT_STATIC" | "UNKNOWN"; staticReason: "VERIFIED_PNG_ICONS" | "UNSUPPORTED_CHANGE" | "INVALID_PNG" | "ASSET_PROOF_UNAVAILABLE"; apiSourceParity: "MATCH" | "DIFFERENT" | "UNKNOWN"; sourceConfiguration: "UNCHANGED_AUTHENTICATED_DIFF" | "UNKNOWN"; rollback: "PROVIDER_AVAILABLE" | "UNKNOWN"; storage: "EXCLUDED_DEVTEST_ACCEPTED" | "NO_STORAGE_BEHAVIOR_CHANGE" | "UNKNOWN"; restore: "NOT_TESTED"; restorePolicy: "DEVTEST_WEB_ONLY_EXCEPTION" | "DEVTEST_STATIC_ICONS_EXCEPTION" | "DEVTEST_PASSIVE_CSS_EXCEPTION" | "DEVTEST_REQUEST_FORM_EXCEPTION" | "UNKNOWN"; schema: "UNCHANGED_STATIC_MARKER" | "UNCHANGED_STATIC_ICONS" | "UNCHANGED_PASSIVE_CSS" | "UNCHANGED_API_REQUEST_CONTRACT" | "UNKNOWN"; configuration: "PASS" | "UNKNOWN"; configurationReasons: readonly string[]; healthMechanism: "PUBLIC_TLS_SHELL_ASSET" | "UNKNOWN"; postChecks: "UNKNOWN"; verdict: "BLOCKED"; authorizedToDeploy: false } = null;
  let verifiedPolicy: null | { kind: "MARKER" | "ICONS" | "CSS" | "FORM"; digest: string; expiresAt: string | null } = null;
  let behavior: ReturnType<typeof assessDevtestBehaviorEvidence> | null = null;
  if (obj(context)) {
    const g = context.github as Record<string, any> | undefined, r = context.railway as Record<string, any> | undefined, d = context.diff as Record<string, any> | undefined, h = context.history as Record<string, any> | undefined, settings = context.settings as Record<string, any> | undefined, after = context.afterRailway as Record<string, any> | undefined, smoke = context.smoke as Record<string, any> | undefined;
    const sessionEnd = typeof context.sessionExpiresAt === "number" ? context.sessionExpiresAt : NaN, current = now.getTime();
    const operation = r?.source === "RAILWAY_PROJECT_TOKEN" && isTrustedBrowserObservation(r, target.id);
    const railwaySource = operation ? "RAILWAY_PROJECT_TOKEN" : "RAILWAY_OAUTH";
    const fresh = (v: Record<string, any> | undefined) => {
      const start = Date.parse(v?.observedAt), end = Date.parse(v?.expiresAt);
      return Number.isFinite(start) && start <= current && (operation || Number.isFinite(end) && end > current && end > start && end - start <= 30000 && end <= sessionEnd);
    };
    const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
    const selection = typeof context.selection === "string" ? context.selection : "", ref = approvedGitHubRef(target.id, selection, operation && typeof context.catalogRef === "string" ? context.catalogRef : undefined);
    const source = !!(!invalid && context.sessionConnected === true && (operation || Number.isSafeInteger(sessionEnd) && sessionEnd > current) && ref && g && isTrustedGithubCandidate(g) && g.instanceId === target.id && g.repository === "BogdanCruceru/barrels-hub" && g.ref === ref && g.sha === candidate && g.status === "VERIFIED_SOURCE" && g.approvedForRelease === false && g.authorizedToDeploy === false && fresh(g) && r && isTrustedBrowserObservation(r, target.id) && r.instanceId === target.id && r.projectId === target.projectId && r.environmentId === target.environmentId && r.source === railwaySource && r.provenance === "VERIFIED" && r.authorizedToDeploy === false && r.services?.web?.serviceId === target.webServiceId && r.services?.api?.serviceId === target.apiServiceId && r.services?.web?.state === "SUCCESS" && r.services?.api?.state === "SUCCESS" && uuid.test(r.services?.web?.id ?? "") && uuid.test(r.services?.api?.id ?? "") && r.services.web.id !== r.services.api.id && isFullGitSha(r.services?.web?.sha) && isFullGitSha(r.services?.api?.sha) && fresh(r));
    const diff = !!(source && d && isTrustedDevtestWebDiff(d) && d.targetId === target.id && d.projectId === target.projectId && d.environmentId === target.environmentId && d.webServiceId === target.webServiceId && d.apiServiceId === target.apiServiceId && d.baseSha === r!.services.web.sha && d.candidateSha === candidate && d.ref === ref && d.source === "GITHUB_API" && d.authorizedToDeploy === false && fresh(d));
    const apiSourceParity = diff && d!.apiSourceSha === r!.services.api.sha && d!.apiSourceDeploymentId === r!.services.api.id && (d!.apiSourceParity === "MATCH" || d!.apiSourceParity === "DIFFERENT") ? d!.apiSourceParity as "MATCH" | "DIFFERENT" : "UNKNOWN" as const;
    const staticIcons = diff && d!.staticIcons?.status === "VERIFIED" && d!.staticIcons?.reason === "VERIFIED_PNG_ICONS" ? "VERIFIED" as const : diff && d!.staticIcons?.status === "NOT_STATIC" && ["UNSUPPORTED_CHANGE", "INVALID_PNG"].includes(d!.staticIcons?.reason) ? "NOT_STATIC" as const : "UNKNOWN" as const;
    const staticReason = staticIcons === "VERIFIED" ? "VERIFIED_PNG_ICONS" as const : staticIcons === "NOT_STATIC" && d!.staticIcons.reason === "INVALID_PNG" ? "INVALID_PNG" as const : staticIcons === "NOT_STATIC" ? "UNSUPPORTED_CHANGE" as const : "ASSET_PROOF_UNAVAILABLE" as const;
    if (diff && d!.staticReadinessMarkerOnly !== true && staticIcons !== "VERIFIED" && d!.webBehavior) behavior = assessDevtestBehaviorEvidence(d!, candidate!, { id: r!.services.api.id, sha: r!.services.api.sha }, current);
    const saved = context.savedConfiguration as Record<string, any> | undefined;
    const nativeSaved = !!(source && diff && saved && isTrustedBrowserSavedConfiguration(saved) && saved.targetId === target.id && saved.projectId === target.projectId && saved.environmentId === target.environmentId && saved.serviceId === target.webServiceId && saved.source === railwaySource && saved.status === "MATCH" && saved.staged === "EMPTY" && Array.isArray(saved.reasons) && saved.reasons.length === 0 && saved.authorizedToDeploy === false && saved.effectiveDeploymentConfiguration === "UNKNOWN" && saved.webDeploymentId === r!.services.web.id && saved.webSha === r!.services.web.sha && saved.apiDeploymentId === r!.services.api.id && saved.apiSha === r!.services.api.sha && fresh(saved));
    // Compatibility describes the next build's inputs, not runtime success.
    // The exact reviewed source diff fixes Dockerfile/Caddy/railway.toml; a
    // fresh provider observation must prove either the service path with no
    // override, or the override's actual value. A name alone is not a value;
    // contradictory service paths remain unknown. The legacy cutoff applies
    // only to that legacy mode; native service settings have their own gates.
    const servicePath = settings?.scope === "SERVICE_SETTINGS_ONLY" && settings?.dockerfile === "EXPECTED_SERVICE_PATH" && settings?.dockerfileOverride === "ABSENT";
    const verifiedOverride = settings?.scope === "SERVICE_SETTINGS_AND_VERIFIED_OVERRIDE" && settings?.dockerfileOverride === "VERIFIED_EXPECTED" && (settings?.dockerfile === "UNSET" || settings?.dockerfile === "EXPECTED_SERVICE_PATH") && settings?.overrideDeploymentId === r?.services?.web?.id && settings?.overrideDeploymentSha === r?.services?.web?.sha;
    const configurationSelection = nativeSaved && (servicePath || verifiedOverride) ? "VERIFIED_NATIVE_SETTINGS_AND_DOCKERFILE_SELECTION" : servicePath ? "FIXED_DOCKERFILE_NO_OVERRIDE" : verifiedOverride ? "FIXED_DOCKERFILE_VERIFIED_OVERRIDE" : "UNKNOWN";
    const settingsTrusted = !!(settings && isTrustedBrowserWebSettings(settings) && settings.targetId === target.id && settings.projectId === target.projectId && settings.environmentId === target.environmentId && settings.serviceId === target.webServiceId && settings.source === railwaySource && settings.provenance === "VERIFIED" && settings.authorizedToDeploy === false && fresh(settings));
    // These fixed diagnostic codes expose neither provider variables nor raw
    // values. A verified Dockerfile alone is not the full configuration.
    const configurationReasons: string[] = [];
    if (!source) configurationReasons.push("SOURCE_OR_ACTIVE_DEPLOYMENTS_UNVERIFIED");
    const nativeServiceSettings = settings?.configFile === "UNSET";
    if (!diff || d!.status !== "WEB_FILES_ONLY" || (nativeServiceSettings ? d!.reviewedBuildInputs !== "MATCH" : d!.staticReadinessMarkerOnly !== true && !(staticIcons === "VERIFIED" && d!.reviewedBuildInputs === "MATCH"))) configurationReasons.push("CANDIDATE_CONFIGURATION_DIFF_UNVERIFIED");
    if (!settingsTrusted) configurationReasons.push("WEB_SETTINGS_UNVERIFIED_OR_STALE");
    else {
      if (settings!.dockerfile === "OTHER_SERVICE_PATH") configurationReasons.push("DOCKERFILE_PATH_CONFLICT");
      else if (source && settings!.dockerfileOverride === "VERIFIED_EXPECTED" && (settings!.overrideDeploymentId !== r!.services.web.id || settings!.overrideDeploymentSha !== r!.services.web.sha)) configurationReasons.push("DOCKERFILE_DEPLOYMENT_MISMATCH");
      else if (configurationSelection === "UNKNOWN") configurationReasons.push("DOCKERFILE_SELECTION_UNVERIFIED");
      if (settings!.preDeploy !== "NONE") configurationReasons.push("PREDEPLOY_UNVERIFIED_OR_PRESENT");
      if (settings!.root !== "ROOT") configurationReasons.push("WEB_ROOT_UNVERIFIED_OR_UNSUPPORTED");
      if (settings!.builder !== "RAILPACK") configurationReasons.push("WEB_BUILDER_UNVERIFIED_OR_UNSUPPORTED");
      if (nativeSaved) {
        // Reuse the authoritative saved native-settings comparator, fresh and
        // bound to both active deployments, plus the independently read
        // Dockerfile variable/override proof and immutable reviewed build inputs.
        // This proves pre-deployment inputs, never a future runtime result.
        if (settings!.configFile !== "UNSET") configurationReasons.push("CONFIG_AS_CODE_UNVERIFIED_OR_UNSUPPORTED");
      }
      if (nativeServiceSettings && !nativeSaved) {
        if (settings!.supportedServiceSettings !== "MATCH" || !source || settings!.supportedDeploymentId !== r!.services.web.id || settings!.supportedDeploymentSha !== r!.services.web.sha) configurationReasons.push("SUPPORTED_SERVICE_SETTINGS_UNVERIFIED");
        if (settings!.stagedChanges !== "NONE") configurationReasons.push("RAILWAY_STAGED_CHANGES_UNVERIFIED");
        // The collector authenticates service settings, not the provider's
        // effective deployment configuration or staged overrides. Fail closed.
        configurationReasons.push("EFFECTIVE_CONFIGURATION_UNVERIFIED");
      } else if (!nativeServiceSettings && !nativeSaved && settings!.configFile !== "EXPECTED_SERVICE_FILE") configurationReasons.push("CONFIG_AS_CODE_UNVERIFIED_OR_UNSUPPORTED");
    }
    if (!nativeServiceSettings && current >= Date.parse("2026-12-01T00:00:00.000Z")) configurationReasons.push("CONFIG_AS_CODE_LEGACY_CUTOFF_REACHED");
    if (saved && !nativeSaved) configurationReasons.push("NATIVE_SAVED_CONFIGURATION_UNVERIFIED");
    const configuration = configurationReasons.length === 0;
    // The fixed collector exposes `previous` only for an earlier deployment
    // that Railway reports can roll back. A matching current baseline alone is
    // insufficient to establish the separately required prior Web recovery.
    const previousTime = Date.parse(h?.previous?.createdAt);
    const history = !!(source && h && isTrustedBrowserWebHistory(h) && h.targetId === target.id && h.projectId === target.projectId && h.environmentId === target.environmentId && h.serviceId === target.webServiceId && h.source === railwaySource && h.provenance === "VERIFIED" && h.rollback === "PROVIDER_AVAILABILITY_ONLY" && h.authorizedToDeploy === false && h.current?.id === r!.services.web.id && h.current?.sha === r!.services.web.sha && h.current?.canRollback === true && uuid.test(h.previous?.id ?? "") && h.previous.id !== h.current.id && isFullGitSha(h.previous.sha) && Number.isFinite(previousTime) && previousTime <= Date.parse(h.observedAt) && fresh(h));
    const afterValid = !!(source && after && isTrustedBrowserObservation(after,target.id) && after.instanceId===target.id && after.projectId===target.projectId && after.environmentId===target.environmentId && after.source===railwaySource && after.provenance==="VERIFIED" && after.authorizedToDeploy===false && fresh(after) && after.services?.api?.serviceId===target.apiServiceId && after.services?.web?.serviceId===target.webServiceId && after.services.api.id===r!.services.api.id && after.services.api.sha===r!.services.api.sha && after.services.api.state==="SUCCESS" && after.services.web.id===r!.services.web.id && after.services.web.sha===r!.services.web.sha && after.services.web.state==="SUCCESS");
    const smokeValid = !!(afterValid && smoke && isTrustedDevtestWebSmoke(smoke) && smoke.targetId===target.id && smoke.source==="FIXED_HTTPS_TLS" && smoke.status==="PUBLIC_WEB_SMOKE_OK" && smoke.authorizedToDeploy===false && fresh(smoke) && Date.parse(r!.observedAt)<=Date.parse(smoke.observedAt) && Date.parse(smoke.observedAt)<=Date.parse(after!.observedAt));
    const commonPolicy = !!(!allBlocked && source && diff && d!.status === "WEB_FILES_ONLY" && history && configuration && declaration === null);
    const markerPolicy = commonPolicy && d!.staticReadinessMarkerOnly === true;
    const iconsPolicy = commonPolicy && staticIcons === "VERIFIED" && d!.reviewedBuildInputs === "MATCH" && apiSourceParity === "MATCH";
    const cssPolicy = commonPolicy && behavior?.status === "VERIFIED" && behavior.recovery === "CSS_ONLY_WEB_ROLLBACK_POLICY" && behavior.compatibilityEvidence === "AUTHENTICATED_GITHUB_ACTIONS" && d!.passiveCss === "VERIFIED" && apiSourceParity === "MATCH";
    const formPolicy = commonPolicy && behavior?.status === "VERIFIED" && behavior.recovery === "REQUEST_FORM_EXISTING_API_WEB_ROLLBACK" && apiSourceParity === "MATCH";
    const policySatisfied = markerPolicy || iconsPolicy || cssPolicy || formPolicy;
    webOnlyPolicy = { profile: "DEVTEST_WEB_ONLY", recoveryStatus: policySatisfied ? "SATISFIED" : "BLOCKED", source: source ? "PASS" : "UNKNOWN", files: diff ? d!.status === "WEB_FILES_ONLY" ? "PASS" : "BLOCKED" : "UNKNOWN", historicalMarker: !!(diff && d!.staticReadinessMarkerOnly === true), staticIcons, staticReason, apiSourceParity, sourceConfiguration: diff && d!.status === "WEB_FILES_ONLY" && (d!.staticReadinessMarkerOnly === true || (staticIcons === "VERIFIED" || cssPolicy || formPolicy) && d!.reviewedBuildInputs === "MATCH") ? "UNCHANGED_AUTHENTICATED_DIFF" : "UNKNOWN", rollback: history ? "PROVIDER_AVAILABLE" : "UNKNOWN", storage: markerPolicy ? "EXCLUDED_DEVTEST_ACCEPTED" : (iconsPolicy || cssPolicy || formPolicy) ? "NO_STORAGE_BEHAVIOR_CHANGE" : "UNKNOWN", restore: "NOT_TESTED", restorePolicy: markerPolicy ? "DEVTEST_WEB_ONLY_EXCEPTION" : iconsPolicy ? "DEVTEST_STATIC_ICONS_EXCEPTION" : cssPolicy ? "DEVTEST_PASSIVE_CSS_EXCEPTION" : formPolicy ? "DEVTEST_REQUEST_FORM_EXCEPTION" : "UNKNOWN", schema: markerPolicy ? "UNCHANGED_STATIC_MARKER" : iconsPolicy ? "UNCHANGED_STATIC_ICONS" : cssPolicy ? "UNCHANGED_PASSIVE_CSS" : formPolicy ? "UNCHANGED_API_REQUEST_CONTRACT" : "UNKNOWN", configuration: configuration ? "PASS" : "UNKNOWN", configurationReasons: Object.freeze(configurationReasons), healthMechanism: smokeValid ? "PUBLIC_TLS_SHELL_ASSET" : "UNKNOWN", postChecks: "UNKNOWN", verdict: "BLOCKED", authorizedToDeploy: false };
    if (policySatisfied) {
      const expiry = Math.min(sessionEnd, ...[g!, r!, d!, h!, settings!, ...(nativeSaved ? [saved!] : [])].map(value => Date.parse(value.expiresAt)));
      const identity = { profile: "DEVTEST_WEB_ONLY", policyVersion: "STATIC_WEB_RECOVERY_V1", recoveryProcedure: "DEVTEST_WEB_ROLLBACK_V1", repository: "BogdanCruceru/barrels-hub", ref, candidate, targetId: target.id, projectId: target.projectId, environmentId: target.environmentId, apiServiceId: target.apiServiceId, webServiceId: target.webServiceId, apiId: r!.services.api.id, apiSha: r!.services.api.sha, webId: r!.services.web.id, webSha: r!.services.web.sha, previousWebId: h!.previous.id, previousWebSha: h!.previous.sha, storage: "DEVTEST_17_DISPOSABLE_OBJECTS", restore: "NOT_TESTED_EXCEPTION", staticMarkerOnly: true, configuration: configurationSelection };
      const iconIdentity = { profile: "DEVTEST_WEB_ONLY", policyVersion: "STATIC_PNG_ICONS_V1", recoveryProcedure: "DEVTEST_WEB_ROLLBACK_V1", repository: "BogdanCruceru/barrels-hub", ref, candidate, targetId: target.id, projectId: target.projectId, environmentId: target.environmentId, apiServiceId: target.apiServiceId, webServiceId: target.webServiceId, apiId: r!.services.api.id, apiSha: r!.services.api.sha, webId: r!.services.web.id, webSha: r!.services.web.sha, previousWebId: h!.previous.id, previousWebSha: h!.previous.sha, storage: "NO_STORAGE_BEHAVIOR_CHANGE", restore: "NOT_TESTED", apiSourceParity, configuration: configurationSelection };
      if (operation || Number.isFinite(expiry) && expiry > current) verifiedPolicy = { kind: markerPolicy ? "MARKER" : iconsPolicy ? "ICONS" : formPolicy ? "FORM" : "CSS", digest: createHash("sha256").update(JSON.stringify(markerPolicy ? identity : (cssPolicy || formPolicy) ? { ...iconIdentity, policyVersion: formPolicy ? "REQUEST_CREATION_BASIC_V1" : "PASSIVE_CSS_WEB_API_V1", reportDigest: behavior!.reportDigest } : iconIdentity)).digest("hex"), expiresAt: operation ? null : new Date(expiry).toISOString() };
    }
  }
  const checks = [
    { id: "backup_coverage", status: verifiedPolicy ? "EXEMPT_DEVTEST_WEB_ONLY" as const : gate(blocked(artifact, m => m.includes("missing"))), detail: verifiedPolicy ? "A current database backup is not required for this approved non-migrating Web-only DevTest policy; no complete backup is claimed." : "Database, files, object storage, Auth and manifest coverage require independent evidence." },
    { id: "backup_integrity", status: allBlocked ? "BLOCKED" as const : localBackup?.status === "MATCH" ? "HISTORICAL_LOCAL_CHECKSUM_MATCH" as const : localBackup?.status === "MISMATCH" ? "HISTORICAL_LOCAL_CHECKSUM_MISMATCH" as const : gate(blocked(artifact, m => m.includes("checksum"))), detail: localBackup?.status === "MATCH" ? "Historical DevTest dump bytes match the recorded SHA-256; this does not establish a current backup or restore." : localBackup?.status === "MISMATCH" ? "Historical DevTest dump checksum differs from the recorded SHA-256; the archive is not verified." : "Historical dump checksum is unavailable or unverified; no backup integrity is claimed." },
    { id: "object_storage", status: verifiedPolicy?.kind === "MARKER" ? "EXCLUDED_DEVTEST_ACCEPTED" as const : (verifiedPolicy?.kind === "ICONS" || verifiedPolicy?.kind === "CSS" || verifiedPolicy?.kind === "FORM") ? "NO_STORAGE_BEHAVIOR_CHANGE" as const : gate(blocked(artifact.filter(c => c.id === "artifact:objectStorage"))), detail: verifiedPolicy?.kind === "MARKER" ? "The operator accepted exclusion of the 17 disposable DevTest objects only; no Storage backup is claimed." : verifiedPolicy?.kind === "ICONS" ? "Only validated passive Web assets/styles change; no Storage behavior changes. No Storage backup or restore is claimed." : "Current object bytes, identity, coverage and consistency are not independently verified." },
    { id: "restore_test", status: verifiedPolicy ? "EXEMPT_DEVTEST_WEB_ONLY" as const : gate(blocked(backup.checks.filter(c => c.id.startsWith("restore")))), detail: verifiedPolicy ? "Restore NOT_TESTED; the operator accepted this exception only for the constrained DevTest Web-only policy." : "An isolated restore and its scope require separate evidence; backup existence is insufficient." },
    { id: "schema_compatibility", status: verifiedPolicy?.kind === "MARKER" ? "NO_SCHEMA_CHANGE_STATIC_MARKER" as const : verifiedPolicy?.kind === "ICONS" ? "NO_SCHEMA_CHANGE_STATIC_ICONS" as const : verifiedPolicy?.kind === "CSS" ? "NO_SCHEMA_CHANGE_PASSIVE_CSS" as const : verifiedPolicy?.kind === "FORM" ? "NO_SCHEMA_CHANGE_REQUEST_FORM" as const : gate(assessSchemaCompatibilityDeclaration(data?.schemaCompatible) === "BLOCKED"), detail: verifiedPolicy?.kind === "FORM" ? "Basic request creation uses the unchanged API/contract, with authenticated exact-SHA browser and independent PostgreSQL footprint tests. Expected business records persist across a Web rollback; no data restore is claimed." : verifiedPolicy?.kind === "CSS" ? "Only passive CSS changes; exact-SHA authenticated CI proves the limited read-only Web/API profile. No database restore is claimed." : verifiedPolicy?.kind === "ICONS" ? "The complete authenticated diff changes only validated passive icons and the active API source matches; no live schema or general Web compatibility is claimed." : "Only the exact authenticated one-line diagnostic marker proves no application/API/schema source change for this candidate; live schema and general compatibility remain unverified." },
    { id: "web_configuration", status: !allBlocked && webOnlyPolicy?.configuration === "PASS" ? "PASS" as const : gate(false), detail: !allBlocked && webOnlyPolicy?.configuration === "PASS" ? "The authenticated static-only diff preserves the reviewed configuration, and fresh provider evidence establishes the expected Dockerfile selection. Recovery remains a separate mandatory gate; runtime success is checked after deployment." : "Candidate build compatibility is unverified; see the fixed configuration diagnostic codes." },
    { id: "recovery_and_rollback", status: verifiedPolicy ? "PROVIDER_ROLLBACK_REPORTED" as const : gate(blocked(backup.checks.filter(c => c.id === "recovery-plan" || c.id === "rollback-compatibility"))), detail: verifiedPolicy ? "Railway reports the current and an earlier Web deployment as rollbackable; use the documented DevTest Web recovery procedure. No rollback or database restore has been tested." : "Recovery and rollback compatibility remain unverified; code rollback is not data recovery." },
    { id: "health_verification", status: gate(false), detail: "A fixed-origin TLS shell and asset check is not an authenticated application session; authenticated application smoke remains unverified." },
  ];
  const evidenceObservedAt = !invalid && typeof data?.observedAt === "string" ? data.observedAt : null;
  const evidenceFreshness = evidenceObservedAt === null ? "UNKNOWN" : now.getTime() - Date.parse(evidenceObservedAt) > 60000 ? "STALE" : "WITHIN_WINDOW_UNVERIFIED";
  const result = { targetId: target.id, projectId: target.projectId, environmentId: target.environmentId, apiServiceId: target.apiServiceId, webServiceId: target.webServiceId, candidateSha: candidate, observedAt: Number.isFinite(now.getTime()) ? now.toISOString() : null, expiresAt: verifiedPolicy?.expiresAt ?? null, evidenceDigest: verifiedPolicy?.digest ?? null, evidenceObservedAt, evidenceFreshness, localBackup, webOnlyPolicy: webOnlyPolicy ? Object.freeze({ ...webOnlyPolicy, behavior }) : null, storageExclusion: verifiedPolicy?.kind === "MARKER" ? Object.freeze({ scope: "DEVTEST_17_DISPOSABLE_OBJECTS" }) : null, provenance: verifiedPolicy ? "VERIFIED_DEVTEST_WEB_POLICY" as const : "UNVERIFIED" as const, declarationKind: data?.kind === "MANUAL" || data?.kind === "SIMULATED" ? data.kind : "NONE", checks: Object.freeze(checks.map(check => Object.freeze(check))), verdict: "BLOCKED" as const, authorizedToDeploy: false as const };
  Object.freeze(result); if (verifiedPolicy) verifiedRecovery.add(result); return result;
}

/** Shared policy entry point. Client declarations never become verified recovery. */
export function createWebOnlyRecoveryPlan(targetId: unknown, candidateSha: unknown, now = new Date(), localObservation: unknown = null, context: unknown = null) {
  if (targetId === "development-test") return createDevtestRecoveryPlan(candidateSha, null, now, localObservation, context);
  if(targetId==='commercial')return createCommercialIphoneRecoveryPlan(candidateSha,now,context);
  const fixed = approvedWebOnlyTarget(targetId), t = clientTarget;
  const current = now.getTime(), c = context as Record<string, any> | null;
  const r = c?.railway, g = c?.github, d = c?.diff, h = c?.history, cfg = c?.savedConfiguration, smoke = c?.smoke, after = c?.afterRailway;
  const { active, fresh, expires } = approvedRecoveryObservation(t.id, c, current);
  const baseline = (v: any) => v?.instanceId === t.id && v.projectId === t.projectId && v.environmentId === t.environmentId && v.services?.web?.serviceId === t.webServiceId && v.services.web.id === CLIENT_IPHONE.webId && v.services.web.sha === CLIENT_IPHONE.baseline && v.services.web.state === 'SUCCESS' && v.services?.api?.serviceId === t.apiServiceId && v.services.api.id === CLIENT_IPHONE.apiId && v.services.api.sha === CLIENT_IPHONE.baseline && v.services.api.state === 'SUCCESS';
  const source = !!(fixed?.id === t.id && candidateSha === CLIENT_IPHONE.candidate && c?.sessionConnected === true && active && c.selection === 'client-web-ios-2bdd6989' && g && isTrustedGithubCandidate(g) && g.instanceId === t.id && g.ref === CLIENT_IPHONE.ref && g.sha === candidateSha && g.status === 'VERIFIED_SOURCE' && fresh(g) && r && isTrustedBrowserObservation(r, t.id) && baseline(r) && fresh(r));
  const diff = !!(source && d && isTrustedDevtestWebDiff(d) && d.targetId === t.id && d.projectId === t.projectId && d.environmentId === t.environmentId && d.webServiceId === t.webServiceId && d.apiServiceId === t.apiServiceId && d.baseSha === CLIENT_IPHONE.baseline && d.candidateSha === candidateSha && d.ref === CLIENT_IPHONE.ref && d.status === 'WEB_FILES_ONLY' && d.clientIphone === true && fresh(d));
  const configuration = !!(diff && cfg && isTrustedBrowserSavedConfiguration(cfg) && cfg.targetId === t.id && cfg.projectId === t.projectId && cfg.environmentId === t.environmentId && cfg.serviceId === t.webServiceId && cfg.status === 'MATCH' && cfg.staged === 'EMPTY' && cfg.reasons?.length === 0 && cfg.webDeploymentId === CLIENT_IPHONE.webId && cfg.webSha === CLIENT_IPHONE.baseline && cfg.apiDeploymentId === CLIENT_IPHONE.apiId && cfg.apiSha === CLIENT_IPHONE.baseline && /^[a-f0-9]{64}$/.test(cfg.configurationDigest) && fresh(cfg));
  const rollback = !!(source && h && isTrustedBrowserWebHistory(h) && h.targetId === t.id && h.projectId === t.projectId && h.environmentId === t.environmentId && h.serviceId === t.webServiceId && h.current?.id === CLIENT_IPHONE.webId && h.current.sha === CLIENT_IPHONE.baseline && h.current.canRollback === true && h.historyCoverage === 'ORDERED_PREFIX' && fresh(h));
  const healthy = !!(source && smoke && isTrustedDevtestWebSmoke(smoke) && smoke.targetId === t.id && smoke.status === 'PUBLIC_WEB_SMOKE_OK' && fresh(smoke) && after && isTrustedBrowserObservation(after,t.id) && baseline(after) && fresh(after) && Date.parse(after.observedAt) >= Date.parse(smoke.observedAt));
  const ready = source && diff && configuration && rollback && healthy;
  const checks = [['backup_coverage','EXEMPT_CLIENT_IPHONE_WEB_ONLY'],['backup_integrity','NOT_REQUIRED_CLIENT_IPHONE_WEB_ONLY'],['object_storage','NO_STORAGE_BEHAVIOR_CHANGE'],['restore_test','EXEMPT_CLIENT_IPHONE_WEB_ONLY'],['schema_compatibility','NO_SCHEMA_CHANGE_CLIENT_IPHONE'],['web_configuration','PASS'],['recovery_and_rollback','PROVIDER_ROLLBACK_REPORTED']].map(([id,status]) => Object.freeze({ id, status: ready ? status : 'UNKNOWN', detail: 'Approved exact iPhone CSS/test patch with Web rollback only; no database backup or restore is certified.' }));
  const digest = ready ? createHash('sha256').update(JSON.stringify({ policy:'CLIENT_IPHONE_WEB_ROLLBACK_V1',target:t,candidate:candidateSha,baseline:CLIENT_IPHONE.baseline,webId:CLIENT_IPHONE.webId,apiId:CLIENT_IPHONE.apiId,configuration:cfg.configurationDigest,ref:CLIENT_IPHONE.ref })).digest('hex') : null;
  const report = Object.freeze({ targetId: fixed?.id ?? null, projectId: fixed?.projectId ?? null, environmentId: fixed?.environmentId ?? null, candidateSha: isFullGitSha(candidateSha) ? candidateSha : null, observedAt: Number.isFinite(current) ? now.toISOString() : null, expiresAt: ready ? expires([g,r,d,h,cfg,smoke,after]) : null, evidenceDigest: digest, provenance: ready ? 'VERIFIED_CLIENT_IPHONE_POLICY' : 'UNVERIFIED', storageExclusion:null, webOnlyPolicy: Object.freeze({ profile: ready ? 'CLIENT_IPHONE_WEB_ONLY' : 'CLIENT_WEB_ONLY_STRICT', recoveryStatus:ready ? 'SATISFIED' : 'BLOCKED', source:source ? 'PASS' : 'UNKNOWN', files:diff ? 'PASS' : 'UNKNOWN', rollback:rollback ? 'PROVIDER_AVAILABLE' : 'UNKNOWN', configuration:configuration ? 'PASS' : 'UNKNOWN', configurationReasons:cfg?.reasons ?? [], configurationDiagnostics:cfg && isTrustedBrowserSavedConfiguration(cfg) ? cfg.diagnostics ?? [] : [], health:healthy ? 'PASS' : 'UNKNOWN', restore:'NOT_TESTED', restorePolicy:'CLIENT_IPHONE_WEB_ROLLBACK_V1', schema:'NO_SCHEMA_CHANGE_CLIENT_IPHONE',storage:'NO_STORAGE_BEHAVIOR_CHANGE' }), checks:Object.freeze(checks), verdict:'BLOCKED' as const, authorizedToDeploy:false as const });
  if (ready) verifiedRecovery.add(report);
  return report;
}

/** Passive catalog recovery consumes the same sealed configuration, history and smoke evidence as the ordinary Web flow. */
export function createPassiveCatalogRecovery(offer: OperationalCatalogOffer, context: Record<string, any> | null, now: Date) {
  const { manifest } = offer;
  const fixed = approvedWebOnlyTarget(manifest.targetId);
  const c = context;
  const rail = c?.railway, after = c?.afterRailway, history = c?.history, config = c?.savedConfiguration, smoke = c?.smoke;
  const web = rail?.services?.web, api = rail?.services?.api;
  const current = now.getTime();
  const sampled = (proof: any) => {
    const start = Date.parse(proof?.observedAt);
    return Number.isFinite(start) && start <= current;
  };
  const fullId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
  const targetBound = (v: any) => v?.targetId === fixed?.id && v?.projectId === fixed?.projectId &&
    v?.environmentId === fixed?.environmentId && v?.source === "RAILWAY_PROJECT_TOKEN" && v?.authorizedToDeploy === false;
  const matchesActive = (v: any) => !!fixed && targetBound(v) && isTrustedBrowserObservation(v, fixed.id) &&
    v.services?.web?.serviceId === fixed.webServiceId && v.services.web.id === web?.id && v.services.web.sha === manifest.baseline.webSha &&
    v.services.web.state === "SUCCESS" && v.services?.api?.serviceId === fixed.apiServiceId && v.services.api.id === api?.id &&
    v.services.api.sha === manifest.baseline.apiSha && v.services.api.state === "SUCCESS" && sampled(v);
  const sameSource = !!(fixed && passiveCatalogSource(manifest.ref)?.targetId === fixed.id && c?.selection === passiveCatalogSelection &&
    c?.sessionConnected === true && matchesActive(rail) && fullId.test(web?.id) && fullId.test(api?.id) && web.id !== api.id &&
    isTrustedGithubCandidate(c.github) && sampled(c.github) && c.github.instanceId === fixed.id && c.github.ref === manifest.ref &&
    c.github.sha === manifest.candidate.webSha && c.github.status === "VERIFIED_SOURCE");
  const diff = c?.diff;
  const files = !!(sameSource && diff?.projectId === fixed?.projectId && diff?.environmentId === fixed?.environmentId &&
    diff?.apiServiceId === fixed?.apiServiceId && diff?.webServiceId === fixed?.webServiceId &&
    !catalogCssEvidenceIssue(offer, diff) && sampled(diff) && diff.apiSourceDeploymentId === api.id);
  const rollback = !!(sameSource && targetBound(history) && isTrustedBrowserWebHistory(history) && sampled(history) &&
    history.serviceId === fixed?.webServiceId && history.historyCoverage === "ORDERED_PREFIX" &&
    history.current?.id === web.id && history.current.sha === web.sha && history.current.canRollback === true);
  const devtest = files && fixed?.id === target.id ?
    createDevtestRecoveryPlan(manifest.candidate.webSha, null, now, null, { ...c, catalogRef: manifest.ref }) : null;
  const configuration = !!(files && targetBound(config) && isTrustedBrowserSavedConfiguration(config) && sampled(config) &&
    config.serviceId === fixed?.webServiceId && config.status === "MATCH" && config.staged === "EMPTY" &&
    Array.isArray(config.reasons) && config.reasons.length === 0 &&
    config.webDeploymentId === web.id && config.webSha === web.sha && config.apiDeploymentId === api.id && config.apiSha === api.sha &&
    (devtest ? devtest.webOnlyPolicy?.configuration === "PASS" : /^[a-f0-9]{64}$/.test(config.configurationDigest)));
  const healthy = !!(sameSource && isTrustedDevtestWebSmoke(smoke) && sampled(smoke) && smoke.targetId === fixed?.id &&
    smoke.status === "PUBLIC_WEB_SMOKE_OK" && smoke.source === "FIXED_HTTPS_TLS" && smoke.authorizedToDeploy === false &&
    matchesActive(after) && Date.parse(rail.observedAt) <= Date.parse(smoke.observedAt) &&
    Date.parse(after.observedAt) >= Date.parse(smoke.observedAt));
  const ready = files && rollback && configuration && healthy;
  const data = files ? "NO_DATA_CHANGE_PASSIVE_WEB" : "UNKNOWN";
  const checks = [
    { id: "backup_coverage", status: data }, { id: "backup_integrity", status: data },
    { id: "object_storage", status: data }, { id: "restore_test", status: data },
    { id: "schema_compatibility", status: data },
    { id: "web_configuration", status: configuration ? "PASS" : "UNKNOWN" },
    { id: "recovery_and_rollback", status: rollback ? "PROVIDER_ROLLBACK_REPORTED" : "UNKNOWN" },
  ];
  const report = Object.freeze({ targetId: fixed?.id, projectId: fixed?.projectId, environmentId: fixed?.environmentId,
    candidateSha: manifest.candidate.webSha, observedAt: now.toISOString(), expiresAt: null, storageExclusion: null,
    provenance: ready ? "VERIFIED_PASSIVE_CATALOG_POLICY" : "UNVERIFIED",
    evidenceDigest: ready ? createHash("sha256").update(JSON.stringify({ policy: "PASSIVE_CATALOG_WEB_ROLLBACK_V1", target: fixed,
      manifest: offer.digest, apiId: api.id, webId: web.id, configuration: devtest?.evidenceDigest ?? config.configurationDigest,
      ci: c?.diff.compatibility.reportDigest })).digest("hex") : null,
    webOnlyPolicy: Object.freeze({ profile: "PASSIVE_CATALOG_WEB_ONLY", recoveryStatus: ready ? "SATISFIED" : "BLOCKED",
      source: sameSource ? "PASS" : "UNKNOWN", files: files ? "PASS" : "UNKNOWN",
      rollback: rollback ? "PROVIDER_AVAILABLE" : "UNKNOWN", configuration: configuration ? "PASS" : "UNKNOWN",
      configurationReasons: devtest?.webOnlyPolicy?.configurationReasons ?? config?.reasons ?? [],
      health: healthy ? "PASS" : "UNKNOWN", restorePolicy: "PASSIVE_CATALOG_WEB_ROLLBACK_V1", restore: "NOT_TESTED",
      schema: data, storage: data }),
    checks: Object.freeze(checks), verdict: "BLOCKED" as const, authorizedToDeploy: false as const,
  });
  if (ready) verifiedRecovery.add(report);
  return report;
}

function approvedRecoveryObservation(targetId: string, context: Record<string, any> | null, now: number) {
  const operation = context?.railway?.source === "RAILWAY_PROJECT_TOKEN" && isTrustedBrowserObservation(context.railway, targetId);
  return {
    active: operation || Number.isSafeInteger(context?.sessionExpiresAt) && context!.sessionExpiresAt > now,
    fresh: (value: { observedAt: string; expiresAt?: string } | null) => {
      const start = Date.parse(value?.observedAt ?? ""), end = Date.parse(value?.expiresAt ?? "");
      return Number.isFinite(start) && start <= now &&
        (operation || end > now && end - start <= 30000 && end <= context?.sessionExpiresAt);
    },
    expires: (values: Array<{ expiresAt?: string }>) =>
      operation ? null : new Date(Math.min(...values.map(value => Date.parse(value.expiresAt ?? "")))).toISOString(),
  };
}

/** PO-approved Commercial exception; no Client/DevTest exemption is reused. */
function createCommercialIphoneRecoveryPlan(candidate:unknown,now:Date,context:unknown){
  const t=APPROVED_READ_ONLY_TARGETS.find(v=>v.id==='commercial')!,c=context as Record<string,any>|null,n=now.getTime(),p=COMMERCIAL_IPHONE;
  const g=c?.github,r=c?.railway,d=c?.diff,h=c?.history,cfg=c?.savedConfiguration,smoke=c?.smoke,after=c?.afterRailway;
  const { active, fresh, expires } = approvedRecoveryObservation(t.id, c, n);
  const baseline=(v:any)=>v?.instanceId===t.id&&v.projectId===t.projectId&&v.environmentId===t.environmentId&&v.services?.web?.serviceId===t.webServiceId&&v.services.web.sha===p.baseline&&v.services.web.state==='SUCCESS'&&v.services?.api?.serviceId===t.apiServiceId&&v.services.api.sha===p.baseline&&v.services.api.state==='SUCCESS'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v.services.web.id)&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v.services.api.id)&&v.services.web.id!==v.services.api.id;
  const source=!!(candidate===p.candidate&&c?.selection===p.selection&&c.sessionConnected===true&&active&&g&&isTrustedGithubCandidate(g)&&g.instanceId===t.id&&g.ref===p.ref&&g.sha===p.candidate&&g.status==='VERIFIED_SOURCE'&&fresh(g)&&r&&isTrustedBrowserObservation(r,t.id)&&baseline(r)&&fresh(r));
  const diff=!!(source&&d&&isTrustedDevtestWebDiff(d)&&d.status==='WEB_FILES_ONLY'&&d.commercialIphone===true&&d.targetId===t.id&&d.projectId===t.projectId&&d.environmentId===t.environmentId&&d.webServiceId===t.webServiceId&&d.apiServiceId===t.apiServiceId&&d.baseSha===p.baseline&&d.candidateSha===p.candidate&&d.apiSourceSha===p.baseline&&d.apiSourceDeploymentId===r.services.api.id&&d.ref===p.ref&&fresh(d));
  const configuration=!!(diff&&cfg&&isTrustedBrowserSavedConfiguration(cfg)&&cfg.targetId===t.id&&cfg.projectId===t.projectId&&cfg.environmentId===t.environmentId&&cfg.serviceId===t.webServiceId&&cfg.status==='MATCH'&&cfg.staged==='EMPTY'&&cfg.reasons?.length===0&&cfg.webDeploymentId===r.services.web.id&&cfg.webSha===p.baseline&&cfg.apiDeploymentId===r.services.api.id&&cfg.apiSha===p.baseline&&/^[a-f0-9]{64}$/.test(cfg.configurationDigest)&&fresh(cfg));
  const rollback=!!(source&&h&&isTrustedBrowserWebHistory(h)&&h.targetId===t.id&&h.projectId===t.projectId&&h.environmentId===t.environmentId&&h.serviceId===t.webServiceId&&h.current?.id===r.services.web.id&&h.current.sha===p.baseline&&h.current.canRollback===true&&h.historyCoverage==='ORDERED_PREFIX'&&fresh(h));
  const healthy=!!(source&&smoke&&isTrustedDevtestWebSmoke(smoke)&&smoke.targetId===t.id&&smoke.status==='PUBLIC_WEB_SMOKE_OK'&&fresh(smoke)&&after&&isTrustedBrowserObservation(after,t.id)&&baseline(after)&&after.services.web.id===r.services.web.id&&after.services.api.id===r.services.api.id&&fresh(after)&&Date.parse(after.observedAt)>=Date.parse(smoke.observedAt));
  const ready=source&&diff&&configuration&&rollback&&healthy;
  const checks=[['backup_coverage','EXEMPT_COMMERCIAL_IPHONE_WEB_ONLY'],['backup_integrity','NOT_REQUIRED_COMMERCIAL_IPHONE_WEB_ONLY'],['object_storage','NO_STORAGE_BEHAVIOR_CHANGE'],['restore_test','EXEMPT_COMMERCIAL_IPHONE_WEB_ONLY'],['schema_compatibility','NO_SCHEMA_CHANGE_COMMERCIAL_IPHONE'],['web_configuration','PASS'],['recovery_and_rollback','PROVIDER_ROLLBACK_REPORTED']].map(([id,status])=>Object.freeze({id,status:ready?status:'UNKNOWN',detail:'Exact Commercial CSS/test exception. Web rollback only; full database/Storage restoration is NOT_TESTED.'}));
  const report=Object.freeze({targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,candidateSha:typeof candidate==='string'?candidate:null,observedAt:now.toISOString(),expiresAt:ready?expires([g,r,d,h,cfg,smoke,after]):null,evidenceDigest:ready?createHash('sha256').update(JSON.stringify({policy:'COMMERCIAL_IPHONE_WEB_ROLLBACK_V1',target:t,release:p,apiId:r.services.api.id,webId:r.services.web.id,configuration:cfg.configurationDigest})).digest('hex'):null,provenance:ready?'VERIFIED_COMMERCIAL_IPHONE_POLICY':'UNVERIFIED',storageExclusion:null,webOnlyPolicy:Object.freeze({profile:'COMMERCIAL_IPHONE_WEB_ONLY',recoveryStatus:ready?'SATISFIED':'BLOCKED',source:source?'PASS':'UNKNOWN',files:diff?'PASS':'UNKNOWN',rollback:rollback?'PROVIDER_AVAILABLE':'UNKNOWN',configuration:configuration?'PASS':'UNKNOWN',configurationReasons:cfg?.reasons??[],configurationChecks:cfg&&isTrustedBrowserSavedConfiguration(cfg)?cfg.configurationChecks??[]:[],health:healthy?'PASS':'UNKNOWN',restore:'NOT_TESTED',restorePolicy:'COMMERCIAL_IPHONE_WEB_ROLLBACK_V1',schema:'NO_SCHEMA_CHANGE_COMMERCIAL_IPHONE',storage:'NO_STORAGE_BEHAVIOR_CHANGE'}),checks:Object.freeze(checks),verdict:'BLOCKED' as const,authorizedToDeploy:false as const});
  if(ready)verifiedRecovery.add(report);return report;
}
