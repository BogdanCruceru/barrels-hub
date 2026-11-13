import { describe, expect, it } from 'vitest';
import { CLIENT_IPHONE as p, clientTarget as t, inspectClientIphoneConfiguration, matchesClientIphoneDiff } from './client-iphone-policy';
import { isTrustedClientIphoneConfiguration, readClientIphoneConfiguration } from './railway-oauth-transport';

export function configurationFixture() {
  const active = (serviceId: string, id: string) => ({ serviceId, environmentId: t.environmentId, activeDeployments: [{ id, status: 'SUCCESS', meta: { commitHash: p.baseline } }] });
  const scope = { service: { id: t.webServiceId, projectId: t.projectId }, environment: { id: t.environmentId, projectId: t.projectId } };
  const settings: any = { ...scope, serviceInstance: { serviceId: t.webServiceId, environmentId: t.environmentId, rootDirectory: null, buildCommand: null, startCommand: null, preDeployCommand: [], healthcheckPath: '/', healthcheckTimeout: 60, restartPolicyType: 'ON_FAILURE', restartPolicyMaxRetries: 3, railwayConfigFile: null } };
  const data: any = { variablesForServiceDeployment:{API_PROXY_UPSTREAM:"https://balanced-solace-production-8717.up.railway.app",VITE_API_URL:"/api/v1"}, ...scope, environment: { ...scope.environment, config: { services: { [t.webServiceId]: { source: { repo: 'BogdanCruceru/barrels-hub', branch: p.sourceBranch }, build: { builder: 'DOCKERFILE', dockerfilePath: '/Dockerfile.web' }, deploy: { healthcheckPath: '/' }, variables: {} } }, sharedVariables: {} } }, apiService: { id: t.apiServiceId, projectId: t.projectId }, web: active(t.webServiceId, p.webId), api: active(t.apiServiceId, p.apiId), environmentStagedChanges: null };
  return { raw: { data }, settings: { data: settings }, data, service: settings.serviceInstance, web: data.environment.config.services[t.webServiceId] };
}
describe('approved Client iPhone configuration and exact patch boundary', () => {
  it('accepts the native Dockerfile plus explicit effective fields without certifying a restore', () => { const f = configurationFixture(), r = inspectClientIphoneConfiguration(f.raw,f.settings); expect(r.status).toBe('MATCH'); expect(r.configurationDigest).toMatch(/^[a-f0-9]{64}$/); expect(isTrustedClientIphoneConfiguration(r)).toBe(false); });
  it.each([
    (f: any) => { f.data.api.activeDeployments[0].meta.commitHash = p.candidate; },
    (f: any) => { f.data.service.projectId = 'foreign'; },
    (f: any) => { delete f.data.environmentStagedChanges; },
    (f: any) => { f.data.environmentStagedChanges = { id:'opaque_patch',environmentId:t.environmentId,status:'STAGED',patch:{services:{foreign:{}}} }; },
    (f: any) => { f.data.environmentStagedChanges = {}; },
    (f: any) => { f.web.build.builder = 'RAILPACK'; },
    (f: any) => { f.web.build.dockerfilePath = 'Dockerfile.api'; },
    (f: any) => { delete f.service.rootDirectory; },
    (f: any) => { f.service.buildCommand = 'unapproved'; },
    (f: any) => { f.service.startCommand = 'node arbitrary'; },
    (f: any) => { f.service.preDeployCommand = ['migration']; },
    (f: any) => { f.service.healthcheckPath = '/other'; },
    (f: any) => { f.service.railwayConfigFile = '/apps/web/railway.toml'; },
    (f: any) => { f.web.variables.RAILWAY_DOCKERFILE_PATH = { value:'redacted' }; },
    (f: any) => { f.web.source.branch = 'main'; },
    (f: any) => { f.raw.errors = []; },
    (f: any) => { f.data.variablesForServiceDeployment.API_PROXY_UPSTREAM = 'https://barrelsapi-production.up.railway.app'; },
    (f: any) => { f.data.variablesForServiceDeployment.VITE_API_URL = 'https://unapproved.invalid'; },
    (f: any) => { delete f.data.variablesForServiceDeployment; },
  ])('blocks drift, missing evidence and sensitive configuration (%#)', change => { const f = configurationFixture(); change(f); expect(inspectClientIphoneConfiguration(f.raw,f.settings).status).toBe('UNKNOWN'); });
  it('recognizes an empty staged envelope with an opaque ID', () => { const f = configurationFixture(); f.data.environmentStagedChanges = { id:'opaque-patch_01',environmentId:t.environmentId,status:'STAGED',patch:{services:{},sharedVariables:{}} }; expect(inspectClientIphoneConfiguration(f.raw,f.settings).status).toBe('MATCH'); });
  it('uses only fixed Client read queries; injected JSON never seals evidence', async () => {
    const f = configurationFixture(), calls: any[] = []; f.data.variablesForServiceDeployment.PRIVATE_TEST_VALUE = 'synthetic-private-value';
    const fetcher: any = async (_url: string, init: any) => { const body=JSON.parse(init.body); calls.push({...body,headers:init.headers}); return new Response(JSON.stringify(body.query.includes('Snapshot') ? f.raw : f.settings), {status:200}); };
    const r = await readClientIphoneConfiguration('isolated-fixture',fetcher,'project');
    expect(calls).toHaveLength(2); expect(calls.every(c=>!c.query.includes('mutation') && c.variables.environmentId===t.environmentId)).toBe(true);
    expect(r.status).toBe('MATCH'); expect(isTrustedClientIphoneConfiguration(r)).toBe(false);
    expect(JSON.stringify(r)).not.toContain('isolated-fixture'); expect(JSON.stringify(r)).not.toContain('synthetic-private-value'); expect(calls.every(c=>c.headers['Project-Access-Token']==='isolated-fixture'&&!c.headers.authorization)).toBe(true); expect(calls.find(c=>c.query.includes('Snapshot')).query).toContain('variablesForServiceDeployment(projectId: $projectId, environmentId: $environmentId, serviceId: $web)');
  });
  it('blocks a rejected read without exposing provider output', async () => { const r=await readClientIphoneConfiguration('isolated-fixture',async()=>new Response('private body',{status:403})); expect(r.status).toBe('UNKNOWN'); expect(JSON.stringify(r)).not.toContain('private body'); });
  it('requires the complete exact accepted two-file diff', () => {
    const c:any={base_commit:{sha:p.baseline},merge_base_commit:{sha:p.baseline},status:'ahead',ahead_by:1,behind_by:0,total_commits:1,commits:[{sha:p.candidate}],files:Object.entries(p.files).map(([filename,v])=>({filename,...v}))};
    expect(matchesClientIphoneDiff(c,p.baseline,p.candidate)).toBe(true);
    for(const change of [(x:any)=>x.files.push({filename:'apps/web/src/auth.ts'}),(x:any)=>x.files[0].sha='a'.repeat(40),(x:any)=>x.base_commit.sha=p.candidate,(x:any)=>x.total_commits=2]) { const copy=structuredClone(c); change(copy); expect(matchesClientIphoneDiff(copy,p.baseline,p.candidate)).toBe(false); }
  });
});
