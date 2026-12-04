import type { WebBaseline } from "./devtest-approval-store";
import { readCommercialIphoneConfiguration,isTrustedCommercialIphoneConfiguration } from './railway-oauth-transport';
import { readClientIphoneConfiguration, isTrustedClientIphoneConfiguration } from "./railway-oauth-transport";
import { createLocalOAuthSession } from "./railway-oauth-local";
import { createPersistentViewerOAuthTransport, createRailwayOAuthTransport, isTrustedRailwayReport, readTrustedActiveDeployments, isTrustedDevtestWebSettings, readTrustedDevtestWebSettings, checkTrustedDevtestProjectGrant, isTrustedWebOnlyHistory, readTrustedDevtestWebHistory, readTrustedWebOnlyHistory, type DevtestGrantStatus, type OAuthDiagnostic } from "./railway-oauth-transport";
import { APPROVED_READ_ONLY_TARGETS, approvedWebOnlyTarget } from "./approved-read-only-targets";
import type { BrowserOAuthHooks } from "./local-status-server";
import type { ViewerCredentialVault } from "./windows-credential-vault";
import { createDevtestConfigMigration, MigrationFailure, SAVED_CONFIGURATION_REASONS, sanitizeSavedConfigurationDiagnostic } from "./devtest-web-config-migration";
import { createDevtestMigrationProvider, readSavedDevtestConfiguration, isTrustedSavedDevtestConfiguration, readTrustedDevtestSelectionSettings, readDevtestProjectEvidence, readProjectWebEvidence } from "./railway-oauth-transport";
import { checkCommercialProjectGrant, createCommercialMigrationProvider, type CommercialGrantStatus } from './railway-oauth-transport';
import { createCommercialConfigMigration } from './commercial-web-config-migration';

const CLIENT_ID = "rlwy_oaci_1Ctdu75q041U6rBfUOjuoPnr";
type Session = ReturnType<typeof createLocalOAuthSession>;
// Only this projection of an authenticated provider report may be used as evidence.
const verifiedProjections = new WeakMap<object, string>();
const verifiedWebSettings = new WeakSet<object>();
const verifiedWebHistory = new WeakSet<object>();
const verifiedSavedConfigurations = new WeakSet<object>();
export const isTrustedBrowserSavedConfiguration = (value: unknown) => !!value && typeof value === "object" && verifiedSavedConfigurations.has(value);
export const isTrustedBrowserObservation = (value: unknown, instanceId: string) => !!value && typeof value === "object" && verifiedProjections.get(value) === instanceId;
export const isTrustedBrowserWebSettings = (value: unknown) => !!value && typeof value === "object" && verifiedWebSettings.has(value);
export const isTrustedBrowserWebHistory = (value: unknown) => !!value && typeof value === "object" && verifiedWebHistory.has(value);

/** Project observations are sealed only after scoped provider reads. */
export async function collectDevtestProjectObservations(token: string, purpose: "release" | "active" | "history" | "reconciliation" = "release",
  checkDeployments = false, targetId = "development-test",
  catalogBaseline?: Pick<WebBaseline, "webSha" | "apiSha">, progressingSha?: string) {
  const target = approvedWebOnlyTarget(targetId);
  if (!target) throw Error("TARGET_NOT_APPROVED");
  const { active, history, settings, saved } = await (targetId === "commercial" || targetId === "client-production"
    ? readProjectWebEvidence(token, targetId, purpose, catalogBaseline, progressingSha) : readDevtestProjectEvidence(token, purpose, checkDeployments, progressingSha));
  const scope = { targetId: target.id, projectId: target.projectId, environmentId: target.environmentId,
    source: "RAILWAY_PROJECT_TOKEN" as const, provenance: "VERIFIED" as const, authorizedToDeploy: false as const };
  const webScope = { ...scope, serviceId: target.webServiceId };
  const railway = active?.services.api && active.services.web && active.diagnostics.length === 0 &&
    Object.freeze({ ...scope, instanceId: target.id, observedAt: active.observedAt, status: "UNKNOWN" as const, services: Object.freeze({
      api: Object.freeze({ ...active.services.api, serviceId: target.apiServiceId }),
      web: Object.freeze({ ...active.services.web, serviceId: target.webServiceId }),
    }) }) || null;
  if (railway) verifiedProjections.set(railway, target.id);
  const webHistory = history?.status === "OBSERVED" ? Object.freeze({ ...history, ...webScope,
    current: history.current && Object.freeze(history.current), previous: history.previous && Object.freeze(history.previous),
    recent: Object.freeze(history.recent.map(entry => Object.freeze(entry))), rollback: "PROVIDER_AVAILABILITY_ONLY" as const }) : null;
  if (webHistory) verifiedWebHistory.add(webHistory);
  const webSettings = settings?.status === "OBSERVED" ? Object.freeze({ ...settings, ...webScope,
    scope: settings.dockerfileOverride === "VERIFIED_EXPECTED" ? "SERVICE_SETTINGS_AND_VERIFIED_OVERRIDE" : "SERVICE_SETTINGS_ONLY" }) : null;
  if (webSettings) verifiedWebSettings.add(webSettings);
  const approved = targetId === "commercial" ? isTrustedCommercialIphoneConfiguration(saved)
    : targetId === "client-production" ? isTrustedClientIphoneConfiguration(saved) : isTrustedSavedDevtestConfiguration(saved);
  const savedConfiguration = saved && approved ? Object.freeze({ ...saved, ...webScope }) : null;
  if (savedConfiguration) verifiedSavedConfigurations.add(savedConfiguration);
  return { railway, history: webHistory, settings: webSettings, savedConfiguration };
}

