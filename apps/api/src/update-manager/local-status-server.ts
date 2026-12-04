import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { readRailwayStatus } from "./railway-read-only";
import { createBrowserReleaseSafety } from "./browser-release-safety";
import { catalogTarget, validOfferId, type CatalogBindings, type SyntheticReleaseCatalog } from "./release-catalog";
import type { SyntheticWebLab } from "./release-catalog-lab";
import { devtestCatalogPilotDeadline } from "./devtest-catalog-pilot";
import { catalogCssEvidenceIssue, type OperationalCatalogOffer, type OperationalReleaseCatalog } from "./operational-release-catalog";
import { readVerifiedGitHubCandidate, isTrustedGithubCandidate, readVerifiedDevtestWebDiff, readVerifiedWebOnlyDiff, readVerifiedCommercialIphoneDiff, isTrustedWebOnlyDiff, readVerifiedGitHubPairedCompatibility } from "./github-candidate";
import { COMMERCIAL_IPHONE } from './commercial-iphone-preparation';
import { collectDevtestProjectObservations, isTrustedBrowserObservation, isTrustedBrowserWebSettings, isTrustedBrowserWebHistory, isTrustedBrowserSavedConfiguration } from "./browser-oauth";
import { DEVTEST_GRANT_STATUSES, OAUTH_DIAGNOSTICS, type OAuthDiagnostic, type DevtestGrantStatus } from "./railway-oauth-transport";
import { APPROVED_GITHUB_CANDIDATE_REFS, APPROVED_READ_ONLY_TARGETS, approvedGitHubRef, approvedWebOnlyTarget, catalogSourceForTarget, devtestCssCatalogSelection, namedReleaseCandidates } from "./approved-read-only-targets";
import { simulateDevtestDeployment } from "./devtest-simulation";
import { createDevtestRecoveryPlan } from "./devtest-recovery-plan";
import { collectKnownDevtestChecksum } from "./backup-recovery-evidence";
import { createDevtestWorkflow } from "./devtest-workflow";
import { previewWebOnlyRelease } from "./release-plan";
import { assessPreReleaseSafety } from "./pre-release-safety";
import { collectHttpsHealth, collectDevtestWebSmoke, collectWebOnlySmoke, collectAuthenticatedWebSmoke, applicationAuthDiagnostic, type ApplicationAuthDiagnostic, type createSavedApplicationAccess } from "./https-health-collector";
import { isExactShaHttpTestDouble } from "./railway-exact-sha-http";
import { DevtestApprovalStore, openDefaultDevtestApprovalStore, readDefaultDevtestPendingOperations, readDefaultApiPendingOperations } from "./devtest-approval-store";
import { ApiReleaseController } from './api-release-controller';
import { CatalogReleaseCoordinator } from './catalog-release-coordinator';
import { API_NATIVE_DESKTOP_SESSION_MS } from './api-maintenance-timing';
import type { ApiRuntime } from './api-maintenance-runtime';
import type { readApiReleaseOperations } from './api-release-journal';
import { COMMERCIAL_API_BEGIN } from './api-release-profile';
import { dispatchConfirmedDevtestWeb, bindDevtestOperatorApproval, bindDevtestReconciliationReview, confirmDevtestWebInstall, executeDevtestWebOnly, inspectDevtestExecution, inspectDevtestWebOnly, reconcileDevtestWebOnly } from "./devtest-execution-coordinator";
import { collectDevtestWebReview, devtestOfferKey, devtestOfferTarget, devtestWebMode, devtestWebTarget, type DevtestWebOffer } from "./devtest-web-install";
import type { DevtestProjectCredentialControl } from "./devtest-project-credential";
import { inspectDevtestWebSupersession, sameDevtestWebSupersession, type DevtestWebSupersession } from "./devtest-web-supersession";
import { MIGRATION_ERRORS, MigrationFailure, type MigrationReview, type MigrationSaved } from "./devtest-web-config-migration";

const defaultSessionLifetime = 15 * 60_000;
type CatalogView = {
  version: string; bindings: CatalogBindings | null; selection?: symbol;
  approval?: { offerId: string; token: string; expiresAt: number; digest: string; evidenceDigest: string; baselineDeploymentId: string };
};
type Reader = typeof readRailwayStatus;
type WebApproval = { id: string; intentId: string; sha: string; expiresAt: number; evidenceHash: string; apiSha: string; webSha: string; apiId: string; webId: string; ref: string; selection: string };
type ReviewDraft = { intentId: string; report: ReturnType<typeof reconcileDevtestWebOnly>; baseline: { apiSha: string; apiDeploymentId: string; webSha: string; webDeploymentId: string }; sessionBound: boolean; githubGeneration: number; railwayGeneration: number };
type SharedWebApproval = WebApproval & { targetId: string; generation: number; catalog?: OperationalCatalogOffer };
class CatalogEvidenceFailure extends Error {
  constructor(readonly code: NonNullable<ReturnType<typeof catalogCssEvidenceIssue>> | "CATALOG_REVISION_CHANGED" | "CATALOG_RAILWAY_EVIDENCE_UNVERIFIED" | "CATALOG_BASELINE_MISMATCH") { super(code); }
}

