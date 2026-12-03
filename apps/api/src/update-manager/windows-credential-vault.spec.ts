import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createApplicationLoginVault, createClientCredentialVault, createClientProjectCredentialVault, createCommercialProjectCredentialVault, createDevtestCredentialVault, createDevtestProjectCredentialVault, createViewerCredentialVault } from "./windows-credential-vault";

const roots: string[] = [];
const root = () => { const value=mkdtempSync(join(tmpdir(),"um-viewer-vault-test-")); roots.push(value); return value; };
afterEach(() => { for (const value of roots.splice(0)) rmSync(value,{recursive:true,force:true}); });

describe("Windows viewer credential vault with synthetic values",()=>{
  it('isolates the Commercial project credential across restart, replacement and removal',async()=>{
    const base=root(),protection={protect:(v:Buffer)=>Buffer.from(v.map(b=>b^0xaa)),unprotect:(v:Buffer)=>Buffer.from(v.map(b=>b^0xaa))};
    const commercial=createCommercialProjectCredentialVault(base,protection),client=createClientProjectCredentialVault(base,protection),devtest=createDevtestProjectCredentialVault(base,protection);
    await client.save('synthetic-client');await devtest.save('synthetic-devtest');await commercial.save('synthetic-commercial');
    expect(await createCommercialProjectCredentialVault(base,protection).load()).toBe('synthetic-commercial');expect(readFileSync(join(base,'BarrelHub','UpdateManager','CredentialVault','commercial-project-token.dat')).includes(Buffer.from('synthetic-commercial'))).toBe(false);
    await commercial.save('synthetic-replacement');expect(await commercial.load()).toBe('synthetic-replacement');await commercial.clear();expect(await commercial.load()).toBeNull();expect(await client.load()).toBe('synthetic-client');expect(await devtest.load()).toBe('synthetic-devtest');
  });
  it.skipIf(process.platform!=="win32")("protects, restores, rotates and revokes across instances",async()=>{
    const base=root(),first=createViewerCredentialVault(base),token='synthetic-viewer-refresh-token-1';
    expect(await first.load()).toBeNull();await first.save(token);
    const file=join(base,'BarrelHub','UpdateManager','CredentialVault','railway-viewer.dat'),bytes=readFileSync(file);
    expect(bytes.includes(Buffer.from(token))).toBe(false);
    const restarted=createViewerCredentialVault(base);expect(await restarted.load()).toBe(token);
    await restarted.markPending('viewer-v1:pending');expect(await createViewerCredentialVault(base).load()).toBe('viewer-v1:pending');
    await restarted.save('synthetic-viewer-refresh-token-2');expect(await first.load()).toBe('synthetic-viewer-refresh-token-2');
    await first.clear();expect(await restarted.load()).toBeNull();
  },15000);
  it('fails closed on invalid plaintext or damaged encrypted data',async()=>{
    const base=root(),protection={protect:(value:Buffer)=>Buffer.from(value.map(byte=>byte^0xaa)),unprotect:(value:Buffer)=>Buffer.from(value.map(byte=>byte^0xaa))},vault=createViewerCredentialVault(base,protection);
    await expect(vault.save('line\nbreak')).rejects.toThrow('VAULT_UNAVAILABLE');
    await vault.save('synthetic-token');const file=join(base,'BarrelHub','UpdateManager','CredentialVault','railway-viewer.dat');writeFileSync(file,Buffer.alloc(0));
    await expect(vault.load()).rejects.toThrow('VAULT_UNAVAILABLE');
  });
  it('keeps Railway and DevTest credentials in separate protected files',async()=>{
    const base=root(),protection={protect:(value:Buffer)=>Buffer.from(value.map(byte=>byte^0xaa)),unprotect:(value:Buffer)=>Buffer.from(value.map(byte=>byte^0xaa))};
    const railway=createViewerCredentialVault(base,protection),devtest=createDevtestCredentialVault(base,protection);
    await railway.save('synthetic-railway');expect(await devtest.load()).toBeNull();await devtest.save('synthetic-devtest');
    expect(await railway.load()).toBe('synthetic-railway');expect(await devtest.load()).toBe('synthetic-devtest');
  });
  it.skipIf(process.platform!=="win32")('protects a separate project credential and restores it after restart',async()=>{
    const base=root(),value=randomBytes(24).toString('base64url'),replacement=randomBytes(24).toString('base64url'),vault=createDevtestProjectCredentialVault(base);await vault.save(value);
    const bytes=readFileSync(join(base,'BarrelHub','UpdateManager','CredentialVault','devtest-project-token.dat'));expect(bytes.includes(Buffer.from(value))).toBe(false);
    expect(await createDevtestProjectCredentialVault(base).load()===value).toBe(true);expect(await createViewerCredentialVault(base).load()).toBeNull();
    await vault.save(replacement);expect(await createDevtestProjectCredentialVault(base).load()===replacement).toBe(true);
    await vault.clear();expect(await vault.load()).toBeNull();
  },15000);
  it.skipIf(process.platform!=="win32")('reloads the protected project credential in a fresh process',async()=>{
    const base=root(),value=randomBytes(24).toString('base64url'),vault=createDevtestProjectCredentialVault(base);await vault.save(value);
    const script=`const fs=require('node:fs'),ts=require('typescript'),input=JSON.parse(fs.readFileSync(0,'utf8'));
      require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,file);
      require(input.source).createDevtestProjectCredentialVault(input.base).load().then(value=>process.stdout.write(value===input.expected?'MATCH':'MISMATCH'),()=>{process.exitCode=1});`;
    const child=spawnSync(process.execPath,['-e',script],{input:JSON.stringify({base,expected:value,source:resolve(process.cwd(),'src/update-manager/windows-credential-vault.ts')}),encoding:'utf8',windowsHide:true,timeout:15000,maxBuffer:2048});
    expect(child.status).toBe(0);expect(child.stdout).toBe('MATCH');
  },20000);
  it.skipIf(process.platform!=="win32")("reloads separate application logins in a fresh Windows process", async () => {
    const base = root(), targets = ["development-test", "client-production", "commercial"] as const;
    const values = targets.map((_, index) => "app-login-v1:" + Buffer.from(JSON.stringify({
      username: "synthetic." + index, pin: String(2468 + index),
    })).toString("base64url"));
    for (const [index, target] of targets.entries()) await createApplicationLoginVault(base, target).save(values[index]!);
    const names = ["devtest-app-login.dat", "client-app-login.dat", "commercial-app-login.dat"];
    for (const name of names) {
      const file = readFileSync(join(base,"BarrelHub","UpdateManager","CredentialVault",name));
      expect(values.some(value => file.includes(Buffer.from(value)))).toBe(false);
    }
    const script = `const fs=require('node:fs'),ts=require('typescript'),input=JSON.parse(fs.readFileSync(0,'utf8'));
      require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,file);
      const {createApplicationLoginVault}=require(input.source);
      Promise.all(input.targets.map(t=>createApplicationLoginVault(input.base,t).load()))
        .then(values=>process.stdout.write(values.every((v,i)=>v===input.values[i])?'MATCH':'MISMATCH'),()=>{process.exitCode=1;});`;
    const child = spawnSync(process.execPath, ["-e",script], { input: JSON.stringify({base,targets,values,
      source:resolve(process.cwd(),"src/update-manager/windows-credential-vault.ts")}), encoding:"utf8", windowsHide:true, timeout:25000 });
    expect(child.status).toBe(0);
    expect(child.stdout).toBe("MATCH");
    await createApplicationLoginVault(base,"client-production").clear();
    expect(await createApplicationLoginVault(base,"client-production").load()).toBeNull();
    expect(await createApplicationLoginVault(base,"development-test").load()).toBe(values[0]);
    expect(await createApplicationLoginVault(base,"commercial").load()).toBe(values[2]);
  }, 40000);
  it.skipIf(process.platform!=="win32")('excludes concurrent users of the same local viewer vault',async()=>{
    const base=root(),first=createViewerCredentialVault(base),second=createViewerCredentialVault(base);let release!:()=>void,started!:()=>void;
    const acquired=new Promise<void>(resolve=>{started=resolve}),holding=first.withLock(async()=>{started();await new Promise<void>(resolve=>{release=resolve})});
    await acquired;await expect(second.withLock(async()=>{})).rejects.toThrow('VAULT_UNAVAILABLE');release();await holding;
    await expect(second.withLock(async()=>"available")).resolves.toBe("available");
  });
});

it('separates Client credentials/session, DevTest credentials/session and viewer OAuth in one Windows profile',async()=>{
 const base=root(),token=randomBytes(24).toString('base64url'),session='client-v1:ready:synthetic-cookie',client=createClientProjectCredentialVault(base);await client.save(token);await createClientCredentialVault(base).save(session);
 expect((await createClientProjectCredentialVault(base).load())===token).toBe(true);expect(await createClientCredentialVault(base).load()).toBe(session);
 expect(await createDevtestProjectCredentialVault(base).load()).toBeNull();expect(await createDevtestCredentialVault(base).load()).toBeNull();expect(await createViewerCredentialVault(base).load()).toBeNull();
 await createClientCredentialVault(base).markPending('client-v1:pending');expect(await createClientCredentialVault(base).load()).toBe('client-v1:pending');
});
