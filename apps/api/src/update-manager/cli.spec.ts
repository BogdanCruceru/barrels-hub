import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { Readable } from "node:stream";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import { runCli } from "./cli";
import compact from "./fixtures/release-phase1/compact-chat-devtest.json";

const MAX = 1024 * 1024;
const instance = { id: "devtest", classification: "DEVTEST", railwayProjectId: "11111111-1111-4111-8111-111111111111", railwayEnvironmentId: "22222222-2222-4222-8222-222222222222", apiServiceId: "33333333-3333-4333-8333-333333333333", webServiceId: "44444444-4444-4444-8444-444444444444", supabaseProjectId: "aaaaaaaaaaaaaaaaaaaa", branch: "example/main", critical: false };
const manifest = { version: 1, releaseId: "release-1", targetId: "devtest", sourceSha: "a".repeat(40), apiSha: "a".repeat(40), webSha: "a".repeat(40), minSchema: 20, maxSchema: 20, origin: "LEGACY", migrations: "none", rollbackCompatible: true, devtestAccepted: true };
const valid = JSON.stringify({ registry: { version: 1, instances: [instance] }, manifest, evidence: null });
const stream = (...parts: Uint8Array[]) => Readable.from(parts);
const result = (r: {output:string}) => JSON.parse(r.output);

describe("stdin CLI", () => {
  it("rejects all arguments without reading input", async () => {
    const unread = async function* () { throw Error("must not read"); };
    const r = await runCli(["secret-value"], Readable.from(unread()));
    expect(r.code).toBe(2); expect(r.output).not.toContain("secret-value"); expect(result(r).reason).toBe("usage");
  });
  it("accepts structured fragmented stdin and preserves untrusted status", async () => {
    const b=Buffer.from(valid); const r=await runCli([],stream(b.subarray(0,7),b.subarray(7)));
    expect(r.code).toBe(1); expect(result(r).status).toBe("UNKNOWN"); expect(result(r).authorizedToDeploy).toBe(false);
  });
  it("handles empty EOF, invalid JSON and invalid envelopes", async () => {
    expect(result(await runCli([],stream())).reason).toBe("empty_input");
    const r=await runCli([],stream(Buffer.from("secret-invalid"))); expect(result(r).reason).toBe("invalid_json"); expect(r.output).not.toContain("secret-invalid");
    expect(result(await runCli([],stream(Buffer.from("{}")))).reason).toBe("invalid_envelope");
    expect(result(await runCli([],stream(Buffer.from([0xff])))).reason).toBe("invalid_json");
  });
  it("accepts exactly 1 MiB and refuses one extra byte, even fragmented", async () => {
    const exact=Buffer.from(valid + " ".repeat(MAX-Buffer.byteLength(valid)));
    expect((await runCli([],stream(exact))).code).toBe(1);
    const r=await runCli([],stream(exact,Buffer.from("x"))); expect(r.code).toBe(2); expect(result(r).reason).toBe("input_too_large");
    expect(result(await runCli([],stream(Buffer.alloc(MAX+1)))).reason).toBe("input_too_large");
  });
  it("fails closed on read errors without exposing messages", async () => {
    const broken=async function* (): AsyncGenerator<Uint8Array> { yield Buffer.from("{"); throw Error("private-read-error"); };
    const r=await runCli([],Readable.from(broken())); expect(r.code).toBe(2); expect(result(r).reason).toBe("input_read_failed"); expect(r.output).not.toContain("private-read-error");
  });
  it("fails closed when the stream closes before EOF", async () => {
    const closed = new Readable({ read() { this.destroy(); } });
    expect(result(await runCli([],closed)).reason).toBe("input_read_failed");
  });
  it("runs the real CLI entry point with real process exit codes and guarded imports", () => {
    const dir=mkdtempSync(join(tmpdir(),"um-stdin-"));
    try {
      for (const name of [
        "validator", "cli", "release-manifest", "release-evidence", "release-classification", "release-report",
        "historical-change-path", "approved-read-only-targets", "commercial-iphone-preparation", "api-release-profile",
      ]) {
        const source=readFileSync(join(__dirname,`${name}.ts`),"utf8");
        writeFileSync(join(dir,`${name}.js`),ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText);
      }
      const guard=join(dir,"guard.cjs");
      writeFileSync(guard,`const M=require('module'),old=M._load;M._load=function(id,...args){if(['fs','node:fs','fs/promises','node:fs/promises','net','node:net','http','node:http','https','node:https','dns','node:dns','child_process','node:child_process','node:sqlite'].includes(id))throw Error('blocked module');return old.call(this,id,...args)};`);
      const invoke=(data:string,args:string[]=[])=>spawnSync(process.execPath,["-r",guard,join(dir,"cli.js"),...args],{input:data,encoding:"utf8",timeout:10000});
      const ok=invoke(valid); expect(ok.status).toBe(1); expect(JSON.parse(ok.stdout).authorizedToDeploy).toBe(false);
      const replay = invoke(JSON.stringify(compact), ["--markdown"]);
      expect(replay.status).toBe(1);
      expect(replay.stdout).toContain("Clasă dedusă " + String.fromCharCode(96) + "WEB_ONLY");
      expect(replay.stdout).toContain("18/18");
      expect(replay.stdout).toContain("authorizedToDeploy false");
      const bad=invoke("{"); expect(bad.status).toBe(2); expect(JSON.parse(bad.stdout).reason).toBe("invalid_json");
      const usage=invoke(valid,["some-path"]); expect(usage.status).toBe(2); expect(JSON.parse(usage.stdout).reason).toBe("usage");
      const empty=invoke(""); expect(empty.status).toBe(2); expect(JSON.parse(empty.stdout).reason).toBe("empty_input");
      const huge=invoke("x".repeat(MAX+1)); expect(huge.status).toBe(2); expect(JSON.parse(huge.stdout).reason).toBe("input_too_large");
    } finally { rmSync(dir,{recursive:true,force:true}); }
  });
});
