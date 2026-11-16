import { Script } from 'node:vm';
import { posix } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { buildApiProcessCommand, apiSshArguments } from './api-process-transport';
import { COMMERCIAL_API_BEGIN as p, type ApiBaseline } from './api-release-profile';
import { approvedWebOnlyTarget } from './approved-read-only-targets';
import { createNativeApiRuntime } from './api-maintenance-runtime';

const instance='22222222-2222-4222-8222-222222222222',deployment='11111111-1111-4111-8111-111111111111',operation='44444444-4444-4444-8444-444444444444';
const processIdentity={pid:9,startTicks:'123',executable:'/opt/node/22/bin/node',cwd:'/app/apps/api',argv:['node','dist/main.js']};
async function signalFixture(change:'none'|'identity'|'pid'|'multiple'|'not_pipe'|'expired'='none'){
 const target=approvedWebOnlyTarget('commercial')!,kill=vi.fn(),write=vi.fn(),out:string[]=[],err:string[]=[];
 const fields=Array(20).fill('0');fields[0]='S';fields[19]='123';
 const env={RAILWAY_PROJECT_ID:change==='identity'?'wrong':target.projectId,RAILWAY_ENVIRONMENT_ID:target.environmentId,RAILWAY_SERVICE_ID:target.apiServiceId,
  RAILWAY_DEPLOYMENT_ID:deployment,RAILWAY_REPLICA_ID:instance,RAILWAY_GIT_COMMIT_SHA:p.baseline,DATABASE_URL:'synthetic-private-value-never-print'};
 const fs={readdirSync:()=>change==='multiple'?['9','10']:['9'],readlinkSync:(path:string)=>path.endsWith('/cwd')?processIdentity.cwd:processIdentity.executable,
  readFileSync:(path:string)=>path.endsWith('/cmdline')?'node\0dist/main.js\0':path.endsWith('/stat')?`9 (node) ${fields.join(' ')}`:Object.entries(env).map(([k,v])=>`${k}=${v}`).join('\0'),
  statSync:()=>({isFIFO:()=>change!=='not_pipe'}),writeFileSync:write};
 const expected={...processIdentity,pid:change==='pid'?8:9};
 const command=buildApiProcessCommand(instance,deployment,p.baseline,{operationId:operation,process:expected,windowEnds:Date.now()+(change==='expired'?-1:60000)});
 const encoded=/Buffer\.from\("([A-Za-z0-9+/=]+)"/.exec(command)![1]!,script=Buffer.from(encoded,'base64').toString();
 const req=vi.fn((name:string)=>{if(name==='node:fs')return fs;if(name==='node:path')return posix;if(name==='node:module')return{createRequire:()=>{throw Error('No DB allowed in signal branch')}};throw Error('unexpected module')});
 const proc={pid:900,kill,stdout:{write:(s:string)=>out.push(s)},stderr:{write:(s:string)=>err.push(s)},exitCode:0};
 await new Script(script).runInNewContext({require:req,process:proc,Buffer});
 return{kill,write,out:out.join(''),err:err.join(''),proc};
}
describe('API process transport — no hosted calls',()=>{
 it('discovers and pins the actual Node path/PID/start time, emits one marker and one SIGTERM',async()=>{
  const h=await signalFixture();expect(h.kill).toHaveBeenCalledExactlyOnceWith(9,'SIGTERM');expect(h.write).toHaveBeenCalledTimes(1);
  expect(h.write.mock.calls[0]?.[1]).toContain(operation);expect(h.out).toContain('ACKNOWLEDGED');expect(h.out+h.err).not.toContain('synthetic-private');
 });
 it.each(['identity','pid','multiple','not_pipe','expired'] as const)('refuses %s mismatch with no signal or marker',async change=>{
  const h=await signalFixture(change);expect(h.kill).not.toHaveBeenCalled();expect(h.write).not.toHaveBeenCalled();expect(h.proc.exitCode).toBe(1);expect(h.err).toBe('API_PROCESS_UNVERIFIED');
 });
 it('uses existing strict host trust, exact instance and no shell/session/reconnect/key registration',()=>{
  const configuration={identityFile:process.platform==='win32'?'C:\\safe\\key':'/safe/key',knownHostsFile:process.platform==='win32'?'C:\\safe\\known_hosts':'/safe/known_hosts'};
  const command=buildApiProcessCommand(instance,deployment,p.baseline),args=apiSshArguments(configuration,instance,command);
  expect(args).toContain('StrictHostKeyChecking=yes');expect(args).toContain('BatchMode=yes');expect(args).toContain('ConnectionAttempts=1');
  expect(args).toContain(`${instance}@ssh.railway.com`);expect(args.at(-1)).toBe(command);
  expect(args.join(' ')).not.toMatch(/accept-new|tmux|StrictHostKeyChecking=no|ProxyCommand/);
  expect(()=>buildApiProcessCommand('other',deployment,p.baseline)).toThrow();expect(()=>buildApiProcessCommand(instance,deployment,'f'.repeat(40))).toThrow();
  expect(()=>apiSshArguments(configuration,instance,'kill -TERM 1')).toThrow();
 });
 it('builds an inspection-only PostgreSQL transaction with the existing Commercial TLS helper and no business writes',()=>{
  const command=buildApiProcessCommand(instance,deployment,p.baseline),encoded=/Buffer\.from\("([A-Za-z0-9+/=]+)"/.exec(command)![1]!;
  const source=Buffer.from(encoded,'base64').toString();expect(source).toContain('BEGIN READ ONLY');expect(source).toContain('postgresTlsOptions');
  expect(source).toContain('verifyCommercialLegacyV20');expect(source).toContain('signalPermission');
  expect(source).not.toMatch(/query\(['"]\s*(?:INSERT|UPDATE|DELETE|ALTER|CREATE|DROP|COMMIT)\b/);
 });
 it('native mutation methods reject forged/serialized permits before credential, SSH or provider I/O',async()=>{
  const credentials=vi.fn(),runtime=createNativeApiRuntime({credentials,appSession:vi.fn(),executionEnabled:true});
  const op={id:operation,windowEnds:Date.now()+60000,baseline:{}} as any;
  const forged={kind:'API_MUTATION_PERMIT'} as any;
  expect(await runtime.signal(op,forged)).toBe('UNKNOWN');expect(await runtime.remove(op,forged)).toBe('UNKNOWN');
  expect(await runtime.dispatch(op,forged)).toEqual({deploymentId:null});expect(credentials).not.toHaveBeenCalled();
 });
});
