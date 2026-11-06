import { describe, expect, it } from "vitest";
import { evaluate } from "./validator";
const inst = {id:"devtest",classification:"DEVTEST",railwayProjectId:"11111111-1111-4111-8111-111111111111",railwayEnvironmentId:"22222222-2222-4222-8222-222222222222",apiServiceId:"33333333-3333-4333-8333-333333333333",webServiceId:"44444444-4444-4444-8444-444444444444",supabaseProjectId:"aaaaaaaaaaaaaaaaaaaa",branch:"example/main",critical:false};
const registry = {version:1,instances:[inst]};
const manifest = {version:1,releaseId:"release-1",targetId:"devtest",sourceSha:"a".repeat(40),apiSha:"a".repeat(40),webSha:"a".repeat(40),minSchema:20,maxSchema:20,origin:"LEGACY",migrations:"none",rollbackCompatible:true,devtestAccepted:true};
const evidence = {observedAt:"2026-11-06T18:00:00.000Z",railwayProjectId:inst.railwayProjectId,railwayEnvironmentId:inst.railwayEnvironmentId,apiServiceId:inst.apiServiceId,webServiceId:inst.webServiceId,supabaseProjectId:inst.supabaseProjectId,branch:inst.branch,apiSha:manifest.apiSha,webSha:manifest.webSha,schemaVersion:20,schemaOrigin:"LEGACY",deploymentState:"SUCCESS",stagedChanges:false,backupVerified:true,testsVerified:true};
const now = new Date("2026-11-06T18:02:00.000Z");
describe("offline preflight", () => {
 it("never treats assertions as verified and never authorizes", () => {const r=evaluate(registry,manifest,evidence,now); expect(r.status).toBe("UNKNOWN"); expect(r.authorizedToDeploy).toBe(false); expect(r.checks.filter(c=>c.basis==="untrusted-declaration").every(c=>c.status!=="READY")).toBe(true);});
 it("rejects unvalidated and extra fields", () => {expect(evaluate(null,manifest,null).status).toBe("BLOCKED"); expect(evaluate({...registry,token:"DO_NOT_ECHO"},manifest,null).errors).toContain("registry_invalid"); expect(JSON.stringify(evaluate({...registry,token:"DO_NOT_ECHO"},manifest,null))).not.toContain("DO_NOT_ECHO");});
 it.each([{sourceSha:"main"},{minSchema:-1},{maxSchema:19},{minSchema:1.1},{origin:"other"},{releaseId:"../../x"}])("rejects invalid manifest %#", patch => expect(evaluate(registry,{...manifest,...patch},null).errors).toContain("manifest_invalid"));
 it("rejects duplicate resources and equal services",()=>{expect(evaluate({version:1,instances:[inst,{...inst,id:"other"}]},manifest,null).errors).toContain("duplicate_railwayProjectId"); expect(evaluate({version:1,instances:[{...inst,webServiceId:inst.apiServiceId}]},manifest,null).errors).toContain("duplicate_service");});
 it("blocks mismatch, staged changes, migration and missing target",()=>{expect(evaluate(registry,manifest,{...evidence,branch:"wrong"},now).status).toBe("BLOCKED");expect(evaluate(registry,manifest,{...evidence,stagedChanges:true},now).status).toBe("BLOCKED");expect(evaluate(registry,{...manifest,migrations:"required"},null).status).toBe("BLOCKED");expect(evaluate(registry,{...manifest,targetId:"other"},null).status).toBe("BLOCKED");});
 it("does not accept invalid dates or future snapshots",()=>{expect(evaluate(registry,manifest,{...evidence,observedAt:"2026-02-30T18:00:00.000Z"},now).errors).toContain("evidence_invalid");expect(evaluate(registry,manifest,{...evidence,observedAt:"2026-11-07T18:00:00.000Z"},now).checks.find(c=>c.id==="freshness")?.status).toBe("UNKNOWN");});
 it("reports null evidence as unknown",()=>expect(evaluate(registry,manifest,null).status).toBe("UNKNOWN"));
});

describe("Git branch validation", () => {
  it.each(["feature/.hidden", "feature/end.", "feature/bad..name", "feature//x", "feature/name.lock", "feature/name/", "feature/a b", "feature/a~b", "feature/a:b", "feature/a\\b"])("rejects invalid branch %s", branch => {
    expect(evaluate({version:1,instances:[{...inst,branch}]},manifest,null).errors).toContain("instance_invalid");
  });
  it.each(["main", "feature/update-manager-stage-1", "release/v20.1"])("accepts valid branch %s", branch => {
    expect(evaluate({version:1,instances:[{...inst,branch}]},manifest,null).errors).toBeUndefined();
  });
});
