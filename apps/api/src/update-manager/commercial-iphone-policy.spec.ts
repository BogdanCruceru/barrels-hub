import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const transport=vi.hoisted(()=>({request:vi.fn()}));
vi.mock('node:https',()=>({request:transport.request}));
vi.mock('node:dns/promises',()=>({lookup:async()=>[{address:'8.8.8.8',family:4}]}));
import { commercialTarget as t, inspectCommercialIphoneConfiguration as inspect } from './commercial-iphone-policy';
import { COMMERCIAL_IPHONE as p } from './commercial-iphone-preparation';
import { readCommercialIphoneConfiguration, isTrustedCommercialIphoneConfiguration } from './railway-oauth-transport';
import { createBrowserOAuth, isTrustedBrowserSavedConfiguration } from './browser-oauth';
import { collectCommercialIphoneRouteHealth } from './https-health-collector';

function fixture(observedAt=new Date().toISOString()){
 const webId='22222222-2222-4222-8222-222222222222',apiId='11111111-1111-4111-8111-111111111111';
 const scope={environment:{id:t.environmentId,projectId:t.projectId},service:{id:t.webServiceId,projectId:t.projectId}};
 const active=(serviceId:string,id:string)=>({serviceId,environmentId:t.environmentId,activeDeployments:[{id,status:'SUCCESS',meta:{commitHash:p.baseline}}]});
 const native:any={source:{repo:'BogdanCruceru/barrels-hub',branch:'commercial/v20-tls-release-20261105',rootDirectory:'/'},configFile:null,build:{builder:'DOCKERFILE',dockerfilePath:'Dockerfile.web',buildCommand:null},deploy:{startCommand:'caddy run --config /etc/caddy/Caddyfile --adapter caddyfile',preDeployCommand:[],healthcheckPath:'/',healthcheckTimeout:60,restartPolicyType:'ON_FAILURE',restartPolicyMaxRetries:3}};
 const raw:any={data:{...scope,environment:{...scope.environment,config:{services:{[t.webServiceId]:native}}},apiService:{id:t.apiServiceId,projectId:t.projectId},web:active(t.webServiceId,webId),api:active(t.apiServiceId,apiId),environmentStagedChanges:null,variablesForServiceDeployment:{API_PROXY_UPSTREAM:'https://report-track-api-production.up.railway.app',VITE_API_URL:'/api/v1',PRIVATE_SYNTHETIC:'DO_NOT_EXPOSE'}}};
 raw.data.api.domains={serviceDomains:[{domain:'report-track-api-production.up.railway.app',targetPort:8080}]};
 const settings:any={data:{...scope,serviceInstance:{serviceId:t.webServiceId,environmentId:t.environmentId,builder:'DOCKERFILE',dockerfilePath:'Dockerfile.web',rootDirectory:'/',buildCommand:null,startCommand:native.deploy.startCommand,preDeployCommand:[],healthcheckPath:'/',healthcheckTimeout:60,restartPolicyType:'ON_FAILURE',restartPolicyMaxRetries:3,railwayConfigFile:null}}};
 const api:any={...structuredClone(raw.data.api),id:'synthetic-api-instance',domains:{serviceDomains:[{domain:'report-track-api-production.up.railway.app',targetPort:8080}]}};api.activeDeployments[0].snapshotId='synthetic-snapshot';
 const internal:any={raw:{data:{environment:scope.environment,apiService:raw.data.apiService,api,apiSnapshot:{id:'synthetic-snapshot',variables:{PORT:'8080'}},privateNetworks:[{projectId:t.projectId,environmentId:t.environmentId,publicId:'synthetic-network',dnsName:'railway',deletedAt:null}]}},endpoint:{data:{privateNetworkEndpoint:{publicId:'synthetic-endpoint',serviceInstanceId:api.id,dnsName:'report-track-api',newDnsName:null,syncStatus:'ACTIVE',deletedAt:null}}}};
 return {raw,settings,native,internal,observedAt,assess:()=>inspect(raw,settings,observedAt,internal)};
}
beforeEach(()=>{transport.request.mockReset();});
afterEach(()=>vi.useRealTimers());
async function healthProof(status=200,cache='no-store'){
 transport.request.mockImplementation((options,callback)=>{expect(options.hostname).toBe('report-track-web-production.up.railway.app');const req:any=new EventEmitter();req.end=()=>{const res:any=new EventEmitter();res.statusCode=status;res.headers={'content-type':'application/json','cache-control':cache};res.destroy=()=>{};callback(res);res.emit('data',Buffer.from(JSON.stringify({status:'ready',protocols:{reassignment:'reassign-v19-uuid-v1',reconciliation:'reassignment-terminal-v1'}})));res.emit('end');};return req;});
 return collectCommercialIphoneRouteHealth();
}
async function missingPortFixture(){
 const f=fixture();f.raw.data.variablesForServiceDeployment.API_PROXY_UPSTREAM='http://report-track-api.railway.internal:8080';delete f.internal.raw.data.apiSnapshot.variables.PORT;
 const evidence:any=f.internal;evidence.fallback={release:{baseline:p.baseline,candidate:p.candidate},health:await healthProof(),after:{raw:structuredClone(f.raw),settings:structuredClone(f.settings),internal:{raw:structuredClone(f.internal.raw),endpoint:structuredClone(f.internal.endpoint)}}};
 return f;
}
describe('Commercial exact-release configuration with synthetic authenticated-source shapes',()=>{
 it('binds native configuration to distinct current Web and API generations for passive catalog offers',()=>{
  const f=fixture(), web=f.raw.data.web.activeDeployments[0], api=f.raw.data.api.activeDeployments[0];
  const baseline={webDeploymentId:web.id,apiDeploymentId:api.id,webSha:'b'.repeat(40),apiSha:'a'.repeat(40)};
  web.meta.commitHash=baseline.webSha;api.meta.commitHash=baseline.apiSha;
  const read=()=>inspect(f.raw,f.settings,f.observedAt,undefined,baseline);
  expect(read()).toMatchObject({status:'MATCH', ...baseline});
  expect(f.assess().status).toBe('UNKNOWN');
  api.id='99999999-9999-4999-8999-999999999999';
  expect(read().status).toBe('UNKNOWN');
 });
 it('keeps the observed unset settings and ten-retry baseline blocked, then accepts only the reviewed five-field saved update',()=>{
  const proposal=JSON.parse(readFileSync(resolve('../../tools/update-manager-browser/commercial-iphone-settings.changeset.json'),'utf8'));
  expect(proposal.state).toBe('LOCAL_ONLY_NOT_STAGED');expect(proposal.requiresSeparateAuthorization).toBe(true);expect(proposal.target).toEqual({projectId:t.projectId,environmentId:t.environmentId,serviceId:t.webServiceId});expect(proposal.release).toEqual({baseline:p.baseline,candidate:p.candidate});
  expect(Object.keys(proposal.update).sort()).toEqual(['healthcheckPath','healthcheckTimeout','restartPolicyMaxRetries','rootDirectory','startCommand']);expect(proposal.application).toMatchObject({existingMechanism:'UPDATE_MANAGER_COMMERCIAL_CONFIG',stage:{operation:'environmentStageChanges',merge:true},save:{operation:'environmentPatchCommitStaged',skipDeploys:true},configurationTakesEffectOnNextDeployment:true});
  const f=fixture(),active=f.raw.data.web.activeDeployments[0];delete f.native.source.rootDirectory;delete f.native.configFile;f.native.deploy={runtime:'V2'};Object.assign(f.settings.data.serviceInstance,proposal.expectedBefore);active.meta.serviceManifest={deploy:{startCommand:null,healthcheckPath:null,healthcheckTimeout:null,restartPolicyMaxRetries:10}};
  const before=f.assess();for(const field of ['ROOT_DIRECTORY','START_COMMAND','HEALTHCHECK_PATH','HEALTHCHECK_TIMEOUT'])expect(before.configurationChecks.find(c=>c.field===field)?.status).toBe('MISSING_EVIDENCE');expect(before.configurationChecks.find(c=>c.field==='RESTART_RETRIES')?.status).toBe('MISMATCH');
  const history=structuredClone(active),unrelated=structuredClone({source:f.native.source,build:f.native.build,runtime:f.native.deploy.runtime});
  Object.assign(f.native.source,{rootDirectory:proposal.update.rootDirectory});Object.assign(f.native.deploy,{startCommand:proposal.update.startCommand,healthcheckPath:proposal.update.healthcheckPath,healthcheckTimeout:proposal.update.healthcheckTimeout,restartPolicyMaxRetries:proposal.update.restartPolicyMaxRetries});Object.assign(f.settings.data.serviceInstance,proposal.update);
  expect(f.assess().status).toBe('MATCH');expect(f.assess().configurationChecks.find(c=>c.field==='RESTART_RETRIES')).toMatchObject({status:'PASS',source:'MATCHING_EVIDENCE',historicalManifest:'PREVIOUS_DEPLOYMENT'});expect(active).toEqual(history);expect({...f.native.source,rootDirectory:undefined}).toEqual({...unrelated.source,rootDirectory:undefined});expect(f.native.build).toEqual(unrelated.build);expect(f.native.deploy.runtime).toBe(unrelated.runtime);
  const first=f.assess().configurationDigest;active.meta.serviceManifest.deploy.restartPolicyMaxRetries=11;expect(f.assess().status).toBe('UNKNOWN');active.meta.serviceManifest.deploy.restartPolicyMaxRetries=3;expect(f.assess().status).toBe('MATCH');expect(f.assess().configurationDigest).not.toBe(first);
 });
 it.each(['native-missing','service-null','service-old','unreviewed-count','api-changed','staged'] as const)('does not hide incomplete or conflicting current settings behind a historical snapshot (%s)',mode=>{
  const f=fixture();f.raw.data.web.activeDeployments[0].meta.serviceManifest={deploy:{restartPolicyMaxRetries:10}};
  if(mode==='native-missing')delete f.native.deploy.restartPolicyMaxRetries;
  if(mode==='service-null')f.settings.data.serviceInstance.restartPolicyMaxRetries=null;
  if(mode==='service-old')f.settings.data.serviceInstance.restartPolicyMaxRetries=10;
  if(mode==='unreviewed-count')f.native.deploy.restartPolicyMaxRetries=f.settings.data.serviceInstance.restartPolicyMaxRetries=10;
  if(mode==='api-changed')f.raw.data.api.activeDeployments[0].meta.commitHash=p.candidate;
  if(mode==='staged')f.raw.data.environmentStagedChanges={id:'test-patch',environmentId:t.environmentId,status:'STAGED',patch:{services:{[t.webServiceId]:{deploy:{healthcheckTimeout:61}}}}};
  expect(f.assess().status).toBe('UNKNOWN');expect(f.assess().configurationDigest).toBeNull();
 });
 it('accepts the complete native configuration and sanitizes its fingerprint',()=>{const f=fixture(),r=f.assess();expect(r).toMatchObject({status:'MATCH',staged:'EMPTY',authorizedToDeploy:false});expect(r.configurationDigest).toMatch(/^[a-f0-9]{64}$/);expect(JSON.stringify(r)).not.toContain('DO_NOT_EXPOSE');});
 it('accepts omitted native overrides only with explicit independently authenticated service values',()=>{
  const f=fixture();delete f.native.configFile;delete f.native.build;delete f.native.deploy;delete f.native.source.rootDirectory;
  const r=f.assess();expect(r.status).toBe('MATCH');expect(r.configurationChecks.every(c=>c.status==='PASS')).toBe(true);expect(r.configurationChecks.find(c=>c.field==='CONFIG_FILE')).toMatchObject({source:'SERVICE_SETTINGS'});expect(JSON.stringify(r)).not.toContain('DO_NOT_EXPOSE');
 });
 it('distinguishes all missing fields in one report without supplying defaults',()=>{
  const f=fixture();delete f.native.configFile;delete f.native.build;delete f.native.deploy;delete f.native.source.rootDirectory;for(const key of ['builder','dockerfilePath','rootDirectory','startCommand','healthcheckPath','healthcheckTimeout','restartPolicyType','restartPolicyMaxRetries'])f.settings.data.serviceInstance[key]=null;
  const r=f.assess();expect(r.status).toBe('UNKNOWN');for(const field of ['BUILDER','DOCKERFILE_PATH','ROOT_DIRECTORY','START_COMMAND','HEALTHCHECK_PATH','HEALTHCHECK_TIMEOUT','RESTART_POLICY','RESTART_RETRIES'])expect(r.configurationChecks.find(c=>c.field===field)?.status).toBe('MISSING_EVIDENCE');
 });
 it('separates corroborated inheritance from contradictory configured values',()=>{const f=fixture();f.native.deploy.healthcheckTimeout=null;f.settings.data.serviceInstance.restartPolicyType=null;expect(f.assess().status).toBe('MATCH');f.native.deploy.healthcheckTimeout=61;expect(f.assess().configurationChecks.find(c=>c.field==='HEALTHCHECK_TIMEOUT')?.status).toBe('CONTRADICTORY_EVIDENCE');f.settings.data.serviceInstance.healthcheckTimeout=61;expect(f.assess().configurationChecks.find(c=>c.field==='HEALTHCHECK_TIMEOUT')?.status).toBe('MISMATCH');});
 it('requires deployment-bound Dockerfile evidence for an ambiguous RAILPACK setting',()=>{
  const f=fixture();f.settings.data.serviceInstance.builder='RAILPACK';expect(f.assess().status).toBe('UNKNOWN');f.raw.data.web.activeDeployments[0].meta.serviceManifest=structuredClone(f.native);expect(f.assess().status).toBe('MATCH');f.raw.data.web.activeDeployments[0].meta.serviceManifest.build.dockerfilePath='Dockerfile.api';expect(f.assess().status).toBe('UNKNOWN');
 });
 it('keeps missing response fields and contradictory root representations blocked',()=>{const f=fixture();delete f.settings.data.serviceInstance.rootDirectory;expect(f.assess().reasons).toContain('CONFIGURATION_INCOMPLETE');f.settings.data.serviceInstance.rootDirectory='/';f.native.rootDirectory='/other';expect(f.assess().configurationChecks.find(c=>c.field==='ROOT_DIRECTORY')?.status).toBe('CONTRADICTORY_EVIDENCE');});
 it('uses an authenticated targetPort only for the approved release, with sealed health and stable configuration',async()=>{
  const f=await missingPortFixture(),r=f.assess();expect(r.status).toBe('MATCH');const first=r.configurationDigest;
  (f.internal as any).fallback.health=await healthProof();expect(f.assess().configurationDigest).toBe(first);
  (f.internal as any).fallback.release.candidate='f'.repeat(40);expect(f.assess().reasons).toContain('COMMERCIAL_API_ROUTE_UNVERIFIED');
 });
 it.each([
  (f:any)=>f.internal.fallback.release.baseline=p.candidate,(f:any)=>f.internal.fallback.health={...f.internal.fallback.health},
  (f:any)=>f.internal.raw.data.apiSnapshot.id='foreign', (f:any)=>f.internal.raw.data.api.activeDeployments[0].meta.commitHash=p.candidate,
  (f:any)=>f.internal.endpoint.data.privateNetworkEndpoint.serviceInstanceId='foreign',
  (f:any)=>f.raw.data.variablesForServiceDeployment.API_PROXY_UPSTREAM='http://foreign.railway.internal:8080',
  (f:any)=>f.internal.raw.data.api.domains.serviceDomains[0].targetPort=8081,
  (f:any)=>{f.internal.raw.data.api.domains.serviceDomains[0].targetPort=8081;f.raw.data.variablesForServiceDeployment.API_PROXY_UPSTREAM='http://report-track-api.railway.internal:8081'},
  (f:any)=>f.internal.raw.data.apiSnapshot.variables.API_PORT='3000',
  ...[null,8080,'','08080','65536','3000'].map(port=>(f:any)=>f.internal.raw.data.apiSnapshot.variables.PORT=port),
 ])('rejects foreign, forged or contradictory proof even when both samples agree (%#)',async change=>{const f=await missingPortFixture();change(f);(f.internal as any).fallback.after={raw:structuredClone(f.raw),settings:structuredClone(f.settings),internal:{raw:structuredClone(f.internal.raw),endpoint:structuredClone(f.internal.endpoint)}};expect(f.assess().status).toBe('UNKNOWN');expect(f.assess().configurationDigest).toBeNull();});
 it('blocks a changed after-sample rather than accepting health as stability evidence',async()=>{const f=await missingPortFixture();(f.internal as any).fallback.after.settings.data.serviceInstance.healthcheckTimeout=61;expect(f.assess().status).toBe('UNKNOWN');});
 it('does not apply the legacy deadline to fully supported native settings',()=>{const f=fixture();expect(inspect(f.raw,f.settings,'2026-12-05T00:00:00.000Z').status).toBe('MATCH');});
 it('rejects expired health proof and never treats a successful response without no-store as proof',async()=>{vi.useFakeTimers();const f=await missingPortFixture();await vi.advanceTimersByTimeAsync(30001);expect(f.assess().status).toBe('UNKNOWN');vi.useRealTimers();const next=await missingPortFixture();(next.internal as any).fallback.health=await healthProof(200,'public');expect(next.assess().status).toBe('UNKNOWN');});
 it.each([
  (f:any)=>f.raw.data.environment.id='foreign', (f:any)=>f.raw.data.apiService.id=t.webServiceId,
  (f:any)=>f.raw.data.api.activeDeployments[0].meta.commitHash=p.candidate,
  (f:any)=>delete f.raw.data.environmentStagedChanges,(f:any)=>f.raw.data.environmentStagedChanges={},
  (f:any)=>f.native.source.branch='main',(f:any)=>f.native.build.builder='RAILPACK',
  (f:any)=>f.settings.data.serviceInstance.builder='RAILPACK',(f:any)=>f.native.build.dockerfilePath='Dockerfile.api',
  (f:any)=>f.native.source.rootDirectory='/apps/web',(f:any)=>f.native.build.buildCommand='unapproved',
  (f:any)=>f.native.deploy.preDeployCommand=['unapproved'],(f:any)=>f.native.deploy.startCommand='unapproved',
  (f:any)=>f.native.deploy.healthcheckTimeout=61,(f:any)=>f.native.deploy.restartPolicyMaxRetries=4,
  (f:any)=>f.settings.data.serviceInstance.restartPolicyType='ALWAYS',
  (f:any)=>f.settings.data.serviceInstance.railwayConfigFile='/unapproved.toml',
  (f:any)=>f.raw.data.variablesForServiceDeployment.API_PROXY_UPSTREAM='https://foreign.invalid',
  (f:any)=>delete f.raw.data.api.domains,
  (f:any)=>f.raw.data.api.domains.serviceDomains[0].domain='foreign.invalid',
  (f:any)=>f.raw.data.api.domains.serviceDomains.push({...f.raw.data.api.domains.serviceDomains[0],targetPort:null}),
  (f:any)=>f.raw.data.variablesForServiceDeployment.RAILWAY_DOCKERFILE_PATH='Dockerfile.web',
 ])('blocks incomplete, contradictory or foreign evidence (%#)',change=>{const f=fixture();change(f);expect(f.assess().status).toBe('UNKNOWN');expect(f.assess().configurationDigest).toBeNull();});
 it('requires explicit PORT and endpoint-to-active-service binding for an internal route',()=>{const f=fixture();f.raw.data.variablesForServiceDeployment.API_PROXY_UPSTREAM='http://report-track-api.railway.internal:8080';expect(f.assess().status).toBe('MATCH');delete f.internal.raw.data.apiSnapshot.variables.PORT;expect(f.assess().reasons).toContain('COMMERCIAL_API_ROUTE_UNVERIFIED');f.internal.raw.data.apiSnapshot.variables.PORT='8080';f.internal.endpoint.data.privateNetworkEndpoint.serviceInstanceId='foreign';expect(f.assess().status).toBe('UNKNOWN');});
 it('requires full resolved legacy evidence and keeps the support deadline',()=>{const f=fixture();f.native.configFile='/apps/web/railway.toml';expect(f.assess().status).toBe('UNKNOWN');const manifest=structuredClone(f.native);f.raw.data.web.activeDeployments[0].meta.serviceManifest=manifest;f.raw.data.web.activeDeployments[0].meta.resolvedFileConfig={configFile:'/apps/web/railway.toml',config:manifest};expect(inspect(f.raw,f.settings,'2026-11-14T10:00:00.000Z').status).toBe('MATCH');expect(inspect(f.raw,f.settings,'2026-12-01T00:00:00.000Z').reasons).toContain('EFFECTIVE_CONFIGURATION_UNVERIFIED');});
 it('recognizes the exact legacy path spelling and a partial file manifest without equating it to the whole service manifest',()=>{
  const f=fixture('2026-11-14T10:00:00.000Z');f.native.configFile='apps/web/railway.toml';const active=f.raw.data.web.activeDeployments[0],manifest=structuredClone(f.native);active.meta.serviceManifest=manifest;active.meta.resolvedFileConfig={deploymentId:active.id,commitHash:p.baseline,configFile:'/apps/web/railway.toml',fileManifest:{deploy:structuredClone(manifest.deploy)}};
  f.settings.data.serviceInstance.rootDirectory=null;expect(f.assess().status).toBe('MATCH');expect(f.assess().configurationChecks.find(c=>c.field==='ROOT_DIRECTORY')?.source).toBe('ACTIVE_MANIFEST');active.meta.resolvedFileConfig.deploymentId='99999999-9999-4999-8999-999999999999';expect(f.assess().reasons).toContain('EFFECTIVE_CONFIGURATION_UNVERIFIED');active.meta.resolvedFileConfig.deploymentId=active.id;active.meta.resolvedFileConfig.fileManifest.deploy.healthcheckTimeout=61;expect(f.assess().status).toBe('UNKNOWN');
  active.meta.resolvedFileConfig.fileManifest.deploy.healthcheckTimeout=60;active.meta.resolvedFileConfig.config='malformed';expect(f.assess().reasons).toContain('EFFECTIVE_CONFIGURATION_UNVERIFIED');
 });
 it('never discards malformed or contradictory deployment metadata',()=>{const f=fixture();f.raw.data.web.activeDeployments[0].meta.serviceManifest={build:'invalid'};expect(f.assess().reasons).toContain('CONFIGURATION_INCOMPLETE');f.raw.data.web.activeDeployments[0].meta.serviceManifest={deploy:{startCommand:'different'}};expect(f.assess().configurationChecks.find(c=>c.field==='START_COMMAND')?.status).toBe('CONTRADICTORY_EVIDENCE');});
 it('fingerprints the authenticated endpoint even when the permitted targetPort is unchanged',async()=>{const f=await missingPortFixture(),first=f.assess();f.internal.endpoint.data.privateNetworkEndpoint.publicId='changed-endpoint';(f.internal as any).fallback.after.internal.endpoint=structuredClone(f.internal.endpoint);expect(f.assess().status).toBe('MATCH');expect(f.assess().configurationDigest).not.toBe(first.configurationDigest);});
 it('binds effective configuration and route evidence into the digest',()=>{const f=fixture(),first=f.assess();f.raw.data.variablesForServiceDeployment.API_PROXY_UPSTREAM+=':443';expect(f.assess().status).toBe('MATCH');expect(f.assess().configurationDigest).not.toBe(first.configurationDigest);});
 it('reuses the existing empty-patch classifier without treating incomplete data as empty',()=>{const f=fixture();f.raw.data.environmentStagedChanges={id:'synthetic-staged-id',environmentId:t.environmentId,status:'STAGED',patch:{}};expect(f.assess().staged).toBe('EMPTY');f.raw.data.environmentStagedChanges.patch={services:{[t.webServiceId]:{deploy:{healthcheckTimeout:61}}}};expect(f.assess().staged).toBe('PRESENT');expect(f.assess().status).toBe('UNKNOWN');delete f.raw.data.environmentStagedChanges.patch;expect(f.assess().staged).toBe('UNKNOWN');});
 it('uses only fixed Project-Access-Token read queries and double-samples before sealing',async()=>{
  const f=fixture(),calls:any[]=[];
  transport.request.mockImplementation((_url,options,callback)=>{expect(options.headers['Project-Access-Token']).toBe('synthetic-commercial-token');expect(options.headers.authorization).toBeUndefined();const req:any=new EventEmitter();req.destroy=()=>{};req.end=(body:string)=>queueMicrotask(()=>{const q=JSON.parse(body);calls.push(q);expect(q.query.trim().startsWith('query ')).toBe(true);const res:any=new EventEmitter();res.statusCode=200;callback(res);res.emit('data',Buffer.from(JSON.stringify(q.query.includes('CommercialIphoneConfigurationSnapshot')?f.raw:f.settings)));res.emit('end');});return req;});
  const r=await readCommercialIphoneConfiguration('synthetic-commercial-token');expect(r.status).toBe('MATCH');expect(isTrustedCommercialIphoneConfiguration(r)).toBe(true);expect(isTrustedCommercialIphoneConfiguration({...r})).toBe(false);expect(calls).toHaveLength(4);expect(calls[0].variables).toMatchObject({projectId:t.projectId,environmentId:t.environmentId,web:t.webServiceId,api:t.apiServiceId});
 });
 it('does not read a missing credential or infer success after a transport failure',async()=>{expect((await readCommercialIphoneConfiguration('')).reasons).toEqual(['CREDENTIAL_UNAVAILABLE']);expect(transport.request).not.toHaveBeenCalled();transport.request.mockImplementation(()=>{throw Error('PRIVATE_SYNTHETIC');});const r=await readCommercialIphoneConfiguration('synthetic-commercial-token');expect(r.status).toBe('UNKNOWN');expect(r.reasons).toEqual(['READ_FAILED']);expect(JSON.stringify(r)).not.toContain('PRIVATE_SYNTHETIC');});
 it('projects only provider-sealed proof into the current viewer session and rejects session closure',async()=>{
  const f=fixture(),fetcher=(async(_url:any,init:any)=>new Response(JSON.stringify(JSON.parse(init.body).query.includes('CommercialIphoneConfigurationSnapshot')?f.raw:f.settings),{status:200})) as typeof fetch;
  const report=await readCommercialIphoneConfiguration('synthetic-commercial-token',fetcher);let response:any=report,reads=0,wait:Promise<void>|null=null;
  const factory=()=>({begin:async()=>({authorizationUrl:'https://synthetic.invalid',completed:Promise.resolve(true)}),close:async()=>{},isAuthenticated:()=>true,expiresAt:()=>Date.now()+60000}) as any;
  const oauth=createBrowserOAuth(factory,undefined,false,undefined,async()=>{reads++;if(wait)await wait;return response});
  expect(await oauth.readCommercialConfiguration!(()=>true,Date.now()+30000)).toBeNull();expect(reads).toBe(0);await oauth.begin(()=>true);await vi.waitFor(()=>expect(oauth.state()).toBe('CONNECTED'));
  const proof=await oauth.readCommercialConfiguration!(()=>true,Date.now()+30000);expect(proof).toMatchObject({status:'MATCH',source:'RAILWAY_PROJECT_TOKEN'});expect(isTrustedBrowserSavedConfiguration(proof)).toBe(true);response={...report};expect(await oauth.readCommercialConfiguration!(()=>true,Date.now()+30000)).toBeNull();response=report;
  let release!:()=>void;wait=new Promise<void>(r=>release=r);const pending=oauth.readCommercialConfiguration!(()=>true,Date.now()+30000);oauth.close();release();expect(await pending).toBeNull();
 });
 it.each([false,true])('binds internal-route queries and rejects drift in a later sample (%s)',async drift=>{
  const f=fixture(),calls:any[]=[];f.raw.data.variablesForServiceDeployment.API_PROXY_UPSTREAM='http://report-track-api.railway.internal:8080';
  transport.request.mockImplementation((_url,options,callback)=>{expect(options.headers['Project-Access-Token']).toBe('synthetic-commercial-token');const req:any=new EventEmitter();req.destroy=()=>{};req.end=(body:string)=>queueMicrotask(()=>{const q=JSON.parse(body);calls.push(q);expect(q.query.trim().startsWith('query ')).toBe(true);let data=q.query.includes('CommercialIphoneConfigurationSnapshot')?f.raw:q.query.includes('CommercialInternalApiRoute')?f.internal.raw:q.query.includes('CommercialInternalApiEndpoint')?f.internal.endpoint:f.settings;if(drift&&calls.length===8){data=structuredClone(data);data.data.privateNetworkEndpoint.syncStatus='PENDING';}const res:any=new EventEmitter();res.statusCode=200;callback(res);res.emit('data',Buffer.from(JSON.stringify(data)));res.emit('end');});return req;});
  const r=await readCommercialIphoneConfiguration('synthetic-commercial-token');expect(calls).toHaveLength(8);expect(calls[2].variables).toEqual({environmentId:t.environmentId,api:t.apiServiceId,deploymentId:f.raw.data.api.activeDeployments[0].id});expect(calls[3].variables).toEqual({environmentId:t.environmentId,api:t.apiServiceId,privateNetworkId:'synthetic-network'});expect(r.status).toBe(drift?'UNKNOWN':'MATCH');if(drift)expect(r.reasons).toEqual(['CONFIGURATION_CHANGED']);expect(JSON.stringify(r)).not.toContain('DO_NOT_EXPOSE');
 });
 it.each(['pass','health-denied','drift','api-change','other-release'] as const)('collects one real-contract mocked ready GET between fixed Railway samples (%s)',async mode=>{
  const f=fixture(),calls:string[]=[];f.raw.data.variablesForServiceDeployment.API_PROXY_UPSTREAM='http://report-track-api.railway.internal:8080';delete f.internal.raw.data.apiSnapshot.variables.PORT;
  transport.request.mockImplementation((...args:any[])=>{
   const health=typeof args[0]==='object',options=health?args[0]:args[1],callback=health?args[1]:args[2],req:any=new EventEmitter();req.destroy=()=>{};
   if(health)expect(options).toMatchObject({hostname:'report-track-web-production.up.railway.app',path:'/api/v1/health/ready',method:'GET',rejectUnauthorized:true});
   else expect(options.headers['Project-Access-Token']).toBe('synthetic-commercial-token');
   req.end=(body?:string)=>queueMicrotask(()=>{
    const q=health?null:JSON.parse(body!),kind=health?'READY':q.query.includes('CommercialIphoneConfigurationSnapshot')?'SNAPSHOT':q.query.includes('CommercialInternalApiRoute')?'INTERNAL':q.query.includes('CommercialInternalApiEndpoint')?'ENDPOINT':'SETTINGS';calls.push(kind);
    let data=health?{status:'ready',protocols:{reassignment:'reassign-v19-uuid-v1',reconciliation:'reassignment-terminal-v1'}}:kind==='SNAPSHOT'?f.raw:kind==='INTERNAL'?f.internal.raw:kind==='ENDPOINT'?f.internal.endpoint:f.settings;
    if(calls.length>5&&(mode==='drift'||mode==='api-change')){data=structuredClone(data);if(mode==='drift'&&kind==='SETTINGS')data.data.serviceInstance.healthcheckTimeout=61;if(mode==='api-change'&&kind==='SNAPSHOT')data.data.api.activeDeployments[0].meta.commitHash=p.candidate;}
    const res:any=new EventEmitter();res.statusCode=health&&mode==='health-denied'?503:200;res.headers={'content-type':'application/json','cache-control':'no-store'};res.destroy=()=>{};callback(res);res.emit('data',Buffer.from(JSON.stringify(data)));res.emit('end');
   });return req;
  });
  const release={baseline:p.baseline,candidate:mode==='other-release'?'f'.repeat(40):p.candidate};const r=await readCommercialIphoneConfiguration('synthetic-commercial-token',undefined,release);
  expect(calls.filter(c=>c==='READY')).toHaveLength(mode==='other-release'?0:1);expect(r.status).toBe(mode==='pass'?'MATCH':'UNKNOWN');expect(calls[4]).toBe(mode==='other-release'?'SNAPSHOT':'READY');expect(isTrustedCommercialIphoneConfiguration(r)).toBe(true);expect(JSON.stringify(r)).not.toContain('DO_NOT_EXPOSE');
 });
});
