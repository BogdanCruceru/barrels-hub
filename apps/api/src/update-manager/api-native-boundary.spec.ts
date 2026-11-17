import { EventEmitter } from 'node:events';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join,resolve,sep } from 'node:path';
import { afterEach,describe,expect,it,vi } from 'vitest';
const f=vi.hoisted(()=>({calls:[] as any[],wrongProject:false,timeout:false}));
vi.mock('node:https',()=>({request:(url:any,options:any,callback:any)=>{
 const req:any=new EventEmitter();req.destroy=()=>{};
 req.end=(body:string)=>queueMicrotask(()=>{
  const request=JSON.parse(body);f.calls.push({url,options,request});
  if(f.timeout&&!request.query.includes('projectToken')){req.emit('timeout');return;}
  const res:any=new EventEmitter();res.statusCode=200;callback(res);
  res.emit('data',Buffer.from(JSON.stringify({data:request.query.includes('projectToken')?{
   projectToken:{projectId:f.wrongProject?'wrong':'e46cb947-e96d-4fbe-8812-cefb98b64425',environmentId:'05f0f479-ad4a-4594-a747-465f008784bb'}
  }:request.query.includes('ApiNativeStop')?{deploymentStop:true}:{serviceInstanceDeployV2:'77777777-7777-4777-8777-777777777777'}})));res.emit('end');
 });return req;
}}));
import { DevtestApprovalStore } from './devtest-approval-store';
import { createNativeApiRuntime,createNativeCommercialPilotRuntime,createAutomaticCommercialRuntime } from './api-maintenance-runtime';
import { COMMERCIAL_API_BEGIN as p } from './api-release-profile';
import { approvedWebOnlyTarget } from './approved-read-only-targets';
const roots:string[]=[],stores:DevtestApprovalStore[]=[];
afterEach(()=>{f.calls=[];f.wrongProject=false;f.timeout=false;for(const s of stores.splice(0))s.close();for(const d of roots.splice(0)){
 if(!resolve(d).startsWith(resolve(tmpdir())+sep+'um-api-native-'))throw Error('cleanup target');rmSync(d,{recursive:true,force:true})}});
