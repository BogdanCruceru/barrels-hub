import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const transport=vi.hoisted(()=>({request:vi.fn()}));
vi.mock('node:https',()=>({request:transport.request}));
import { commercialTarget as t, inspectCommercialIphoneConfiguration as inspect } from './commercial-iphone-policy';
import { COMMERCIAL_IPHONE as p } from './commercial-iphone-preparation';
import { readCommercialIphoneConfiguration, isTrustedCommercialIphoneConfiguration } from './railway-oauth-transport';
import { createBrowserOAuth, isTrustedBrowserSavedConfiguration } from './browser-oauth';

function fixture(){
 const webId='22222222-2222-4222-8222-222222222222',apiId='11111111-1111-4111-8111-111111111111';
 const scope={environment:{id:t.environmentId,projectId:t.projectId},service:{id:t.webServiceId,projectId:t.projectId}};
 const active=(serviceId:string,id:string)=>({serviceId,environmentId:t.environmentId,activeDeployments:[{id,status:'SUCCESS',meta:{commitHash:p.baseline}}]});
 const native:any={source:{repo:'BogdanCruceru/barrels-hub',branch:'commercial/v20-tls-release-20261105',rootDirectory:'/'},configFile:null,build:{builder:'DOCKERFILE',dockerfilePath:'Dockerfile.web',buildCommand:null},deploy:{startCommand:'caddy run --config /etc/caddy/Caddyfile --adapter caddyfile',preDeployCommand:[],healthcheckPath:'/',healthcheckTimeout:60,restartPolicyType:'ON_FAILURE',restartPolicyMaxRetries:3}};
 const raw:any={data:{...scope,environment:{...scope.environment,config:{services:{[t.webServiceId]:native}}},apiService:{id:t.apiServiceId,projectId:t.projectId},web:active(t.webServiceId,webId),api:active(t.apiServiceId,apiId),environmentStagedChanges:null,variablesForServiceDeployment:{API_PROXY_UPSTREAM:'https://report-track-api-production.up.railway.app',VITE_API_URL:'/api/v1',PRIVATE_SYNTHETIC:'DO_NOT_EXPOSE'}}};
 raw.data.api.domains={serviceDomains:[{domain:'report-track-api-production.up.railway.app',targetPort:8080}]};
 const settings:any={data:{...scope,serviceInstance:{serviceId:t.webServiceId,environmentId:t.environmentId,builder:'DOCKERFILE',dockerfilePath:'Dockerfile.web',rootDirectory:'/',buildCommand:null,startCommand:native.deploy.startCommand,preDeployCommand:[],healthcheckPath:'/',healthcheckTimeout:60,restartPolicyType:'ON_FAILURE',restartPolicyMaxRetries:3,railwayConfigFile:null}}};
 const api:any={...structuredClone(raw.data.api),id:'synthetic-api-instance',domains:{serviceDomains:[{domain:'report-track-api-production.up.railway.app',targetPort:8080}]}};api.activeDeployments[0].snapshotId='synthetic-snapshot';
 const internal:any={raw:{data:{environment:scope.environment,apiService:raw.data.apiService,api,apiSnapshot:{id:'synthetic-snapshot',variables:{PORT:'8080'}},privateNetworks:[{projectId:t.projectId,environmentId:t.environmentId,publicId:'synthetic-network',dnsName:'railway',deletedAt:null}]}},endpoint:{data:{privateNetworkEndpoint:{publicId:'synthetic-endpoint',serviceInstanceId:api.id,dnsName:'report-track-api',newDnsName:null,syncStatus:'ACTIVE',deletedAt:null}}}};
 return {raw,settings,native,internal,assess:()=>inspect(raw,settings,new Date().toISOString(),internal)};
}
beforeEach(()=>{transport.request.mockReset();});
describe('Commercial exact-release configuration with synthetic authenticated-source shapes',()=>{
 it('accepts the complete native configuration and sanitizes its fingerprint',()=>{const f=fixture(),r=f.assess();expect(r).toMatchObject({status:'MATCH',staged:'EMPTY',authorizedToDeploy:false});expect(r.configurationDigest).toMatch(/^[a-f0-9]{64}$/);expect(JSON.stringify(r)).not.toContain('DO_NOT_EXPOSE');});
 it.each([
  (f:any)=>f.raw.data.environment.id='foreign', (f:any)=>f.raw.data.apiService.id=t.webServiceId,
  (f:any)=>f.raw.data.api.activeDeployments[0].meta.commitHash=p.candidate,
  (f:any)=>delete f.raw.data.environmentStagedChanges,(f:any)=>f.raw.data.environmentStagedChanges={},
  (f:any)=>f.native.source.branch='main',(f:any)=>f.native.build.builder='RAILPACK',
  (f:any)=>f.settings.data.serviceInstance.builder='RAILPACK',(f:any)=>f.native.build.dockerfilePath='Dockerfile.api',
  (f:any)=>f.native.source.rootDirectory='/apps/web',(f:any)=>f.native.build.buildCommand='unapproved',
  (f:any)=>f.native.deploy.preDeployCommand=['unapproved'],(f:any)=>f.native.deploy.startCommand='unapproved',
  (f:any)=>f.native.deploy.healthcheckTimeout=null,(f:any)=>f.native.deploy.restartPolicyMaxRetries=4,
  (f:any)=>f.settings.data.serviceInstance.restartPolicyType=null,
  (f:any)=>f.settings.data.serviceInstance.railwayConfigFile='/unapproved.toml',
  (f:any)=>f.raw.data.variablesForServiceDeployment.API_PROXY_UPSTREAM='https://foreign.invalid',
  (f:any)=>delete f.raw.data.api.domains,
  (f:any)=>f.raw.data.api.domains.serviceDomains[0].domain='foreign.invalid',
  (f:any)=>f.raw.data.api.domains.serviceDomains.push({...f.raw.data.api.domains.serviceDomains[0],targetPort:null}),
  (f:any)=>f.raw.data.variablesForServiceDeployment.RAILWAY_DOCKERFILE_PATH='Dockerfile.web',
 ])('blocks incomplete, contradictory or foreign evidence (%#)',change=>{const f=fixture();change(f);expect(f.assess().status).toBe('UNKNOWN');expect(f.assess().configurationDigest).toBeNull();});
 it('requires explicit PORT and endpoint-to-active-service binding for an internal route',()=>{const f=fixture();f.raw.data.variablesForServiceDeployment.API_PROXY_UPSTREAM='http://report-track-api.railway.internal:8080';expect(f.assess().status).toBe('MATCH');delete f.internal.raw.data.apiSnapshot.variables.PORT;expect(f.assess().reasons).toContain('COMMERCIAL_API_ROUTE_UNVERIFIED');f.internal.raw.data.apiSnapshot.variables.PORT='8080';f.internal.endpoint.data.privateNetworkEndpoint.serviceInstanceId='foreign';expect(f.assess().status).toBe('UNKNOWN');});
 it('requires full resolved legacy evidence and keeps the support deadline',()=>{const f=fixture();f.native.configFile='/apps/web/railway.toml';expect(f.assess().status).toBe('UNKNOWN');const manifest=structuredClone(f.native);f.raw.data.web.activeDeployments[0].meta.serviceManifest=manifest;f.raw.data.web.activeDeployments[0].meta.resolvedFileConfig={configFile:'/apps/web/railway.toml',config:manifest};expect(inspect(f.raw,f.settings,'2026-11-14T10:00:00.000Z').status).toBe('MATCH');expect(inspect(f.raw,f.settings,'2026-12-01T00:00:00.000Z').reasons).toContain('EFFECTIVE_CONFIGURATION_UNVERIFIED');});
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
});