type SharedSnapshot = { targetId: string; selection: string; sha: string; catalog?: OperationalCatalogOffer; githubProof: unknown; railwayProof: unknown; recoveryContext: Record<string, unknown>; localObservation: unknown; reviewedEvidenceHash?: string };
type DevtestInstallReview = { id: string; offer: DevtestWebOffer; sha: string; evidenceHash: string; confirmationId?: string };
type Session = { token: string; devtestSupersession?: { reviewId: string; proof: DevtestWebSupersession }; devtestInstallReview?: DevtestInstallReview; expires: number; githubGeneration: number; railwayGeneration: number; sharedGeneration?: number; sharedSnapshot?: SharedSnapshot; sharedApproval?: SharedWebApproval; sharedOperation?: SharedWebApproval; sharedOneClickBusy?: boolean; sharedOneClickReview?: { id: string; snapshot: SharedSnapshot; generation: number; credential?: string; credentialExpiresAt?: number; credentialTimer?: ReturnType<typeof setTimeout>; credentialAbort?: AbortController }; sharedLive?: { capability: object; expiresAt: number; approval: SharedWebApproval }; sharedReview?: { intentId: string; targetId: string; report: ReturnType<typeof reconcileDevtestWebOnly>; baseline: { apiSha: string; apiDeploymentId: string; webSha: string; webDeploymentId: string }; sessionBound: boolean }; githubSelection?: string; githubProof?: unknown; railwayProof?: unknown; recoveryContext?: Record<string, unknown>; localObservation?: unknown; intentId?: string; github?: { sha: string; observedAt: string; expiresAt: string }; railway?: { apiId: string; apiSha: string; webId: string; webSha: string; observedAt: string; expiresAt: string }; approval?: { id: string; sha: string; expiresAt: number; evidenceHash: string }; devtestWebApproval?: WebApproval; devtestOperation?: WebApproval; devtestReview?: ReviewDraft; devtestLive?: { capability: object; expiresAt: number; approval: WebApproval }; clientWebApproval?: { id: string; sha: string; source: string; selection: string; expiresAt: number; evidenceHash: string }; releaseGithub?: Record<string, unknown>; releaseGithubCandidates?: Record<string, Record<string, unknown>>; releaseGithubGeneration?: Record<string, number>; releaseRailway?: Record<string, unknown>; releaseRailwayGeneration?: Record<string, number> };
export type CommercialMigrationHooks = {
  beginCommercialConfig?:(valid:()=>boolean)=>Promise<string>;
  commercialConfigState?:()=>"DISCONNECTED"|"PENDING"|"CONNECTED"|"FAILED";
  commercialConfigDiagnostic?:()=>import('./railway-oauth-transport').CommercialGrantStatus|null;
  inspectCommercialMigration?:(valid:()=>boolean,expires:number)=>Promise<MigrationReview>;
  stageCommercialMigration?:(review:string,valid:()=>boolean,expires:number)=>Promise<MigrationReview>;
  saveCommercialMigration?:(review:string,valid:()=>boolean,expires:number)=>Promise<MigrationSaved>;
};
export type BrowserOAuthHooks = DevtestMigrationHooks & CommercialMigrationHooks & { readCommercialConfiguration?:(valid:()=>boolean,expires:number)=>Promise<unknown>;readClientConfiguration?: (valid: () => boolean, expires: number) => Promise<unknown>; readSavedDevtestConfiguration?: (valid: () => boolean, expires: number) => Promise<unknown> } & { begin: (valid: () => boolean) => Promise<string>; close: () => void; state: () => "DISCONNECTED" | "PENDING" | "CONNECTED" | "FAILED"; ensure?: (valid: () => boolean) => Promise<void>; beginDevtestConfig?: (valid: () => boolean) => Promise<string>; devtestConfigState?: () => "DISCONNECTED" | "PENDING" | "CONNECTED" | "FAILED"; devtestConfigDiagnostic?: () => DevtestGrantStatus | null; devtestConfigFailure?: () => OAuthDiagnostic | null; devtestConfigExpiresAt?: () => number | null; read: (instanceId: string, valid: () => boolean, operatorExpiresAt: number) => Promise<unknown>; readWebSettings?: (valid: () => boolean, operatorExpiresAt: number) => Promise<unknown>; readWebHistory?: (valid: () => boolean, operatorExpiresAt: number, targetId?: string) => Promise<unknown> };
export type DevtestMigrationHooks = {
  inspectDevtestMigration?: (valid: () => boolean, expires: number) => Promise<MigrationReview>;
  stageDevtestMigration?: (review: string, valid: () => boolean, expires: number) => Promise<MigrationReview>;
  saveDevtestMigration?: (review: string, valid: () => boolean, expires: number) => Promise<MigrationSaved>;
};
export type LiveOptions = { devtestProjectWeb?: true; catalogPilot?: object | null; apiRuntime?:ApiRuntime;apiPendingReader?:()=>ReturnType<typeof readApiReleaseOperations>; clientIphone?: true; commercialIphone?:true;enabled: boolean; fake?: unknown; postSmoke?: (targetId: string) => Promise<unknown>; appSession?: (signal?: AbortSignal) => Promise<{ token: string; userId: string; dispose?: () => Promise<boolean> }>; appAccess?: ReturnType<typeof createSavedApplicationAccess>; revokeAppSession?: () => Promise<"REVOKED" | "NOT_CONFIGURED" | "UNKNOWN">; projectCredentials?: DevtestProjectCredentialControl; projectCredentialCheck?: (credential: string, signal?: AbortSignal) => Promise<void> ; client?: LiveOptions;commercial?:LiveOptions };
const equal = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);
/** The caller obtains the operator's passphrase from a trusted local terminal. */
export function createLocalStatusServer(passphrase: string, html: string, reader: Reader = readRailwayStatus, oauth?: BrowserOAuthHooks, pin?: { expiresAt?: number; strong?: true; nativeApiDesktop?: true }, storeFactory: () => DevtestApprovalStore = openDefaultDevtestApprovalStore, pendingReader: typeof readDefaultDevtestPendingOperations = readDefaultDevtestPendingOperations, writeCredentialProvider?: (signal?: AbortSignal) => Promise<string>, liveOptions?: LiveOptions, catalogPreview?: SyntheticReleaseCatalog & { lab?: SyntheticWebLab }, catalogIntegration?: OperationalReleaseCatalog) {
  if (catalogPreview && (oauth || pin || writeCredentialProvider || liveOptions || catalogIntegration)) throw Error("SYNTHETIC_CATALOG_ONLY");
  const devtestWeb = liveOptions?.devtestProjectWeb === true && liveOptions.enabled && liveOptions.projectCredentials;
  const processSession = !!devtestWeb && pin?.strong === true;
  if (pin ? (!(pin.strong === true ? /^[A-Za-z0-9_-]{43}$/ : /^\d{4}$/).test(passphrase) || !processSession && (!Number.isFinite(pin.expiresAt) || (pin.expiresAt ?? 0) <= Date.now() || (pin.expiresAt ?? 0) > Date.now() + 120_000)) : (passphrase.length < 20 || Buffer.byteLength(passphrase, "utf8") > 512)) throw new Error("PASSPHRASE_LENGTH_INVALID");
  const salt = randomBytes(32), expected = scryptSync(passphrase, salt, 32);
  const lifetime = pin?.strong === true && pin.nativeApiDesktop === true && liveOptions?.apiRuntime
    ? API_NATIVE_DESKTOP_SESSION_MS : defaultSessionLifetime;
  let session: Session | null = null, failures = 0, pinConsumed = false, lockedUntil = 0;
  let expiryTimer: ReturnType<typeof setTimeout> | undefined, appSessionInProgress = false;
  let projectCredentialsBusy = false, projectCredentialAbort: AbortController | undefined;
  let configMigrationBusy = false;
  const resultChecks = new Map<string, AbortController>();
  let store: DevtestApprovalStore | undefined;
  const readApiOperations = liveOptions?.apiPendingReader??readDefaultApiPendingOperations;
  const apiController = liveOptions?.apiRuntime ? new ApiReleaseController({runtime:liveOptions.apiRuntime,
    store:()=>store??=storeFactory(),read:readApiOperations}) : undefined;
  const catalogLab = catalogPreview?.lab;
  let devtestReviewBusy = false;
  const devtestExecutionMode = isExactShaHttpTestDouble(liveOptions?.fake) ? "OFFLINE_TEST_FAKE" : devtestWebMode;
  const projectWebControl = (id: string) => {
    if (id === "development-test") return devtestWeb || undefined;
    const live = id === "commercial" ? liveOptions?.commercial : id === "client-production" ? liveOptions?.client : undefined;
    return live?.enabled && (id === "commercial" ? live.commercialIphone : live.clientIphone)
      ? live.projectCredentials : undefined;
  };
  const projectTargets = APPROVED_READ_ONLY_TARGETS.filter(target => projectWebControl(target.id)).map(target => target.id);
  const dashboardHtml = catalogPreview ? html.replace('<html', '<html data-release-catalog-preview="true"' +
    (catalogLab ? ' data-release-catalog-lab="true"' : '')) :
    html.replace('<html', '<html' + (apiController ? ' data-api-release-supported="true"' : '') +
      (catalogIntegration ? ' data-operational-catalog="true"' : '') +
      (devtestWeb ? ' data-devtest-project-web="true"' : '') +
      (projectTargets.length ? ' data-project-web-targets="' + projectTargets.join(",") + '"' : ''));
  const catalogSelection = new WeakMap<Session, CatalogView>();
  const operationalOffers = new WeakMap<Session, Map<string, OperationalCatalogOffer>>();
  // A project credential is requested only for an explicit live review.
  // Live configuration is target-bound and still needs a separate,
  // short-lived operator confirmation and all coordinator gates.
  const rootLive = liveOptions, rootCredential = writeCredentialProvider;
  const liveForTarget = (id: string) => id === 'development-test' ? rootLive : id === 'client-production' ? rootLive?.client ?? (isExactShaHttpTestDouble(rootLive?.fake) ? rootLive : undefined) : id==='commercial'?rootLive?.commercial:undefined;
  const credentialForTarget = (id: string) => id === 'development-test' ? rootCredential : id === 'client-production' ? rootLive?.client?.projectCredentials?.acquire : id==='commercial'?rootLive?.commercial?.projectCredentials?.acquire:undefined;
  const isLiveMode = (mode: string) => mode === 'LIVE_DEVTEST_CONFIGURED' || mode === 'LIVE_CLIENT_IPHONE_CONFIGURED'||mode==='LIVE_COMMERCIAL_IPHONE_CONFIGURED';
  const executionMode = (id: string) => {
    const live = liveForTarget(id);
    return !live?.enabled ? 'OFFLINE_ONLY' as const : isExactShaHttpTestDouble(live.fake) ? 'OFFLINE_TEST_FAKE' as const : live.fake === undefined && (id === 'development-test' || id==='client-production'&&live.clientIphone === true || id==='commercial'&&live.commercialIphone===true) && typeof credentialForTarget(id) === 'function' && typeof live.projectCredentialCheck === 'function' ? id === 'development-test' ? 'LIVE_DEVTEST_CONFIGURED' as const : id==='commercial'?'LIVE_COMMERCIAL_IPHONE_CONFIGURED' as const:'LIVE_CLIENT_IPHONE_CONFIGURED' as const : 'OFFLINE_ONLY' as const;
  };
  const catalogDeadline = (targetId: string, selection: string, offer: OperationalCatalogOffer | undefined, railway: unknown) => {
    const rail = railway as { services?: { api?: { id?: unknown }; web?: { id?: unknown } } } | undefined;
    return devtestCatalogPilotDeadline(rootLive?.catalogPilot, targetId, selection, offer, rail?.services?.api?.id, rail?.services?.web?.id);
  };
  const sharedMode = (targetId: string, selection: string, offer?: OperationalCatalogOffer, railway?: unknown) => {
    const mode = executionMode(targetId);
    if (!offer) return selection === devtestCssCatalogSelection ? "OFFLINE_ONLY" : mode;
    return mode === "OFFLINE_TEST_FAKE" || mode === "LIVE_DEVTEST_CONFIGURED" && catalogDeadline(targetId, selection, offer, railway)
      ? mode : "OFFLINE_ONLY";
  };
  const snapshotMode = (snapshot: SharedSnapshot) => sharedMode(snapshot.targetId, snapshot.selection, snapshot.catalog, snapshot.railwayProof);
  const railwayObservationValid = (value: unknown, id: string, owner: Session): value is Record<string, any> => {
    const t = APPROVED_READ_ONLY_TARGETS.find(x => x.id === id), r = value as Record<string, any> | null;
    if (!t || !r || !isTrustedBrowserObservation(r, id) || oauth?.state() !== "CONNECTED") return false;
    const start = Date.parse(r.observedAt), end = Date.parse(r.expiresAt), api = r.services?.api, web = r.services?.web;
    const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/, sha = /^[a-f0-9]{40}$/;
    return r.instanceId === id && r.projectId === t.projectId && r.environmentId === t.environmentId && r.provenance === "VERIFIED" && r.source === "RAILWAY_OAUTH" && r.authorizedToDeploy === false && Number.isFinite(start) && Number.isFinite(end) && start <= Date.now() && end > Date.now() && end > start && end - start <= 30000 && end <= owner.expires && api?.serviceId === t.apiServiceId && web?.serviceId === t.webServiceId && uuid.test(api?.id ?? "") && uuid.test(web?.id ?? "") && api.id !== web.id && sha.test(api?.sha ?? "") && sha.test(web?.sha ?? "");
  };
  const railwayValid = (value: unknown, id: string, owner: Session): value is Record<string, any> =>
    railwayObservationValid(value,id,owner) && value.services.api.state==="SUCCESS" && value.services.web.state==="SUCCESS";
  // The journal is a local preparation record; this snapshot is never release authority.
  const githubProof = (owner: Session, id: string, selection: string) => selection === "source" ? owner.releaseGithub?.[id] : owner.releaseGithubCandidates?.[id]?.[selection];
  const verifiedGithubProof = (owner: Session, id: string, selection: string, sha: string | null) => {
    const ref = approvedGitHubRef(id, selection), proof = githubProof(owner, id, selection) as Record<string, any> | undefined;
    const start = Date.parse(proof?.observedAt), end = Date.parse(proof?.expiresAt), now = Date.now();
    return ref && sha && proof && isTrustedGithubCandidate(proof) && proof.instanceId === id && proof.repository === "BogdanCruceru/barrels-hub" && proof.ref === ref && proof.sha === sha && proof.status === "VERIFIED_SOURCE" && proof.approvedForRelease === false && proof.authorizedToDeploy === false && Number.isFinite(start) && Number.isFinite(end) && start <= now && end > now && end > start && end - start <= 30000 && now < owner.expires ? proof : null;
  };
  const clientWebSnapshot = (owner: Session, source: string, sha: string, selection: string) => {
    const id = "client-production", target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === id)!;
    const ref = approvedGitHubRef(id, selection); if (!ref) return null;
    const railway = owner.releaseRailway?.[id];
    if (!railwayValid(railway, id, owner)) return null;
    const proof = verifiedGithubProof(owner, id, selection, sha), verified = !!proof, end = verified ? Date.parse(proof.expiresAt) : owner.expires;
    const evidence = { target, source, sha, scope: "WEB_ONLY", selection, ref, railway: { observedAt: railway.observedAt, expiresAt: railway.expiresAt, api: railway.services.api, web: railway.services.web }, github: verified ? { ref: proof!.ref, sha: proof!.sha, observedAt: proof!.observedAt, expiresAt: proof!.expiresAt } : null };
    return { evidenceHash: createHash("sha256").update(JSON.stringify(evidence)).digest("hex"), expiresAt: Math.min(owner.expires, Date.parse(railway.expiresAt), verified ? end : owner.expires), railway, github: evidence.github, provenance: verified ? "VERIFIED_SOURCE" : "LOCAL_UNVERIFIED" };
  };
  const coordinatorInput = (owner: Session, candidateSha: string) => {
    const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!, g = owner.githubProof as Record<string, any> | undefined, r = owner.railwayProof as Record<string, any> | undefined, gh = owner.github, rail = owner.railway;
    const githubMatches = !!(g && gh && g.sha === gh.sha && g.observedAt === gh.observedAt && g.expiresAt === gh.expiresAt);
    const railwayMatches = !!(r && rail && r.observedAt === rail.observedAt && r.expiresAt === rail.expiresAt && r.services?.api?.id === rail.apiId && r.services?.api?.sha === rail.apiSha && r.services?.web?.id === rail.webId && r.services?.web?.sha === rail.webSha);
    const approval=owner.approval, operatorProof=approval ? bindDevtestOperatorApproval(approval, () => session === owner && owner.approval === approval && Date.now() < owner.expires && Date.now() < approval.expiresAt && oauth?.state() === "CONNECTED" && !!owner.github && !!owner.railway && Date.parse(owner.github.expiresAt) > Date.now() && Date.parse(owner.railway.expiresAt) > Date.now() && createHash("sha256").update(JSON.stringify({ github: owner.github, railway: owner.railway })).digest("hex") === approval.evidenceHash) : undefined;
    return { candidateSha, projectId: target.projectId, environmentId: target.environmentId, apiServiceId: target.apiServiceId, webServiceId: target.webServiceId, selection: owner.githubSelection ?? "source", intentId: owner.intentId, claim: null, githubProof: githubMatches ? g : undefined, railwayProof: railwayMatches ? r : undefined, recoveryContext: githubMatches && railwayMatches && owner.recoveryContext?.github === g && owner.recoveryContext?.railway === r ? owner.recoveryContext : undefined, localObservation: owner.localObservation, sessionExpiresAt: owner.expires, sessionConnected: oauth?.state() === "CONNECTED", operatorProof };
  };
  const webCoordinatorInput = (owner: Session, candidateSha: string) => {
    const approval = owner.devtestWebApproval, input = coordinatorInput(owner, candidateSha);
    const operatorProof = approval ? bindDevtestOperatorApproval(approval, () => session === owner && owner.devtestWebApproval === approval && Date.now() < owner.expires && Date.now() < approval.expiresAt && oauth?.state() === "CONNECTED") : undefined;
    return { ...input, intentId: approval?.intentId, operatorProof, expectedApiSha: approval?.apiSha ?? owner.railway?.apiSha, expectedWebSha: approval?.webSha ?? owner.railway?.webSha };
  };
  const sharedInput = (owner: Session, snapshot: SharedSnapshot) => {
    const fixed = approvedWebOnlyTarget(snapshot.targetId)!, rail = snapshot.railwayProof as Record<string, any> | undefined, approval = owner.sharedApproval;
    const proof = approval ? bindDevtestOperatorApproval(approval, () => session === owner && owner.sharedApproval === approval && owner.sharedGeneration === approval.generation && Date.now() < owner.expires && Date.now() < approval.expiresAt && oauth?.state() === "CONNECTED") : undefined;
    return { targetId: fixed.id, shared: true, candidateSha: snapshot.sha, projectId: fixed.projectId, environmentId: fixed.environmentId, apiServiceId: fixed.apiServiceId, webServiceId: fixed.webServiceId, selection: snapshot.selection, intentId: approval?.intentId, claim: null, githubProof: snapshot.githubProof, railwayProof: snapshot.railwayProof, recoveryContext: snapshot.recoveryContext, localObservation: snapshot.localObservation, sessionExpiresAt: owner.expires, sessionConnected: oauth?.state() === "CONNECTED", operatorProof: proof, expectedApiSha: approval?.apiSha ?? rail?.services?.api?.sha, expectedWebSha: approval?.webSha ?? rail?.services?.web?.sha, catalogDigest: snapshot.catalog?.digest, catalogOffer: snapshot.catalog };
  };
  const refreshShared = async (owner: Session, targetId: string, selection: string, expectedSha: string, catalog?: OperationalCatalogOffer): Promise<SharedSnapshot> => {
    const fixed = approvedWebOnlyTarget(targetId), valid = () => session === owner && Date.now() < owner.expires && oauth?.state() === "CONNECTED";
    if (!fixed || !approvedGitHubRef(fixed.id, selection) || !oauth || !valid()) throw Error("EVIDENCE_UNAVAILABLE");
    const [githubProof, railwayProof] = await Promise.all([readVerifiedGitHubCandidate(fixed.id, selection), oauth.read(fixed.id, valid, owner.expires)]);
    if (!valid()) throw Error("EVIDENCE_UNAVAILABLE");
    const [diff, history, localObservation, settings, smoke, savedConfiguration] = await Promise.all([readVerifiedWebOnlyDiff(fixed.id, githubProof, railwayProof, selection, owner.expires, valid).catch(() => null), oauth.readWebHistory ? oauth.readWebHistory(valid, owner.expires, fixed.id).catch(() => null) : Promise.resolve(null), fixed.id === "development-test" ? collectKnownDevtestChecksum() : Promise.resolve(null), fixed.id === "development-test" && oauth.readWebSettings ? oauth.readWebSettings(valid, owner.expires).catch(() => null) : Promise.resolve(null), collectWebOnlySmoke(fixed.id).catch(() => null), fixed.id === "development-test" && oauth.readSavedDevtestConfiguration ? oauth.readSavedDevtestConfiguration(valid, owner.expires).catch(() => null) : fixed.id === "client-production" && oauth.readClientConfiguration ? oauth.readClientConfiguration(valid, owner.expires).catch(() => null) : fixed.id==='commercial'&&oauth.readCommercialConfiguration?oauth.readCommercialConfiguration(valid,owner.expires).catch(()=>null):Promise.resolve(null)]);
    const afterRailway = smoke?.status === "PUBLIC_WEB_SMOKE_OK" && valid() ? await oauth.read(fixed.id, valid, owner.expires).catch(() => null) : null;
    if (catalog && railwayValid(railwayProof, fixed.id, owner) &&
      railwayProof.services.web.sha === catalog.manifest.candidate.webSha) throw Error("CANDIDATE_ALREADY_ACTIVE");
    if (catalog) {
      if (!catalogIntegration || !await catalogIntegration.isCurrent(catalog)) throw new CatalogEvidenceFailure("CATALOG_REVISION_CHANGED");
      if (!railwayValid(railwayProof, fixed.id, owner)) throw new CatalogEvidenceFailure("CATALOG_RAILWAY_EVIDENCE_UNVERIFIED");
      if (railwayProof.services.web.sha !== catalog.manifest.baseline.webSha || railwayProof.services.api.sha !== catalog.manifest.baseline.apiSha)
        throw new CatalogEvidenceFailure("CATALOG_BASELINE_MISMATCH");
      const issue = catalogCssEvidenceIssue(catalog, diff);
      if (issue) throw new CatalogEvidenceFailure(issue);
    }
    if (!valid()) throw Error("EVIDENCE_UNAVAILABLE");
    const recoveryContext = { github: githubProof, railway: railwayProof, diff, history, settings, savedConfiguration, smoke, afterRailway, selection, sessionExpiresAt: owner.expires, sessionConnected: true };
    return { targetId: fixed.id, selection, sha: expectedSha, catalog, githubProof, railwayProof, recoveryContext, localObservation };
  };
  // Shared by the advanced preparation and the one-confirmation flow. The
  // caller supplies only a session-bound reviewed snapshot, never target IDs.
  const prepareShared = async (owner: Session, reviewed: SharedSnapshot, generation: number | undefined, requestValid: () => boolean, credentialCheck?: () => Promise<void>) => {
    const fail = (status: number, code: string) => ({ status, code } as const);
    if (owner.sharedApproval || !oauth || oauth.state() !== "CONNECTED") return fail(403, "FRESH_REVIEW_REQUIRED");
    let snapshot = reviewed;
    if (reviewed.targetId === "development-test") {
      if (!reviewed.reviewedEvidenceHash) return fail(403, "FRESH_REVIEW_REQUIRED");
      try { snapshot = await refreshShared(owner, reviewed.targetId, reviewed.selection, reviewed.sha, reviewed.catalog); }
      catch { return fail(503, "EVIDENCE_UNAVAILABLE"); }
    }
    if (!requestValid()) return fail(409, "EVIDENCE_SUPERSEDED");
    const check = await inspectDevtestWebOnly(sharedInput(owner, snapshot), null);
    if (!requestValid() || session !== owner || owner.sharedSnapshot !== reviewed || owner.sharedGeneration !== generation || owner.sharedApproval || Date.now() >= owner.expires || oauth.state() !== "CONNECTED") return fail(409, "EVIDENCE_SUPERSEDED");
    const fixed = approvedWebOnlyTarget(snapshot.targetId), rail = snapshot.railwayProof as Record<string, any> | undefined, ref = fixed && approvedGitHubRef(fixed.id, snapshot.selection);
    const mode = snapshotMode(snapshot);
    if (snapshot.catalog && mode === "OFFLINE_ONLY") return fail(403, "REAL_EXECUTOR_DISABLED");
    const pilotDeadline = snapshot.catalog && isLiveMode(mode)
      ? catalogDeadline(snapshot.targetId, snapshot.selection, snapshot.catalog, rail) ?? 0 : Infinity;
    const expiresAt = Math.min(Date.now() + 120000, owner.expires, check.approvalDeadline ?? 0, pilotDeadline);
    const allowed = new Set(["REAL_EXECUTOR_DISABLED", "OPERATOR_APPROVAL_REQUIRED", "LOCAL_INTENT_MISSING"]);
    if (!fixed || !ref || !rail || !check.evidenceHash || !check.stops.every(stop => allowed.has(stop)) || !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return fail(403, "SAFETY_EVIDENCE_REQUIRED");
    if (snapshot !== reviewed && check.evidenceHash !== reviewed.reviewedEvidenceHash) return fail(409, "PREPARATION_REVIEW_REQUIRED");
    if (credentialCheck) {
      try { await credentialCheck(); } catch (error) { return fail(403, credentialError(error)); }
      if (!requestValid() || session !== owner || owner.sharedSnapshot !== reviewed || owner.sharedGeneration !== generation || owner.sharedApproval || Date.now() >= expiresAt || oauth.state() !== "CONNECTED") return fail(409, "EVIDENCE_SUPERSEDED");
    }
    if (snapshot.catalog && snapshotMode(snapshot) !== mode) return fail(403, "REAL_EXECUTOR_DISABLED");
    try {
      store ??= storeFactory();
      if (snapshot.catalog && mode === "OFFLINE_TEST_FAKE" && !store.isCatalogLaboratory()) return fail(403, "LAB_JOURNAL_REQUIRED");
      if (snapshot.catalog && isLiveMode(mode) && store.isCatalogLaboratory()) return fail(403, "OPERATIONAL_JOURNAL_REQUIRED");
      if (!store.supportsSharedWebOnly()) return fail(409, "JOURNAL_UPGRADE_REQUIRED");
    } catch { return fail(503, "JOURNAL_UNAVAILABLE"); }
    try {
      const baseline = { apiSha: rail.services.api.sha as string, apiDeploymentId: rail.services.api.id as string, webSha: rail.services.web.sha as string, webDeploymentId: rail.services.web.id as string };
      let renewed = false;
      let operation: ReturnType<DevtestApprovalStore["recordWebOnlyOperation"]> | ReturnType<DevtestApprovalStore["renewPreparedWebOnlyOperation"]>;
      try { operation = store!.recordWebOnlyOperation(fixed.id, snapshot.sha, expiresAt, check.evidenceHash, baseline); }
      catch (error) { if (fixed.id !== "development-test") throw error; operation = store!.renewPreparedWebOnlyOperation(snapshot.sha, expiresAt, check.evidenceHash, baseline); renewed = true; }
      if (!requestValid() || session !== owner || owner.sharedSnapshot !== reviewed || owner.sharedGeneration !== generation || Date.now() >= expiresAt || oauth.state() !== "CONNECTED") return fail(409, "PREPARATION_RECORDED_REVIEW_REQUIRED");
      snapshot.reviewedEvidenceHash = check.evidenceHash; owner.sharedSnapshot = snapshot;
      owner.sharedApproval = { id: operation.approvalId, intentId: operation.intentId, sha: snapshot.sha, expiresAt, evidenceHash: check.evidenceHash, apiSha: baseline.apiSha, webSha: baseline.webSha, apiId: baseline.apiDeploymentId, webId: baseline.webDeploymentId, ref, selection: snapshot.selection, targetId: fixed.id, generation: generation ?? 0, catalog: snapshot.catalog };
      return { status: 200 as const, operation, renewed };
    } catch { return fail(409, "INTENT_BLOCKED_RECONCILIATION_REQUIRED"); }
  };
  const preserveWebGithub = (owner: Session, value: unknown) => {
    const a = owner.devtestWebApproval, g = value as Record<string, any> | undefined;
    if (a && !(g && isTrustedGithubCandidate(g) && g.instanceId === "development-test" && g.repository === "BogdanCruceru/barrels-hub" && g.ref === a.ref && g.sha === a.sha && g.status === "VERIFIED_SOURCE" && g.approvedForRelease === false && g.authorizedToDeploy === false && Date.parse(g.observedAt) <= Date.now() && Date.parse(g.expiresAt) > Date.now() && Date.parse(g.expiresAt) - Date.parse(g.observedAt) <= 30000)) owner.devtestWebApproval = undefined;
  };
  const preserveWebRailway = (owner: Session, value: unknown) => {
    const a = owner.devtestWebApproval;
    if (a && !(railwayValid(value, "development-test", owner) && value.services.api.id === a.apiId && value.services.api.sha === a.apiSha && value.services.web.id === a.webId && value.services.web.sha === a.webSha)) owner.devtestWebApproval = undefined;
  };
  const clearOneClickReview = (owner: Session) => { const review = owner.sharedOneClickReview; if (review) { review.credentialAbort?.abort(); review.credentialAbort = undefined; if (review.credentialTimer) clearTimeout(review.credentialTimer); review.credential = undefined; review.credentialExpiresAt = undefined; owner.sharedOneClickReview = undefined; } };
  const invalidateShared = (owner: Session) => { clearOneClickReview(owner); if (owner.sharedApproval) { owner.sharedApproval = undefined; owner.sharedLive = undefined; owner.sharedSnapshot = undefined; owner.sharedGeneration = (owner.sharedGeneration ?? 0) + 1; } };
  const invalidateCredentialConfirmations = (owner: Session) => { apiController?.revoke(); clearOneClickReview(owner); owner.devtestSupersession = undefined; owner.sharedApproval = undefined; owner.sharedLive = undefined; owner.sharedSnapshot = undefined; owner.sharedGeneration = (owner.sharedGeneration ?? 0) + 1; owner.approval = undefined; owner.devtestWebApproval = undefined; owner.devtestLive = undefined; owner.clientWebApproval = undefined; owner.sharedReview = undefined; owner.devtestReview = undefined; };
  const credentialError = (error: unknown) => error instanceof Error && ["TERMINAL_UNAVAILABLE", "CREDENTIAL_CANCELLED", "CREDENTIAL_TIMEOUT", "CREDENTIAL_REJECTED", "CREDENTIAL_WRONG_TARGET", "CREDENTIAL_VALIDATION_UNAVAILABLE", "CREDENTIAL_SAVE_FAILED"].includes(error.message) ? error.message : "CREDENTIAL_UNAVAILABLE";
  const appSessionFailures = new Set(["SESSION_VAULT_UNAVAILABLE", "SESSION_DIALOG_UNAVAILABLE", "SESSION_DIALOG_START_FAILED", "SESSION_DIALOG_PROCESS_FAILED", "SESSION_DIALOG_CANCELLED", "SESSION_DIALOG_TIMEOUT", "SESSION_DIALOG_INVALID_RESPONSE", "SESSION_AUTH_UNAVAILABLE", "SESSION_CANCELLED"]);
  const invalidateSharedSelection = (owner: Session, id: string, selection?: string, sha?: string | null) => {
    const approval = owner.sharedApproval;
    if (approval && (approval.targetId !== id || selection !== undefined && approval.selection !== selection || sha !== undefined && approval.sha !== sha)) invalidateShared(owner);
  };
  const invalidate = () => { apiController?.invalidate(); if (session) clearOneClickReview(session); projectCredentialAbort?.abort(); for (const controller of resultChecks.values()) controller.abort(); session = null; if (expiryTimer) clearTimeout(expiryTimer); expiryTimer = undefined; oauth?.close(); };
  const send = (res: ServerResponse, status: number, body: string, contentType = "text/plain; charset=utf-8") => {
    res.writeHead(status, { "Content-Type": contentType, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", "X-Frame-Options": "DENY" }); res.end(body);
  };
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const address = server.address();
    const host = address && typeof address !== "string" ? `127.0.0.1:${address.port}` : "";
    if (req.socket.remoteAddress !== "127.0.0.1" || req.headers.host !== host || req.rawHeaders.filter((v, i) => i % 2 === 0 && v.toLowerCase() === "host").length !== 1) return send(res, 403, "HOST_OR_PEER_INVALID");
    const approvalAction = /^\/devtest-approval\?candidate=([a-f0-9]{40})$/.exec(req.url ?? "");
    const intentAction = /^\/devtest-intent\?candidate=([a-f0-9]{40})&approval=([a-f0-9-]{36})$/.exec(req.url ?? "");
    const clientApproval = /^\/client-web-approval\?source=([a-f0-9]{40})&candidate=([a-f0-9]{40})(?:&selection=([a-z0-9-]+))?$/.exec(req.url ?? "");
    const clientIntent = /^\/client-web-intent\?source=([a-f0-9]{40})&candidate=([a-f0-9]{40})&approval=([a-f0-9-]{36})(?:&selection=([a-z0-9-]+))?$/.exec(req.url ?? "");
    const devtestWebApprovalAction = /^\/devtest-web-approval\?candidate=([a-f0-9]{40})$/.exec(req.url ?? "");
    const devtestReconciliationAction = /^\/devtest-web-reconcile\?id=([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.exec(req.url ?? "");
    const sharedPreflight = /^\/web-only-preflight\?target=(development-test|client-production|commercial)&selection=([a-z0-9-]+)&candidate=([a-f0-9]{40})(?:&(review)=1)?$/.exec(req.url ?? "");
    const oneClickPreflight = /^\/web-only-oneclick\?target=(development-test|client-production|commercial)&selection=([a-z0-9-]+)$/.exec(req.url ?? "");
    const catalogList = /^\/release-catalog-operational(?:\?target=(development-test|commercial|client-production))?$/.exec(req.url ?? "");
    const catalogPreflight = /^\/web-only-oneclick\?offer=(catalog-[a-f0-9]{32})$/.exec(req.url ?? "");
    const sharedResult = /^\/web-only-result\?id=([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.exec(req.url ?? "");
    const sharedReview = /^\/web-only-reconcile\?id=([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.exec(req.url ?? "");
    const configMigration = /^\/oauth\/devtest-config\/migration\/(review|stage|save)(?:\?review=([a-f0-9]{64}))?$/.exec(req.url ?? "");
    const commercialConfigMigration = /^\/oauth\/commercial-config\/migration\/(review|stage|save)(?:\?review=([a-f0-9]{64}))?$/.exec(req.url ?? "");
    const devtestSupersession = /^\/web-only-supersede\?id=([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.exec(req.url ?? "");
    const appLoginAction = /^\/(devtest|client|commercial)-app-session\/(status|replace|remove)$/.exec(req.url ?? "");
    const appLoginTarget = appLoginAction?.[1] === "devtest" ? "development-test" : appLoginAction?.[1] === "client" ? "client-production" : "commercial";
    const apiAction=/^\/api-release\/(pending|prepare|enable-journal|confirm|install|result|reconcile|continue-dispatch|supersede-review|supersede)(?:\?id=[a-f0-9-]{36})?$/.test(req.url??'');
    const labAction = catalogLab && req.method === "POST" &&
      /^\/release-catalog-lab\/(install|reconcile|rollback)\/([a-z0-9_-]{2,64})$/.exec(req.url ?? "");
    if (!labAction && req.method !== "GET" && !(req.method === "POST" && ((apiAction && apiController) || configMigration || commercialConfigMigration || (oauth && (req.url === "/oauth/start" || req.url === "/oauth/devtest-config/start" || req.url === "/oauth/commercial-config/start" || req.url === "/logout")) || approvalAction || intentAction || clientApproval || clientIntent || devtestWebApprovalAction || devtestReconciliationAction || sharedReview || devtestSupersession || (appLoginAction && appLoginAction[2] !== "status") || (req.url === "/devtest-app-session/revoke" || req.url === "/client-app-session/revoke") || req.url === "/devtest-project-credential/replace" || req.url === "/devtest-project-credential/remove" || req.url === "/client-project-credential/replace" || req.url === "/client-project-credential/remove" || req.url === "/commercial-project-credential/replace" || req.url === "/commercial-project-credential/remove" || req.url === "/web-only-oneclick" || req.url === "/web-only-oneclick/credential" || req.url === "/web-only-oneclick/cancel" || req.url === "/web-only-approval" || req.url === "/web-only-confirm" || req.url === "/web-only-install" || req.url === "/devtest-web-live-confirm" || req.url === "/devtest-web-install" || req.url === "/client-web-approval/invalidate" || req.url === "/devtest-approval/invalidate" || req.url === "/devtest-web-approval/invalidate"))) return send(res, 405, "METHOD NOT ALLOWED");
    const origin = req.headers.origin;
    if (origin !== undefined && origin !== `http://${host}`) return send(res, 403, "ORIGIN_INVALID");
    const site = req.headers["sec-fetch-site"], mode = req.headers["sec-fetch-mode"], dest = req.headers["sec-fetch-dest"];
    if (req.url === "/") {
      if (!(site === "none" || ((pin || catalogPreview) && site === "same-origin")) || mode !== "navigate" || dest !== "document" || origin !== undefined) return send(res, 403, "NAVIGATION_METADATA_INVALID");
      if (!processSession && (pin || catalogPreview) && session && Date.now() >= session.expires) invalidate();
      const navigationCookie = /^um_session=([a-f0-9]{64})$/.exec(req.headers.cookie ?? "");
      if ((pin || catalogPreview) && session && navigationCookie && equal(Buffer.from(navigationCookie[1]!), Buffer.from(session.token))) return send(res, 200, dashboardHtml, "text/html; charset=utf-8");
      if (pin && (pinConsumed || !processSession && Date.now() >= (pin.expiresAt ?? 0))) return send(res, 403, "PIN_EXPIRED");
      if (pin && lockedUntil && Date.now() >= lockedUntil) { failures = 0; lockedUntil = 0; }
      if (failures >= 5) return send(res, 403, "LOGIN_RATE_LIMITED");
      const auth = req.headers.authorization;
      let bytes = Buffer.alloc(0);
      try { if (auth?.startsWith("Basic ") && auth.length < 2048) bytes = Buffer.from(auth.slice(6), "base64"); } catch { /* invalid auth */ }
      const colon = bytes.indexOf(58), user = colon >= 0 ? bytes.subarray(0, colon).toString("utf8") : "";
      const supplied = colon >= 0 ? bytes.subarray(colon + 1).toString("utf8") : "";
      const digest = scryptSync(supplied.slice(0, 512), salt, 32);
      if (user !== "operator" || !equal(digest, expected)) {
        failures++; if (pin && failures >= 5) lockedUntil = Date.now() + 60_000; res.setHeader("WWW-Authenticate", 'Basic realm="Update Manager local", charset="UTF-8"'); return send(res, 401, "LOGIN_REQUIRED_OR_INVALID");
      }
      invalidate(); failures = 0; pinConsumed = !!pin; session = { token: randomBytes(32).toString("hex"), expires: Date.now() + lifetime, githubGeneration: 0, railwayGeneration: 0 };
      if (!processSession) { expiryTimer = setTimeout(invalidate, lifetime); expiryTimer.unref(); }
      res.setHeader("Set-Cookie", `um_session=${session.token}; HttpOnly; SameSite=Strict; Path=/${processSession ? "" : `; Max-Age=${lifetime / 1000}`}`);
      return send(res, 200, dashboardHtml, "text/html; charset=utf-8");
    }
    if (site !== "same-origin" || !["cors", "same-origin"].includes(String(mode)) || dest !== "empty") return send(res, 403, "FETCH_METADATA_INVALID");
    const cookie = req.headers.cookie ?? "", match = /^um_session=([a-f0-9]{64})$/.exec(cookie);
    if (!processSession && session && Date.now() >= session.expires) invalidate();
    if (!session || !match || !equal(Buffer.from(match[1]!), Buffer.from(session.token))) return send(res, 401, "SESSION_REQUIRED_OR_INVALID");
    const resultId = sharedResult?.[1] ?? sharedReview?.[1] ?? devtestSupersession?.[1];
    const resultOperation = resultId ? pendingReader().operations.find(operation => operation.id === resultId) : undefined;
    const resultTarget = resultOperation?.targetId;
    const devtestResult = !!(resultTarget && projectWebControl(resultTarget) &&
      (resultTarget === devtestWebTarget.id || resultOperation.projectWeb));
    const selectedCatalog = catalogPreflight ? operationalOffers.get(session)?.get(catalogPreflight[1]!) : undefined;
    const reviewTarget = selectedCatalog?.manifest.targetId ?? oneClickPreflight?.[1];
    const reviewCredential = reviewTarget && (catalogPreflight || reviewTarget === "development-test") ? projectWebControl(reviewTarget) : undefined;
    const actionTarget = session.devtestInstallReview && devtestOfferTarget(session.devtestInstallReview.offer);
    const actionCredential = actionTarget && projectWebControl(actionTarget.id);
    const devtestAction = !!actionCredential && (req.url === "/web-only-oneclick" || req.url === "/web-only-oneclick/cancel");
    const candidateList = /^\/release-candidate-refs\/(development-test|commercial|client-production)$/.exec(req.url ?? "");
    const devtestProjectRoute = !!(reviewCredential || devtestAction || devtestResult || catalogList ||
      candidateList && projectWebControl(candidateList[1]!) || devtestWeb && (
      req.url === "/devtest-project-credential/status" || req.url === "/devtest-project-credential/replace" ||
      req.url === "/devtest-project-credential/remove" || req.url === "/devtest-app-session/status" ||
      req.url === "/devtest-app-session/revoke" || req.url === "/devtest-pending" || req.url === "/oauth/status" || req.url === "/logout"));
    const protectedProjectCredentialRoute = /^\/(?:devtest|client|commercial)-project-credential\/(?:status|replace|remove)$/.test(req.url ?? "");
    if (processSession && Date.now() >= session.expires && !devtestProjectRoute && !appLoginAction && !protectedProjectCredentialRoute)
      return send(res, 403, "LEGACY_SESSION_EXPIRED");

    if (catalogPreview) {
      // This branch never reaches provider, credential, or real journal handlers.
      const owner = session;
      const valid = () => session === owner && Date.now() < owner.expires;
      const json = (body: unknown) => send(res, 200, JSON.stringify(body), "application/json; charset=utf-8");
      if (labAction && catalogLab) {
        if (origin !== `http://${host}` || req.headers["x-update-manager-request"] !== "1" ||
          req.headers["content-length"] !== "0" || req.headers["transfer-encoding"] !== undefined) return send(res, 403, "CSRF_CHECK_FAILED");
        const [, action, id] = labAction;
        if (!id) return send(res, 400, "LAB_ACTION_INVALID");
        if (action === "install") {
          const view = catalogSelection.get(owner), approval = view?.approval, selectionAt = view?.selection;
          if (!view?.bindings || req.headers["if-match"] !== view.version || !approval || approval.offerId !== id ||
            req.headers["x-catalog-approval"] !== approval.token || Date.now() >= approval.expiresAt)
            return send(res, 412, "LAB_APPROVAL_INVALID");
          view.approval = undefined;
          const current = () => valid() && catalogSelection.get(owner) === view &&
            view.selection === selectionAt && Date.now() < approval.expiresAt;
          const resolved = await catalogPreview.resolve(id, view.bindings.get(id));
          if (!current() || !resolved.review || resolved.selection.manifestDigest !== approval.digest ||
            resolved.review.evidenceDigest !== approval.evidenceDigest ||
            resolved.review.baselineDeploymentId !== approval.baselineDeploymentId ||
            !await catalogLab.install(resolved.review, current)) return send(res, 412, "LAB_EVIDENCE_CHANGED");
        } else {
          const changed = action === "reconcile" ? catalogLab.reconcile(id) : catalogLab.rollback(id);
          if (!changed) return send(res, 409, "LAB_OPERATION_BLOCKED");
        }
        return valid() ? json(catalogLab.status()) : send(res, 401, "SESSION_REQUIRED_OR_INVALID");
      }
      if (req.method !== "GET") return send(res, 405, "SYNTHETIC_CATALOG_ONLY");
      if (catalogLab && req.url === "/release-catalog-lab/status") return json(catalogLab.status());
      if (catalogLab && req.url === "/release-catalog-lab/web") return json(catalogLab.web());
      if (req.url === "/release-candidate-refs/" + catalogTarget) {
        const view: CatalogView = {
          version: '"' + randomBytes(16).toString("hex") + '"', bindings: null,
        };
        catalogSelection.set(owner, view);
        const listing = await catalogPreview.list();
        if (!valid()) return send(res, 401, "SESSION_REQUIRED_OR_INVALID");
        if (catalogSelection.get(owner) !== view) return send(res, 409, "CATALOG_CHANGED");
        view.bindings = listing.bindings;
        return json({ ...listing.body, selectionVersion: view.version });
      }
      const offerId = /^\/release-catalog-offer\/([^/]+)$/.exec(req.url ?? "")?.[1];
      if (validOfferId(offerId)) {
        const view = catalogSelection.get(owner);
        if (!view?.bindings || req.headers["if-match"] !== view.version) return send(res, 412, "CATALOG_CHANGED");
        const request = Symbol();
        view.selection = request;
        view.approval = undefined;
        const { selection, review } = await catalogPreview.resolve(offerId, view.bindings.get(offerId));
        if (!valid()) return send(res, 401, "SESSION_REQUIRED_OR_INVALID");
        if (catalogSelection.get(owner) !== view || view.selection !== request) return send(res, 412, "CATALOG_CHANGED");
        if (catalogLab && review && selection.manifestDigest && catalogLab.canInstall(review)) {
          const token = randomBytes(16).toString("hex");
          view.approval = { offerId, token, expiresAt: Math.min(Date.now() + 120_000, owner.expires),
            digest: selection.manifestDigest, evidenceDigest: review.evidenceDigest, baselineDeploymentId: review.baselineDeploymentId };
          return json({ ...selection, labApproval: token, labRecovery: "BASELINE_AVAILABLE" });
        }
        return json(selection);
      }
      if (req.url === "/devtest-pending") {
        try { return json(catalogPreview.pending()); } catch { return send(res, 503, "OBSERVATION_UNAVAILABLE"); }
      }
      return send(res, 404, "SYNTHETIC_CATALOG_ONLY");
    }
    const operationProgress = /^\/operation-progress\/(web|api)\?id=([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.exec(req.url??'');
    if(operationProgress&&req.method==='GET'){
      const [,role,id]=operationProgress,owner=session;
      const valid=()=>session===owner&&Date.now()<owner.expires&&oauth?.state()==='CONNECTED';
      const reply=(state:string,observedAt:string|null=null)=>send(res,200,JSON.stringify({id,role,state,observedAt,authorizedToDeploy:false}),'application/json; charset=utf-8');
      try{
        const web=role==='web'?pendingReader().operations.find(op=>op.id===id):undefined;
        const api=role==='api'&&apiController?readApiOperations().operations.find(op=>op.id===id&&!op.administrativeDisposition):undefined;
        const target=approvedWebOnlyTarget(api?'commercial':web?.targetId);
        const receipt=api?.steps.find(step=>step.kind==='DISPATCH'&&step.outcome==='CONFIRMED');
        const deploymentId=receipt?.deploymentId??web?.providerDeploymentId, sha=api?.candidate??web?.sha;
        const dispatchAt=receipt?.recordedAt??Date.parse(web?.dispatchAt??'');
        if(!target||!deploymentId||!sha||!Number.isFinite(dispatchAt)||!valid()||!oauth)return reply('UNKNOWN');
        const [rail,history]=await Promise.all([
          oauth.read(target.id,valid,owner.expires),
          role==='web'&&oauth.readWebHistory?oauth.readWebHistory(valid,owner.expires,target.id).catch(()=>null):null,
        ]);
        if(!valid())return reply('UNKNOWN');
        const statuses=['WAITING','NEEDS_APPROVAL','QUEUED','INITIALIZING','BUILDING','DEPLOYING','FAILED','CRASHED'];
        const observation=railwayObservationValid(rail,target.id,owner)?rail:null;
        const active=observation?.services[role!];
        if(active?.id===deploymentId&&active?.sha===sha){
          if(active.state==='SUCCESS')return reply('ACTIVE',observation!.observedAt);
          if(statuses.includes(active.state))return reply(active.state,observation!.observedAt);
        }
        const h=history as Record<string,any>|null;
        const start=Date.parse(h?.observedAt),end=Date.parse(h?.expiresAt),now=Date.now();
        if(h&&isTrustedBrowserWebHistory(h)&&h.targetId===target.id&&h.projectId===target.projectId&&
          h.environmentId===target.environmentId&&h.serviceId===target.webServiceId&&h.authorizedToDeploy===false&&
          h.source==='RAILWAY_OAUTH'&&h.provenance==='VERIFIED'&&start<=now&&end>now&&end<=owner.expires&&end-start<=30000&&
          Array.isArray(h.recent)&&h.recent.length<=50){
          const matches=h.recent.filter(item=>item?.id===deploymentId&&item.sha===sha&&Date.parse(item.createdAt)>=dispatchAt&&Date.parse(item.createdAt)<=now);
          if(matches.length===1&&statuses.includes(matches[0].status))return reply(matches[0].status,h.observedAt);
        }
        return reply('UNKNOWN');
      }catch{return reply('UNKNOWN')}
    }
    if(apiController?.busy()&&!apiAction&&(req.method==='POST'&&req.url!=='/logout'||sharedResult||sharedReview||oneClickPreflight))return send(res,409,'API_MAINTENANCE_IN_PROGRESS');
    if(apiAction&&req.method==='GET'){
      if(!apiController)return send(res,404,'API_SUPPORT_NOT_ENABLED');
      const owner=session;
      try{const reply=await apiController.handle(req.url!,'GET',req.headers,{owner,expiresAt:owner.expires,valid:()=>session===owner&&Date.now()<owner.expires&&(req.url?.startsWith('/api-release/pending')||req.url?.startsWith('/api-release/result')||oauth?.state()==='CONNECTED')});
        return send(res,reply.status,JSON.stringify(reply.body),'application/json; charset=utf-8');}
      catch{return send(res,503,'API_EVIDENCE_UNAVAILABLE')}
    }
    if (appLoginAction?.[2] === "status" && req.method === "GET") {
      const live = liveForTarget(appLoginTarget), access = live?.appAccess;
      const state = await access?.status().catch(() => "UNAVAILABLE" as const);
      return send(res, 200, JSON.stringify({ available: !!access || typeof live?.revokeAppSession === "function",
        savedLoginAvailable: !!access, revocationAvailable: typeof live?.revokeAppSession === "function",
        state, authorizedToDeploy: false }), "application/json; charset=utf-8");
    }
    if ((req.url === "/devtest-project-credential/status" || req.url === "/client-project-credential/status" || req.url === "/commercial-project-credential/status") && req.method === "GET") return send(res, 200, JSON.stringify({ available: !!liveForTarget(req.url.startsWith("/commercial-")?"commercial":req.url.startsWith("/client-") ? "client-production" : "development-test")?.projectCredentials, authorizedToDeploy: false }), "application/json; charset=utf-8");
    if ((projectCredentialsBusy || configMigrationBusy) && (oneClickPreflight || sharedPreflight || sharedResult || sharedReview || approvalAction || intentAction || clientApproval || clientIntent || devtestWebApprovalAction || devtestReconciliationAction || ["/web-only-oneclick", "/web-only-oneclick/credential", "/web-only-approval", "/web-only-confirm", "/web-only-install", "/devtest-web-live-confirm", "/devtest-web-install"].includes(req.url ?? ""))) return send(res, 409, "OPERATION_IN_PROGRESS");
    if(apiAction&&(projectCredentialsBusy||configMigrationBusy||appSessionInProgress)&&!req.url?.startsWith('/api-release/pending')&&!req.url?.startsWith('/api-release/result'))return send(res,409,'OPERATION_IN_PROGRESS');
    const candidateRefs = /^\/release-candidate-refs\/(development-test|client-production|commercial)$/.exec(req.url ?? "");
    if (candidateRefs && req.method === "GET") {
      const id = candidateRefs[1]!, source = approvedGitHubRef(id), entries = Object.entries(APPROVED_GITHUB_CANDIDATE_REFS[id] ?? {}).map(([selection, ref]) => ({ selection, ref }));
      invalidateSharedSelection(session, id);
      if (id !== "development-test") session.devtestWebApproval = undefined;
      const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === id)!;
      const owner=session,valid=()=>session===owner&&Date.now()<owner.expires;
      const confirmedSelections:string[]=[];let availabilityStatus='UNKNOWN';
      try{
        const journal=pendingReader(true);
        if(journal.status==='AVAILABLE'&&'confirmed' in journal&&Array.isArray(journal.confirmed)&&
          'unresolvedApiTargets' in journal&&Array.isArray(journal.unresolvedApiTargets)&&
          'unresolvedWebTargets' in journal&&Array.isArray(journal.unresolvedWebTargets)&&oauth?.state()==='CONNECTED'){
          const rail=await oauth.read(id,valid,owner.expires);
          if(valid()&&railwayObservationValid(rail,id,owner)){
            const choices:Array<{selection:string;scope:'WEB_ONLY'|'API_ONLY';sha:string}>=namedReleaseCandidates(id,!!apiController).map(c=>({selection:c.selection,scope:c.scope,sha:c.sha}));
            if(id==='development-test')for(const entry of entries){
              const source=await readVerifiedGitHubCandidate(id,entry.selection);
              const start=Date.parse(source.observedAt??''),end=Date.parse(source.expiresAt??'');
              if(!isTrustedGithubCandidate(source)||source.status!=='VERIFIED_SOURCE'||source.instanceId!==id||source.ref!==entry.ref||
                source.authorizedToDeploy!==false||source.approvedForRelease!==false||!/^[a-f0-9]{40}$/.test(source.sha??'')||
                !Number.isFinite(start)||!Number.isFinite(end)||start>Date.now()||end<=Date.now()||end-start>30000)throw Error('CHOICES_UNVERIFIED');
              choices.push({selection:entry.selection,scope:'WEB_ONLY',sha:source.sha!});
            }
            if(!valid()||!railwayObservationValid(rail,id,owner))throw Error('CHOICES_EXPIRED');
            for(const choice of choices){const role=choice.scope==='API_ONLY'?'api':'web',active=rail.services[role];
              const unresolved=role==='api'?journal.unresolvedApiTargets:journal.unresolvedWebTargets;
              if(!unresolved.includes(id)&&active.state==='SUCCESS'&&active.sha===choice.sha&&
                journal.confirmed.some(row=>row.targetId===id&&row.scope===choice.scope&&row.sha===choice.sha&&row.deploymentId===active.id))confirmedSelections.push(choice.selection);
            }
            availabilityStatus='VERIFIED';
          }
        }
      }catch{/* Discovery uncertainty never hides an update or grants execution. */}
      if(session!==owner || !processSession && !valid())return send(res,401,'SESSION_REQUIRED_OR_INVALID');
      return send(res, 200, JSON.stringify({ instanceId: id, target, refs: [...(source ? [{ selection: "source", ref: source }] : []), ...entries,
        ...(apiController&&id==='commercial'?[{selection:COMMERCIAL_API_BEGIN.id,ref:COMMERCIAL_API_BEGIN.ref}]:[])],
        candidates: namedReleaseCandidates(id,!!apiController),confirmedSelections,availabilityStatus,authorizedToDeploy: false }), "application/json; charset=utf-8");
    }
    const candidateSource = /^\/release-candidate-source\/(development-test|client-production|commercial)(?:\?selection=([a-z0-9-]+))?$/.exec(req.url ?? "");
    if (candidateSource && req.method === "GET") {
      const owner = session, id = candidateSource[1]!, selection = candidateSource[2] ?? "source", ref = approvedGitHubRef(id, selection);
      if (selection === devtestCssCatalogSelection) return send(res, 404, "SOURCE_NOT_APPROVED");
      invalidateSharedSelection(owner, id, selection);
      if (id !== "development-test" || owner.devtestWebApproval && selection !== owner.devtestWebApproval.selection) owner.devtestWebApproval = undefined;
      if (!ref) return selection === "source" ? send(res, 200, JSON.stringify({ instanceId: id, status: "CONFIGURATION_REQUIRED", sha: null, approvedForRelease: false, authorizedToDeploy: false }), "application/json; charset=utf-8") : send(res, 404, "SOURCE_NOT_APPROVED");
      const devtestGeneration = id === "development-test" ? ++owner.githubGeneration : null;
      if (devtestGeneration !== null) { owner.githubSelection = selection; owner.github = undefined; owner.githubProof = undefined; owner.approval = undefined; owner.intentId = undefined; }
      if (id === "client-production") owner.clientWebApproval = undefined;
      owner.releaseGithubGeneration ??= {}; owner.releaseGithub ??= {}; owner.releaseGithubCandidates ??= {}; owner.releaseGithubCandidates[id] ??= {};
      const key = `${id}:${selection}`, generation = owner.releaseGithubGeneration[key] = (owner.releaseGithubGeneration[key] ?? 0) + 1;
      if (selection === "source") delete owner.releaseGithub[id]; else delete owner.releaseGithubCandidates[id]![selection];
      try {
        const proof = await readVerifiedGitHubCandidate(id, selection);
        if (session !== owner || Date.now() >= owner.expires) return send(res, 401, "SESSION_REQUIRED_OR_INVALID");
        if (generation !== owner.releaseGithubGeneration[key] || devtestGeneration !== null && devtestGeneration !== owner.githubGeneration) return send(res, 409, "EVIDENCE_SUPERSEDED");
        if (id === "development-test") preserveWebGithub(owner, proof);
        if (owner.sharedApproval?.targetId === id && owner.sharedApproval.selection === selection && (!isTrustedGithubCandidate(proof) || proof.status !== "VERIFIED_SOURCE" || proof.sha !== owner.sharedApproval.sha || proof.ref !== owner.sharedApproval.ref)) invalidateShared(owner);
        const start = Date.parse(proof.observedAt ?? ""), end = Date.parse(proof.expiresAt ?? "");
        const statusValid = proof.status === "VERIFIED_SOURCE" && /^[a-f0-9]{40}$/.test(proof.sha ?? "") || selection !== "source" && proof.status === "NOT_PUBLISHED" && proof.sha === null;
        if (isTrustedGithubCandidate(proof) && proof.instanceId === id && proof.repository === "BogdanCruceru/barrels-hub" && proof.ref === ref && statusValid && proof.approvedForRelease === false && proof.authorizedToDeploy === false && Number.isFinite(start) && Number.isFinite(end) && start <= Date.now() && end > Date.now() && end > start && end - start <= 30000) {
          if (proof.status === "VERIFIED_SOURCE") { if (selection === "source") owner.releaseGithub[id] = proof; else owner.releaseGithubCandidates[id]![selection] = proof; if (id === "development-test" && proof.sha && proof.observedAt && proof.expiresAt) { owner.github = { sha: proof.sha, observedAt: proof.observedAt, expiresAt: proof.expiresAt }; owner.githubProof = proof; } }
          else if (id === "development-test") owner.devtestWebApproval = undefined;
          return send(res, 200, JSON.stringify({ ...proof, selection, expiresAt: new Date(Math.min(end, owner.expires)).toISOString() }), "application/json; charset=utf-8");
        }
      } catch { if (id === "development-test" && generation === owner.releaseGithubGeneration[key] && devtestGeneration === owner.githubGeneration) owner.devtestWebApproval = undefined; }
      if (session !== owner || Date.now() >= owner.expires) return send(res, 401, "SESSION_REQUIRED_OR_INVALID");
      if (generation !== owner.releaseGithubGeneration[key] || devtestGeneration !== null && devtestGeneration !== owner.githubGeneration) return send(res, 409, "EVIDENCE_SUPERSEDED");
      if (id === "development-test") owner.devtestWebApproval = undefined;
      if (owner.sharedApproval?.targetId === id && owner.sharedApproval.selection === selection) invalidateShared(owner);
      return send(res, 200, JSON.stringify({ instanceId: id, status: "UNKNOWN", sha: null, approvedForRelease: false, authorizedToDeploy: false }), "application/json; charset=utf-8");
    }
    const releaseCandidate = /^\/release-candidate-view\?target=(development-test|client-production|commercial)&scope=(WEB_ONLY|API_ONLY|API_AND_WEB)&candidate=([a-f0-9]{40})?(?:&selection=([a-z0-9-]+))?$/.exec(req.url ?? "");
    if (releaseCandidate && req.method === "GET") {
      const id = releaseCandidate[1]!, scope = releaseCandidate[2]!, candidate = releaseCandidate[3] ?? null, selection = releaseCandidate[4] ?? "source", owner = session;
      invalidateSharedSelection(owner, id, selection, candidate);
      if (scope !== "WEB_ONLY") invalidateShared(owner);
      if (owner.devtestWebApproval && (id !== "development-test" || scope !== "WEB_ONLY" || selection !== owner.devtestWebApproval.selection || candidate !== owner.devtestWebApproval.sha)) owner.devtestWebApproval = undefined;
      const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === id)!, ref = approvedGitHubRef(id, selection);
      if (!ref && selection !== "source") return send(res, 404, "SOURCE_NOT_APPROVED");
      const proof = verifiedGithubProof(owner, id, selection, candidate), verified = !!proof, end = verified ? Date.parse(proof.expiresAt) : 0;
      const evidence = owner.releaseRailway?.[id], current = railwayValid(evidence, id, owner) ? evidence : null;
      const service = (role: "api" | "web") => { const currentSha = current?.services?.[role]?.sha ?? null; return { serviceId: role === "api" ? target.apiServiceId : target.webServiceId, currentSha, action: scope === "API_AND_WEB" || scope === (role === "api" ? "API_ONLY" : "WEB_ONLY") ? "PROPOSED_ONLY" : "UNCHANGED", comparison: verified && currentSha ? (candidate === currentSha ? "SAME" : "DIFFERENT_ORDER_UNKNOWN") : "UNKNOWN" }; };
      const services = { api: service("api"), web: service("web") }, selected = [services.api, services.web].filter(item => item.action === "PROPOSED_ONLY");
      const updateStatus = !verified || !current ? "UNKNOWN" : selected.every(item => item.comparison === "SAME") ? "NO_UPDATE_NECESSARY" : "DIFFERENT_ORDER_UNKNOWN";
      return send(res, 200, JSON.stringify({ target, scope, candidate: { selection, sha: candidate, provenance: verified ? "VERIFIED_SOURCE" : candidate ? "LOCAL_UNVERIFIED" : "UNKNOWN", sourceConfiguration: ref ? "CONFIGURED" : "CONFIGURATION_REQUIRED", ref: ref ?? null, observedAt: verified ? proof!.observedAt : null, expiresAt: verified ? new Date(Math.min(end, owner.expires)).toISOString() : null }, railway: current ? { provenance: "VERIFIED", source: "RAILWAY_OAUTH", observedAt: current.observedAt, expiresAt: current.expiresAt } : { provenance: "UNKNOWN", observedAt: null, expiresAt: null }, services, updateStatus, approvedForRelease: false, verdict: "BLOCKED", authorizedToDeploy: false }), "application/json; charset=utf-8");
    }
    const webOnly = /^\/web-only-preview\?target=(development-test|client-production|commercial)&source=([a-f0-9]{40})&candidate=([a-f0-9]{40})(?:&selection=([a-z0-9-]+))?$/.exec(req.url ?? "");
    if (webOnly && req.method === "GET") {
      const selection = webOnly[4] ?? "source"; if (selection !== "source" && !approvedGitHubRef(webOnly[1]!, selection)) return send(res, 404, "SOURCE_NOT_APPROVED");
      invalidateSharedSelection(session, webOnly[1]!, selection, webOnly[3]!);
      if (session.devtestWebApproval && (webOnly[1] !== "development-test" || selection !== session.devtestWebApproval.selection || webOnly[3] !== session.devtestWebApproval.sha)) session.devtestWebApproval = undefined;
      const plan = previewWebOnlyRelease(webOnly[1]!, webOnly[2]!, webOnly[3]!);
      if(plan && webOnly[1]==='commercial'){
        const owner=session,id='commercial',valid=()=>session===owner&&Date.now()<owner.expires&&oauth?.state()==='CONNECTED';
        const source=verifiedGithubProof(owner,id,selection,webOnly[3]!),observation=owner.releaseRailway?.[id],rail=railwayValid(observation,id,owner)?observation:null;
        const diff=source&&rail&&webOnly[2]===COMMERCIAL_IPHONE.candidate ? await readVerifiedCommercialIphoneDiff(source,rail,selection,owner.expires,valid).catch(()=>null) : null;
        if(session!==owner||Date.now()>=owner.expires)return send(res,401,'SESSION_REQUIRED_OR_INVALID');
        const github=verifiedGithubProof(owner,id,selection,webOnly[3]!);
        const current=valid()&&railwayValid(rail,id,owner)&&rail===owner.releaseRailway?.[id]?rail:null;
        const exact=!!(selection===COMMERCIAL_IPHONE.selection&&webOnly[3]===COMMERCIAL_IPHONE.candidate&&github&&current&&current.services.api.sha===COMMERCIAL_IPHONE.baseline&&current.services.web.sha===COMMERCIAL_IPHONE.baseline&&diff&&isTrustedWebOnlyDiff(diff)&&diff.status==='WEB_FILES_ONLY'&&'commercialIphone' in diff&&diff.commercialIphone===true&&diff.targetId===id&&diff.projectId===plan.target.projectId&&diff.environmentId===plan.target.environmentId&&diff.webServiceId===plan.target.webServiceId&&diff.apiServiceId===plan.target.apiServiceId&&diff.baseSha===current.services.web.sha&&diff.candidateSha===github.sha&&diff.ref===github.ref&&diff.apiSourceSha===current.services.api.sha&&diff.apiSourceDeploymentId===current.services.api.id&&Date.now()<Date.parse(diff.expiresAt ?? ""));
        const stops=[...(!github?['TARGET_SPECIFIC_CANDIDATE_UNVERIFIED']:[]),...(!current?['CURRENT_TARGET_UNVERIFIED']:[]),...(!exact?['PATCH_INCLUSION_UNVERIFIED']:[]),'INDEPENDENT_RECOVERY_EVIDENCE_REQUIRED','WEB_CONFIGURATION_UNVERIFIED','RELEASE_APPROVAL_MISSING'];
        return send(res,200,JSON.stringify({...plan,selection,preparationOnly:true,patchInTargetCandidate:exact?'VERIFIED_EXACT_CSS_TEST_PATCH':'UNKNOWN',targetCandidateProvenance:github?'VERIFIED_SOURCE':'LOCAL_UNVERIFIED',github:github?{ref:github.ref,sha:github.sha,observedAt:github.observedAt,expiresAt:github.expiresAt}:null,railway:current?{source:'RAILWAY_OAUTH',provenance:'VERIFIED',observedAt:current.observedAt,expiresAt:current.expiresAt}:{provenance:'UNKNOWN',observedAt:null,expiresAt:null},services:{api:{...plan.services.api,currentSha:current?.services.api.sha??null},web:{...plan.services.web,currentSha:current?.services.web.sha??null}},stops}),'application/json; charset=utf-8');
      }
      if (!plan || webOnly[1] !== "client-production") return send(res, 200, JSON.stringify(plan ? { ...plan, selection } : null), "application/json; charset=utf-8");
      const snapshot = clientWebSnapshot(session, webOnly[2]!, webOnly[3]!, selection), proof = verifiedGithubProof(session, "client-production", selection, webOnly[3]!);
      const github = proof ? { ref: proof.ref, sha: proof.sha, observedAt: proof.observedAt, expiresAt: new Date(Math.min(Date.parse(proof.expiresAt), session.expires)).toISOString() } : null;
      // Reuse the Client safety evaluator without promoting local declarations to evidence.
      const safety = assessPreReleaseSafety({ targetId: "client-production" });
      const safetyChecks = safety.checks.filter(c => ["backup", "recovery", "schema_compatibility", "migration_review", "provider_permissions", "application_permissions"].includes(c.id));
      return send(res, 200, JSON.stringify({ ...plan, selection, targetCandidateProvenance: proof ? "VERIFIED_SOURCE" : "LOCAL_UNVERIFIED", github, evidenceExpiresAt: snapshot ? new Date(snapshot.expiresAt).toISOString() : github?.expiresAt ?? null, railway: snapshot ? { source: "RAILWAY_OAUTH", provenance: "VERIFIED", observedAt: snapshot.railway.observedAt, expiresAt: snapshot.railway.expiresAt } : { provenance: "UNKNOWN", observedAt: null, expiresAt: null }, services: { api: { ...plan.services.api, currentSha: snapshot?.railway.services.api.sha ?? null }, web: { ...plan.services.web, currentSha: snapshot?.railway.services.web.sha ?? null } }, safetyChecks, stops: [ ...(proof ? [] : ["TARGET_SPECIFIC_CANDIDATE_UNVERIFIED"]), "PATCH_INCLUSION_UNVERIFIED", ...(snapshot ? [] : ["CURRENT_TARGET_UNVERIFIED"]), "RELEASE_APPROVAL_MISSING", "BACKUP_UNVERIFIED", "RESTORE_UNVERIFIED", "SCHEMA_UNVERIFIED", "WEB_CONFIGURATION_UNVERIFIED"] }), "application/json; charset=utf-8");
    }
    if (catalogIntegration && catalogList && req.method === "GET") {
      const owner = session, targetId = catalogList[1] ?? catalogTarget;
      try {
        const offers = await catalogIntegration.list(targetId, targetId === "development-test" && !!devtestWeb);
        if (!offers || session !== owner || !processSession && Date.now() >= owner.expires) return send(res, 503, "EVIDENCE_UNAVAILABLE");
        const bindings = new Map(offers.map(offer => ["catalog-" + randomBytes(16).toString("hex"), offer]));
        const previous = operationalOffers.get(owner) ?? new Map<string, OperationalCatalogOffer>();
        for (const [id, offer] of previous) if (offer.manifest.targetId === targetId) previous.delete(id);
        for (const [id, offer] of bindings) previous.set(id, offer);
        operationalOffers.set(owner, previous);
        return send(res, 200, JSON.stringify({ instanceId: targetId, authorizedToDeploy: false,
          offers: [...bindings].map(([id, offer]) => ({ id, title: offer.manifest.title })) }), "application/json; charset=utf-8");
      } catch { return send(res, 503, "EVIDENCE_UNAVAILABLE"); }
    }
    if (catalogIntegration && catalogPreflight && reviewCredential && selectedCatalog?.manifest.targetId === "development-test" &&
        selectedCatalog.manifest.updateClass !== "WEB_ONLY" && req.method === "GET") {
      const owner = session, handle = catalogPreflight[1]!;
      const current = () => session === owner && operationalOffers.get(owner)?.get(handle) === selectedCatalog;
      try {
        const prepared = await catalogIntegration.prepareApi("development-test", selectedCatalog.manifest.releaseId);
        if (!prepared || prepared.revision !== selectedCatalog.revision ||
            prepared.offer.manifestDigest !== selectedCatalog.digest) return send(res, 409, "CATALOG_CHANGED");
        const report = await CatalogReleaseCoordinator.reviewDevtest(prepared.offer, reviewCredential.acquireExisting,
          isExactShaHttpTestDouble(liveOptions?.fake) ? undefined :
            () => readVerifiedGitHubPairedCompatibility(prepared.offer, prepared.revision, current),
          liveOptions?.appAccess?.existingDevtestAccess, current);
        if (!current() || !await catalogIntegration.isCurrent(selectedCatalog) || !current())
          return send(res, 409, "CATALOG_CHANGED");
        return send(res, 200, JSON.stringify({ ...report, scope: "CATALOG_API_REVIEW",
          target: approvedWebOnlyTarget("development-test"), candidateSha: prepared.offer.candidate }), "application/json; charset=utf-8");
      } catch { return send(res, 503, "EVIDENCE_UNAVAILABLE"); }
    }
    if (reviewCredential && req.method === "GET") {
      const owner = session, catalog = selectedCatalog, fixed = approvedWebOnlyTarget(reviewTarget)!;
      const selection = catalog ? catalogSourceForTarget(fixed.id, catalog.manifest.ref)?.selection : oneClickPreflight?.[2];
      if (!selection || catalogPreflight && !catalog || !catalog && selection === devtestCssCatalogSelection ||
        !approvedGitHubRef(fixed.id, selection, catalog?.manifest.ref)) return send(res, 404, "SOURCE_NOT_APPROVED");
      const mode = fixed.id === devtestWebTarget.id ? devtestExecutionMode : executionMode(fixed.id);
      if (devtestReviewBusy || owner.sharedOneClickBusy || projectCredentialsBusy || configMigrationBusy ||
        apiController?.busy()) return send(res, 409, "OPERATION_IN_PROGRESS");
      const reply = (data: object) => send(res, 200, JSON.stringify({ ...data, target: fixed,
        executionMode: mode, durableConfirmation: true, api: "UNCHANGED", authorizedToDeploy: false }), "application/json; charset=utf-8");
      const pending = pendingReader();
      if (pending.status === "UNKNOWN") return send(res, 503, "JOURNAL_UNAVAILABLE");
      const unresolved = pending.operations.filter(item => !item.targetId || item.targetId === fixed.id);
      if (unresolved.length) {
        const original = unresolved[0]!;
        return reply({ ready: false, candidateSha: original.sha, stops: ["RECONCILIATION_REQUIRED"],
          ...(unresolved.length === 1 && original.dispatchAt ? { reconcileId: original.id } : {}) });
      }
      owner.devtestInstallReview = undefined;
      const offer = { selection, catalog }, valid = () => session === owner && !req.aborted && !res.destroyed;
      devtestReviewBusy = true;
      try {
        const journal = store ??= storeFactory(), previous = journal.readDevtestWebConfirmation();
        const id = randomBytes(32).toString("hex");
        if (previous) {
          owner.devtestInstallReview = { id, offer, sha: previous.sha, evidenceHash: previous.evidenceHash, confirmationId: previous.id };
          return reply({ ready: previous.offerKey === devtestOfferKey(offer), candidateSha: previous.sha,
            reviewId: id, alreadyConfirmed: true, stops: previous.offerKey === devtestOfferKey(offer) ? [] : ["OTHER_OFFER_ALREADY_CONFIRMED"] });
        }
        let credential: string;
        try { credential = await reviewCredential.acquireExisting(); } catch (error) {
          return send(res, 403, credentialError(error));
        }
        const check = await collectDevtestWebReview(offer, catalogIntegration, credential, valid,
          undefined, fixed.id === devtestWebTarget.id ? journal.devtestWebSupersessionForNextDispatch() : null);
        if (!valid()) return;
        if (!check.ready) return reply({ candidateSha: catalog?.manifest.candidate.webSha ?? "0".repeat(40),
          ready: false, stops: "stops" in check && check.stops.length ? check.stops : [check.reason],
          recovery: "recovery" in check ? check.recovery : null, reason: check.reason });
        owner.devtestInstallReview = { id, offer, sha: check.candidateSha, evidenceHash: check.evidenceHash };
        return reply({ ready: true, reviewId: id, candidateSha: check.candidateSha, stops: [], recovery: check.recovery,
          currentWebSha: check.baseline.webSha, currentApiSha: check.baseline.apiSha, deployments: check.baseline });
      } catch {
        if (valid()) return send(res, 503, "EVIDENCE_UNAVAILABLE");
      } finally { devtestReviewBusy = false; }
      return;
    }
    if ((oneClickPreflight || catalogPreflight) && req.method === "GET") {
      const owner = session, catalog = catalogPreflight ? operationalOffers.get(owner)?.get(catalogPreflight[1]!) : undefined;
      owner.devtestInstallReview = undefined;
      if (catalogPreflight && !catalog) return send(res, 404, "SOURCE_NOT_APPROVED");
      const targetId = catalog ? catalog.manifest.targetId : oneClickPreflight![1]!;
      const selection = catalog ? devtestCssCatalogSelection : oneClickPreflight![2]!;
      if (!catalog && selection === devtestCssCatalogSelection) return send(res, 404, "SOURCE_NOT_APPROVED");
      const fixed = approvedWebOnlyTarget(targetId), ref = approvedGitHubRef(targetId, selection);
      if (owner.sharedOneClickBusy) return send(res, 409, "OPERATION_IN_PROGRESS");
      clearOneClickReview(owner);
      if (!fixed || !ref) return send(res, 404, "SOURCE_NOT_APPROVED");
      const initial = pendingReader(), unresolved = initial.status === "AVAILABLE" ? initial.operations.filter(item => item.targetId === targetId || targetId === "development-test" && !item.targetId) : [];
      if (initial.status === "UNKNOWN") return send(res, 503, "JOURNAL_UNAVAILABLE");
      if (unresolved.length === 1 && unresolved[0]?.targetId === targetId && unresolved[0].baseline && ["DISPATCH_RECORDED", "RECONCILIATION_REQUIRED"].includes(unresolved[0].state)) return send(res, 200, JSON.stringify({ ready: false, target: fixed, candidateSha: unresolved[0].sha, api: "UNCHANGED", stops: ["RECONCILIATION_REQUIRED"], executionMode: sharedMode(targetId, selection, catalog), reconcileId: unresolved[0].id, retryAfterMs: 0, authorizedToDeploy: false }), "application/json; charset=utf-8");
      if (unresolved.length > 1) return send(res, 409, "RECONCILIATION_REQUIRED");
      if (!oauth || oauth.state() !== "CONNECTED") return send(res, 403, "RAILWAY_SESSION_REQUIRED");
      let prior = owner.sharedApproval;
      if (prior && Date.now() >= prior.expiresAt) { invalidateShared(owner); prior = undefined; }
      const generation = prior ? prior.generation : owner.sharedGeneration = (owner.sharedGeneration ?? 0) + 1;
      const valid = () => session === owner && owner.sharedGeneration === generation && !req.aborted && !res.destroyed && Date.now() < owner.expires && oauth.state() === "CONNECTED";
      try {
        if (catalog && !await catalogIntegration!.isCurrent(catalog)) return send(res, 409, "CATALOG_REVISION_CHANGED");
        const first = await readVerifiedGitHubCandidate(targetId, selection), named = namedReleaseCandidates(targetId).find(item => item.selection === selection);
        if (!valid()) return send(res, 409, "EVIDENCE_SUPERSEDED");
        if (!isTrustedGithubCandidate(first) || first.instanceId !== targetId || first.repository !== "BogdanCruceru/barrels-hub" || first.ref !== ref || first.status !== "VERIFIED_SOURCE" || typeof first.sha !== "string" || !/^[a-f0-9]{40}$/.test(first.sha) || named && first.sha !== named.sha) return send(res, 403, "GITHUB_EVIDENCE_REQUIRED");
        if (catalog && first.sha !== catalog.manifest.candidate.webSha) return send(res, 409, "PREPARATION_REVIEW_REQUIRED");
        if (prior && (prior.targetId !== targetId || prior.selection !== selection || prior.sha !== first.sha ||
          prior.catalog?.digest !== catalog?.digest || prior.catalog?.revision !== catalog?.revision)) return send(res, 409, "PREPARATION_REVIEW_REQUIRED");
        const snapshot = await refreshShared(owner, targetId, selection, first.sha, catalog);
        if (!valid()) return send(res, 409, "EVIDENCE_SUPERSEDED");
        const check = await inspectDevtestWebOnly(sharedInput(owner, snapshot), prior ? store ?? null : null);
        if (!valid()) return send(res, 409, "EVIDENCE_SUPERSEDED");
        const pending = pendingReader(), relevant = pending.status === "AVAILABLE" ? pending.operations.filter(item => item.targetId === targetId || targetId === "development-test" && !item.targetId) : [];
        const rail = snapshot.railwayProof as Record<string, any> | undefined, operation = relevant[0], mode = snapshotMode(snapshot);
        if (pending.status === "UNKNOWN") return send(res, 503, "JOURNAL_UNAVAILABLE");
        if (relevant.length === 1 && operation?.sha === first.sha && operation.baseline && ["DISPATCH_RECORDED", "RECONCILIATION_REQUIRED"].includes(operation.state)) return send(res, 200, JSON.stringify({ ready: false, target: fixed, candidateSha: first.sha, api: "UNCHANGED", stops: ["RECONCILIATION_REQUIRED"], executionMode: mode, reconcileId: operation.id, retryAfterMs: 0, authorizedToDeploy: false }), "application/json; charset=utf-8");
        if (relevant.length > 1 || operation && (operation.state !== "PREPARED_NOT_EXECUTED" || operation.sha !== first.sha || !operation.baseline || operation.dispatchAt || operation.baseline.apiSha !== rail?.services?.api?.sha || operation.baseline.apiDeploymentId !== rail?.services?.api?.id || operation.baseline.webSha !== rail?.services?.web?.sha || operation.baseline.webDeploymentId !== rail?.services?.web?.id)) return send(res, 409, "RECONCILIATION_REQUIRED");
        const available = operation && !prior ? Date.parse(operation.reapprovalAvailableAt ?? operation.approvalExpiresAt) : Date.now();
        if (!Number.isFinite(available) || available > Date.now() + 120000) return send(res, 409, "PREPARATION_REVIEW_REQUIRED");
        const retryAfterMs = Math.max(0, available - Date.now());
        const allowed = new Set(["REAL_EXECUTOR_DISABLED", "OPERATOR_APPROVAL_REQUIRED", "LOCAL_INTENT_MISSING"]);
        const verified = retryAfterMs === 0 && !!check.evidenceHash && check.stops.every(stop => allowed.has(stop)) &&
          (!prior || check.operatorApproval === "SESSION_CONFIRMED" && check.intentState === "PREPARED_NOT_EXECUTED");
        const ready = verified && mode !== "OFFLINE_ONLY";
        snapshot.reviewedEvidenceHash = ready ? check.evidenceHash! : undefined;
        if (!catalog || ready) owner.sharedSnapshot = snapshot;
        const reviewId = ready ? randomBytes(32).toString("hex") : null;
        owner.sharedOneClickReview = reviewId ? { id: reviewId, snapshot, generation } : undefined;
        return send(res, 200, JSON.stringify({ ready, reviewId, ...(catalog && { catalogStatus: verified ? isLiveMode(mode) ? "PILOT_REVIEW_READY" : "VERIFIED_READ_ONLY" : "BLOCKED" }), target: fixed, candidateSha: first.sha, currentWebSha: check.currentWebSha, currentApiSha: check.currentApiSha, api: "UNCHANGED", recovery: check.webOnlyPolicy, stops: isLiveMode(mode) ? check.stops.filter(stop => stop !== "REAL_EXECUTOR_DISABLED") : check.stops, executionMode: mode, credentialMode: isLiveMode(mode) ? (liveForTarget(targetId)?.projectCredentials ? "WINDOWS_PROTECTED" : "LOCAL_TERMINAL") : null, existingPreparation: !!operation, retryAfterMs, authorizedToDeploy: false }), "application/json; charset=utf-8");
      } catch (error) {
        if (error instanceof Error && error.message === "CANDIDATE_ALREADY_ACTIVE") return send(res, 409, "CANDIDATE_ALREADY_ACTIVE");
        if (error instanceof CatalogEvidenceFailure) return send(res, error.code === "CATALOG_REVISION_CHANGED" ? 409 : 403, error.code);
        return send(res, 503, "EVIDENCE_UNAVAILABLE");
      }
    }
    if (sharedPreflight && req.method === "GET") {
      if (devtestWeb && sharedPreflight[1] === "development-test") return send(res, 403, "USE_DEVTEST_ONECLICK");
      const owner = session, targetId = sharedPreflight[1]!, selection = sharedPreflight[2]!, candidateSha = sharedPreflight[3]!;
      if (selection === devtestCssCatalogSelection) return send(res, 404, "SOURCE_NOT_APPROVED");
      clearOneClickReview(owner);
      let prior = owner.sharedApproval;
      // An expired session approval cannot be replayed. A fresh review may
      // explicitly approve the unchanged pending operation again instead.
      if (prior && Date.now() >= prior.expiresAt) { invalidateShared(owner); prior = undefined; }
      const review = sharedPreflight[4] === "review", reviewed = review ? owner.sharedSnapshot : undefined;
      if (review && (targetId !== "development-test" || prior || !reviewed || reviewed.targetId !== targetId || reviewed.selection !== selection || reviewed.sha !== candidateSha || !reviewed.reviewedEvidenceHash)) return send(res, 409, "FRESH_REVIEW_REQUIRED");
      // Refreshing the same preparation preserves its in-memory approval; the
      // coordinator still compares every renewed proof to its bound digest.
      if (prior && (prior.targetId !== targetId || prior.selection !== selection || prior.sha !== candidateSha || Date.now() >= prior.expiresAt)) return send(res, 409, "PREPARATION_REVIEW_REQUIRED");
      const generation = prior ? prior.generation : owner.sharedGeneration = (owner.sharedGeneration ?? 0) + 1;
      if (!prior) { owner.sharedLive = undefined; owner.sharedSnapshot = undefined; }
      if (!approvedGitHubRef(targetId, selection)) return send(res, 404, "SOURCE_NOT_APPROVED");
      try {
        const snapshot = await refreshShared(owner, targetId, selection, candidateSha);
        if (req.aborted || res.destroyed) return;
        if (session !== owner || owner.sharedGeneration !== generation || Date.now() >= owner.expires) return send(res, 409, "EVIDENCE_SUPERSEDED");
        const check = await inspectDevtestWebOnly(sharedInput(owner, snapshot), prior ? store ?? null : null);
        if (req.aborted || res.destroyed) return;
        if (session !== owner || owner.sharedGeneration !== generation || Date.now() >= owner.expires) return send(res, 409, "EVIDENCE_SUPERSEDED");
        if (prior && (owner.sharedApproval !== prior || check.operatorApproval !== "SESSION_CONFIRMED" || check.intentState !== "PREPARED_NOT_EXECUTED")) return send(res, 409, "PREPARATION_REVIEW_REQUIRED");
        const allowed = new Set(["REAL_EXECUTOR_DISABLED", "OPERATOR_APPROVAL_REQUIRED", "LOCAL_INTENT_MISSING"]), confirmationAvailable = !!check.evidenceHash && check.stops.every(stop => allowed.has(stop));
        if (review && !confirmationAvailable) return send(res, 403, "SAFETY_EVIDENCE_REQUIRED");
        if (review && check.evidenceHash !== reviewed!.reviewedEvidenceHash) return send(res, 409, "PREPARATION_REVIEW_REQUIRED");
        snapshot.reviewedEvidenceHash = confirmationAvailable ? check.evidenceHash! : undefined;
        owner.sharedSnapshot = snapshot;
        const { evidenceHash: _privateHash, approvalDeadline, ...report } = check;
        const rail = snapshot.railwayProof as Record<string, any> | undefined;
        const deployments = check.evidence.railway === "VERIFIED" ? { api: rail?.services?.api?.id, web: rail?.services?.web?.id } : null;
        const mode = executionMode(targetId), liveConfigured = isLiveMode(mode);
        const pending = pendingReader();
        const existingPreparation = pending.status === "AVAILABLE" && pending.operations.some(operation => operation.targetId === targetId && operation.state === "PREPARED_NOT_EXECUTED" && operation.sha === candidateSha && !operation.dispatchAt);
        const validUntil = Math.min(Date.parse((snapshot.githubProof as Record<string, any>)?.expiresAt), Date.parse(rail?.expiresAt), Date.parse((snapshot.recoveryContext.diff as Record<string, any>)?.expiresAt), Date.parse(check.recoveryEvidenceExpiresAt ?? ""));
        return send(res, 200, JSON.stringify({ ...report, stops: liveConfigured ? report.stops.filter(stop => stop !== "REAL_EXECUTOR_DISABLED") : report.stops, selection, deployments, confirmationAvailable, existingPreparation, approvalExpiresAt: prior ? new Date(prior.expiresAt).toISOString() : null, verificationExpiresAt: Number.isFinite(validUntil) && validUntil > Date.now() ? new Date(validUntil).toISOString() : null, safetyEvidenceExpiresAt: typeof approvalDeadline === "number" ? new Date(approvalDeadline).toISOString() : null, executionMode: mode, liveConfigured }), "application/json; charset=utf-8");
      } catch { if (review) return send(res, 503, "EVIDENCE_UNAVAILABLE"); return send(res, 200, JSON.stringify({ scope: "WEB_ONLY", targetId, candidateSha, evidence: { github: "UNKNOWN", railway: "UNKNOWN", recovery: "UNKNOWN" }, stops: ["EVIDENCE_UNAVAILABLE"], confirmationAvailable: false, executionMode: "OFFLINE_ONLY", liveConfigured: false, authorizedToDeploy: false }), "application/json; charset=utf-8"); }
    }
    if (sharedResult && req.method === "GET") {
      const owner = session, valid = () => session === owner && !req.aborted && !res.destroyed &&
        (devtestResult || Date.now() < owner.expires && oauth?.state() === "CONNECTED");
      const id = sharedResult[1]!;
      if (resultChecks.has(id)) return send(res, 409, "RESULT_CHECK_IN_PROGRESS");
      const controller = new AbortController(), abort = () => controller.abort();
      resultChecks.set(id, controller); req.once("aborted", abort);
      res.once("close", abort);
      if (owner.sharedReview?.intentId === id) owner.sharedReview = undefined;
      let appSession: { token: string; userId: string; dispose?: () => Promise<boolean> } | null = null;
      let appSessionDiagnostic = "SESSION_NOT_ATTEMPTED";
      let appAuthDiagnostic: ApplicationAuthDiagnostic | null = null;
      try {
        const snapshot = pendingReader(), operation = snapshot.status === "AVAILABLE" ? snapshot.operations.find(item => item.id === sharedResult[1]) : undefined, fixed = approvedWebOnlyTarget(operation?.targetId);
        if (!fixed || !operation?.baseline || !operation.dispatchAt || !["DISPATCH_RECORDED", "RECONCILIATION_REQUIRED"].includes(operation.state) || !valid() || !oauth && !devtestResult) return send(res, 403, "RECONCILIATION_EVIDENCE_REQUIRED");
        const liveOptions = liveForTarget(fixed.id);
        let credential: string | null = null;
        if (devtestResult) {
          try { credential = await projectWebControl(fixed.id)!.acquireExisting(controller.signal); }
          catch (error) {
            const code = credentialError(error);
            if (code === "CREDENTIAL_VALIDATION_UNAVAILABLE") return send(res, 503, "RECONCILIATION_UNAVAILABLE");
            return send(res, 403, "RESULT_RAILWAY_CREDENTIAL_REQUIRED");
          }
        }
        if (credential && operation.state === "RECONCILIATION_REQUIRED" && operation.providerDeploymentId === null) {
          owner.devtestSupersession = undefined;
          const alone = snapshot.operations.filter(item => !item.targetId || item.targetId === fixed.id).length === 1;
          const proof = fixed.id === devtestWebTarget.id && alone && !projectCredentialsBusy && !devtestReviewBusy
            ? await inspectDevtestWebSupersession(operation, credential) : null;
          if (!valid()) return send(res, 409, "EVIDENCE_SUPERSEDED");
          const reviewId = proof ? randomBytes(32).toString("hex") : null;
          if (proof && reviewId) owner.devtestSupersession = { reviewId, proof };
          return send(res, 200, JSON.stringify({
            state: "RECONCILIATION_REQUIRED", targetId: fixed.id, authorizedToDeploy: false,
            administrativeReview: proof && reviewId
              ? { reviewId, webSha: proof.baseline.webSha, apiSha: proof.baseline.apiSha } : null,
          }), "application/json; charset=utf-8");
        }
        const readActive = async () => credential
          ? (await collectDevtestProjectObservations(credential, "active", false, fixed.id, undefined, operation.projectWeb ? operation.sha : undefined)).railway
          : oauth!.read(fixed.id, valid, owner.expires);
        const readHistory = async () => {
          if (!operation.providerDeploymentId) return null;
          return credential ? (await collectDevtestProjectObservations(credential, "history", false, fixed.id, undefined, operation.projectWeb ? operation.sha : undefined)).history
            : oauth?.readWebHistory?.(valid, owner.expires, fixed.id).catch(() => null);
        };
        const previous = owner.sharedOperation, baseline = { apiSha: operation.baseline.apiSha, apiDeploymentId: operation.baseline.apiDeploymentId, webSha: operation.baseline.webSha, webDeploymentId: operation.baseline.webDeploymentId };
        const sessionBound = !!(previous && previous.targetId === fixed.id && previous.intentId === operation.id && previous.sha === operation.sha && previous.apiSha === baseline.apiSha && previous.apiId === baseline.apiDeploymentId && previous.webSha === baseline.webSha && previous.webId === baseline.webDeploymentId);
        let before = await readActive();
        if (!valid()) return send(res, 409, "EVIDENCE_SUPERSEDED");
        let history = await readHistory();
        const baselineWeb = { id: baseline.webDeploymentId, sha: baseline.webSha };
        const preliminary = () => reconcileDevtestWebOnly(operation.sha, operation.baseline!.apiSha, operation.baseline!.apiDeploymentId, before, null, { connected: valid(), expiresAt: owner.expires }, new Date(), { targetId: fixed.id, durableProject: operation.projectWeb, history, providerDeploymentId: operation.providerDeploymentId, dispatchAt: operation.dispatchAt, baselineWeb });
        const initial = preliminary();
        if (devtestResult && operation.providerDeploymentId && (!before || !history))
          return send(res, 503, "RECONCILIATION_UNAVAILABLE");
        if (initial.providerDisposition === 'IN_PROGRESS_LOCAL_RECEIPT_UNVERIFIED' ||
            "awaitingProviderReceipt" in initial && initial.awaitingProviderReceipt) {
          // Observe the existing receipt without starting smoke checks before Web is active.
          return send(res, 200, JSON.stringify({ ...initial, reviewId: operation.id, targetId: fixed.id, baselineProvenance: sessionBound ? 'SESSION_BOUND' : initial.baselineEvidence, appSessionDiagnostic, executionMode: devtestResult && fixed.id === devtestWebTarget.id ? devtestExecutionMode : executionMode(fixed.id) }), 'application/json; charset=utf-8');
        }
        let appAuthRetryable = false;
        if ((sessionBound || initial.baselineEvidence === "PROVIDER_CORROBORATED") && liveOptions?.appSession && initial.providerDisposition === "ACTIVE_MATCH_LOCAL_RECEIPT_UNVERIFIED" && initial.api === "MATCHES_DECLARED_BASELINE_UNVERIFIED") {
          if (appSessionInProgress) return send(res, 409, "APPLICATION_SMOKE_IN_PROGRESS");
          appSessionInProgress = true;
          try { appSession = await liveOptions.appSession(controller.signal); appSessionDiagnostic = appSession ? "SESSION_AVAILABLE" : "SESSION_AUTH_UNAVAILABLE"; }
          catch (error) {
            appSession = null;
            const code = error instanceof Error && error.message === "APPLICATION_AUTH_UNAVAILABLE" && "diagnostic" in error ? error.diagnostic : null;
            appSessionDiagnostic = typeof code === "string" && (appSessionFailures.has(code) ||
              code === "SESSION_CREDENTIALS_REQUIRED" || code === "SESSION_CREDENTIALS_REJECTED") ? code : "SESSION_AUTH_UNAVAILABLE";
            if (appSessionDiagnostic === 'SESSION_AUTH_UNAVAILABLE' && (devtestResult || fixed.id !== "development-test")) {
              appAuthDiagnostic = applicationAuthDiagnostic(error);
              appAuthRetryable = !!appAuthDiagnostic && (["NETWORK_ERROR", "TIMEOUT", "RESPONSE_READ_FAILED", "AUTH_REFRESH_CONFLICT", "AUTH_VERIFICATION_UNAVAILABLE"].includes(appAuthDiagnostic.code) ||
                (appAuthDiagnostic.httpStatus ?? 0) >= 500);
            }
          } finally { appSessionInProgress = false; }
          if (!valid()) return send(res, 409, "EVIDENCE_SUPERSEDED");
          // The operator may take time at the terminal; renew provider evidence.
          before = await readActive();
          history = await readHistory();
          const renewed = preliminary();
          if (!valid() || (!sessionBound && renewed.baselineEvidence !== "PROVIDER_CORROBORATED") || renewed.providerDisposition !== "ACTIVE_MATCH_LOCAL_RECEIPT_UNVERIFIED" || renewed.api !== "MATCHES_DECLARED_BASELINE_UNVERIFIED") return send(res, 409, "EVIDENCE_SUPERSEDED");
        }
        let [smoke, authenticatedSmoke] = await Promise.all([collectWebOnlySmoke(fixed.id).catch(() => null), isExactShaHttpTestDouble(liveOptions?.fake) && liveOptions?.postSmoke ? liveOptions.postSmoke(fixed.id).catch(() => null) : appSession ? collectAuthenticatedWebSmoke(fixed.id, appSession).catch(() => null) : Promise.resolve(null)]);
        if (authenticatedSmoke && typeof authenticatedSmoke === "object" &&
            "authenticationRejected" in authenticatedSmoke && authenticatedSmoke.authenticationRejected === true &&
            liveOptions?.appAccess && valid()) {
          if (appSession?.dispose) await appSession.dispose().catch(() => false);
          appSession = null;
          liveOptions.appAccess.forgetSession();
          try {
            appSession = await liveOptions.appAccess.acquire(controller.signal);
            authenticatedSmoke = await collectAuthenticatedWebSmoke(fixed.id, appSession);
          } catch (error) {
            const diagnostic = error instanceof Error && "diagnostic" in error ? error.diagnostic : undefined;
            appSessionDiagnostic = diagnostic === "SESSION_CREDENTIALS_REQUIRED" || diagnostic === "SESSION_CREDENTIALS_REJECTED"
              ? diagnostic : "SESSION_AUTH_UNAVAILABLE";
          }
        }
        if (appSession?.dispose && !await appSession.dispose().catch(() => false)) authenticatedSmoke = null;
        appSession = null;
        const after = await readActive(), current = pendingReader(), unchanged = current.status === "AVAILABLE" ? current.operations.find(item => item.id === operation.id) : undefined;
        if (!valid() || !unchanged || JSON.stringify(unchanged) !== JSON.stringify(operation)) return send(res, 409, "EVIDENCE_SUPERSEDED");
        const report = reconcileDevtestWebOnly(operation.sha, operation.baseline.apiSha, operation.baseline.apiDeploymentId, before, null, { connected: true, expiresAt: owner.expires }, new Date(), { targetId: fixed.id, durableProject: operation.projectWeb, history, providerDeploymentId: operation.providerDeploymentId, dispatchAt: operation.dispatchAt, baselineWeb, afterRailwayProof: after, smoke, authenticatedSmoke });
        owner.sharedReview = { intentId: operation.id, targetId: fixed.id, report, baseline, sessionBound };
        const reviewedBaseline = sessionBound ? "SESSION_BOUND" : report.baselineEvidence;
        return send(res, 200, JSON.stringify({ ...report, reviewId: operation.id, targetId: fixed.id, baselineProvenance: reviewedBaseline, reviewBlocker: reviewedBaseline === "LOCAL_UNVERIFIED" ? "PRE_DISPATCH_BASELINE_NOT_INDEPENDENTLY_AUTHENTICATED" : null, appSessionDiagnostic, ...(devtestResult ? { appAuthRetryable, webVerificationRetryable:
          report.providerDisposition === "ACTIVE_MATCH_LOCAL_RECEIPT_UNVERIFIED" && (sessionBound || report.baselineEvidence === "PROVIDER_CORROBORATED") &&
          !!(smoke?.retryable || authenticatedSmoke && typeof authenticatedSmoke === "object" && "retryable" in authenticatedSmoke && authenticatedSmoke.retryable === true),
        } : {}), ...(fixed.id !== "development-test" ? { appAuthDiagnostic } : {}), executionMode: devtestResult && fixed.id === devtestWebTarget.id ? devtestExecutionMode : executionMode(fixed.id) }), "application/json; charset=utf-8");
      } catch { return send(res, 503, appSessionFailures.has(appSessionDiagnostic) ? appSessionDiagnostic : "RECONCILIATION_UNAVAILABLE"); }
      finally { if (appSession?.dispose) await appSession.dispose().catch(() => false); req.removeListener("aborted", abort); res.removeListener("close", abort); resultChecks.delete(id); }
    }
    if (req.url === "/devtest-pending" && req.method === "GET") { try { return send(res, 200, JSON.stringify(pendingReader()), "application/json; charset=utf-8"); } catch { return send(res, 503, JSON.stringify({ status: "UNKNOWN", operations: [], authorizedToDeploy: false }), "application/json; charset=utf-8"); } }
    const pendingResult = /^\/devtest-pending-result\?id=([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.exec(req.url ?? "");
    if (pendingResult && req.method === "GET") {
      const owner = session, valid = () => session === owner && Date.now() < owner.expires && oauth?.state() === "CONNECTED";
      try {
        const original = pendingReader(), operation = original.status === "AVAILABLE" ? original.operations.find(item => item.id === pendingResult[1]) : undefined;
        if (!operation || operation.state !== "RECONCILIATION_REQUIRED" || !operation.baseline || !operation.dispatchAt || !valid() || !oauth) return send(res, 403, "RECONCILIATION_EVIDENCE_REQUIRED");
        const railwayProof = await oauth.read("development-test", valid, owner.expires);
        if (!valid()) return send(res, 409, "EVIDENCE_SUPERSEDED");
        const [webHealth, history, smoke] = await Promise.all([collectHttpsHealth("development-test", "web"), operation.providerDeploymentId && oauth.readWebHistory ? oauth.readWebHistory(valid, owner.expires).catch(() => null) : Promise.resolve(null), operation.providerDeploymentId ? Promise.resolve().then(() => collectDevtestWebSmoke()).catch(() => null) : Promise.resolve(null)]);
        const afterRailwayProof = smoke?.status === "PUBLIC_WEB_SMOKE_OK" && valid() ? await oauth.read("development-test", valid, owner.expires).catch(() => null) : null;
        const after = pendingReader(), current = after.status === "AVAILABLE" ? after.operations.find(item => item.id === operation.id) : undefined;
        if (!valid() || !current || JSON.stringify(current) !== JSON.stringify(operation)) return send(res, 409, "EVIDENCE_SUPERSEDED");
        const report = reconcileDevtestWebOnly(operation.sha, operation.baseline.apiSha, operation.baseline.apiDeploymentId, railwayProof, null, { connected: true, expiresAt: owner.expires }, new Date(), { history, providerDeploymentId: operation.providerDeploymentId, dispatchAt: operation.dispatchAt, afterRailwayProof, smoke });
        const sessionOperation=owner.devtestOperation;
        const sessionBound=!!(sessionOperation && sessionOperation.intentId===operation.id && sessionOperation.sha===operation.sha && sessionOperation.apiSha===operation.baseline.apiSha && sessionOperation.apiId===operation.baseline.apiDeploymentId && sessionOperation.webSha===operation.baseline.webSha && sessionOperation.webId===operation.baseline.webDeploymentId);
        owner.devtestReview = { intentId: operation.id, report, baseline: { apiSha:operation.baseline.apiSha,apiDeploymentId:operation.baseline.apiDeploymentId,webSha:operation.baseline.webSha,webDeploymentId:operation.baseline.webDeploymentId }, sessionBound, githubGeneration:owner.githubGeneration, railwayGeneration:owner.railwayGeneration };
        const rail = railwayProof as Record<string, any> | undefined;
        const web = report.web === "OBSERVED_MATCH_NOT_POST_VERIFIED" && operation.providerDeploymentId && rail?.services?.web?.id === operation.providerDeploymentId ? "OBSERVED_RECEIPT_MATCH_LOCAL_UNVERIFIED" : "UNKNOWN";
        return send(res, 200, JSON.stringify({ ...report, web, baselineProvenance: "LOCAL_UNVERIFIED", health: webHealth.status, healthReason: webHealth.reason, healthProvenance: webHealth.provenance, healthSource: webHealth.source, httpStatus: Number.isInteger(webHealth.httpStatus) && webHealth.httpStatus! >= 100 && webHealth.httpStatus! <= 599 ? webHealth.httpStatus : null, smokeTests: webHealth.smokeTests === "SHELL_MARKERS_ONLY_UNVERIFIED" ? webHealth.smokeTests : "UNKNOWN" }), "application/json; charset=utf-8");
      } catch { return send(res, 503, "RECONCILIATION_UNAVAILABLE"); }
    }
    const versionComparison = /^\/devtest-version-comparison\?candidate=([a-f0-9]{40})$/.exec(req.url ?? "");
    if (versionComparison && req.method === "GET") {
      const gh = session.github, railway = session.railway, now = Date.now();
      const fresh = gh && railway && oauth?.state() === "CONNECTED" && gh.sha === versionComparison[1] && Date.parse(gh.expiresAt) > now && Date.parse(railway.expiresAt) > now;
      const status = !fresh ? "UNKNOWN" : gh.sha === railway.apiSha && gh.sha === railway.webSha ? "NO_UPDATE_NECESSARY" : "DIFFERENT_ORDER_UNKNOWN";
      return send(res, 200, JSON.stringify({ status, candidateSha: versionComparison[1], authorizedToDeploy: false }), "application/json; charset=utf-8");
    }
    const approvalContext = /^\/devtest-approval\/context\?candidate=([a-f0-9]{40})$/.exec(req.url ?? "");
    if (approvalContext && req.method === "GET") {
      const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!;
      return send(res, 200, JSON.stringify({ repository: "BogdanCruceru/barrels-hub", candidateSha: approvalContext[1], target, action: "DEPLOY_EXACT_SHA", stops: ["BACKUP_UNVERIFIED", "RESTORE_UNVERIFIED", "SCHEMA_UNVERIFIED", "WEB_CONFIGURATION_UNVERIFIED"], authorizedToDeploy: false }), "application/json; charset=utf-8");
    }
    if (req.url === "/devtest-web-preflight" && req.method === "GET") {
      const owner = session, gh = owner.github, railway = owner.railway, githubGeneration = owner.githubGeneration, railwayGeneration = owner.railwayGeneration;
      const approval = owner.devtestWebApproval;
      const validSettings = () => session === owner && Date.now() < owner.expires && oauth?.state() === "CONNECTED";
      const selection = owner.githubSelection ?? "source";
      const [localObservation, webSettingsResult, webHistoryResult, webDiff, smoke, savedConfiguration] = await Promise.all([collectKnownDevtestChecksum(), validSettings() && oauth?.readWebSettings ? oauth.readWebSettings(validSettings, owner.expires).catch(() => null) : Promise.resolve(null), validSettings() && oauth?.readWebHistory ? oauth.readWebHistory(validSettings, owner.expires).catch(() => null) : Promise.resolve(null), validSettings() && owner.githubProof && owner.railwayProof ? Promise.resolve().then(() => readVerifiedDevtestWebDiff(owner.githubProof, owner.railwayProof, selection, owner.expires, validSettings)).catch(() => null) : Promise.resolve(null), validSettings() && owner.githubProof && owner.railwayProof ? Promise.resolve().then(() => collectDevtestWebSmoke()).catch(() => null) : Promise.resolve(null), validSettings() && oauth?.readSavedDevtestConfiguration ? oauth.readSavedDevtestConfiguration(validSettings, owner.expires).catch(() => null) : Promise.resolve(null)]);
      const afterRailway = smoke?.status === "PUBLIC_WEB_SMOKE_OK" && validSettings() && oauth ? await oauth.read("development-test", validSettings, owner.expires).catch(() => null) : null;
      const evaluatedRecovery = createDevtestRecoveryPlan(gh?.sha ?? "", null, new Date(), localObservation, { github: owner.githubProof, railway: owner.railwayProof, diff: webDiff, history: webHistoryResult, settings: webSettingsResult, savedConfiguration, smoke, afterRailway, selection, sessionExpiresAt: owner.expires, sessionConnected: validSettings() });
      const localBackup = evaluatedRecovery.localBackup;
      const webSettings = validSettings() && webSettingsResult && isTrustedBrowserWebSettings(webSettingsResult) ? webSettingsResult : null;
      const history = webHistoryResult as Record<string, any> | null;
      const webHistory = validSettings() && history && isTrustedBrowserWebHistory(history) && railway && history.current?.id === railway.webId && history.current?.sha === railway.webSha && Date.parse(railway.expiresAt) > Date.now() ? history : null;
      if (session !== owner || Date.now() >= owner.expires) return send(res, 401, "SESSION_REQUIRED_OR_INVALID");
      if (githubGeneration !== owner.githubGeneration || railwayGeneration !== owner.railwayGeneration || approval !== owner.devtestWebApproval) return send(res, 409, "EVIDENCE_SUPERSEDED");
      owner.localObservation = localObservation;
      owner.recoveryContext = { github: owner.githubProof, railway: owner.railwayProof, diff: webDiff, history: webHistoryResult, settings: webSettingsResult, savedConfiguration, smoke, afterRailway, selection, sessionExpiresAt: owner.expires, sessionConnected: validSettings() };
      const { evidenceHash: privateHash, approvalDeadline, ...report } = await inspectDevtestWebOnly(webCoordinatorInput(owner, gh?.sha ?? ""), store ?? null);
      if (session !== owner || Date.now() >= owner.expires) return send(res, 401, "SESSION_REQUIRED_OR_INVALID");
      if (githubGeneration !== owner.githubGeneration || railwayGeneration !== owner.railwayGeneration || approval !== owner.devtestWebApproval || report.evidence.github === "VERIFIED" && (!gh || Date.parse(gh.expiresAt) <= Date.now()) || report.evidence.railway === "VERIFIED" && (!railway || oauth?.state() !== "CONNECTED" || Date.parse(railway.expiresAt) <= Date.now())) return send(res, 409, "EVIDENCE_SUPERSEDED");
      if (approval && (approval.expiresAt <= Date.now() || oauth?.state() !== "CONNECTED" || report.evidence.recovery !== "TEST_GATE_ONLY" || report.evidence.github === "VERIFIED" && report.evidence.railway === "VERIFIED" && privateHash !== approval.evidenceHash)) owner.devtestWebApproval = undefined;
      const updateStatus = report.evidence.github === "VERIFIED" && report.evidence.railway === "VERIFIED" ? report.candidateSha === report.currentWebSha ? "NO_UPDATE_NECESSARY" : "DIFFERENT_ORDER_UNKNOWN" : "UNKNOWN";
      const observations = { github: report.evidence.github === "VERIFIED" && gh ? { observedAt: gh.observedAt, expiresAt: gh.expiresAt } : null, railway: report.evidence.railway === "VERIFIED" && railway ? { observedAt: railway.observedAt, expiresAt: railway.expiresAt } : null };
      const allowed = new Set(["REAL_EXECUTOR_DISABLED", "OPERATOR_APPROVAL_REQUIRED", "LOCAL_INTENT_MISSING"]);
      const confirmationAvailable = !owner.devtestWebApproval && !!privateHash && typeof approvalDeadline === "number" && approvalDeadline > Date.now() && report.stops.every(stop => allowed.has(stop));
      const liveConfigured = executionMode("development-test") === "LIVE_DEVTEST_CONFIGURED";
      return send(res, 200, JSON.stringify({ ...report, localBackup, webSettings, webHistory, stops: liveConfigured ? report.stops.filter(stop => stop !== "REAL_EXECUTOR_DISABLED") : report.stops, liveConfigured, liveConfirmationExpiresAt: owner.devtestLive && owner.devtestLive.approval === owner.devtestWebApproval && owner.devtestLive.expiresAt > Date.now() ? new Date(owner.devtestLive.expiresAt).toISOString() : null, operatorApproval: owner.devtestWebApproval ? report.operatorApproval : "UNKNOWN", confirmationAvailable, safetyEvidenceExpiresAt: typeof approvalDeadline === "number" && Number.isFinite(approvalDeadline) ? new Date(approvalDeadline).toISOString() : null, approvalExpiresAt: owner.devtestWebApproval ? new Date(owner.devtestWebApproval.expiresAt).toISOString() : null, updateStatus, observations }), "application/json; charset=utf-8");
    }
    if (req.url === "/devtest-web-result" && req.method === "GET") {
      const owner = session, approval = owner.devtestOperation ?? owner.devtestWebApproval;
      if (!approval || !store) return send(res, 403, "APPROVAL_INACTIVE");
      try {
        const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!;
        const matches = (intent: ReturnType<DevtestApprovalStore["inspectIntent"]>) => !!intent && intent.approvalId === approval.id && intent.sha === approval.sha && intent.evidenceHash === approval.evidenceHash && intent.expiresAt === new Date(approval.expiresAt).toISOString() && intent.action === "PREPARE_DEVTEST_WEB_ONLY" && intent.repository === "BogdanCruceru/barrels-hub" && intent.projectId === target.projectId && intent.environmentId === target.environmentId && intent.apiServiceId === target.apiServiceId && intent.webServiceId === target.webServiceId;
        const intent = store.inspectIntent(approval.intentId);
        if (!matches(intent)) return send(res, 409, "RECONCILIATION_REQUIRED");
        if (intent!.state === "PREPARED_NOT_EXECUTED") return send(res, 200, JSON.stringify({ state: intent!.state, web: "UNKNOWN", api: "UNKNOWN", health: "UNKNOWN", smokeTests: "UNKNOWN", authorizedToDeploy: false, retry: "NEVER_AUTOMATIC" }), "application/json; charset=utf-8");
        const valid = () => session === owner && (owner.devtestOperation === approval || owner.devtestWebApproval === approval) && Date.now() < owner.expires && oauth?.state() === "CONNECTED";
        if (!valid() || !oauth) return send(res, 403, "SESSION_REQUIRED_OR_INVALID");
        const snapshot = pendingReader(), operation = snapshot.status === "AVAILABLE" ? snapshot.operations.find(item => item.id === approval.intentId) : undefined;
        if (!operation || operation.state !== "RECONCILIATION_REQUIRED") return send(res, 409, "RECONCILIATION_REQUIRED");
        const railwayProof = await oauth.read("development-test", valid, owner.expires);
        if (!valid()) return send(res, 409, "EVIDENCE_SUPERSEDED");
        const [webHealth, history, smoke] = await Promise.all([collectHttpsHealth("development-test", "web"), operation.providerDeploymentId && oauth.readWebHistory ? oauth.readWebHistory(valid, owner.expires).catch(() => null) : Promise.resolve(null), operation.providerDeploymentId ? Promise.resolve().then(() => collectDevtestWebSmoke()).catch(() => null) : Promise.resolve(null)]);
        const afterRailwayProof = smoke?.status === "PUBLIC_WEB_SMOKE_OK" && valid() ? await oauth.read("development-test", valid, owner.expires).catch(() => null) : null;
        const afterSnapshot = pendingReader(), afterOperation = afterSnapshot.status === "AVAILABLE" ? afterSnapshot.operations.find(item => item.id === approval.intentId) : undefined;
        if (!valid() || !matches(store.inspectIntent(approval.intentId)) || !afterOperation || JSON.stringify(afterOperation) !== JSON.stringify(operation)) return send(res, 409, "EVIDENCE_SUPERSEDED");
        const report = reconcileDevtestWebOnly(approval.sha, approval.apiSha, approval.apiId, railwayProof, null, { connected: true, expiresAt: owner.expires }, new Date(), { history, providerDeploymentId: operation.providerDeploymentId, dispatchAt: operation.dispatchAt, afterRailwayProof, smoke });
        owner.devtestReview = { intentId:approval.intentId, report, baseline:{apiSha:approval.apiSha,apiDeploymentId:approval.apiId,webSha:approval.webSha,webDeploymentId:approval.webId}, sessionBound:true, githubGeneration:owner.githubGeneration, railwayGeneration:owner.railwayGeneration };
        const rail = railwayProof as Record<string, any> | undefined;
        const web = report.web === "OBSERVED_MATCH_NOT_POST_VERIFIED" && operation.providerDeploymentId && rail?.services?.web?.id === operation.providerDeploymentId ? "OBSERVED_RECEIPT_MATCH_LOCAL_UNVERIFIED" : "UNKNOWN";
        return send(res, 200, JSON.stringify({ ...report, reviewId:approval.intentId, web, api: report.api === "MATCHES_DECLARED_BASELINE_UNVERIFIED" ? "MATCHES_SESSION_APPROVED_BASELINE" : "UNKNOWN", health: webHealth.status, healthReason: webHealth.reason, healthProvenance: webHealth.provenance, healthSource: webHealth.source, httpStatus: Number.isInteger(webHealth.httpStatus) && webHealth.httpStatus! >= 100 && webHealth.httpStatus! <= 599 ? webHealth.httpStatus : null, smokeTests: webHealth.smokeTests === "SHELL_MARKERS_ONLY_UNVERIFIED" ? webHealth.smokeTests : "UNKNOWN" }), "application/json; charset=utf-8");
      } catch { return send(res, 503, "JOURNAL_UNAVAILABLE"); }
    }
    const workflow = /^\/devtest-workflow\?candidate=([a-f0-9]{40})&scenario=(success|web-fails|api-fails|timeout|contradictory)&intent=([01])$/.exec(req.url ?? "");
    if (workflow && session.approval && session.approval.sha !== workflow[1]) session.approval = undefined;
    if (workflow && req.method === "GET") {
      const owner = session, now = Date.now(), gh = owner.github, railway = owner.railway;
      const fresh = gh && railway && oauth?.state() === "CONNECTED" && gh.sha === workflow[1] && Date.parse(gh.expiresAt) > now && Date.parse(railway.expiresAt) > now;
      const evidence = fresh ? { status: "VERIFIED_SESSION_OBSERVATIONS", candidateSha: gh.sha, apiSha: railway.apiSha, webSha: railway.webSha, githubObservedAt: gh.observedAt, railwayObservedAt: railway.observedAt, expiresAt: new Date(Math.min(Date.parse(gh.expiresAt), Date.parse(railway.expiresAt), owner.expires)).toISOString(), authorizedToDeploy: false } : { status: "UNKNOWN", authorizedToDeploy: false };
      const githubGeneration = owner.githubGeneration, railwayGeneration = owner.railwayGeneration, approvalAtStart = owner.approval;
      const coordinator = await inspectDevtestExecution(coordinatorInput(owner, workflow[1]!), store ?? null);
      const localObservation = await collectKnownDevtestChecksum();
      if (session !== owner || Date.now() >= owner.expires) return send(res, 401, "SESSION_REQUIRED_OR_INVALID");
      if (githubGeneration !== owner.githubGeneration || railwayGeneration !== owner.railwayGeneration || coordinator.operatorApproval === "SESSION_CONFIRMED" && (owner.approval !== approvalAtStart || !approvalAtStart || Date.now() >= approvalAtStart.expiresAt) || fresh && (oauth?.state() !== "CONNECTED" || Date.parse(gh.expiresAt) <= Date.now() || Date.parse(railway.expiresAt) <= Date.now())) return send(res, 409, "EVIDENCE_SUPERSEDED");
      const verified = coordinator.evidence.github === "VERIFIED" && coordinator.evidence.railway === "VERIFIED";
      return send(res, 200, JSON.stringify({ ...createDevtestWorkflow(workflow[1]!, workflow[2]!, workflow[3] === "1", new Date(), localObservation), sourceEvidence: verified ? evidence : { status: "UNKNOWN", authorizedToDeploy: false }, coordinator }), "application/json; charset=utf-8");
    }
    const recovery = /^\/devtest-recovery\?candidate=([a-f0-9]{40})$/.exec(req.url ?? "");
    if (recovery && session.approval && session.approval.sha !== recovery[1]) session.approval = undefined;
    if (recovery && req.method === "GET") {
      const owner = session, localObservation = await collectKnownDevtestChecksum();
      if (session !== owner || Date.now() >= owner.expires) return send(res, 401, "SESSION_REQUIRED_OR_INVALID");
      return send(res, 200, JSON.stringify(createDevtestRecoveryPlan(recovery[1], null, new Date(), localObservation)), "application/json; charset=utf-8");
    }
    const simulation = /^\/devtest-simulation\?sha=([a-f0-9]{40})&scenario=(success|web-fails|api-fails|timeout|contradictory)$/.exec(req.url ?? "");
    if (simulation && session.approval && session.approval.sha !== simulation[1]) session.approval = undefined;
    if (simulation && req.method === "GET") {
      const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!;
      const result = simulateDevtestDeployment({ sha: simulation[1], scenario: simulation[2], apiServiceId: target.apiServiceId, webServiceId: target.webServiceId });
      return send(res, 200, JSON.stringify(result), "application/json; charset=utf-8");
    }
    if (req.method === "POST") {
      if (origin !== `http://${host}` || req.headers["x-update-manager-request"] !== "1" || req.headers["content-length"] !== "0" || req.headers["transfer-encoding"] !== undefined) return send(res, 403, "CSRF_CHECK_FAILED");
      if (appLoginAction) {
        const access = liveForTarget(appLoginTarget)?.appAccess;
        if (!access) return send(res, 403, "APPLICATION_LOGIN_UNAVAILABLE");
        if (appSessionInProgress || resultChecks.size || devtestReviewBusy || projectCredentialsBusy || session.sharedOneClickBusy || apiController?.busy())
          return send(res, 409, "OPERATION_IN_PROGRESS");
        const owner = session, abort = new AbortController(), onClose = () => abort.abort();
        appSessionInProgress = true;
        res.once("close", onClose);
        const replacing = appLoginAction[2] === "replace";
        try {
          if (replacing) await access.replace(abort.signal);
          else await access.remove();
          if (session !== owner || res.destroyed) return;
          return send(res, 200, JSON.stringify({ state: replacing ? "REPLACED" : "REMOVED", authorizedToDeploy: false }));
        } catch (error) {
          if (!res.destroyed) return send(res, 409, error instanceof Error && error.message === "APPLICATION_DIALOG_CANCELLED"
            ? "APPLICATION_DIALOG_CANCELLED" : replacing ? "APPLICATION_LOGIN_NOT_SAVED" : "APPLICATION_LOGIN_NOT_REMOVED");
        } finally {
          res.removeListener("close", onClose);
          appSessionInProgress = false;
        }
      }
      if (devtestSupersession) {
        const owner = session, review = owner.devtestSupersession;
        const id = devtestSupersession[1]!;
        if (!devtestResult || !devtestWeb || !review || review.proof.operationId !== id ||
            req.headers["x-update-manager-review"] !== review.reviewId)
          return send(res, 403, "DEVTEST_CLOSURE_REVIEW_REQUIRED");
        if (projectCredentialsBusy || configMigrationBusy || devtestReviewBusy || owner.sharedOneClickBusy || resultChecks.size)
          return send(res, 409, "OPERATION_IN_PROGRESS");

        const controller = new AbortController(), abort = () => controller.abort();
        resultChecks.set(id, controller);
        res.once("close", abort);
        const valid = () => session === owner && owner.devtestSupersession === review &&
          !req.aborted && !res.destroyed && !controller.signal.aborted;
        try {
          const pending = pendingReader();
          const operation = pending.status === "AVAILABLE" ? pending.operations.find(item => item.id === id) : undefined;
          const credential = operation ? await devtestWeb.acquireExisting(controller.signal) : null;
          const proof = operation && credential ? await inspectDevtestWebSupersession(operation, credential) : null;
          if (!valid() || !proof || !sameDevtestWebSupersession(review.proof, proof))
            return send(res, 409, "DEVTEST_CLOSURE_CONDITIONS_CHANGED");
          const journal = store ??= storeFactory();
          journal.supersedeDevtestWeb(proof);
          return send(res, 200, JSON.stringify({ state: "UNKNOWN_SUPERSEDED", operationId: id,
            installation: "NOT_STARTED", authorizedToDeploy: false }), "application/json; charset=utf-8");
        } catch {
          return send(res, 409, "DEVTEST_CLOSURE_BLOCKED");
        } finally {
          if (owner.devtestSupersession === review) owner.devtestSupersession = undefined;
          res.removeListener("close", abort);
          resultChecks.delete(id);
        }
      }
      if (actionCredential && actionTarget && devtestAction) {
        const owner = session, review = owner.devtestInstallReview!, supplied = req.headers["x-update-manager-review"];
        if (typeof supplied !== "string" || !/^[a-f0-9]{64}$/.test(supplied) ||
          req.rawHeaders.filter((entry, index) => index % 2 === 0 && entry.toLowerCase() === "x-update-manager-review").length !== 1 ||
          !equal(Buffer.from(supplied), Buffer.from(review.id))) return send(res, 403, "FRESH_REVIEW_REQUIRED");
        if (devtestReviewBusy || owner.sharedOneClickBusy || projectCredentialsBusy || configMigrationBusy ||
          apiController?.busy()) return send(res, 409, "OPERATION_IN_PROGRESS");
        const mode = actionTarget.id === devtestWebTarget.id ? devtestExecutionMode : executionMode(actionTarget.id);
        const reply = (data: object) => send(res, 200, JSON.stringify({ ...data, executionMode: mode,
          authorizedToDeploy: false }), "application/json; charset=utf-8");
        const valid = () => session === owner && owner.devtestInstallReview === review && !req.aborted && !res.destroyed;
        devtestReviewBusy = true;
        try {
          const journal = store ??= storeFactory();
          const previous = journal.readDevtestWebConfirmation();
          if (req.url === "/web-only-oneclick/cancel") {
            if (review.confirmationId && (!previous || previous.id !== review.confirmationId ||
              !journal.cancelDevtestWebConfirmation(review.confirmationId))) return send(res, 409, "FRESH_REVIEW_REQUIRED");
            owner.devtestInstallReview = undefined;
            return reply({ state: "CANCELLED" });
          }
          const offerKey = devtestOfferKey(review.offer);
          const confirmed = review.confirmationId ? previous?.id === review.confirmationId ? previous : null
            : journal.confirmDevtestWeb(offerKey, review.sha, review.evidenceHash, actionTarget.id);
          if (!confirmed || confirmed.offerKey !== offerKey || confirmed.sha !== review.sha || confirmed.evidenceHash !== review.evidenceHash)
            return reply({ state: "BLOCKED_BEFORE_SEND", reason: "OTHER_OFFER_ALREADY_CONFIRMED" });
          let credential: string;
          try { credential = await actionCredential.acquireExisting(); } catch (error) {
            return reply({ state: "BLOCKED_BEFORE_SEND", reason: credentialError(error), confirmationRetained: true });
          }
          const check = await collectDevtestWebReview(review.offer, catalogIntegration, credential, valid,
            confirmed.sha, actionTarget.id === devtestWebTarget.id ? journal.devtestWebSupersessionForNextDispatch() : null);
          if (!valid()) return;
          const changed = check.ready ? check.evidenceHash !== confirmed.evidenceHash : check.conditionsChanged;
          if (changed) {
            journal.cancelDevtestWebConfirmation(confirmed.id);
            return reply({ state: "BLOCKED_BEFORE_SEND", reason: "CONDITIONS_CHANGED" });
          }
          if (!check.ready) return reply({ state: "BLOCKED_BEFORE_SEND", reason: check.reason, confirmationRetained: true });
          const fake = liveForTarget(actionTarget.id)?.fake;
          const sent = await dispatchConfirmedDevtestWeb(journal, confirmed.id, confirmed.sha, confirmed.evidenceHash,
            check.baseline, credential, valid, isExactShaHttpTestDouble(fake) ? fake : undefined, actionTarget.id);
          if (valid()) return reply(sent.state === "BLOCKED_BEFORE_SEND" ? { ...sent, confirmationRetained: true } : sent);
        } catch {
          if (valid()) return reply({ state: "BLOCKED_BEFORE_SEND", reason: "JOURNAL_OR_EVIDENCE_UNAVAILABLE" });
        } finally {
          if (session === owner && owner.devtestInstallReview === review) owner.devtestInstallReview = undefined;
          devtestReviewBusy = false;
        }
        return;
      }
      if (devtestWeb && (req.url === "/devtest-web-live-confirm" || req.url === "/devtest-web-install" ||
        devtestWebApprovalAction || approvalAction || intentAction || configMigration || req.url === "/oauth/devtest-config/start" ||
        session.sharedSnapshot?.targetId === "development-test" && ["/web-only-approval", "/web-only-install", "/web-only-confirm", "/web-only-oneclick/credential", "/web-only-oneclick"].includes(req.url ?? "")))
        return send(res, 403, "USE_DEVTEST_ONECLICK");
      if(apiAction){
        if(!apiController)return send(res,404,'API_SUPPORT_NOT_ENABLED');
        if(oauth?.state()!=='CONNECTED')return send(res,403,'API_RAILWAY_SESSION_REQUIRED');
        const owner=session;
        try{const reply=await apiController.handle(req.url!,'POST',req.headers,{owner,expiresAt:owner.expires,valid:()=>session===owner&&Date.now()<owner.expires&&oauth?.state()==='CONNECTED'});
          return send(res,reply.status,JSON.stringify(reply.body),'application/json; charset=utf-8');}
        catch{return send(res,409,'API_OPERATION_BLOCKED')}
      }
      if (configMigration || commercialConfigMigration) {
        const match=(configMigration??commercialConfigMigration)!, commercial=!!commercialConfigMigration;
        const owner = session, action = match[1], review = match[2];
        const inspect=commercial?oauth?.inspectCommercialMigration:oauth?.inspectDevtestMigration, stage=commercial?oauth?.stageCommercialMigration:oauth?.stageDevtestMigration, save=commercial?oauth?.saveCommercialMigration:oauth?.saveDevtestMigration;
        const valid = () => session === owner && Date.now() < owner.expires && oauth?.state() === "CONNECTED" && (commercial?oauth.commercialConfigState?.():oauth.devtestConfigState?.()) === "CONNECTED";
        if (!valid() || !inspect || !stage || !save) return send(res, 403, "RAILWAY_SESSION_REQUIRED");
        if (action === "review" ? !!review : !review) return send(res, 400, "INVALID_REQUEST");
        if (configMigrationBusy || projectCredentialsBusy || owner.sharedOneClickBusy || owner.devtestOperation || resultChecks.size) return send(res, 409, "OPERATION_IN_PROGRESS");
        configMigrationBusy = true;
        if (action !== "review") invalidateCredentialConfirmations(owner);
        try {
          const result = action === "review" ? await inspect(valid, owner.expires) : action === "stage" ? await stage(review!, valid, owner.expires) : await save(review!, valid, owner.expires);
          if (req.aborted || res.destroyed) return;
          if (!valid()) return send(res, 401, "SESSION_REQUIRED_OR_INVALID");
          return send(res, 200, JSON.stringify(result), "application/json; charset=utf-8");
        } catch (error) {
          if (!req.aborted && !res.destroyed) return send(res, 409, JSON.stringify({ state: "BLOCKED", reason: error instanceof MigrationFailure && MIGRATION_ERRORS.includes(error.code) ? error.code : "PROVIDER_UNAVAILABLE", authorizedToDeploy: false }), "application/json; charset=utf-8");
        } finally { configMigrationBusy = false; }
      }
      if (req.url === "/logout") { apiController?.revoke(); invalidate(); res.setHeader("Set-Cookie", "um_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0"); return send(res, 200, "SIGNED_OUT"); }
      if (req.url === "/devtest-project-credential/replace" || req.url === "/devtest-project-credential/remove" || req.url === "/client-project-credential/replace" || req.url === "/client-project-credential/remove" || req.url === "/commercial-project-credential/replace" || req.url === "/commercial-project-credential/remove") {
        const owner = session, control = liveForTarget(req.url?.startsWith("/commercial-")?"commercial":req.url?.startsWith("/client-") ? "client-production" : "development-test")?.projectCredentials;
        if (!control) return send(res, 403, "CREDENTIAL_UNAVAILABLE");
        if (projectCredentialsBusy || devtestReviewBusy || owner.sharedOneClickBusy || resultChecks.size > 0) return send(res, 409, "OPERATION_IN_PROGRESS");
        projectCredentialsBusy = true; invalidateCredentialConfirmations(owner);
        const abort = new AbortController(), onClose = () => abort.abort(); projectCredentialAbort = abort; res.once("close", onClose);
        try {
          if (req.url.endsWith("/replace")) await control.replace(abort.signal); else await control.remove();
          if (session !== owner || !processSession && Date.now() >= owner.expires || req.aborted || res.destroyed) return;
          if (devtestWeb && req.url.startsWith("/devtest-project-credential/")) {
            owner.devtestInstallReview = undefined;
            const journal = store ??= storeFactory(), confirmed = journal.readDevtestWebConfirmation();
            if (confirmed) journal.cancelDevtestWebConfirmation(confirmed.id);
          }
          invalidateCredentialConfirmations(owner);
          return send(res, 200, JSON.stringify({ state: req.url.endsWith("/replace") ? "REPLACED" : "REMOVED", authorizedToDeploy: false }), "application/json; charset=utf-8");
        } catch (error) { if (!req.aborted && !res.destroyed) return send(res, 403, credentialError(error)); }
        finally { if (projectCredentialAbort === abort) projectCredentialAbort = undefined; projectCredentialsBusy = false; res.removeListener("close", onClose); }
      }
      if ((req.url === "/devtest-app-session/revoke" || req.url === "/client-app-session/revoke")) {
        const liveOptions = liveForTarget(req.url.startsWith("/client-") ? "client-production" : "development-test");
        if (!liveOptions?.revokeAppSession) return send(res, 403, "SESSION_REVOCATION_UNAVAILABLE");
        if (appSessionInProgress || resultChecks.size > 0) return send(res, 409, "APPLICATION_SMOKE_IN_PROGRESS");
        const owner = session; invalidateCredentialConfirmations(owner); appSessionInProgress = true;
        try {
          const state = await Promise.resolve().then(() => liveOptions.revokeAppSession!()).catch(() => "UNKNOWN" as const);
          if (session !== owner || !processSession && Date.now() >= owner.expires) return send(res, 401, "SESSION_REQUIRED_OR_INVALID");
          return send(res, 200, JSON.stringify({ state: ["REVOKED", "NOT_CONFIGURED", "UNKNOWN"].includes(state) ? state : "UNKNOWN", authorizedToDeploy: false }), "application/json; charset=utf-8");
        } finally { appSessionInProgress = false; }
      }
      if (req.url === "/oauth/commercial-config/start") {
        const owner=session,valid=()=>session===owner&&Date.now()<owner.expires&&oauth?.state()==='CONNECTED';
        if(!valid()||!oauth?.beginCommercialConfig)return send(res,403,'RAILWAY_SESSION_REQUIRED');
        if(configMigrationBusy||projectCredentialsBusy||owner.sharedOneClickBusy||owner.devtestOperation||resultChecks.size)return send(res,409,'OPERATION_IN_PROGRESS');
        invalidateCredentialConfirmations(owner);
        try{const authorizationUrl=await oauth.beginCommercialConfig(valid);if(!valid())return send(res,401,'SESSION_REQUIRED_OR_INVALID');const t=APPROVED_READ_ONLY_TARGETS.find(t=>t.id==='commercial')!;return send(res,200,JSON.stringify({authorizationUrl,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,authorizedToDeploy:false}),'application/json; charset=utf-8');}
        catch{return send(res,503,'OAUTH_UNAVAILABLE');}
      }
      if (req.url === "/oauth/devtest-config/start") {
        const owner = session, valid = () => session === owner && Date.now() < owner.expires && oauth?.state() === "CONNECTED";
        if (!valid() || !oauth?.beginDevtestConfig) return send(res, 403, "RAILWAY_SESSION_REQUIRED");
        const state = oauth.devtestConfigState?.();
        if (state === "PENDING" || state === "CONNECTED") return send(res, 409, state === "PENDING" ? "DEVTEST_CONFIG_PENDING" : "DEVTEST_CONFIG_ALREADY_CONNECTED");
        owner.devtestWebApproval = undefined; owner.recoveryContext = undefined;
        if (owner.sharedApproval?.targetId === "development-test") invalidateShared(owner);
        try { const url = await oauth.beginDevtestConfig(valid); if (!valid()) return send(res, 401, "SESSION_REQUIRED_OR_INVALID"); const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!; return send(res, 200, JSON.stringify({ authorizationUrl: url, projectId: target.projectId, authorizedToDeploy: false }), "application/json; charset=utf-8"); }
        catch (error) { return send(res, 503, error instanceof Error && error.message === "CALLBACK_UNAVAILABLE" ? "CALLBACK_UNAVAILABLE" : "OAUTH_UNAVAILABLE"); }
      }
      if (req.url === "/web-only-oneclick/cancel") {
        const owner = session, review = owner.sharedOneClickReview, supplied = req.headers["x-update-manager-review"];
        if (!review || typeof supplied !== "string" || !/^[a-f0-9]{64}$/.test(supplied) || req.rawHeaders.filter((value, index) => index % 2 === 0 && value.toLowerCase() === "x-update-manager-review").length !== 1 || !equal(Buffer.from(supplied), Buffer.from(review.id))) return send(res, 403, "FRESH_REVIEW_REQUIRED");
        clearOneClickReview(owner);
        return send(res, 200, JSON.stringify({ state: "CANCELLED", authorizedToDeploy: false }), "application/json; charset=utf-8");
      }
      if (req.url === "/web-only-oneclick/credential") {
        if (session.sharedSnapshot?.catalog && !isLiveMode(snapshotMode(session.sharedSnapshot))) return send(res, 403, "REAL_EXECUTOR_DISABLED");
        const liveOptions = liveForTarget(session.sharedSnapshot?.targetId ?? ''), writeCredentialProvider = credentialForTarget(session.sharedSnapshot?.targetId ?? '');
        const owner = session, review = owner.sharedOneClickReview, reviewed = owner.sharedSnapshot, supplied = req.headers["x-update-manager-review"];
        if (owner.sharedOneClickBusy) return send(res, 409, "OPERATION_IN_PROGRESS");
        if (!review || !reviewed || review.snapshot !== reviewed || review.generation !== owner.sharedGeneration || !isLiveMode(snapshotMode(reviewed)) || !reviewed.reviewedEvidenceHash || typeof supplied !== "string" || !/^[a-f0-9]{64}$/.test(supplied) || req.rawHeaders.filter((value, index) => index % 2 === 0 && value.toLowerCase() === "x-update-manager-review").length !== 1 || !equal(Buffer.from(supplied), Buffer.from(review.id)) || !oauth || oauth.state() !== "CONNECTED") return send(res, 403, "FRESH_REVIEW_REQUIRED");
        if (review.credential) return send(res, 409, "FRESH_REVIEW_REQUIRED");
        owner.sharedOneClickBusy = true;
        const abort = new AbortController(), onClose = () => abort.abort(); review.credentialAbort = abort; res.once("close", onClose);
        let credential: string | undefined;
        const valid = () => session === owner && owner.sharedOneClickReview === review && owner.sharedSnapshot === reviewed && owner.sharedGeneration === review.generation && !req.aborted && !res.destroyed && Date.now() < owner.expires && oauth.state() === "CONNECTED";
        try {
          try { credential = await writeCredentialProvider!(abort.signal); }
          catch (error) {
            const code = credentialError(error);
            if (owner.sharedOneClickReview === review) clearOneClickReview(owner);
            if (!req.aborted && !res.destroyed) return send(res, 403, code);
            return;
          }
          if (typeof credential !== "string" || !/^[^\s\x00-\x1f\x7f]{1,8192}$/.test(credential)) { clearOneClickReview(owner); return send(res, 403, "CREDENTIAL_UNAVAILABLE"); }
          if (!valid()) return send(res, 409, "EVIDENCE_SUPERSEDED");
          // A preparation approval may expire while the operator enters the
          // credential. Discard it; the final confirmation can renew the same
          // operation only after the existing journal and evidence checks pass.
          if (owner.sharedApproval && Date.now() >= owner.sharedApproval.expiresAt) { owner.sharedApproval = undefined; owner.sharedLive = undefined; }
          const fresh = await refreshShared(owner, reviewed.targetId, reviewed.selection, reviewed.sha, reviewed.catalog);
          if (!isLiveMode(snapshotMode(fresh))) return send(res, 403, "REAL_EXECUTOR_DISABLED");
          const check = await inspectDevtestWebOnly(sharedInput(owner, fresh), owner.sharedApproval ? store ?? null : null);
          const allowed = new Set(["REAL_EXECUTOR_DISABLED", "OPERATOR_APPROVAL_REQUIRED", "LOCAL_INTENT_MISSING"]);
          if (!valid() || !check.evidenceHash || check.evidenceHash !== reviewed.reviewedEvidenceHash || !check.stops.every(stop => allowed.has(stop)) || owner.sharedApproval && (check.operatorApproval !== "SESSION_CONFIRMED" || check.intentState !== "PREPARED_NOT_EXECUTED")) { clearOneClickReview(owner); return send(res, 409, "PREPARATION_REVIEW_REQUIRED"); }
          fresh.reviewedEvidenceHash = check.evidenceHash; owner.sharedSnapshot = fresh; review.snapshot = fresh;
          review.credential = credential; credential = undefined;
          review.credentialExpiresAt = Math.min(Date.now() + 120_000, owner.expires,
            fresh.catalog ? catalogDeadline(fresh.targetId, fresh.selection, fresh.catalog, fresh.railwayProof) ?? 0 : Infinity);
          review.credentialTimer = setTimeout(() => { review.credential = undefined; review.credentialExpiresAt = undefined; }, Math.max(1, review.credentialExpiresAt - Date.now())); review.credentialTimer.unref();
          return send(res, 200, JSON.stringify({ state: "CREDENTIAL_COLLECTED", target: approvedWebOnlyTarget(fresh.targetId), candidateSha: fresh.sha, currentWebSha: check.currentWebSha, currentApiSha: check.currentApiSha, api: "UNCHANGED", authorizedToDeploy: false }), "application/json; charset=utf-8");
        } catch { if (owner.sharedOneClickReview === review) clearOneClickReview(owner); if (!req.aborted && !res.destroyed) return send(res, 503, "EVIDENCE_UNAVAILABLE"); }
        finally { credential = undefined; if (review.credentialAbort === abort) review.credentialAbort = undefined; owner.sharedOneClickBusy = false; res.removeListener("close", onClose); }
      }
      if (req.url === "/web-only-oneclick") {
        const liveOptions = liveForTarget(session.sharedSnapshot?.targetId ?? ''), writeCredentialProvider = credentialForTarget(session.sharedSnapshot?.targetId ?? '');
        const owner = session, reviewed = owner.sharedSnapshot, review = owner.sharedOneClickReview, supplied = req.headers["x-update-manager-review"];
        if (owner.sharedOneClickBusy) return send(res, 409, "OPERATION_IN_PROGRESS");
        if (!reviewed || !review || review.snapshot !== reviewed || review.generation !== owner.sharedGeneration || typeof supplied !== "string" || !/^[a-f0-9]{64}$/.test(supplied) || req.rawHeaders.filter((value, index) => index % 2 === 0 && value.toLowerCase() === "x-update-manager-review").length !== 1 || !equal(Buffer.from(supplied), Buffer.from(review.id)) || !reviewed.reviewedEvidenceHash || !oauth || oauth.state() !== "CONNECTED") return send(res, 403, "FRESH_REVIEW_REQUIRED");
        const mode = snapshotMode(reviewed);
        if (mode === "OFFLINE_ONLY") return send(res, 403, "REAL_EXECUTOR_DISABLED");
        const credentialDeadline = review.credentialExpiresAt ?? 0;
        let credential = isLiveMode(mode) && Date.now() < credentialDeadline ? review.credential : undefined;
        clearOneClickReview(owner);
        if (isLiveMode(mode) && !credential) return send(res, 403, "CREDENTIAL_UNAVAILABLE");
        owner.sharedOneClickBusy = true;
        const abort = new AbortController(), onClose = () => abort.abort(); projectCredentialAbort = abort; res.once("close", onClose);
        try {
          let generation = owner.sharedGeneration;
          if (owner.sharedApproval && Date.now() >= owner.sharedApproval.expiresAt) {
            invalidateShared(owner); generation = owner.sharedGeneration; owner.sharedSnapshot = reviewed;
          }
          if (!owner.sharedApproval) {
            const prepared = await prepareShared(owner, reviewed, generation, () => !req.aborted && !res.destroyed && !abort.signal.aborted && (!isLiveMode(mode) || !!credential && Date.now() < credentialDeadline), isLiveMode(mode) ? () => liveOptions!.projectCredentialCheck!(credential!, abort.signal) : undefined);
            if (req.aborted || res.destroyed) return;
            if ("code" in prepared) return send(res, prepared.status, prepared.code);
          } else {
            const fresh = await refreshShared(owner, reviewed.targetId, reviewed.selection, reviewed.sha, reviewed.catalog);
            const check = await inspectDevtestWebOnly(sharedInput(owner, fresh), store ?? null);
            if (session !== owner || owner.sharedSnapshot !== reviewed || owner.sharedGeneration !== generation || !check.evidenceHash || check.evidenceHash !== reviewed.reviewedEvidenceHash || check.operatorApproval !== "SESSION_CONFIRMED" || check.intentState !== "PREPARED_NOT_EXECUTED" || check.stops.some(stop => stop !== "REAL_EXECUTOR_DISABLED")) return send(res, 409, "PREPARATION_REVIEW_REQUIRED");
            if (isLiveMode(mode)) {
              try { await liveOptions!.projectCredentialCheck!(credential!, abort.signal); } catch (error) { return send(res, 403, credentialError(error)); }
              if (session !== owner || owner.sharedSnapshot !== reviewed || owner.sharedGeneration !== generation || abort.signal.aborted || Date.now() >= credentialDeadline || Date.now() >= owner.expires || oauth.state() !== "CONNECTED") return send(res, 409, "EVIDENCE_SUPERSEDED");
            }
            fresh.reviewedEvidenceHash = check.evidenceHash; owner.sharedSnapshot = fresh;
          }
          const approval = owner.sharedApproval, snapshot = owner.sharedSnapshot;
          if (!approval || !snapshot || !store) return send(res, 403, "FRESH_REVIEW_REQUIRED");
          const valid = () => session === owner && owner.sharedApproval === approval && owner.sharedGeneration === approval.generation && !req.aborted && !res.destroyed && Date.now() < owner.expires && Date.now() < approval.expiresAt && (!isLiveMode(mode) || Date.now() < credentialDeadline) && oauth.state() === "CONNECTED";
          const refresh = async () => { if (!valid()) throw Error("SESSION_UNAVAILABLE"); const result = await refreshShared(owner, approval.targetId, approval.selection, approval.sha, approval.catalog); if (!valid() || snapshotMode(result) !== mode) throw Error("SESSION_UNAVAILABLE"); return result; };
          const confirmation = await confirmDevtestWebInstall(sharedInput(owner, snapshot), store, refresh);
          if (!confirmation || !valid()) return send(res, 403, "CONFIRMATION_BLOCKED");
          const credentials = async () => { if (!credential || !valid()) throw Error("CREDENTIALS_DISCONNECTED"); return credential; };
          const result = await executeDevtestWebOnly(sharedInput(owner, snapshot), store, refresh, credentials, confirmation.capability, liveOptions);
          if (session === owner && "state" in result && (result.state === "DISPATCH_RECORDED" || result.state === "RECONCILIATION_REQUIRED")) owner.sharedOperation = approval;
          return send(res, "state" in result ? 202 : 403, JSON.stringify({ ...result, operationId: "state" in result ? approval.intentId : null, executionMode: mode }), "application/json; charset=utf-8");
        } catch { return send(res, 503, "EVIDENCE_UNAVAILABLE"); }
        finally { credential = undefined; if (projectCredentialAbort === abort) projectCredentialAbort = undefined; res.removeListener("close", onClose); owner.sharedOneClickBusy = false; }
      }
      if (req.url === "/web-only-approval") {
        if (session.sharedSnapshot?.catalog || session.sharedApproval?.catalog) return send(res, 403, "REAL_EXECUTOR_DISABLED");
        const liveOptions = liveForTarget(session.sharedSnapshot?.targetId ?? ''), writeCredentialProvider = credentialForTarget(session.sharedSnapshot?.targetId ?? '');
        const owner = session, reviewed = owner.sharedSnapshot, generation = owner.sharedGeneration;
        if (owner.sharedOneClickBusy) return send(res, 409, "OPERATION_IN_PROGRESS");
        if (!reviewed) return send(res, 403, "FRESH_REVIEW_REQUIRED");
        const mode = executionMode(reviewed.targetId), abort = new AbortController(), onClose = () => abort.abort();
        let credential: string | undefined, deadline = 0;
        owner.sharedOneClickBusy = true; projectCredentialAbort = abort; res.once("close", onClose);
        try {
          if (isLiveMode(mode)) {
            try { credential = await writeCredentialProvider!(abort.signal); } catch (error) { if (!req.aborted && !res.destroyed) return send(res, 403, credentialError(error)); return; }
            deadline = Math.min(Date.now() + 120_000, owner.expires);
          }
          const valid = () => !req.aborted && !res.destroyed && !abort.signal.aborted && (!isLiveMode(mode) || !!credential && Date.now() < deadline);
          if (!valid()) return send(res, 409, "EVIDENCE_SUPERSEDED");
          const result = await prepareShared(owner, reviewed, generation, valid, isLiveMode(mode) ? () => liveOptions!.projectCredentialCheck!(credential!, abort.signal) : undefined);
          if (req.aborted || res.destroyed) return;
          if ("code" in result) return send(res, result.status, result.code);
          return send(res, 200, JSON.stringify({ state: result.operation.state, scope: "WEB_ONLY", targetId: result.operation.targetId, candidateSha: reviewed.sha, api: "UNCHANGED", renewedExistingPreparation: result.renewed, authorizedToDeploy: false }), "application/json; charset=utf-8");
        } finally { credential = undefined; if (projectCredentialAbort === abort) projectCredentialAbort = undefined; res.removeListener("close", onClose); owner.sharedOneClickBusy = false; }
      }
      if (req.url === "/web-only-confirm" || req.url === "/web-only-install") {
        if (session.sharedSnapshot?.catalog || session.sharedApproval?.catalog) return send(res, 403, "REAL_EXECUTOR_DISABLED");
        const liveOptions = liveForTarget(session.sharedSnapshot?.targetId ?? ''), writeCredentialProvider = credentialForTarget(session.sharedSnapshot?.targetId ?? '');
        const owner = session, approval = owner.sharedApproval, snapshot = owner.sharedSnapshot;
        if (owner.sharedOneClickBusy) return send(res, 409, "OPERATION_IN_PROGRESS");
        if (!approval || !snapshot || owner.sharedGeneration !== approval.generation || Date.now() >= approval.expiresAt || oauth?.state() !== "CONNECTED") return send(res, 403, "APPROVAL_INACTIVE");
        const mode = executionMode(approval.targetId);
        if (mode === "OFFLINE_ONLY") return send(res, 403, "REAL_EXECUTOR_DISABLED");
        const valid = () => session === owner && owner.sharedApproval === approval && owner.sharedGeneration === approval.generation && !req.aborted && !res.destroyed && Date.now() < owner.expires && Date.now() < approval.expiresAt && oauth?.state() === "CONNECTED";
        const refresh = async () => { if (!valid()) throw Error("SESSION_UNAVAILABLE"); const result = await refreshShared(owner, approval.targetId, approval.selection, approval.sha); if (!valid()) throw Error("SESSION_UNAVAILABLE"); return result; };
        owner.sharedOneClickBusy = true;
        const abort = new AbortController(), onClose = () => abort.abort(); projectCredentialAbort = abort; res.once("close", onClose);
        let credential: string | undefined;
        try {
        if (req.url === "/web-only-confirm") {
        if (session.sharedSnapshot?.catalog || session.sharedApproval?.catalog) return send(res, 403, "REAL_EXECUTOR_DISABLED");
          if (owner.sharedLive && owner.sharedLive.expiresAt > Date.now()) return send(res, 409, "CONFIRMATION_ALREADY_EXISTS");
          const confirmation = await confirmDevtestWebInstall(sharedInput(owner, snapshot), store ?? null, refresh);
          if (!confirmation || !valid()) return send(res, 403, "CONFIRMATION_BLOCKED");
          owner.sharedLive = { ...confirmation, approval };
          return send(res, 200, JSON.stringify({ state: mode === "OFFLINE_TEST_FAKE" ? "OFFLINE_INSTALL_CONFIRMED" : "LIVE_INSTALL_CONFIRMED", executionMode: mode, authorizedToDeploy: false }), "application/json; charset=utf-8");
        }
        const live = owner.sharedLive; owner.sharedLive = undefined;
        if (isLiveMode(mode)) {
          if (!live || live.approval !== approval || Date.now() >= live.expiresAt || !valid()) return send(res, 403, "CONFIRMATION_BLOCKED");
          try { credential = await (liveOptions!.projectCredentials?.acquireExisting ?? writeCredentialProvider!)(abort.signal); await liveOptions!.projectCredentialCheck!(credential, abort.signal); }
          catch (error) { if (!req.aborted && !res.destroyed) return send(res, 403, credentialError(error)); return; }
          if (!valid() || abort.signal.aborted || Date.now() >= live.expiresAt) return send(res, 403, "CONFIRMATION_BLOCKED");
        }
        const credentials = async () => { if (!credential || !valid()) throw Error("CREDENTIALS_DISCONNECTED"); return credential; };
        const result = await executeDevtestWebOnly(sharedInput(owner, snapshot), store ?? null, refresh, credentials, live?.approval === approval ? live.capability : undefined, liveOptions);
        if (session === owner && "state" in result && (result.state === "DISPATCH_RECORDED" || result.state === "RECONCILIATION_REQUIRED")) owner.sharedOperation = approval;
        return send(res, result.outcome === "BLOCKED" ? 403 : 202, JSON.stringify({ ...result, operationId: "state" in result ? approval.intentId : null, executionMode: mode }), "application/json; charset=utf-8");
        } finally { credential = undefined; if (projectCredentialAbort === abort) projectCredentialAbort = undefined; res.removeListener("close", onClose); owner.sharedOneClickBusy = false; }
      }
      if (sharedReview) {
        const owner = session, review = owner.sharedReview, previous = owner.sharedOperation;
        if (resultChecks.has(sharedReview[1]!)) return send(res, 409, "RESULT_CHECK_IN_PROGRESS");
        if (!review || review.intentId !== sharedReview[1] || !devtestResult && (!oauth || oauth.state() !== "CONNECTED")) return send(res, 403, "RECONCILIATION_REVIEW_REQUIRED");
        const snapshot = pendingReader(), operation = snapshot.status === "AVAILABLE" ? snapshot.operations.find(item => item.id === review.intentId) : undefined;
        if (!operation || operation.targetId !== review.targetId || !["DISPATCH_RECORDED", "RECONCILIATION_REQUIRED"].includes(operation.state)) return send(res, 409, "RECONCILIATION_REQUIRED");
        const sessionBound = !!(review.sessionBound && previous && previous.intentId === operation.id && previous.targetId === review.targetId && previous.sha === operation.sha);
        try {
          store ??= storeFactory(); if (!store.supportsSharedWebOnly()) return send(res, 409, "JOURNAL_UPGRADE_REQUIRED");
          const current = () => session === owner && owner.sharedReview === review && (devtestResult || Date.now() < owner.expires && oauth?.state() === "CONNECTED");
          const capability = bindDevtestReconciliationReview(review.report, review.intentId, review.baseline, current, sessionBound);
          if (!capability || !current()) return send(res, 403, "RECONCILIATION_EVIDENCE_REQUIRED");
          const result = store.recordWebOnlyReconciliation(capability); owner.sharedReview = undefined;
          if (result.state !== "RECONCILIATION_REQUIRED") { owner.sharedApproval = undefined; owner.sharedOperation = undefined; owner.sharedLive = undefined; }
          return send(res, 200, JSON.stringify(result), "application/json; charset=utf-8");
        } catch { return send(res, 409, "RECONCILIATION_BLOCKED"); }
      }
      if (devtestReconciliationAction) {
        const owner=session, review=owner.devtestReview, approval=owner.devtestOperation ?? owner.devtestWebApproval;
        if (!review || review.intentId!==devtestReconciliationAction[1] || !oauth || oauth.state()!=="CONNECTED") return send(res,403,"RECONCILIATION_REVIEW_REQUIRED");
        const snapshot=pendingReader(), operation=snapshot.status==="AVAILABLE" ? snapshot.operations.find(item=>item.id===review.intentId) : undefined;
        if (!operation || operation.state!=="RECONCILIATION_REQUIRED" || !operation.baseline || !operation.dispatchAt) return send(res,409,"RECONCILIATION_REQUIRED");
        const sessionBound=!!(review.sessionBound && approval && approval.intentId===operation.id && approval.sha===operation.sha && approval.apiSha===review.baseline.apiSha && approval.apiId===review.baseline.apiDeploymentId && approval.webSha===review.baseline.webSha && approval.webId===review.baseline.webDeploymentId);
        try {
          store ??= storeFactory(); if(!store.supportsAuditedReconciliation()) return send(res,409,"JOURNAL_AUDIT_UPGRADE_REQUIRED");
          const current=()=>session===owner && owner.devtestReview===review && owner.githubGeneration===review.githubGeneration && owner.railwayGeneration===review.railwayGeneration && Date.now()<owner.expires && oauth.state()==="CONNECTED";
          const capability=bindDevtestReconciliationReview(review.report,review.intentId,review.baseline,current,sessionBound);
          if(!capability || !current())return send(res,403,"RECONCILIATION_EVIDENCE_REQUIRED");
          const result=store.recordDevtestWebReconciliation(capability);owner.devtestReview=undefined;
          if(result.state!=="RECONCILIATION_REQUIRED"){owner.devtestWebApproval=undefined;owner.devtestOperation=undefined;owner.devtestLive=undefined;}
          return send(res,200,JSON.stringify(result),"application/json; charset=utf-8");
        } catch { return send(res,409,"RECONCILIATION_BLOCKED"); }
      }
      if (req.url === "/devtest-web-approval/invalidate") { session.devtestWebApproval = undefined; session.devtestLive = undefined; if (session.sharedApproval?.targetId === "development-test") invalidateShared(session); return send(res, 200, JSON.stringify({ state: "INVALIDATED", authorizedToDeploy: false }), "application/json; charset=utf-8"); }
      if (devtestWebApprovalAction) {
        const owner = session, candidate = devtestWebApprovalAction[1]!, gh = owner.github, rail = owner.railway, githubProof = owner.githubProof, railwayProof = owner.railwayProof, gg = owner.githubGeneration, rg = owner.railwayGeneration;
        if (owner.devtestWebApproval) return send(res, 409, "APPROVAL_ALREADY_RECORDED");
        const check = await inspectDevtestWebOnly(webCoordinatorInput(owner, candidate), null);
        if (session !== owner || Date.now() >= owner.expires) return send(res, 401, "SESSION_REQUIRED_OR_INVALID");
        if (owner.githubGeneration !== gg || owner.railwayGeneration !== rg || owner.githubProof !== githubProof || owner.railwayProof !== railwayProof || owner.github !== gh || owner.railway !== rail || owner.devtestWebApproval || oauth?.state() !== "CONNECTED") return send(res, 409, "EVIDENCE_SUPERSEDED");
        const selection = owner.githubSelection ?? "source", allowed = new Set(["REAL_EXECUTOR_DISABLED", "OPERATOR_APPROVAL_REQUIRED", "LOCAL_INTENT_MISSING"]), ref = approvedGitHubRef("development-test", selection);
        const expiresAt = Math.min(Date.now() + 120000, owner.expires, check.approvalDeadline ?? 0);
        if (!gh || !rail || !ref || gh.sha !== candidate || !check.evidenceHash || !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now() || Date.parse(gh.expiresAt) <= Date.now() || Date.parse(rail.expiresAt) <= Date.now() || !check.stops.every(stop => allowed.has(stop))) return send(res, 403, "SAFETY_EVIDENCE_REQUIRED");
        try {
          store ??= storeFactory();
          if (!store.supportsAuditedReconciliation()) return send(res,409,"JOURNAL_AUDIT_UPGRADE_REQUIRED");
          const operation = store.recordDevtestWebOperation(candidate, expiresAt, check.evidenceHash, Date.now(), { apiSha: rail.apiSha, apiDeploymentId: rail.apiId, webSha: rail.webSha, webDeploymentId: rail.webId });
          if (session !== owner || Date.now() >= owner.expires || Date.now() >= expiresAt || owner.githubGeneration !== gg || owner.railwayGeneration !== rg || owner.githubProof !== githubProof || owner.railwayProof !== railwayProof || oauth?.state() !== "CONNECTED") return send(res, 409, "PREPARATION_REVIEW_REQUIRED");
          owner.devtestWebApproval = { id: operation.approvalId, intentId: operation.intentId, sha: candidate, expiresAt, evidenceHash: check.evidenceHash, apiSha: rail.apiSha, webSha: rail.webSha, apiId: rail.apiId, webId: rail.webId, ref, selection };
          return send(res, 200, JSON.stringify({ state: operation.state, scope: "WEB_ONLY", candidateSha: candidate, expiresAt: new Date(expiresAt).toISOString(), persisted: true, api: "UNCHANGED", authorizedToDeploy: false }), "application/json; charset=utf-8");
        } catch { owner.devtestWebApproval = undefined; return send(res, 409, "INTENT_BLOCKED_RECONCILIATION_REQUIRED"); }
      }
      if (req.url === "/devtest-web-live-confirm" || req.url === "/devtest-web-install") {
        const owner = session, approval = owner.devtestWebApproval;
        if (!approval || Date.now() >= approval.expiresAt || oauth?.state() !== "CONNECTED") return send(res, 403, "APPROVAL_INACTIVE");
        // Compatibility endpoints may exercise only a sealed test double. A
        // browser request must never connect a real write credential here.
        if (!liveOptions?.enabled || !writeCredentialProvider || !isExactShaHttpTestDouble(liveOptions.fake)) return send(res, 403, JSON.stringify({ reason: "REAL_EXECUTOR_DISABLED", networkRequest: "NOT_SENT", authorizedToDeploy: false }), "application/json; charset=utf-8");
        const valid = () => session === owner && owner.devtestWebApproval === approval && !req.aborted && !res.destroyed && Date.now() < owner.expires && Date.now() < approval.expiresAt && oauth?.state() === "CONNECTED";
        const refresh = async () => {
          if (!valid() || !oauth) throw Error("SESSION_UNAVAILABLE");
          const [githubProof, railwayProof] = await Promise.all([readVerifiedGitHubCandidate("development-test", approval.selection), oauth.read("development-test", valid, owner.expires)]);
          if (!valid()) throw Error("SESSION_UNAVAILABLE");
          const [localObservation, history, settings, diff, smoke, savedConfiguration] = await Promise.all([collectKnownDevtestChecksum(), oauth.readWebHistory ? oauth.readWebHistory(valid, owner.expires).catch(() => null) : Promise.resolve(null), oauth.readWebSettings ? oauth.readWebSettings(valid, owner.expires).catch(() => null) : Promise.resolve(null), Promise.resolve().then(() => readVerifiedDevtestWebDiff(githubProof, railwayProof, approval.selection, owner.expires, valid)).catch(() => null), Promise.resolve().then(() => collectDevtestWebSmoke()).catch(() => null), oauth.readSavedDevtestConfiguration ? oauth.readSavedDevtestConfiguration(valid, owner.expires).catch(() => null) : Promise.resolve(null)]);
          const afterRailway = smoke?.status === "PUBLIC_WEB_SMOKE_OK" && valid() ? await oauth.read("development-test", valid, owner.expires).catch(() => null) : null;
          if (!valid()) throw Error("SESSION_UNAVAILABLE");
          return { githubProof, railwayProof, localObservation, recoveryContext: { github: githubProof, railway: railwayProof, diff, history, settings, savedConfiguration, smoke, afterRailway, selection: approval.selection, sessionExpiresAt: owner.expires, sessionConnected: true } };
        };
        if (req.url === "/devtest-web-live-confirm") {
          if (owner.devtestLive && owner.devtestLive.expiresAt > Date.now()) return send(res, 409, "LIVE_CONFIRMATION_ALREADY_EXISTS");
          const confirmation = await confirmDevtestWebInstall(webCoordinatorInput(owner, approval.sha), store ?? null, refresh);
          if (!confirmation || !valid()) return send(res, 403, "LIVE_CONFIRMATION_BLOCKED");
          owner.devtestLive = { ...confirmation, approval };
          return send(res, 200, JSON.stringify({ state: "LIVE_INSTALL_CONFIRMED", expiresAt: new Date(confirmation.expiresAt).toISOString(), authorizedToDeploy: false }), "application/json; charset=utf-8");
        }
        const live = owner.devtestLive; owner.devtestLive = undefined;
        const result = await executeDevtestWebOnly(webCoordinatorInput(owner, approval.sha), store ?? null, refresh, writeCredentialProvider, live?.approval === approval ? live.capability : undefined, liveOptions);
        if (session===owner && "state" in result && result.state==="RECONCILIATION_REQUIRED") owner.devtestOperation=approval;
        return send(res, result.outcome === "BLOCKED" ? 403 : 202, JSON.stringify(result), "application/json; charset=utf-8");
      }
      if (req.url === "/client-web-approval/invalidate") { session.clientWebApproval = undefined; if (session.sharedApproval?.targetId === "client-production") invalidateShared(session); return send(res, 200, JSON.stringify({ state: "INVALIDATED", authorizedToDeploy: false }), "application/json; charset=utf-8"); }
      if (clientApproval) {
        const owner = session, selection = clientApproval[3] ?? "source", snapshot = clientWebSnapshot(owner, clientApproval[1]!, clientApproval[2]!, selection);
        if (!snapshot || snapshot.expiresAt <= Date.now()) { owner.clientWebApproval = undefined; return send(res, 403, "FRESH_TARGET_EVIDENCE_REQUIRED"); }
        try { store ??= storeFactory(); const result = store.recordClientWebApproval(clientApproval[2]!, snapshot.expiresAt, snapshot.evidenceHash); owner.clientWebApproval = { id: result.id, sha: result.sha, source: clientApproval[1]!, selection, expiresAt: snapshot.expiresAt, evidenceHash: snapshot.evidenceHash }; return send(res, 200, JSON.stringify({ ...result, provenance: snapshot.provenance, releaseVerdict: "BLOCKED" }), "application/json; charset=utf-8"); }
        catch { owner.clientWebApproval = undefined; return send(res, 503, "APPROVAL_STORE_UNAVAILABLE"); }
      }
      if (clientIntent) {
        const owner = session, approval = owner.clientWebApproval, selection = clientIntent[4] ?? "source", snapshot = clientWebSnapshot(owner, clientIntent[1]!, clientIntent[2]!, selection);
        if (!approval || !snapshot || approval.id !== clientIntent[3] || approval.sha !== clientIntent[2] || approval.source !== clientIntent[1] || approval.selection !== selection || approval.expiresAt <= Date.now() || snapshot.expiresAt !== approval.expiresAt || snapshot.evidenceHash !== approval.evidenceHash) { owner.clientWebApproval = undefined; return send(res, 403, "APPROVAL_INACTIVE_OR_EVIDENCE_CHANGED"); }
        try { store ??= storeFactory(); const result = store.recordClientWebIntent(approval.id, approval.sha, approval.evidenceHash, approval.expiresAt); owner.clientWebApproval = undefined; return send(res, 200, JSON.stringify(result), "application/json; charset=utf-8"); }
        catch { owner.clientWebApproval = undefined; return send(res, 409, "INTENT_BLOCKED_RECONCILIATION_REQUIRED"); }
      }
      if (req.url === "/devtest-approval/invalidate") { session.approval = undefined; return send(res, 200, JSON.stringify({ state: "INVALIDATED", authorizedToDeploy: false }), "application/json; charset=utf-8"); }
      if (approvalAction) {
        const gh = session.github, railway = session.railway, now = Date.now();
        if (!gh || gh.sha !== approvalAction[1] || !railway || Date.parse(gh.expiresAt) <= now || Date.parse(railway.expiresAt) <= now || oauth?.state() !== "CONNECTED") { session.approval = undefined; return send(res, 403, "FRESH_EVIDENCE_REQUIRED"); }
        try { store ??= storeFactory(); const expires = Math.min(session.expires, Date.parse(gh.expiresAt), Date.parse(railway.expiresAt)); const hash = createHash("sha256").update(JSON.stringify({ github: gh, railway })).digest("hex"); const result = store.recordApproval(approvalAction[1]!, expires, hash, now); session.approval = { id: result.id, sha: result.sha, expiresAt: expires, evidenceHash: hash }; return send(res, 200, JSON.stringify({ ...result, releaseVerdict: "BLOCKED" }), "application/json; charset=utf-8"); }
        catch { session.approval = undefined; return send(res, 503, "APPROVAL_STORE_UNAVAILABLE"); }
      }
      if (intentAction) {
        const owner = session, approval = owner.approval;
        if (!approval || approval.id !== intentAction[2] || approval.sha !== intentAction[1] || approval.expiresAt <= Date.now() || oauth?.state() !== "CONNECTED" || !session.github || !session.railway || createHash("sha256").update(JSON.stringify({ github: session.github, railway: session.railway })).digest("hex") !== approval.evidenceHash) { session.approval = undefined; return send(res, 403, "APPROVAL_INACTIVE"); }
        try { const before = coordinatorInput(owner, approval.sha), check = await inspectDevtestExecution(before, store ?? null), after = coordinatorInput(owner, approval.sha); if (session !== owner || owner.approval !== approval || Date.now() >= approval.expiresAt || oauth?.state() !== "CONNECTED" || check.evidence.github !== "VERIFIED" || check.evidence.railway !== "VERIFIED" || !after.githubProof || !after.railwayProof || after.githubProof !== before.githubProof || after.railwayProof !== before.railwayProof || !owner.github || !owner.railway || Date.parse(owner.github.expiresAt) <= Date.now() || Date.parse(owner.railway.expiresAt) <= Date.now() || createHash("sha256").update(JSON.stringify({ github: owner.github, railway: owner.railway })).digest("hex") !== approval.evidenceHash) { owner.approval = undefined; return send(res, 403, "FRESH_EVIDENCE_REQUIRED"); } store ??= storeFactory(); const result=store.recordIntent(approval.id, approval.sha, approval.evidenceHash, approval.expiresAt); owner.intentId=result.id; return send(res, 200, JSON.stringify(result), "application/json; charset=utf-8"); }
        catch { return send(res, 409, "INTENT_BLOCKED_RECONCILIATION_REQUIRED"); }
      }
      const owner = session;
      // A new OAuth flow must not revive observations from a prior Railway session.
      owner.releaseRailway = {}; owner.releaseRailwayGeneration ??= {};
      for (const id of Object.keys(owner.releaseRailwayGeneration)) owner.releaseRailwayGeneration[id]!++;
      owner.railwayGeneration++; owner.railway = undefined; owner.railwayProof = undefined; owner.approval = undefined; owner.devtestWebApproval = undefined; owner.clientWebApproval = undefined; owner.intentId = undefined; owner.sharedApproval = undefined; owner.sharedLive = undefined; owner.sharedSnapshot = undefined; owner.sharedGeneration = (owner.sharedGeneration ?? 0) + 1;
      try { const url = await oauth!.begin(() => session === owner && Date.now() < owner.expires); if (session !== owner || Date.now() >= owner.expires) { oauth!.close(); return send(res, 401, "UNAUTHORIZED"); } return send(res, 200, JSON.stringify({ authorizationUrl: url, authorizedToDeploy: false }), "application/json; charset=utf-8"); }
      catch { return send(res, 503, "OAUTH_UNAVAILABLE"); }
    }
    if (req.url === "/oauth/status" && oauth) {
      const owner = session, legacyValid = () => session === owner && Date.now() < owner.expires;
      const valid = () => session === owner && (processSession || legacyValid());
      if (oauth.ensure && legacyValid()) await oauth.ensure(legacyValid).catch(() => {});
      if (!valid() || req.aborted || res.destroyed) return send(res, 401, "SESSION_REQUIRED_OR_INVALID");
      return send(res, 200, JSON.stringify({ state: oauth.state(), authorizedToDeploy: false }), "application/json; charset=utf-8");
    }
    if(req.url==='/oauth/commercial-config/status'&&oauth?.commercialConfigState){
      const reason=oauth.commercialConfigDiagnostic?.(),allowed=['COMMERCIAL_GRANTED','COMMERCIAL_NOT_GRANTED','INSUFFICIENT_PERMISSION','TOKEN_UNAUTHENTICATED','API_ERROR','INVALID_RESPONSE'];
      return send(res,200,JSON.stringify({state:oauth.commercialConfigState(),diagnostic:reason&&allowed.includes(reason)?reason:null,authorizedToDeploy:false}),'application/json; charset=utf-8');
    }
    if (req.url === "/oauth/devtest-config/status" && oauth?.devtestConfigState) {
      const state = oauth.devtestConfigState(), reason = oauth.devtestConfigDiagnostic?.();
      const diagnostic = reason && DEVTEST_GRANT_STATUSES.includes(reason) ? reason : null;
      const failure = oauth.devtestConfigFailure?.();
      const expiry = oauth.devtestConfigExpiresAt?.();
      const expiresAt = expiry && Number.isFinite(expiry) && expiry > Date.now() ? new Date(Math.min(expiry, session.expires)).toISOString() : null;
      return send(res, 200, JSON.stringify({ state, diagnostic, failure: failure && OAUTH_DIAGNOSTICS.includes(failure) ? failure : null, expiresAt, authorizedToDeploy: false }), "application/json; charset=utf-8");
    }
    if (req.url === "/oauth/devtest-config/check" && oauth?.devtestConfigState && (oauth.readWebSettings || oauth.readSavedDevtestConfiguration)) {
      const owner = session, valid = () => session === owner && Date.now() < owner.expires && oauth.state() === "CONNECTED" && oauth.devtestConfigState!() === "CONNECTED";
      if (!valid()) return send(res, 403, "RAILWAY_SESSION_REQUIRED");
      if (oauth.readSavedDevtestConfiguration) {
        if (configMigrationBusy || owner.sharedOneClickBusy || owner.devtestOperation || resultChecks.size) return send(res, 409, "OPERATION_IN_PROGRESS");
        configMigrationBusy = true;
        try {
          const saved = await oauth.readSavedDevtestConfiguration(valid, owner.expires).catch(() => null);
          if (!valid()) return send(res, 403, "RAILWAY_SESSION_REQUIRED");
          // Only the session-bound, sanitized projection can be displayed.
          return send(res, 200, JSON.stringify({ savedConfiguration: isTrustedBrowserSavedConfiguration(saved) ? saved : null, authorizedToDeploy: false }), "application/json; charset=utf-8");
        } finally { configMigrationBusy = false; }
      }
      const evidence = await oauth.readWebSettings!(valid, owner.expires).catch(() => null) as Record<string, unknown> | null;
      if (!valid()) return send(res, 403, "RAILWAY_SESSION_REQUIRED");
      const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!, start = Date.parse(String(evidence?.observedAt)), end = Date.parse(String(evidence?.expiresAt)), reviewEnd = Date.parse(String(evidence?.reviewExpiresAt));
      const match = !!(evidence && isTrustedBrowserWebSettings(evidence) && evidence.targetId === target.id && evidence.projectId === target.projectId && evidence.environmentId === target.environmentId && evidence.serviceId === target.webServiceId && evidence.scope === "SERVICE_SETTINGS_AND_VERIFIED_OVERRIDE" && evidence.dockerfileOverride === "VERIFIED_EXPECTED" && typeof evidence.overrideDeploymentId === "string" && typeof evidence.overrideDeploymentSha === "string" && Number.isFinite(start) && Number.isFinite(end) && Number.isFinite(reviewEnd) && start <= Date.now() && end > Date.now() && end > start && end - start <= 30000 && reviewEnd >= end && reviewEnd - start <= 300000 && reviewEnd <= owner.expires);
      // A separate, strictly sanitized projection is display-only even when
      // the override is UNKNOWN. Never return provider JSON or arbitrary text.
      const trusted = !!(evidence && isTrustedBrowserWebSettings(evidence) && evidence.targetId === target.id && evidence.projectId === target.projectId && evidence.environmentId === target.environmentId && evidence.serviceId === target.webServiceId && evidence.source === "RAILWAY_OAUTH" && evidence.provenance === "VERIFIED" && evidence.authorizedToDeploy === false && evidence.effectiveDeploymentConfiguration === "UNKNOWN" && ["SERVICE_SETTINGS_ONLY", "SERVICE_SETTINGS_AND_VERIFIED_OVERRIDE"].includes(String(evidence.scope)) && Number.isFinite(start) && Number.isFinite(end) && Number.isFinite(reviewEnd) && start <= Date.now() && end > Date.now() && end > start && end - start <= 30000 && reviewEnd >= end && reviewEnd - start <= 300000 && reviewEnd <= owner.expires);
      const raw = trusted && evidence!.deploymentEvidence && typeof evidence!.deploymentEvidence === "object" && !Array.isArray(evidence!.deploymentEvidence) ? evidence!.deploymentEvidence as Record<string, any> : null;
      const category = (value: unknown, allowed: readonly string[], fallback: string) => typeof value === "string" && allowed.includes(value) ? value : fallback;
      const bound = !!(raw && raw.status === "OBSERVED" && raw.readStatus === "OBSERVED" && raw.metadata === "SOURCE_SHA_BOUND" && typeof raw.deploymentId === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(raw.deploymentId) && typeof raw.deploymentSha === "string" && /^[a-f0-9]{40}$/.test(raw.deploymentSha));
      const fieldNames = ["builder", "dockerfilePath", "buildCommand", "rootDirectory", "startCommand", "preDeployCommand", "healthcheckPath", "healthcheckTimeout", "restartPolicyType", "restartPolicyMaxRetries"] as const;
      const manifestFields = Object.fromEntries(fieldNames.map(name => [name, category(raw?.manifestFields?.[name], ["PRESENT", "NULL", "NOT_PROVIDED", "UNREADABLE"], "UNREADABLE")]));
      const staged = evidence?.configFile === "UNSET" && evidence?.stagedChanges === "UNKNOWN" ? "UNKNOWN" : category(raw?.stagedChanges, ["NONE", "PRESENT", "UNKNOWN"], "UNKNOWN");
      const fileEvidence = category(raw?.fileEvidence, ["BOUND", "NOT_PROVIDED", "NOT_BOUND", "UNREADABLE"], "UNREADABLE");
      const diagnostic = trusted ? {
        source: "RAILWAY_OAUTH", targetId: target.id,
        observedAt: new Date(start).toISOString(), expiresAt: new Date(end).toISOString(), reviewExpiresAt: new Date(reviewEnd).toISOString(),
        readStatus: raw ? category(raw.readStatus, ["OBSERVED", "ACCESS_DENIED", "READ_FAILED", "INVALID_RESPONSE", "TARGET_UNVERIFIED", "TIMEOUT", "HTTP_ERROR", "RESPONSE_TOO_LARGE", "INVALID_JSON"], "READ_FAILED") : "NOT_ATTEMPTED",
        httpStatus: raw?.readStatus === "HTTP_ERROR" && Number.isInteger(raw?.httpStatus) && raw.httpStatus >= 300 && raw.httpStatus <= 599 ? raw.httpStatus : null,
        deploymentBound: bound, deploymentId: bound ? raw!.deploymentId : null, deploymentSha: bound ? raw!.deploymentSha : null,
        metadataPresence: category(raw?.metadataPresence, ["PRESENT", "NOT_PROVIDED", "UNREADABLE"], "UNREADABLE"),
        manifestPresence: category(raw?.manifestPresence, ["PRESENT", "NOT_PROVIDED", "UNREADABLE"], "UNREADABLE"), manifestFields,
        fileEvidence: fileEvidence === "BOUND" && !bound ? "UNREADABLE" : fileEvidence,
        fileManifestPresence: bound && fileEvidence === "BOUND" ? category(raw?.fileManifestPresence, ["HAS_ENTRIES", "EMPTY", "UNREADABLE"], "UNREADABLE") : "UNREADABLE",
        configFile: bound ? category(raw?.configFile, ["ACTIVE_LEGACY_FILE", "ACTIVE_NO_FILE", "ACTIVE_OTHER_FILE", "UNKNOWN"], "UNKNOWN") : "UNKNOWN",
        snapshot: category(raw?.snapshot, ["IDENTIFIER_ONLY", "UNKNOWN"], "UNKNOWN"), stagedChanges: staged,
        sufficiency: category(raw?.sufficiency, ["INCOMPLETE", "UNVERIFIED", "UNREADABLE"], "UNREADABLE"), effectiveDeploymentConfiguration: "UNKNOWN", authorizedToDeploy: false,
      } : null;
      // This response is a display-only summary, not a browser-supplied proof.
      return send(res, 200, JSON.stringify({ status: match ? "MATCH" : "UNKNOWN", observedAt: match ? evidence!.observedAt : null, expiresAt: match ? evidence!.expiresAt : null, reviewExpiresAt: match ? evidence!.reviewExpiresAt : null, diagnostic, authorizedToDeploy: false }), "application/json; charset=utf-8");
    }
    if (req.url === "/github-candidate" && oauth) {
      const owner = session, generation = ++owner.githubGeneration; owner.githubSelection = "source"; owner.approval = undefined; owner.intentId = undefined; owner.github = undefined; owner.githubProof = undefined;
      invalidateSharedSelection(owner, "development-test", "source");
      try {
        const report = await readVerifiedGitHubCandidate();
        if (session !== owner || Date.now() >= owner.expires) return send(res, 401, "SESSION_REQUIRED_OR_INVALID");
        if (generation !== owner.githubGeneration) return send(res, 409, "EVIDENCE_SUPERSEDED");
        preserveWebGithub(owner, report);
        if (owner.sharedApproval?.targetId === "development-test" && (!isTrustedGithubCandidate(report) || report.status !== "VERIFIED_SOURCE" || report.sha !== owner.sharedApproval.sha || report.ref !== owner.sharedApproval.ref)) invalidateShared(owner);
        if (isTrustedGithubCandidate(report) && report.status === "VERIFIED_SOURCE" && report.sha && report.observedAt && report.expiresAt) {
          report.expiresAt = new Date(Math.min(Date.parse(report.expiresAt), owner.expires)).toISOString();
          if (Date.parse(report.expiresAt) > Date.now()) { owner.github = { sha: report.sha, observedAt: report.observedAt, expiresAt: report.expiresAt }; owner.githubProof = report; }
        }
        if (!owner.githubProof) { owner.devtestWebApproval = undefined; if (owner.sharedApproval?.targetId === "development-test") invalidateShared(owner); }
        return send(res, 200, JSON.stringify(report), "application/json; charset=utf-8");
      } catch { if (generation === owner.githubGeneration) { owner.devtestWebApproval = undefined; if (owner.sharedApproval?.targetId === "development-test") invalidateShared(owner); } return send(res, 503, JSON.stringify({ status: "UNKNOWN", approvedForRelease: false, authorizedToDeploy: false }), "application/json; charset=utf-8"); }
    }
    const release = /^\/release-safety(?:\?candidate=([a-f0-9]{40}))?$/.exec(req.url ?? "");
    if (release && oauth) {
      const owner = session, valid = () => session === owner && Date.now() < owner.expires;
      try { const observations = await Promise.all(["development-test", "client-production"].map(id => oauth.read(id, valid, owner.expires))); if (!valid()) return send(res, 401, "SESSION_REQUIRED_OR_INVALID"); let report = createBrowserReleaseSafety(release[1] ?? null, observations); if (!valid()) return send(res, 401, "SESSION_REQUIRED_OR_INVALID"); if (report.observations.some(item => item.expiresAt && Date.parse(item.expiresAt) <= Date.now())) report = createBrowserReleaseSafety(release[1] ?? null, []); return send(res, 200, JSON.stringify(report), "application/json; charset=utf-8"); }
      catch { return send(res, 503, JSON.stringify({ verdict: "BLOCKED", authorizedToDeploy: false }), "application/json; charset=utf-8"); }
    }
    const live = /^\/live-status\/(development-test|client-production|commercial)$/.exec(req.url ?? "");
    if (live && oauth) { const owner = session, id = live[1]!, generation = id === "development-test" ? ++owner.railwayGeneration : null; invalidateSharedSelection(owner,id); owner.releaseRailway ??= {}; owner.releaseRailwayGeneration ??= {}; const releaseGeneration = owner.releaseRailwayGeneration[id] = (owner.releaseRailwayGeneration[id] ?? 0) + 1; delete owner.releaseRailway[id]; owner.approval = undefined; if (id === "client-production") owner.clientWebApproval = undefined; if (id !== "development-test") owner.devtestWebApproval = undefined; owner.intentId = undefined; if (generation !== null) { owner.railway = undefined; owner.railwayProof = undefined; } try { const report = await oauth.read(id, () => session === owner && Date.now() < owner.expires, owner.expires); if (session !== owner || Date.now() >= owner.expires) return send(res, 401, "UNAUTHORIZED"); if ((generation !== null && generation !== owner.railwayGeneration) || releaseGeneration !== owner.releaseRailwayGeneration[id]) return send(res, 409, "EVIDENCE_SUPERSEDED");
      const shared = owner.sharedApproval, observed = report as Record<string, any> | null;
      if (shared && shared.targetId === id && (!railwayValid(report,id,owner) || observed?.services?.api?.id !== shared.apiId || observed?.services?.api?.sha !== shared.apiSha || observed?.services?.web?.id !== shared.webId || observed?.services?.web?.sha !== shared.webSha)) invalidateShared(owner);
      if (live[1] === "development-test" && report && typeof report === "object") { const r = report as Record<string, any>, target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!, api = r.services?.api, web = r.services?.web, timestamp = Date.parse(r.observedAt), expiry = Date.parse(r.expiresAt); const id = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/, sha = /^[a-f0-9]{40}$/;
        if (isTrustedBrowserObservation(report, target.id) && r.provenance === "VERIFIED" && r.source === "RAILWAY_OAUTH" && r.authorizedToDeploy === false && r.instanceId === target.id && r.projectId === target.projectId && r.environmentId === target.environmentId && Number.isFinite(timestamp) && timestamp <= Date.now() && Number.isFinite(expiry) && expiry > Date.now() && expiry - timestamp <= 30000 && api?.serviceId === target.apiServiceId && web?.serviceId === target.webServiceId && id.test(api?.id ?? "") && id.test(web?.id ?? "") && api.id !== web.id && sha.test(api?.sha ?? "") && sha.test(web?.sha ?? "") && api.state === "SUCCESS" && web.state === "SUCCESS") { owner.railway = { apiId: api.id, apiSha: api.sha, webId: web.id, webSha: web.sha, observedAt: r.observedAt, expiresAt: r.expiresAt }; owner.railwayProof = report; }
      } if (id === "development-test") { preserveWebRailway(owner, report); if (!owner.railwayProof) owner.devtestWebApproval = undefined; } if (railwayValid(report, id, owner)) owner.releaseRailway[id] = report; return send(res, 200, JSON.stringify(report), "application/json; charset=utf-8"); } catch { if (generation !== null && generation === owner.railwayGeneration) owner.devtestWebApproval = undefined; if (owner.sharedApproval?.targetId === id) invalidateShared(owner); return send(res, 503, JSON.stringify({ status: "UNKNOWN", authorizedToDeploy: false }), "application/json; charset=utf-8"); } }
    const path = /^\/status\/(development-test|client-production|commercial)$/.exec(req.url ?? "");
    if (!path) return send(res, 404, "NOT FOUND");
    try {
      const report = await reader({ instanceId: path[1] });
      const project = (role: "api" | "web") => { const service = report.services[role], last = service.latest; return { serviceId: service.serviceId, active: null, latest: last ? { id: last.id, state: last.state, createdAt: last.createdAt, sha: last.sha } : null }; };
      const diagnostics = report.reasons.filter(reason => /^(?:IDENTITY_UNVERIFIED|(?:IDENTITY|API|WEB)_(?:CLI_LAUNCH_UNAVAILABLE|CLI_LAUNCH_DENIED|CLI_TIMEOUT|PROVIDER_ACCESS_DENIED|CLI_EXECUTION_FAILED|JSON_INVALID|RESPONSE_INCOMPLETE))$/.test(reason));
      return send(res, 200, JSON.stringify({ diagnostics, instanceId: report.instanceId, status: report.status, source: report.source, observedAt: report.observedAt, authorizedToDeploy: false, services: { api: project("api"), web: project("web") } }), "application/json; charset=utf-8");
    } catch { return send(res, 503, JSON.stringify({ status: "UNKNOWN", authorizedToDeploy: false }), "application/json; charset=utf-8"); }
  });
  server.on("close", () => { apiController?.close(); invalidate(); store?.close(); store = undefined; });
  return server;
}

/** Standalone only: no credential is written to disk or exposed through page script. */
if (require.main === module) {
  if (!process.stdin.isTTY || !process.stdin.setRawMode) throw new Error("INTERACTIVE_TERMINAL_REQUIRED");
  process.stderr.write("Introdu o parolă locală temporară (minimum 20 caractere), apoi Enter: ");
  process.stdin.setRawMode(true); process.stdin.resume(); process.stdin.setEncoding("utf8"); let value = "";
  process.stdin.on("data", (chunk: string) => {
    for (const char of chunk) {
      if (char === "\u0003") process.exit(1);
      if (char === "\r" || char === "\n") {
        process.stdin.setRawMode(false); process.stdin.pause(); process.stderr.write("\n");
        try {
          const html = readFileSync(resolve(__dirname, "../../../../tools/update-manager-offline/index.html"), "utf8");
          const server = createLocalStatusServer(value, html); value = "";
          server.listen(0, "127.0.0.1", () => { const addr = server.address(); if (addr && typeof addr !== "string") process.stderr.write(`Deschide http://127.0.0.1:${addr.port}/ și autentifică-te ca operator. Ctrl+C oprește serverul.\n`); });
        } catch { value = ""; process.stderr.write("Pornire blocată.\n"); process.exitCode = 1; }
        return;
      }
      if (char === "\u007f" || char === "\b") value = value.slice(0, -1); else if (char >= " " && value.length < 256) value += char;
    }
  });
}
