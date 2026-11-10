import { createHash, randomBytes } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const worker = resolve("src/update-manager/fixture-activation-fs.cjs");
function context() {
  const root = mkdtempSync(join(tmpdir(), "um-fixture-")), token = randomBytes(16).toString("hex");
  writeFileSync(join(root, "fixture-marker.txt"), "SYNTHETIC:" + token, { flag: "wx" });
  for (const id of ["demo-a", "demo-b", "demo-c"]) {
    const dir = join(root, id); mkdirSync(dir); const hashes: Record<string, string> = {};
    for (const role of ["host.txt", "bridge.txt", "ui.txt"]) { const text = `SYNTHETIC:${id}:${role}`; writeFileSync(join(dir, role), text); hashes[role] = createHash("sha256").update(text).digest("hex"); }
    writeFileSync(join(dir, "manifest.json"), JSON.stringify({ id, hashes }));
  }
  const run = (operation: string, argument = "", mode = "") => spawnSync(process.execPath, [worker, root, token, operation, argument, mode], { encoding: "utf8", timeout: 10000 });
  const state = () => JSON.parse(readFileSync(join(root, "active.json"), "utf8"));
  return { root, token, run, state };
}

describe("filesystem activation in synthetic temporary directories", () => {
  it("atomically switches versions and validates the rollback target", () => {
    const c = context(); expect(c.run("activate", "demo-a").status).toBe(0); expect(c.run("activate", "demo-b").status).toBe(0);
    expect(c.state()).toEqual({ active: "demo-b", previous: "demo-a", revision: 2 });
    expect(c.run("rollback").status).toBe(0); expect(c.state()).toEqual({ active: "demo-a", previous: "demo-b", revision: 3 });
    writeFileSync(join(c.root, "demo-b", "ui.txt"), "SYNTHETIC:tampered");
    expect(c.run("rollback").status).toBe(1); expect(c.state()).toEqual({ active: "demo-a", previous: "demo-b", revision: 3 });
  });
  it("rejects missing files, wrong hashes, unapproved paths and preserves the pointer", () => {
    const c = context(); expect(c.run("activate", "demo-a").status).toBe(0);
    unlinkSync(join(c.root, "demo-b", "ui.txt")); expect(c.run("activate", "demo-b").status).toBe(1);
    writeFileSync(join(c.root, "demo-c", "bridge.txt"), "SYNTHETIC:wrong"); expect(c.run("activate", "demo-c").status).toBe(1);
    writeFileSync(join(c.root, "demo-a", "unexpected.txt"), "SYNTHETIC:extra"); expect(c.run("read").status).toBe(1);
    expect(c.run("activate", "../demo-a").status).toBe(1); expect(c.state()).toEqual({ active: "demo-a", previous: null, revision: 1 });
  });
  it.each([['crash-before-rename', 86, 'demo-a'], ['crash-after-rename', 87, 'demo-b']])("recovers after %s while retaining a valid pointer", (mode, code, active) => {
    const c = context(); expect(c.run("activate", "demo-a").status).toBe(0); expect(c.run("activate", "demo-b", mode).status).toBe(code);
    expect(c.state().active).toBe(active); expect(c.run("read").status).toBe(0);
    expect(c.run("recover").status).toBe(0);
    if (active === 'demo-b') { expect(c.run('rollback').status).toBe(0); expect(c.state().active).toBe('demo-a'); }
    else { expect(c.run('activate', 'demo-b').status).toBe(0); expect(c.state().previous).toBe('demo-a'); }
  });
  it("rejects another process while the lock is held and publishes only on release", async () => {
    const c = context(); expect(c.run('activate', 'demo-a').status).toBe(0);
    const child = spawn(process.execPath, [worker, c.root, c.token, 'activate', 'demo-b', 'pause'], { stdio: ['pipe','pipe','pipe'] });
    const closed = new Promise<number | null>((resolveClose, reject) => { child.once('error', reject); child.once('exit', resolveClose); });
    try {
      await new Promise<void>((done, reject) => { const timeout = setTimeout(() => reject(Error('lock timeout')), 8000); child.stdout.once('data', bytes => { clearTimeout(timeout); String(bytes).includes('LOCKED') ? done() : reject(Error('unexpected output')); }); child.once('error', reject); });
      expect(c.state().active).toBe('demo-a'); expect(c.run('activate', 'demo-c').status).toBe(1); expect(c.run('recover').status).toBe(1);
      child.stdin.end('continue'); expect(await closed).toBe(0); expect(c.state()).toEqual({ active: 'demo-b', previous: 'demo-a', revision: 2 });
    } finally { if (child.exitCode === null) child.kill(); }
  }, 20000);
  it("retries only bounded transient rename failures without a partial update", () => {
    const c = context(); expect(c.run('activate', 'demo-a').status).toBe(0);
    const script = `const fs=require('node:fs');const original=fs.renameSync;let attempts=0;const [worker,root,token,target,code,count]=process.argv.slice(1);fs.renameSync=(...args)=>{attempts++;if(attempts<=Number(count)){const e=new Error('synthetic');e.code=code;e.syscall='rename';throw e}return original(...args)};process.on('exit',()=>console.log('SYNTHETIC_RENAME_ATTEMPTS='+attempts));process.argv=[process.execPath,worker,root,token,'activate',target,''];require(worker);`;
    const runInjected = (code: string, count: number) => spawnSync(process.execPath, ['-e', script, worker, c.root, c.token, 'demo-b', code, String(count)], { encoding: 'utf8', timeout: 10000 });
    const denied = runInjected('EACCES', 1); expect(denied.status).toBe(1); expect(denied.stdout).toContain('SYNTHETIC_RENAME_ATTEMPTS=1'); expect(denied.stderr).toContain('SYNTHETIC_OPERATION_FAILED:EACCES:rename:UNKNOWN'); expect(c.state().active).toBe('demo-a');
    const exhausted = runInjected('EPERM', 20); expect(exhausted.status).toBe(1); expect(exhausted.stdout).toContain(`SYNTHETIC_RENAME_ATTEMPTS=${process.platform === 'win32' ? 20 : 1}`); expect(exhausted.stderr).toContain('SYNTHETIC_OPERATION_FAILED:EPERM:rename:UNKNOWN'); expect(c.state().active).toBe('demo-a');
    const recovered = runInjected('EPERM', 3);
    if (process.platform === 'win32') { expect(recovered.status).toBe(0); expect(recovered.stdout).toContain('SYNTHETIC_RENAME_ATTEMPTS=4'); expect(c.state()).toEqual({ active: 'demo-b', previous: 'demo-a', revision: 2 }); }
    else { expect(recovered.status).toBe(1); expect(recovered.stdout).toContain('SYNTHETIC_RENAME_ATTEMPTS=1'); expect(c.state().active).toBe('demo-a'); }
  }, 20000);
  it("never exposes a partial pointer to a concurrent reader process", async () => {
    const c = context(); expect(c.run('activate', 'demo-a').status).toBe(0);
    const script = `const fs=require('node:fs');let reads=0,invalid=0;console.log('READY');setInterval(()=>{try{const s=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));if(!['demo-a','demo-b'].includes(s.active)||!Number.isSafeInteger(s.revision))invalid++;reads++}catch{invalid++}},1);process.stdin.once('data',()=>{console.log(JSON.stringify({reads,invalid}));process.exit(0)});`;
    const child = spawn(process.execPath, ['-e', script, join(c.root, 'active.json')], { stdio: ['pipe','pipe','pipe'] });
    let output = ''; child.stdout.on('data', bytes => { output += String(bytes); });
    const exited = new Promise<number | null>((done, reject) => { child.once('error', reject); child.once('exit', done); });
    try {
      await new Promise<void>((done, reject) => { const timeout = setTimeout(() => reject(Error('reader timeout')), 8000); child.stdout.once('data', () => { clearTimeout(timeout); done(); }); child.once('error', reject); });
      for (let i = 0; i < 10; i++) {
        const operation = c.run('activate', i % 2 ? 'demo-a' : 'demo-b');
        const category = /SYNTHETIC_OPERATION_FAILED:(?:EPERM|EACCES|EBUSY|ENOENT|EEXIST|EINVAL|EIO|UNKNOWN):(?:open|rename|lstat|unlink|read|write|UNKNOWN):(?:INVALID_ROOT|INVALID_FILE|INVALID_PACKAGE|INVALID_STATE|INVALID_TARGET|INVALID_OPERATION|INVALID_LOCK|LOCK_OWNER_ALIVE|LOCK_CHANGED|UNKNOWN)/.exec(operation.stderr)?.[0] ?? 'NO_DIAGNOSTIC';
        expect(operation.status, `synthetic switch ${i}: ${category}`).toBe(0);
      }
      child.stdin.end('stop'); expect(await exited).toBe(0);
      const line = output.trim().split('\n').find(v => v.startsWith('{')); expect(line).toBeDefined();
      expect(JSON.parse(line!)).toMatchObject({ invalid: 0 }); expect(JSON.parse(line!).reads).toBeGreaterThan(0);
    } finally { if (child.exitCode === null) child.kill(); }
  }, 20000);
});
