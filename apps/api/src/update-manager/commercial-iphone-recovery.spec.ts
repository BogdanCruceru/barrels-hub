import { beforeEach, describe, expect, it, vi } from 'vitest';
const trusted = vi.hoisted(() => ({ values:new WeakSet<object>() }));
vi.mock('./github-candidate',()=>({isTrustedGithubCandidate:(v:any)=>!!v&&trusted.values.has(v),isTrustedDevtestWebDiff:(v:any)=>!!v&&trusted.values.has(v)}));
vi.mock('./browser-oauth',()=>({isTrustedBrowserObservation:(v:any)=>!!v&&trusted.values.has(v),isTrustedBrowserWebHistory:(v:any)=>!!v&&trusted.values.has(v),isTrustedBrowserWebSettings:()=>false,isTrustedBrowserSavedConfiguration:(v:any)=>!!v&&trusted.values.has(v)}));
vi.mock('./https-health-collector',()=>({isTrustedDevtestWebSmoke:(v:any)=>!!v&&trusted.values.has(v)}));
import { createWebOnlyRecoveryPlan, isTrustedWebOnlyRecovery } from './devtest-recovery-plan';
import { COMMERCIAL_IPHONE } from './commercial-iphone-preparation';
import { commercialTarget as t } from './commercial-iphone-policy';
const p={...COMMERCIAL_IPHONE,webId:'22222222-2222-4222-8222-222222222222',apiId:'11111111-1111-4111-8111-111111111111'};
function scenario() {
 const now=Date.now(),time={observedAt:new Date(now).toISOString(),expiresAt:new Date(now+25000).toISOString()};
 const railway={...time,instanceId:t.id,projectId:t.projectId,environmentId:t.environmentId,services:{web:{serviceId:t.webServiceId,id:p.webId,sha:p.baseline,state:'SUCCESS'},api:{serviceId:t.apiServiceId,id:p.apiId,sha:p.baseline,state:'SUCCESS'}}};
 const context:any={sessionConnected:true,sessionExpiresAt:now+120000,selection:'commercial-web-ios-1b91a58',github:{...time,instanceId:t.id,ref:p.ref,sha:p.candidate,status:'VERIFIED_SOURCE'},railway,diff:{...time,targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,webServiceId:t.webServiceId,apiServiceId:t.apiServiceId,baseSha:p.baseline,candidateSha:p.candidate,ref:p.ref,status:'WEB_FILES_ONLY',commercialIphone:true,apiSourceSha:p.baseline,apiSourceDeploymentId:p.apiId},savedConfiguration:{...time,targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,status:'MATCH',staged:'EMPTY',reasons:[],webDeploymentId:p.webId,webSha:p.baseline,apiDeploymentId:p.apiId,apiSha:p.baseline,configurationDigest:'a'.repeat(64)},history:{...time,targetId:t.id,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId,current:{id:p.webId,sha:p.baseline,canRollback:true},historyCoverage:'ORDERED_PREFIX'},smoke:{...time,targetId:t.id,status:'PUBLIC_WEB_SMOKE_OK'},afterRailway:structuredClone(railway)};
 for(const k of ['github','railway','diff','savedConfiguration','history','smoke','afterRailway'])trusted.values.add(context[k]);
 return {context,now:new Date(now),assess:(candidate:string=p.candidate)=>createWebOnlyRecoveryPlan(t.id,candidate,new Date(now),null,context)};
}
beforeEach(()=>{trusted.values=new WeakSet();});
describe('Commercial policy approval is exact, authenticated and separate from a restore',()=>{
 it('seals only the bounded policy, never PASS for database restore',()=>{const s=scenario(),r=s.assess();expect(r.provenance).toBe('VERIFIED_COMMERCIAL_IPHONE_POLICY');expect(isTrustedWebOnlyRecovery(r)).toBe(true);expect(isTrustedWebOnlyRecovery({...r})).toBe(false);expect(r.webOnlyPolicy?.restore).toBe('NOT_TESTED');expect(r.checks.find(c=>c.id==='restore_test')?.status).toBe('EXEMPT_COMMERCIAL_IPHONE_WEB_ONLY');expect(r.authorizedToDeploy).toBe(false);});
 it.each([
  (c:any)=>c.sessionConnected=false,(c:any)=>c.selection='source',
  (c:any)=>c.github={...c.github},(c:any)=>c.diff={...c.diff},(c:any)=>c.savedConfiguration={...c.savedConfiguration},
  (c:any)=>c.railway.services.api.sha=p.candidate,(c:any)=>c.railway.services.web.id=p.apiId,
  (c:any)=>c.diff.commercialIphone=false,(c:any)=>c.diff.baseSha=p.candidate,
  (c:any)=>c.savedConfiguration.status='UNKNOWN',(c:any)=>c.savedConfiguration.staged='PRESENT',
  (c:any)=>c.history.current.canRollback=false,(c:any)=>c.history.current.id=p.apiId,
  (c:any)=>c.smoke.targetId='development-test',(c:any)=>c.afterRailway.services.api.id=p.webId,
  (c:any)=>c.diff.expiresAt=new Date(0).toISOString(),
 ])('blocks missing, forged, stale or incompatible evidence (%#)',change=>{const s=scenario();change(s.context);expect(s.assess().provenance).toBe('UNVERIFIED');expect(isTrustedWebOnlyRecovery(s.assess())).toBe(false);});
 it('never admits another SHA or changes the general Commercial policy',()=>{const s=scenario(),r=s.assess('f'.repeat(40));expect(r.provenance).toBe('UNVERIFIED');expect(r.webOnlyPolicy?.profile).toBe('COMMERCIAL_IPHONE_WEB_ONLY');});
 it('binds changed effective settings into the confirmation digest',()=>{const s=scenario(),first=s.assess();s.context.savedConfiguration.configurationDigest='b'.repeat(64);expect(s.assess().evidenceDigest).not.toBe(first.evidenceDigest);});
});