export function createBrowserOAuth(factory: (valid: () => boolean) => Session = valid => createLocalOAuthSession(CLIENT_ID, createRailwayOAuthTransport(), Date.now, readTrustedActiveDeployments, valid, readTrustedDevtestWebSettings, readTrustedDevtestWebHistory, readTrustedWebOnlyHistory), configFactory: (valid: () => boolean) => Session = valid => createLocalOAuthSession(CLIENT_ID, createRailwayOAuthTransport(), Date.now, readTrustedActiveDeployments, valid, readTrustedDevtestSelectionSettings, undefined, undefined, { verifyGrant: checkTrustedDevtestProjectGrant, readSavedConfiguration: readSavedDevtestConfiguration, migration: (token, bound) => createDevtestConfigMigration(createDevtestMigrationProvider(token, bound), bound) }), restoreViewer = false, clientConfigurationReader?: () => ReturnType<typeof readClientIphoneConfiguration>,commercialConfigurationReader?:()=>ReturnType<typeof readCommercialIphoneConfiguration>,commercialFactory:(valid:()=>boolean)=>Session=valid=>createLocalOAuthSession(CLIENT_ID,createRailwayOAuthTransport(),Date.now,readTrustedActiveDeployments,valid,undefined,undefined,undefined,{target:'commercial',verifyGrant:checkCommercialProjectGrant,migration:(token,bound)=>createCommercialConfigMigration(createCommercialMigrationProvider(token,bound),bound)})): BrowserOAuthHooks {
  let current: Session | undefined;
  let completed = false;
  let failed = false;
  let generation = 0;
  let restoreAttempted = false, restoring: Promise<void> | undefined;
  let config: Session | undefined, configCompleted = false, configFailed = false, configGeneration = 0;
  let configDiagnostic: DevtestGrantStatus | null = null;
  let configFailure: OAuthDiagnostic | null = null;
  let commercial:Session|undefined,commercialCompleted=false,commercialGeneration=0,commercialFailed=false;
  const closeCommercial=()=>{commercialGeneration++;const old=commercial;commercial=undefined;commercialCompleted=false;commercialFailed=false;if(old)void old.close();};
  const closeConfig = () => { configGeneration++; const old = config; config = undefined; configCompleted = false; configFailed = false; configDiagnostic = null; configFailure = null; if (old) void old.close(); };
  const close = () => { closeConfig(); closeCommercial(); generation++; const old = current; current = undefined; completed = false; failed = false; if (old) void old.close(); };
  const configState = () => {
    if (!current || !completed || !current.isAuthenticated()) { closeConfig(); return "DISCONNECTED" as const; }
    if (!config) return configFailed ? "FAILED" as const : "DISCONNECTED" as const;
    if (!configCompleted) return "PENDING" as const;
    if (!config.isAuthenticated()) {
      const reason = config.grantStatus?.() as DevtestGrantStatus | null; closeConfig();
      if (reason && reason !== "DEVTEST_GRANTED") { configFailed = true; configDiagnostic = reason; return "FAILED" as const; }
      return "DISCONNECTED" as const;
    }
    return "CONNECTED" as const;
  };
  const migrate = <T>(valid: () => boolean, operatorExpiresAt: number, action: (candidate: Session, bound: () => boolean) => Promise<T>): Promise<T> => {
    if (configState() !== "CONNECTED" || !config || !current || !valid() || Date.now() >= operatorExpiresAt) return Promise.reject(new MigrationFailure("SESSION_REQUIRED"));
    const candidate = config, viewer = current, seq = configGeneration;
    const bound = () => config === candidate && current === viewer && seq === configGeneration && valid() && Date.now() < operatorExpiresAt && candidate.isAuthenticated() && viewer.isAuthenticated();
    return action(candidate, bound);
  };
  const commercialState=()=>{
    if(!current||!completed||!current.isAuthenticated()){closeCommercial();return 'DISCONNECTED' as const;}
    if(!commercial)return commercialFailed?'FAILED' as const:'DISCONNECTED' as const;
    if(!commercialCompleted)return 'PENDING' as const;
    if(!commercial.isAuthenticated()){closeCommercial();return 'DISCONNECTED' as const;}
    return 'CONNECTED' as const;
  };
  const commercialMigrate=<T>(valid:()=>boolean,expires:number,action:(c:Session,bound:()=>boolean)=>Promise<T>)=>{
    if(commercialState()!=='CONNECTED'||!commercial||!current||!valid()||Date.now()>=expires)return Promise.reject(new MigrationFailure('SESSION_REQUIRED'));
    const c=commercial,viewer=current,seq=commercialGeneration;
    return action(c,()=>commercial===c&&current===viewer&&seq===commercialGeneration&&valid()&&Date.now()<expires&&c.isAuthenticated()&&viewer.isAuthenticated());
  };
  return {
    close,
    commercialConfigState:commercialState,
    commercialConfigDiagnostic:()=>commercial?.grantStatus?.() as CommercialGrantStatus|null ?? null,
    async beginCommercialConfig(valid){
      if(commercialState()==='CONNECTED'||commercial||!valid()||!current||!completed||!current.isAuthenticated()||config&&!configCompleted)throw Error('OAUTH_UNAVAILABLE');
      const seq=++commercialGeneration;commercialFailed=false;const c=commercialFactory(valid);commercial=c;
      try{
        const flow=await c.begin();if(seq!==commercialGeneration||!valid()||!current?.isAuthenticated())throw Error('OAUTH_UNAVAILABLE');
        void flow.completed.then(ok=>{if(commercial!==c)return;if(!ok||!valid()||!current?.isAuthenticated()){closeCommercial();commercialFailed=true;}else commercialCompleted=true;}).catch(()=>{if(commercial===c){closeCommercial();commercialFailed=true;}});
        return flow.authorizationUrl;
      }catch{if(commercial===c)closeCommercial();else void c.close();throw Error('OAUTH_UNAVAILABLE');}
    },
    inspectCommercialMigration:(valid,expiry)=>commercialMigrate(valid,expiry,(c,b)=>c.inspectConfigMigration(b)),
    stageCommercialMigration:(review,valid,expiry)=>commercialMigrate(valid,expiry,(c,b)=>c.stageConfigMigration(review,b)),
    saveCommercialMigration:(review,valid,expiry)=>commercialMigrate(valid,expiry,(c,b)=>c.saveConfigMigration(review,b)),
    async readCommercialConfiguration(valid,operatorExpiresAt){
      const candidate=current,seq=generation;if(!candidate||!completed||!valid()||!candidate.isAuthenticated()||!commercialConfigurationReader)return null;
      const report=await commercialConfigurationReader().catch(()=>null);if(!report||!isTrustedCommercialIphoneConfiguration(report)||candidate!==current||seq!==generation||!valid()||!candidate.isAuthenticated())return null;
      const expiry=Math.min(Date.parse(report.observedAt)+30000,candidate.expiresAt()??NaN,operatorExpiresAt);if(!Number.isFinite(expiry)||expiry<=Date.now())return null;
      const projection=Object.freeze({...report,source:'RAILWAY_PROJECT_TOKEN',expiresAt:new Date(expiry).toISOString()});verifiedSavedConfigurations.add(projection);return projection;
    },
    async readClientConfiguration(valid, operatorExpiresAt) {
      const candidate = current, seq = generation;
      if (!candidate || !completed || !valid() || !candidate.isAuthenticated() || typeof candidate.readClientConfiguration !== 'function') return null;
      const report = await (clientConfigurationReader ? clientConfigurationReader() : candidate.readClientConfiguration()).catch(() => null);
      if (!report || !isTrustedClientIphoneConfiguration(report) || candidate !== current || seq !== generation || !valid() || !candidate.isAuthenticated()) return null;
      const expiry = Math.min(Date.parse(report.observedAt) + 30000, candidate.expiresAt() ?? NaN, operatorExpiresAt);
      if (!Number.isFinite(expiry) || expiry <= Date.now()) return null;
      const projection = Object.freeze({ ...report, source: clientConfigurationReader ? 'RAILWAY_PROJECT_TOKEN' : 'RAILWAY_OAUTH', expiresAt: new Date(expiry).toISOString() });
      verifiedSavedConfigurations.add(projection); return projection;
    },
    async readSavedDevtestConfiguration(valid, operatorExpiresAt) {
      if (configState() !== "CONNECTED" || !config || !current || !valid()) return null;
      const candidate = config, viewer = current, seq = configGeneration;
      // Older injected adapters may not provide this display-only capability.
      if (typeof candidate.readSavedConfiguration !== "function") return null;
      const report = await candidate.readSavedConfiguration();
      const now = Date.now(), expiry = candidate.expiresAt(), viewerExpiry = viewer.expiresAt();
      if (candidate !== config || viewer !== current || seq !== configGeneration || !valid() || !candidate.isAuthenticated() || !viewer.isAuthenticated() || expiry === null || viewerExpiry === null || !isTrustedSavedDevtestConfiguration(report)) return null;
      const observed = Date.parse(report.observedAt), end = Math.min(observed + 30000, expiry, viewerExpiry, operatorExpiresAt), reviewEnd = Math.min(observed + 300000, expiry, viewerExpiry, operatorExpiresAt);
      if (!Number.isFinite(observed) || observed > now || !Number.isFinite(end) || end <= now || reviewEnd < end) return null;
      const t = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!;
      const projection = Object.freeze({ targetId: t.id, projectId: t.projectId, environmentId: t.environmentId, serviceId: t.webServiceId, source: "RAILWAY_OAUTH", observedAt: report.observedAt, expiresAt: new Date(end).toISOString(), reviewExpiresAt: new Date(reviewEnd).toISOString(), status: report.status, reasons: Object.freeze(report.reasons.filter(r => SAVED_CONFIGURATION_REASONS.includes(r))), diagnostic: report.status === "UNKNOWN" ? sanitizeSavedConfigurationDiagnostic(report.diagnostic) : null, staged: report.staged, webDeploymentId: report.webDeploymentId, webSha: report.webSha, apiDeploymentId: report.apiDeploymentId, apiSha: report.apiSha, authorizedToDeploy: false, effectiveDeploymentConfiguration: "UNKNOWN" });
      verifiedSavedConfigurations.add(projection); return projection;
    },
    inspectDevtestMigration: (valid, expiry) => migrate(valid, expiry, (c, bound) => c.inspectConfigMigration(bound)),
    stageDevtestMigration: (review, valid, expiry) => migrate(valid, expiry, (c, bound) => c.stageConfigMigration(review, bound)),
    saveDevtestMigration: (review, valid, expiry) => migrate(valid, expiry, (c, bound) => c.saveConfigMigration(review, bound)),
    async ensure(valid) {
      if (!restoreViewer) return;
      if (restoring) return restoring;
      if (restoreAttempted || current || !valid()) return;
      restoreAttempted = true; const seq = ++generation, candidate = factory(valid); current = candidate;
      restoring = (async () => {
        try {
          const ok = await candidate.refresh();
          if (current !== candidate || seq !== generation || !valid()) return;
          if (ok && candidate.isAuthenticated()) completed = true;
          else { current = undefined; await candidate.close(); }
        } catch { if (current === candidate) { current = undefined; await candidate.close(); } }
      })().finally(() => { restoring = undefined; });
      return restoring;
    },
    state() { if (!current) return failed ? "FAILED" : "DISCONNECTED"; if (!completed) return "PENDING"; if (!current.isAuthenticated()) { close(); return "DISCONNECTED"; } return "CONNECTED"; },
    devtestConfigState: configState,
    devtestConfigDiagnostic: () => config?.grantStatus?.() as DevtestGrantStatus | null ?? configDiagnostic,
    devtestConfigFailure: () => configFailure,
    devtestConfigExpiresAt: () => configState() === "CONNECTED" ? config?.expiresAt() ?? null : null,
    async beginDevtestConfig(valid) {
      if (configState() === "CONNECTED" || config || !valid() || !current || !completed || !current.isAuthenticated() || commercial&&!commercialCompleted) throw new Error("OAUTH_UNAVAILABLE");
      const seq = ++configGeneration; configFailed = false; configDiagnostic = null; configFailure = null;
      const candidate = configFactory(valid); config = candidate;
      try {
        const flow = await candidate.begin();
        if (seq !== configGeneration || !valid() || !current || !current.isAuthenticated()) throw new Error("OAUTH_UNAVAILABLE");
        void flow.completed.then(ok => {
          if (config !== candidate) return;
          if (ok && valid() && current?.isAuthenticated()) { configCompleted = true; return; }
          const reason = candidate.grantStatus?.() as DevtestGrantStatus | null;
          const failure = candidate.diagnostic?.() ?? null;
          closeConfig(); configFailed = true; configDiagnostic = reason; configFailure = failure;
        }).catch(() => { if (config === candidate) { closeConfig(); configFailed = true; } });
        return flow.authorizationUrl;
      } catch (error) {
        if (config === candidate) closeConfig(); else void candidate.close();
        throw new Error(error instanceof Error && error.message === "CALLBACK_UNAVAILABLE" ? "CALLBACK_UNAVAILABLE" : "OAUTH_UNAVAILABLE");
      }
    },
    async readWebHistory(valid, operatorExpiresAt, targetId = "development-test") {
      const candidate = current, seq = generation;
      const target = approvedWebOnlyTarget(targetId);
      if (!target || !candidate || !completed || !valid() || !candidate.isAuthenticated()) return null;
      try {
        const history = await candidate.readHistory(target.id), now = Date.now(), expiry = candidate.expiresAt();
        if (candidate !== current || seq !== generation || !valid() || !candidate.isAuthenticated() || expiry === null || !history || !isTrustedWebOnlyHistory(history, target.id) || !history.observedAt || !history.current) return null;
        const observed = Date.parse(history.observedAt), expires = Math.min(observed + 30000, expiry, operatorExpiresAt);
        if (!Number.isFinite(observed) || observed > now || expires <= now) return null;
        const projection = Object.freeze({ targetId: target.id, projectId: target.projectId, environmentId: target.environmentId, serviceId: target.webServiceId, source: "RAILWAY_OAUTH" as const, provenance: "VERIFIED" as const, observedAt: history.observedAt, expiresAt: new Date(expires).toISOString(), current: history.current, previous: history.previous, recent: history.recent, historyCoverage: history.historyCoverage, rollback: "PROVIDER_AVAILABILITY_ONLY" as const, authorizedToDeploy: false as const });
        verifiedWebHistory.add(projection); return projection;
      } catch { return null; }
    },
    async readWebSettings(valid, operatorExpiresAt) {
      const useConfig = configState() === "CONNECTED";
      const candidate = useConfig ? config : current, seq = useConfig ? configGeneration : generation;
      if (!candidate || !completed || !valid() || !candidate.isAuthenticated()) return null;
      try {
        const settings = await candidate.readSettings(), now = Date.now(), expiry = candidate.expiresAt();
        if ((useConfig ? candidate !== config || seq !== configGeneration : candidate !== current || seq !== generation) || !current || !current.isAuthenticated() || !valid() || !candidate.isAuthenticated() || expiry === null || !settings || !isTrustedDevtestWebSettings(settings) || !settings.observedAt) return null;
        const viewerExpiry = current.expiresAt();
        if (viewerExpiry === null) return null;
        const observed = Date.parse(settings.observedAt), expires = Math.min(observed + 30000, expiry, viewerExpiry, operatorExpiresAt), reviewExpires = Math.min(observed + 300000, expiry, viewerExpiry, operatorExpiresAt);
        if (!Number.isFinite(observed) || observed > now || !Number.isFinite(expires) || !Number.isFinite(reviewExpires) || expires <= now || reviewExpires < expires) return null;
        const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === "development-test")!;
        // Only expiresAt is release evidence. reviewExpiresAt is a display-only
        // bound for a past observation, never an authorization or fresh proof.
        const projection = Object.freeze({ targetId: target.id, projectId: target.projectId, environmentId: target.environmentId, serviceId: target.webServiceId, source: "RAILWAY_OAUTH" as const, scope: settings.dockerfileOverride === "VERIFIED_EXPECTED" ? "SERVICE_SETTINGS_AND_VERIFIED_OVERRIDE" as const : "SERVICE_SETTINGS_ONLY" as const, provenance: "VERIFIED" as const, observedAt: settings.observedAt, expiresAt: new Date(expires).toISOString(), reviewExpiresAt: new Date(reviewExpires).toISOString(), build: settings.build, start: settings.start, preDeploy: settings.preDeploy, root: settings.root, builder: settings.builder, dockerfile: settings.dockerfile, dockerfileOverride: settings.dockerfileOverride, overrideDeploymentId: settings.overrideDeploymentId, overrideDeploymentSha: settings.overrideDeploymentSha, configFile: settings.configFile, supportedServiceSettings: settings.supportedServiceSettings, supportedDeploymentId: settings.supportedDeploymentId, supportedDeploymentSha: settings.supportedDeploymentSha, stagedChanges: settings.stagedChanges, deploymentEvidence: settings.deploymentEvidence ?? null, effectiveDeploymentConfiguration: "UNKNOWN" as const, authorizedToDeploy: false as const });
        verifiedWebSettings.add(projection); return projection;
      } catch { return null; }
    },
    async read(instanceId, valid, operatorExpiresAt) {
      const target = APPROVED_READ_ONLY_TARGETS.find(t => t.id === instanceId);
      const candidate = current, seq = generation;
      const unknown = { instanceId, provenance: "UNVERIFIED", status: "UNKNOWN", authorizedToDeploy: false, observedAt: null, expiresAt: null, services: { api: null, web: null } };
      if (!target || !candidate || !completed || !valid() || !candidate.isAuthenticated()) return unknown;
      try {
        const report = await candidate.read(instanceId);
        const now = Date.now(), tokenExpiry = candidate.expiresAt();
        if (candidate !== current || seq !== generation || !valid() || !candidate.isAuthenticated() || tokenExpiry === null || !("provenance" in report) || !isTrustedRailwayReport(report, instanceId) || !report.observedAt || !report.services.api || !report.services.web) return unknown;
        const observed = Date.parse(report.observedAt), expires = Math.min(observed + 30_000, tokenExpiry, operatorExpiresAt);
        if (!Number.isFinite(observed) || observed > now || expires <= now) return unknown;
        const projection = { instanceId, status: "UNKNOWN", provenance: "VERIFIED", source: "RAILWAY_OAUTH", authorizedToDeploy: false, observedAt: report.observedAt, expiresAt: new Date(expires).toISOString(), projectId: target.projectId, environmentId: target.environmentId, services: { api: { serviceId: target.apiServiceId, ...report.services.api }, web: { serviceId: target.webServiceId, ...report.services.web } } };
        verifiedProjections.set(projection, instanceId); return projection;
      } catch { return unknown; }
    },
    async begin(valid) {
      if (current && completed && !current.isAuthenticated()) close();
      if (current || !valid()) throw new Error("OAUTH_UNAVAILABLE");
      const seq = ++generation;
      failed = false;
      const candidate = factory(valid);
      current = candidate;
      try {
        const flow = await candidate.begin();
        if (seq !== generation || !valid()) throw new Error("OAUTH_UNAVAILABLE");
        void flow.completed.then(ok => { if (current !== candidate) return; if (!ok || !valid()) { close(); failed = true; } else completed = true; }).catch(() => { if (current === candidate) { close(); failed = true; } });
        return flow.authorizationUrl;
      } catch { if (current === candidate) close(); else void candidate.close(); throw new Error("OAUTH_UNAVAILABLE"); }
    },
  };
}

/** Persistent access is viewer-only; the separate member grant is never saved. */
export function createPersistentBrowserOAuth(vault: ViewerCredentialVault, clientConfigurationReader?: () => ReturnType<typeof readClientIphoneConfiguration>,commercialConfigurationReader?:()=>ReturnType<typeof readCommercialIphoneConfiguration>): BrowserOAuthHooks {
  const viewer = (valid: () => boolean) => createLocalOAuthSession(CLIENT_ID, createPersistentViewerOAuthTransport(), Date.now, readTrustedActiveDeployments, valid, readTrustedDevtestWebSettings, readTrustedDevtestWebHistory, readTrustedWebOnlyHistory, undefined, vault);
  return createBrowserOAuth(viewer, undefined, true, clientConfigurationReader,commercialConfigurationReader);
}
