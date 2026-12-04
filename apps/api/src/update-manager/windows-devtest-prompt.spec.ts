import { EventEmitter } from "node:events";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { requestWindowsDevtestArchivePassword, requestWindowsDevtestCredentials, requestWindowsDevtestProjectToken, requestWindowsCommercialCredentials, requestWindowsCommercialProjectToken } from "./windows-devtest-prompt";

function child() { const process = new EventEmitter() as any; process.stdout = new PassThrough(); process.kill = vi.fn(); return process; }
afterEach(()=>vi.useRealTimers());
describe.skipIf(process.platform!=="win32")("graphical DevTest sign-in with synthetic input",()=>{
  it('labels both Commercial dialogs explicitly and retains masked private-pipe input',async()=>{
    for(const kind of ['application','project']){
      const fake=child(),start=vi.fn(()=>fake),value=randomBytes(24).toString('base64url');
      const result=kind==='project'?requestWindowsCommercialProjectToken(undefined,start as never):requestWindowsCommercialCredentials(undefined,start as never);
      const args=start.mock.calls[0] as unknown as [string,string[]],script=Buffer.from(args[1][args[1].indexOf('-EncodedCommand')+1]!,'base64').toString('utf16le');
      expect(script).toContain('Report & Track Commercial');expect(script).not.toContain('Client Production');expect(script).toContain('UseSystemPasswordChar');
      fake.stdout.write(JSON.stringify(kind==='project'?{credential:value}:{username:'synthetic.commercial',pin:'2468'}));fake.emit('close',0);await result;expect(JSON.stringify(start.mock.calls)).not.toContain(value);expect(JSON.stringify(start.mock.calls)).not.toContain('synthetic.commercial');
    }
  });
  it("receives a masked-dialog result over a private pipe without putting it in arguments",async()=>{
    const fake=child(),start=vi.fn(()=>fake),result=requestWindowsDevtestCredentials(undefined,start as never);
    fake.stdout.write(JSON.stringify({username:'synthetic.operator',pin:'2468'}));fake.emit('close',0);
    expect(await result).toEqual({username:'synthetic.operator',pin:'2468'});
    expect(JSON.stringify(start.mock.calls)).not.toContain('synthetic.operator');expect(JSON.stringify(start.mock.calls)).not.toContain('2468');
  });
  it("fails closed on cancellation or malformed input",async()=>{
    const fake=child(),abort=new AbortController(),result=requestWindowsDevtestCredentials(abort.signal,(()=>fake) as never);abort.abort();
    await expect(result).rejects.toThrow('APPLICATION_DIALOG_CANCELLED');expect(fake.kill).toHaveBeenCalledOnce();
    const invalid=child(),next=requestWindowsDevtestCredentials(undefined,(()=>invalid) as never);invalid.stdout.write('{"username":"synthetic.operator","pin":"bad"}');invalid.emit('close',0);
    await expect(next).rejects.toThrow('APPLICATION_DIALOG_INVALID_RESPONSE');
  });
  it("distinguishes startup failure, cancellation and an invalid response without exposing errors",async()=>{
    const startFailure=requestWindowsDevtestCredentials(undefined,(()=>{throw Error('SYNTHETIC_PRIVATE_FAILURE')}) as never);
    await expect(startFailure).rejects.toThrow('APPLICATION_DIALOG_START_FAILED');
    const failedSpawn=child(),spawnError=requestWindowsDevtestCredentials(undefined,(()=>failedSpawn) as never);failedSpawn.emit('error',Error('SYNTHETIC_PRIVATE_FAILURE'));await expect(spawnError).rejects.toThrow('APPLICATION_DIALOG_START_FAILED');
    const badExit=child(),failed=requestWindowsDevtestCredentials(undefined,(()=>badExit) as never);badExit.emit('close',1);await expect(failed).rejects.toThrow('APPLICATION_DIALOG_PROCESS_FAILED');
    const cancelled=child(),closed=requestWindowsDevtestCredentials(undefined,(()=>cancelled) as never);cancelled.emit('close',0);await expect(closed).rejects.toThrow('APPLICATION_DIALOG_CANCELLED');
    const malformed=child(),invalid=requestWindowsDevtestCredentials(undefined,(()=>malformed) as never);malformed.stdout.write('not-json');malformed.emit('close',0);await expect(invalid).rejects.toThrow('APPLICATION_DIALOG_INVALID_RESPONSE');
    const oversized=child(),tooLong=requestWindowsDevtestCredentials(undefined,(()=>oversized) as never);oversized.stdout.write('x'.repeat(4097));await expect(tooLong).rejects.toThrow('APPLICATION_DIALOG_INVALID_RESPONSE');expect(oversized.kill).toHaveBeenCalledOnce();
    vi.useFakeTimers();
    const stalled=child(), cancel=new AbortController(), pending=requestWindowsDevtestCredentials(cancel.signal,(()=>stalled) as never);
    const cancelledByCaller=expect(pending).rejects.toThrow('APPLICATION_DIALOG_CANCELLED');
    await vi.advanceTimersByTimeAsync(600000);
    expect(stalled.kill).not.toHaveBeenCalled();
    cancel.abort();
    await cancelledByCaller;
    expect(stalled.kill).toHaveBeenCalledOnce();
  });
  it.runIf(process.env.UPDATE_MANAGER_NATIVE_DIALOG_TEST==='1').each([
    ['application',requestWindowsDevtestCredentials],
    ['project',requestWindowsDevtestProjectToken],
  ] as const)('opens and closes the native %s dialog visibly without entered credentials',async(_name,request)=>{
    const controller=new AbortController();let captured='';
    const start=(file:string,args:string[])=>{
      const index=args.indexOf('-EncodedCommand')+1;if(index<1||!args[index])throw Error('TEST_SETUP_INVALID');
      const script=Buffer.from(args[index]!, 'base64').toString('utf16le'),marker='if ($form.ShowDialog()';if(!script.includes(marker))throw Error('TEST_SETUP_INVALID');
      const probe=`
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class UpdateManagerVisibilityProbe { [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr handle); }'
$form.Text='TEST - NU INTRODUCE DATE'
foreach ($control in $form.Controls) { $control.Enabled=$false }
$form.Add_Shown({ if ([UpdateManagerVisibilityProbe]::IsWindowVisible($form.Handle)) { [Console]::Error.WriteLine('SYNTHETIC_NATIVE_VISIBLE') }; $form.Close() })
`;
      const instrumented=script.replace(marker,probe+marker),safeArgs=args.slice();safeArgs[index]=Buffer.from(instrumented,'utf16le').toString('base64');
      const process=spawn(file,safeArgs,{windowsHide:true,stdio:['ignore','pipe','pipe']});process.stderr.setEncoding('utf8');process.stderr.on('data',chunk=>{if(captured.length<4096)captured+=chunk});return process;
    };
    const timeout=setTimeout(()=>controller.abort(),15000);timeout.unref();
    try{await expect(request(controller.signal,start as never)).rejects.toThrow(_name==='application'?'APPLICATION_DIALOG_CANCELLED':'CREDENTIAL_CANCELLED');expect(captured.includes('SYNTHETIC_NATIVE_VISIBLE')).toBe(true);}finally{clearTimeout(timeout);}
  },20000);
  it("accepts the archive password only after matching masked confirmation", async () => {
    const secret = randomBytes(24).toString("base64url");
    const fake = child(), start = vi.fn(() => fake);
    const entered = requestWindowsDevtestArchivePassword(undefined, start as never);
    const args = start.mock.calls[0] as unknown as [string, string[]];
    const script = Buffer.from(args[1].at(-1)!, "base64").toString("utf16le");
    expect(script.match(/UseSystemPasswordChar/g)).toHaveLength(2);
    expect(script.includes(secret)).toBe(false);
    fake.stdout.write(JSON.stringify({ password: secret, confirmation: secret }));
    fake.emit("close", 0);
    expect(await entered === secret).toBe(true);
    const mismatch = child();
    const rejected = requestWindowsDevtestArchivePassword(undefined, (() => mismatch) as never);
    mismatch.stdout.write(JSON.stringify({ password: secret, confirmation: secret + "x" }));
    mismatch.emit("close", 0);
    await expect(rejected).rejects.toThrow("ARCHIVE_PASSWORD_INVALID");
  });
  it("accepts one masked project credential without putting it in process arguments",async()=>{
    const value=randomBytes(24).toString('base64url'),fake=child(),start=vi.fn(()=>fake),result=requestWindowsDevtestProjectToken(undefined,start as never);
    fake.stdout.write(JSON.stringify({credential:value}));fake.emit('close',0);expect(await result===value).toBe(true);expect(JSON.stringify(start.mock.calls).includes(value)).toBe(false);
    const cancelled=child(),next=requestWindowsDevtestProjectToken(undefined,(()=>cancelled) as never);cancelled.emit('close',0);await expect(next).rejects.toThrow('CREDENTIAL_CANCELLED');
  });
});
