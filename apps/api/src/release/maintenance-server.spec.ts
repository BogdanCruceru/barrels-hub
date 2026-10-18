import { createServer } from "node:net";
import { spawn,type ChildProcess } from "node:child_process";
import { resolve } from "node:path";
import { mkdtempSync,rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe,expect,it,vi } from "vitest";
import { bootSelected } from "./maintenance-server";

describe('maintenance-only boot',()=>{
  it('never invokes normal startup and refuses business/readiness while liveness is explicit',async()=>{
    const normal=vi.fn(async()=>{throw new Error('AppModule must not load');});
    const server=await bootSelected('maintenance',0,normal,'127.0.0.1');
    try {
      const base=`http://127.0.0.1:${(server.address() as {port:number}).port}`;
      const live=await fetch(base+'/api/v1/health/live');expect(live.status).toBe(200);expect(await live.json()).toEqual({status:'maintenance',ready:false});
      for(const path of ['/api/v1/health/ready','/api/v1/requests/tasks','/api/v1/requests/tasks/id/reassign-v19']) {
        const response=await fetch(base+path,{method:'POST'});expect(response.status).toBe(503);
        expect(response.headers.get('cache-control')).toBe('no-store');
      }
      expect(normal).not.toHaveBeenCalled();
    } finally {await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
  });
  it('normal default runs the callback, invalid mode runs nothing',async()=>{
    const normal=vi.fn(async()=>42);expect(await bootSelected(undefined,0,normal)).toBe(42);
    await expect(bootSelected('invalid',0,normal)).rejects.toThrow();expect(normal).toHaveBeenCalledTimes(1);
  });
  it('actual built main in maintenance never imports AppModule/pg, even with database and workers configured',async()=>{
    const probe=createServer();await new Promise<void>(resolve=>probe.listen(0,'127.0.0.1',resolve));
    const port=(probe.address() as {port:number}).port;await new Promise<void>(resolve=>probe.close(()=>resolve()));
    const entry=resolve('dist/main.js');
    const code=`const Module=require('node:module');const original=Module._load;Module._load=function(id,...args){if(id==='pg'||id.includes('app.module')||id.includes('database.service'))throw Error('FORBIDDEN_BOOT_DEPENDENCY');return original.call(this,id,...args)};require(${JSON.stringify(entry)});`;
    const directory=mkdtempSync(join(tmpdir(),'barrels-maintenance-'));
    const child:ChildProcess=spawn(process.execPath,['-e',code],{cwd:directory,env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,
      API_RELEASE_MODE:'maintenance',PORT:String(port),DATABASE_URL:'postgresql://127.0.0.1:1/never_test',DATA_STORE:'postgres',
      WEB_PUSH_ENABLED:'true',WEB_PUSH_DELIVERY_ENABLED:'true',ATTACHMENTS_ENABLED:'true'},stdio:['ignore','pipe','pipe']});
    let output='';child.stdout?.on('data',chunk=>{output+=String(chunk);});child.stderr?.on('data',chunk=>{output+=String(chunk);});
    try {
      let response:Response|undefined;
      for(let i=0;i<100&&!response;i++){try{response=await fetch(`http://127.0.0.1:${port}/api/v1/health/ready`);}catch{await new Promise(resolve=>setTimeout(resolve,20));}}
      expect(response?.status,output).toBe(503);expect(output).not.toContain('FORBIDDEN_BOOT_DEPENDENCY');
    } finally {if(child.exitCode===null){const exited=new Promise<void>(resolve=>child.once('exit',()=>resolve()));child.kill();await exited;}rmdirSync(directory);}
  },15000);
});
