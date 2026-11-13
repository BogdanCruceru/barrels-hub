import { beforeEach, describe, expect, it, vi } from 'vitest';
const trusted = vi.hoisted(() => ({ values:new WeakSet<object>() }));
vi.mock('./github-candidate',()=>({isTrustedGithubCandidate:(v:any)=>!!v&&trusted.values.has(v),isTrustedDevtestWebDiff:(v:any)=>!!v&&trusted.values.has(v)}));
vi.mock('./browser-oauth',()=>({isTrustedBrowserObservation:(v:any)=>!!v&&trusted.values.has(v),isTrustedBrowserWebHistory:(v:any)=>!!v&&trusted.values.has(v),isTrustedBrowserWebSettings:()=>false,isTrustedBrowserSavedConfiguration:(v:any)=>!!v&&trusted.values.has(v)}));
vi.mock('./https-health-collector',()=>({isTrustedDevtestWebSmoke:(v:any)=>!!v&&trusted.values.has(v)}));
import { createWebOnlyRecoveryPlan, isTrustedWebOnlyRecovery } from './devtest-recovery-plan';
import { CLIENT_IPHONE as p, clientTarget as t } from './client-iphone-policy';
function scenario() {
 const now=Date.now(),time={observedAt:new Date(now).toISOString(),expiresAt:new Date(now+25000).toISOString()};
 const railway={...time,instanceId:t.id,projectId:t.projectId,environmentId:t.environmentId,services:{web:{serviceId:t.webServiceId,id:p.webId,sha:p.baseline,state:'SUCCESS'},api:{serviceId:t.apiServiceId,id:p.apiId,sha:p.baseline,state:'SUCCESS'}}};
 const context:any={sessionConnected:true,sessionExpiresAt:now+120000,selection:'client-web-ios-2bdd6989',github:{...time,instanceId:t.id,ref:p.ref,sha:p.candidate,status:'VERIFIED_SOURCE'},railway,diff:{...time,targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,webServiceId:t.webServiceId,apiServiceId:t.apiServiceId,baseSha:p.baseline,candidateSha:p.candidate,ref:p.ref,status:'WEB_FILES_ONLY',clientIphone:true},savedConfiguration:{...time,targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,status:'MATCH',staged:'EMPTY',reasons:[],webDeploymentId:p.webId,webSha:p.baseline,apiDeploymentId:p.apiId,apiSha:p.baseline,configurationDigest:'a'.repeat(64)},history:{...time,targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,current:{id:p.webId,sha:p.baseline,canRollback:true},historyCoverage:'ORDERED_PREFIX'},smoke:{...time,targetId:t.id,status:'PUBLIC_WEB_SMOKE_OK'},afterRailway:structuredClone(railway)};
 for(const k of ['github','railway','diff','savedConfiguration','history','smoke','afterRailway'])trusted.values.add(context[k]);
 return {context,now:new Date(now),assess:(candidate:string=p.candidate)=>createWebOnlyRecoveryPlan(t.id,candidate,new Date(now),null,context)};
}
beforeEach(()=>{trusted.values=new WeakSet();});
describe('Client policy approval is exact, authenticated and separate from a restore',()=>{
 it('seals only the bounded policy, never PASS for database restore',()=>{const s=scenario(),r=s.assess();expect(r.provenance).toBe('VERIFIED_CLIENT_IPHONE_POLICY');expect(isTrustedWebOnlyRecovery(r)).toBe(true);expect(isTrustedWebOnlyRecovery({...r})).toBe(false);expect(r.webOnlyPolicy?.restore).toBe('NOT_TESTED');expect(r.checks.find(c=>c.id==='restore_test')?.status).toBe('EXEMPT_CLIENT_IPHONE_WEB_ONLY');expect(r.authorizedToDeploy).toBe(false);});
 it.each([
  (c:any)=>c.sessionConnected=false,(c:any)=>c.selection='source',
  (c:any)=>c.github={...c.github},(c:any)=>c.diff={...c.diff},(c:any)=>c.savedConfiguration={...c.savedConfiguration},
  (c:any)=>c.railway.services.api.sha=p.candidate,(c:any)=>c.railway.services.web.id=p.apiId,
  (c:any)=>c.diff.clientIphone=false,(c:any)=>c.diff.baseSha=p.candidate,
  (c:any)=>c.savedConfiguration.status='UNKNOWN',(c:any)=>c.savedConfiguration.staged='PRESENT',
  (c:any)=>c.history.current.canRollback=false,(c:any)=>c.history.current.id=p.apiId,
  (c:any)=>c.smoke.targetId='development-test',(c:any)=>c.afterRailway.services.api.id=p.webId,
  (c:any)=>c.diff.expiresAt=new Date(0).toISOString(),
 ])('blocks missing, forged, stale or incompatible evidence (%#)',change=>{const s=scenario();change(s.context);expect(s.assess().provenance).toBe('UNVERIFIED');expect(isTrustedWebOnlyRecovery(s.assess())).toBe(false);});
 it('never admits another SHA or changes the general Client policy',()=>{const s=scenario(),r=s.assess('f'.repeat(40));expect(r.provenance).toBe('UNVERIFIED');expect(r.webOnlyPolicy?.profile).toBe('CLIENT_WEB_ONLY_STRICT');});
 it('binds changed effective settings into the confirmation digest',()=>{const s=scenario(),first=s.assess();s.context.savedConfiguration.configurationDigest='b'.repeat(64);expect(s.assess().evidenceDigest).not.toBe(first.evidenceDigest);});
 it.each([
  ['IDENTITY_UNVERIFIED','SETTINGS','data.service.projectId','MISMATCH',{}],
  ['CLIENT_API_ROUTE_UNVERIFIED','SNAPSHOT','data.variablesForServiceDeployment.API_PROXY_UPSTREAM','NULL',{}],
  ['HEALTHCHECK','SETTINGS','data.serviceInstance.healthcheckTimeout','OUT_OF_RANGE',{}],
  ['CLIENT_API_ROUTE_UNVERIFIED','SNAPSHOT','data.variablesForServiceDeployment.API_PROXY_UPSTREAM','UNAPPROVED_ROUTE',{uri:{form:'HTTP_URL',host:'RAILWAY_INTERNAL',port:'OTHER',issue:'SCHEME'}}],
  ['HEALTHCHECK','SETTINGS','data.serviceInstance.healthcheckTimeout','NULL',{timeoutFallback:{check:'SERVICE_MANIFEST_OBJECT',reason:'MISSING'}}],
 ])('projects authenticated %s diagnostics while retaining every configuration stop',(reason,request,field,subreason,detail)=>{
  const s=scenario(),cfg=s.context.savedConfiguration;
  cfg.status='UNKNOWN';cfg.reasons=[reason];cfg.diagnostics=[{request,field,reason:subreason,httpStatus:null,...detail}];
  const r=s.assess();expect(r.webOnlyPolicy?.configurationReasons).toEqual([reason]);expect(r.webOnlyPolicy).toHaveProperty('configurationDiagnostics',cfg.diagnostics);expect(r.webOnlyPolicy?.configuration).toBe('UNKNOWN');expect(isTrustedWebOnlyRecovery(r)).toBe(false);expect(r.authorizedToDeploy).toBe(false);
  s.context.savedConfiguration={...cfg};expect(s.assess().webOnlyPolicy).toHaveProperty('configurationDiagnostics',[]);
 });
});