function dispatchFixture(pilot:boolean|'automatic'=false){
 const dir=mkdtempSync(join(tmpdir(),'um-api-native-'));roots.push(dir);const store=new DevtestApprovalStore(join(dir,'synthetic.sqlite'),{newVersion:5});stores.push(store);
 const j=store.apiOnly();j.enable('ENABLE_API_JOURNAL_V1');const b={deploymentId:'11111111-1111-4111-8111-111111111111',instanceId:'22222222-2222-4222-8222-222222222222',apiSha:p.baseline,
  webDeploymentId:'33333333-3333-4333-8333-333333333333',webSha:p.web,configurationHash:'a'.repeat(64),image:'sha256:'+'b'.repeat(64),
  process:{pid:9,startTicks:'123',executable:'/opt/node/22/bin/node',cwd:'/app/apps/api',argv:['node','dist/main.js']}};
 const {process:_process,...common}=b;
 const op=j.prepare(pilot==='automatic'?{...common,storageObjects:0,process:{kind:'RAILWAY_NATIVE_V1',instanceId:b.instanceId}}:b,'c'.repeat(64),'d'.repeat(64),Date.now()+60000);
 if(pilot!=='automatic'){j.claim(op.id,'SIGNAL');j.confirm(op.id,'SIGNAL');j.claim(op.id,'REMOVE');j.confirm(op.id,'REMOVE')}
 const permit=j.claim(op.id,pilot==='automatic'?'REMOVE':'DISPATCH'),operation=j.inspect(op.id)!;
 const factory=pilot==='automatic'?createAutomaticCommercialRuntime:pilot?createNativeCommercialPilotRuntime:createNativeApiRuntime;
 const runtime=factory({credentials:async()=> 'synthetic-project-token',appSession:async()=>{throw Error('not called')},executionEnabled:true});
 return{j,permit,operation,runtime};
}
describe('Native API serialization with sealed journal permits — HTTP mocked, no Railway execution',()=>{
 it('sends exactly one authenticated native stop for the pinned API deployment and preserves history',async()=>{
  const h=dispatchFixture('automatic');expect(await h.runtime.remove(h.operation,h.permit)).toBe('ACKNOWLEDGED');
  expect(await h.runtime.remove(h.operation,h.permit)).toBe('UNKNOWN');
  const calls=f.calls.filter(c=>!c.request.query.includes('projectToken'));expect(calls).toHaveLength(1);
  expect(calls[0].request.query).toContain('deploymentStop');expect(calls[0].request.query).not.toContain('deploymentRemove');
  expect(calls[0].request.variables).toEqual({id:h.operation.baseline.deploymentId});
  expect(calls[0].options.rejectUnauthorized).toBe(true);expect(calls[0].options.minVersion).toBe('TLSv1.2');
 });
 it('keeps an uncertain native stop claimed and never retries it',async()=>{
  const h=dispatchFixture('automatic');f.timeout=true;await expect(h.runtime.remove(h.operation,h.permit)).rejects.toThrow('API_PROVIDER_UNCERTAIN');
  expect(await h.runtime.remove(h.operation,h.permit)).toBe('UNKNOWN');
  expect(f.calls.filter(c=>!c.request.query.includes('projectToken'))).toHaveLength(1);
  expect(h.j.inspect(h.operation.id)?.steps).toMatchObject([{kind:'REMOVE',outcome:'RECORDED'}]);
 });
 it('serializes the assisted pilot dispatch through the same exact-project TLS boundary with no Web target or duplicate',async()=>{
  const h=dispatchFixture(true);expect(await h.runtime.dispatch(h.operation,h.permit)).toEqual({deploymentId:'77777777-7777-4777-8777-777777777777'});
  expect(await h.runtime.dispatch(h.operation,h.permit)).toEqual({deploymentId:null});
  const calls=f.calls.filter(c=>!c.request.query.includes('projectToken'));expect(calls).toHaveLength(1);
  expect(calls[0].options.rejectUnauthorized).toBe(true);expect(calls[0].options.minVersion).toBe('TLSv1.2');
  expect(calls[0].request.variables).toEqual({serviceId:approvedWebOnlyTarget('commercial')!.apiServiceId,environmentId:approvedWebOnlyTarget('commercial')!.environmentId,commitSha:p.candidate});
  expect(JSON.stringify(calls[0].request)).not.toContain(approvedWebOnlyTarget('commercial')!.webServiceId);
 });
 it('validates the exact project token then serializes only Commercial API and the full approved SHA once',async()=>{
  const h=dispatchFixture();expect(await h.runtime.dispatch(h.operation,h.permit)).toEqual({deploymentId:'77777777-7777-4777-8777-777777777777'});
  expect(await h.runtime.dispatch(h.operation,h.permit)).toEqual({deploymentId:null});
  const calls=f.calls.filter(c=>!c.request.query.includes('projectToken'));expect(calls).toHaveLength(1);
  const target=approvedWebOnlyTarget('commercial')!;
  expect(calls[0].request.variables).toEqual({serviceId:target.apiServiceId,environmentId:target.environmentId,commitSha:p.candidate});
  expect(JSON.stringify(calls[0].request)).not.toContain(target.webServiceId);
  expect(calls[0].url).toBe('https://backboard.railway.com/graphql/v2');expect(calls[0].options.rejectUnauthorized).toBe(true);
  expect(calls[0].options.minVersion).toBe('TLSv1.2');
 });
 it('retains a consumed, durable uncertain dispatch and never retries an HTTP timeout',async()=>{
  const h=dispatchFixture();f.timeout=true;await expect(h.runtime.dispatch(h.operation,h.permit)).rejects.toThrow('API_PROVIDER_UNCERTAIN');
  expect(await h.runtime.dispatch(h.operation,h.permit)).toEqual({deploymentId:null});
  expect(f.calls.filter(c=>!c.request.query.includes('projectToken'))).toHaveLength(1);
  expect(h.j.inspect(h.operation.id)?.steps.find(s=>s.kind==='DISPATCH')?.outcome).toBe('RECORDED');
 });
 it('blocks a wrong project credential before any mutation',async()=>{
  const h=dispatchFixture();f.wrongProject=true;await expect(h.runtime.dispatch(h.operation,h.permit)).rejects.toThrow();
  expect(f.calls).toHaveLength(1);expect(f.calls[0].request.query).toContain('projectToken');
 });
 it('revalidates the operator session after awaited provider identity and prevents a late mutation',async()=>{
  const h=dispatchFixture();
  await expect(h.runtime.dispatch(h.operation,h.permit,()=>f.calls.length===0)).rejects.toThrow('API_PROVIDER_UNCERTAIN');
  expect(f.calls).toHaveLength(1);expect(f.calls[0].request.query).toContain('projectToken');
  expect(await h.runtime.dispatch(h.operation,h.permit)).toEqual({deploymentId:null});
  expect(f.calls).toHaveLength(1);
 });
});
