import { Script } from 'node:vm';
import { posix } from 'node:path';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { buildApiProcessCommand } from './api-process-transport';
import { COMMERCIAL_API_BEGIN as p } from './api-release-profile';
import { approvedWebOnlyTarget } from './approved-read-only-targets';

const instance='22222222-2222-4222-8222-222222222222',deployment='11111111-1111-4111-8111-111111111111',id='44444444-4444-4444-8444-444444444444';
function fixture(change='none',durationMs=60000){
  const t=approvedWebOnlyTarget('commercial')!,events:string[]=[],files=new Set<string>(),out:string[]=[],err:string[]=[];
  let clock=Date.now();
  const env:Record<string,string>={RAILWAY_PROJECT_ID:t.projectId,RAILWAY_ENVIRONMENT_ID:t.environmentId,RAILWAY_SERVICE_ID:t.apiServiceId,
    RAILWAY_DEPLOYMENT_ID:deployment,RAILWAY_REPLICA_ID:instance,RAILWAY_GIT_COMMIT_SHA:p.baseline,PRIVATE_VALUE:'synthetic-private-do-not-print'};
  const keys=['PRIVATE_VALUE'],environmentHash=createHash('sha256').update(JSON.stringify({PRIVATE_VALUE:env.PRIVATE_VALUE})).digest('hex');
  if(change==='identity')env.RAILWAY_SERVICE_ID='wrong';if(change==='configuration')env.PRIVATE_VALUE='changed';
  let scans=0;
  const fs={constants:{O_WRONLY:1,O_CREAT:64,O_EXCL:128,O_NOFOLLOW:131072},
    readdirSync:()=>{scans++;return change==='multiple'?['9','10']:['9']},
    readlinkSync:(file:string)=>file.endsWith('/cwd')?'/app/apps/api':'/opt/node/22/bin/node',
    readFileSync:(file:string)=>{
      if(file==='/proc/uptime')return change==='relaunch'?'3 0':'500000 0';
      if(file.endsWith('/cmdline'))return 'node\0dist/main.js\0';
      if(file.endsWith('/stat')){const fields=Array(20).fill('0');fields[0]='S';fields[19]=change==='pid_reused'&&scans>1?'124':'123';return `9 (node) ${fields.join(' ')}`}
      return Object.entries(env).map(([k,v])=>`${k}=${v}`).join('\0');
    },statSync:()=>({isFIFO:()=>change!=='not_pipe'}),
    openSync:(file:string,flags:number,mode:number)=>{expect(flags&128).not.toBe(0);expect(flags&131072).not.toBe(0);expect(mode).toBe(0o600);
      if(files.has(file))throw Error('exists');files.add(file);events.push('claim');return 99},
    writeFileSync:(file:string|number,text:string)=>{if(file===99){events.push('fence');return}events.push('marker');expect(text).toContain(id);expect(text).toContain('OPERATOR_CONSOLE_V1');if(change==='marker_delay')clock+=61000},
    fsyncSync:()=>{events.push('fsync');if(change==='fsync')throw Error('synthetic fsync failure')},closeSync:()=>events.push('close'),
  };
  const kill=vi.fn(()=>{events.push('signal');if(change==='signal_error')throw Error('synthetic signal failure')});
  const command=buildApiProcessCommand(instance,deployment,p.baseline,{operationId:id,process:{kind:'OPERATOR_CONSOLE_V1',instanceId:instance},
    approvedAt:Date.now()-1000,windowEnds:Date.now()+(change==='expired'?-1:durationMs),evidenceHash:'a'.repeat(64),environmentHash,environmentKeys:keys});
  const script=Buffer.from(/Buffer\.from\("([A-Za-z0-9+/=]+)"/.exec(command)![1]!,'base64').toString();
  const run=async()=>{
    const proc={pid:900,kill,stdout:{write:(s:string)=>out.push(s)},stderr:{write:(s:string)=>err.push(s)},exitCode:0};
    const req=(name:string)=>{
      if(name==='node:fs')return fs;if(name==='node:path')return posix;if(name==='node:crypto')return{createHash};
      if(name==='node:child_process')return{execFileSync:(file:string,args:string[])=>{expect(file).toBe('/usr/bin/getconf');expect(args).toEqual(['CLK_TCK']);return '100\n'}};
      if(name==='node:module')return{createRequire:()=>{throw Error('No SQL or application bootstrap permitted in the signal packet')}};
      throw Error('unexpected dependency');
    };
    await new Script(script).runInNewContext({require:req,process:proc,Buffer,Date:class extends Date{static override now(){return clock}}});return proc;
  };
  return{run,kill,files,events,out,err,command,advance:(ms:number)=>{clock+=ms}};
}
describe('Single assisted packet — synthetic procfs; no real signal or hosted execution',()=>{
  it('allows execution near the ten-minute deadline but refuses execution at expiry',async()=>{
    const timely=fixture('none',600000);timely.advance(599999);expect((await timely.run()).exitCode).toBe(0);expect(timely.kill).toHaveBeenCalledOnce();
    const expired=fixture('none',600000);expired.advance(600000);expect((await expired.run()).exitCode).toBe(1);expect(expired.kill).not.toHaveBeenCalled();
  });
  it('durably fences before one marker and one direct SIGTERM without SQL, credentials or a shell retry',async()=>{
    const f=fixture();expect((await f.run()).exitCode).toBe(0);expect(f.kill).toHaveBeenCalledExactlyOnceWith(9,'SIGTERM');
    expect(f.events).toEqual(['claim','fence','fsync','close','marker','signal']);expect(f.out.join('')).toContain('ACKNOWLEDGED');
    expect(f.command+f.out.join('')+f.err.join('')).not.toContain('synthetic-private');
  });
  it('refuses a second paste even when the old Node still appears alive',async()=>{
    const f=fixture();await f.run();expect((await f.run()).exitCode).toBe(1);expect(f.kill).toHaveBeenCalledTimes(1);expect(f.events.filter(e=>e==='marker')).toHaveLength(1);
  });
  it('retains the remote fence after an uncertain signal instead of permitting another signal',async()=>{
    const f=fixture('signal_error');await f.run();await f.run();expect(f.kill).toHaveBeenCalledTimes(1);expect(f.files.size).toBe(1);
  });
  it.each(['identity','configuration','multiple','relaunch','pid_reused','expired','not_pipe','fsync','marker_delay'])('refuses %s before SIGTERM',async change=>{
    const f=fixture(change);expect((await f.run()).exitCode).toBe(1);expect(f.kill).not.toHaveBeenCalled();expect(f.out.join('')).not.toContain('ACKNOWLEDGED');
    expect(f.err.join('')).toBe('API_PROCESS_UNVERIFIED');
  });
  it('rejects arbitrary environment names and an unbound operation before making a packet',()=>{
    const signal={operationId:id,process:{kind:'OPERATOR_CONSOLE_V1' as const,instanceId:instance},approvedAt:Date.now(),windowEnds:Date.now()+60000,
      evidenceHash:'a'.repeat(64),environmentHash:'b'.repeat(64),environmentKeys:['PRIVATE_VALUE']};
    expect(()=>buildApiProcessCommand(instance,deployment,p.baseline,{...signal,environmentKeys:['X;kill']})).toThrow();
    expect(()=>buildApiProcessCommand(instance,deployment,p.baseline,{...signal,process:{kind:'OPERATOR_CONSOLE_V1',instanceId:id}})).toThrow();
  });
});
