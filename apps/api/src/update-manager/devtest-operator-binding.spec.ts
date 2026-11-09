import { describe, expect, it, vi } from "vitest";
import type { DevtestApprovalStore } from "./devtest-approval-store";
import { APPROVED_READ_ONLY_TARGETS } from "./approved-read-only-targets";
const fixtures = vi.hoisted(() => ({ github: null as unknown, railway: null as unknown }));
vi.mock("./github-candidate", () => ({ isTrustedGithubCandidate: (x: unknown) => x === fixtures.github }));
vi.mock("./browser-oauth", () => ({ isTrustedBrowserObservation: (x: unknown) => x === fixtures.railway }));
import { bindDevtestOperatorApproval, inspectDevtestExecution } from "./devtest-execution-coordinator";
const t=APPROVED_READ_ONLY_TARGETS.find(x=>x.id==='development-test')!, sha='a'.repeat(40), hash='b'.repeat(64), approvalId='11111111-1111-1111-1111-111111111111', intentId='22222222-2222-2222-2222-222222222222';
function scenario() {
  const now=Date.now(), observedAt=new Date(now).toISOString(), expiresAt=new Date(now+20000).toISOString();
  fixtures.github={status:'VERIFIED_SOURCE',repository:'BogdanCruceru/barrels-hub',ref:'refs/heads/codex/approval-no-self-20261030',sha,approvedForRelease:false,authorizedToDeploy:false,observedAt,expiresAt};
  fixtures.railway={instanceId:t.id,projectId:t.projectId,environmentId:t.environmentId,provenance:'VERIFIED',source:'RAILWAY_OAUTH',authorizedToDeploy:false,observedAt,expiresAt,services:{api:{serviceId:t.apiServiceId,id:'33333333-3333-3333-3333-333333333333',sha,state:'SUCCESS'},web:{serviceId:t.webServiceId,id:'44444444-4444-4444-4444-444444444444',sha,state:'SUCCESS'}}};
  let active=true; const approval={id:approvalId,sha,expiresAt:Date.parse(expiresAt),evidenceHash:hash}, proof=bindDevtestOperatorApproval(approval,()=>active);
  const row={id:intentId,state:'PREPARED_NOT_EXECUTED',approvalId,evidenceHash:hash,sha,repository:'BogdanCruceru/barrels-hub',projectId:t.projectId,environmentId:t.environmentId,apiServiceId:t.apiServiceId,webServiceId:t.webServiceId,action:'DEPLOY_EXACT_SHA',expiresAt};
  const journal={inspectIntent:vi.fn(()=>row)} as unknown as DevtestApprovalStore;
  const input={candidateSha:sha,projectId:t.projectId,environmentId:t.environmentId,apiServiceId:t.apiServiceId,webServiceId:t.webServiceId,intentId,claim:null,githubProof:fixtures.github,railwayProof:fixtures.railway,sessionConnected:true,sessionExpiresAt:now+30000,operatorProof:proof};
  return {now,row,journal,input,expire:()=>{active=false}};
}
describe('read-only operator binding; journal mocked without SQL',()=>{
  it('binds current session, evidence and exact journal record without enabling execution',async()=>{const s=scenario(), r=await inspectDevtestExecution(s.input,s.journal,new Date(s.now));expect(r).toMatchObject({operatorApproval:'SESSION_CONFIRMED',verdict:'BLOCKED',authorizedToDeploy:false,networkRequest:'NOT_SENT'});expect(r.stops).toEqual(expect.arrayContaining(['BACKUP_UNVERIFIED','RESTORE_UNVERIFIED','SCHEMA_UNVERIFIED','WEB_CONFIGURATION_UNVERIFIED','REAL_EXECUTOR_DISABLED']));expect(r.stops).not.toContain('APPROVAL_NOT_AUTHENTICATED');});
  it('rejects JSON proofs, expired sessions, changed SHA and mismatched journal records',async()=>{const s=scenario();expect((await inspectDevtestExecution({...s.input,operatorProof:{}},s.journal,new Date(s.now))).operatorApproval).toBe('UNKNOWN');expect((await inspectDevtestExecution({...s.input,candidateSha:'c'.repeat(40)},s.journal,new Date(s.now))).operatorApproval).toBe('UNKNOWN');expect((await inspectDevtestExecution({...s.input,apiServiceId:t.webServiceId},s.journal,new Date(s.now))).stops).toContain('INVALID_TARGET_OR_SHA');expect((await inspectDevtestExecution(s.input,s.journal,new Date(s.now+20001))).operatorApproval).toBe('UNKNOWN');s.row.evidenceHash='c'.repeat(64);expect((await inspectDevtestExecution(s.input,s.journal,new Date(s.now))).stops).toContain('OPERATOR_APPROVAL_BINDING_MISMATCH');s.expire();expect((await inspectDevtestExecution(s.input,s.journal,new Date(s.now))).operatorApproval).toBe('UNKNOWN');});
  it('keeps uncertain durable state blocked without retry',async()=>{const s=scenario();s.row.state='RECONCILIATION_REQUIRED';const r=await inspectDevtestExecution(s.input,s.journal,new Date(s.now));expect(r.stops).toContain('RECONCILIATION_REQUIRED');expect(r.retry).toBe('NEVER_AUTOMATIC');expect(r.authorizedToDeploy).toBe(false);});
  it('fails closed when the journal cannot be read',async()=>{const s=scenario(), journal={inspectIntent:()=>{throw Error('corrupted')}} as unknown as DevtestApprovalStore;const r=await inspectDevtestExecution(s.input,journal,new Date(s.now));expect(r.stops).toContain('JOURNAL_UNAVAILABLE');expect(r.authorizedToDeploy).toBe(false);});
});
