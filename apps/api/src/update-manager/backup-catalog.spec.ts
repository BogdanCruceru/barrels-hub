import { describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const fixture = vi.hoisted(() => ({ mode: "success", killed: false, calls: [] as {executable:string; args:string[]; options:Record<string,unknown>}[], change: null as (() => void) | null }));
vi.mock("node:child_process", async () => {
  const {EventEmitter}=await import("node:events");
  return {spawn:(executable:string,args:string[],options:Record<string,unknown>)=>{
    fixture.calls.push({executable,args,options});const child=new EventEmitter() as any;child.kill=()=>{fixture.killed=true;return true};
    if(fixture.mode!=='timeout')setImmediate(()=>{fixture.change?.();if(fixture.mode==='error')child.emit('error',Error('synthetic-private'));else child.emit('close',fixture.mode==='success'?0:1,null)});
    return child;
  }};
});
import { collectKnownDevtestChecksum, inspectLocalBackupCatalog, isKnownDevtestChecksum } from "./backup-recovery-evidence";

describe("historical backup catalog diagnostics", () => {
  it("checks synthetic bytes before and after a bounded offline list without claiming restore", async () => {
    const dir=mkdtempSync(join(tmpdir(),'um-catalog-')), file=join(dir,'synthetic.dump'), bytes=Buffer.from('synthetic-backup'), digest=createHash('sha256').update(bytes).digest('hex');
    try {
      writeFileSync(file,bytes,{flag:'wx'});fixture.calls=[];fixture.mode='success';fixture.change=null;
      const result=await inspectLocalBackupCatalog(file,digest);
      expect(result).toMatchObject({status:'MATCH',catalog:'READABLE',source:'LOCAL_FILE_BYTES_ONLY',authorizedToDeploy:false});
      expect(isKnownDevtestChecksum(result)).toBe(false);expect(fixture.calls).toHaveLength(1);
      expect(fixture.calls[0]?.args).toEqual(['--list',file]);expect(fixture.calls[0]?.options).toMatchObject({shell:false,windowsHide:true,stdio:'ignore'});
      expect(JSON.stringify(result)).not.toContain('synthetic-backup');
      fixture.mode='error';expect(await inspectLocalBackupCatalog(file,digest)).toMatchObject({status:'MATCH',catalog:'UNKNOWN'});
      fixture.mode='failed';expect(await inspectLocalBackupCatalog(file,digest)).toMatchObject({status:'MATCH',catalog:'UNKNOWN'});
      fixture.mode='success';fixture.change=()=>writeFileSync(file,'changed');
      expect(await inspectLocalBackupCatalog(file,digest)).toMatchObject({status:'MISMATCH',catalog:'UNKNOWN'});
      fixture.change=null;fixture.calls=[];expect((await collectKnownDevtestChecksum()).status).toBe('UNKNOWN');expect(fixture.calls).toHaveLength(0);
    } finally {fixture.change=null;rmSync(dir,{recursive:true,force:true});}
  });
  it("times out a stuck catalog process without claiming success", async () => {
    const dir=mkdtempSync(join(tmpdir(),'um-catalog-timeout-')),file=join(dir,'synthetic.dump'),bytes=Buffer.from('synthetic-backup'),digest=createHash('sha256').update(bytes).digest('hex');
    try {
      writeFileSync(file,bytes,{flag:'wx'});fixture.calls=[];fixture.mode='timeout';fixture.killed=false;fixture.change=null;
      const waitReal=setTimeout;
      vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
      const pending=inspectLocalBackupCatalog(file,digest);
      for(let i=0;i<100 && fixture.calls.length===0;i++)await new Promise<void>(done=>waitReal(done,10));
      expect(fixture.calls).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(5000);
      expect(await pending).toMatchObject({status:'MATCH',catalog:'UNKNOWN',authorizedToDeploy:false});expect(fixture.killed).toBe(true);
    } finally {vi.useRealTimers();fixture.mode='success';rmSync(dir,{recursive:true,force:true});}
  });
});
