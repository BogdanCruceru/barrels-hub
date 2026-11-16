import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
// Only the archive catalog is simulated. Byte hashes below use real temporary files.
vi.mock('./backup-recovery-evidence',async original=>{
 const real=await original<typeof import('./backup-recovery-evidence')>();return{...real,inspectLocalBackupCatalog:async(file:string,digest:string)=>({...await real.inspectLocalBackupBytes(file,digest),catalog:'READABLE'})};
});
import { collectApiRecovery } from './api-recovery-profile';
import { COMMERCIAL_API_BEGIN as p } from './api-release-profile';
const roots:string[]=[];
afterEach(()=>{for(const d of roots.splice(0)){if(!resolve(d).startsWith(resolve(tmpdir())+sep+'um-api-recovery-'))throw Error('cleanup target');rmSync(d,{recursive:true,force:true})}});
const digest=(v:string)=>createHash('sha256').update(v).digest('hex');
function fixture(mutate:(r:any)=>void=()=>{}){
 const root=mkdtempSync(join(tmpdir(),'um-api-recovery-'));roots.push(root);const bytes='synthetic archive — mocked catalog, NOT pg_dump proof';writeFileSync(join(root,'checkpoint.dump'),bytes);
 const receipt:any={version:1,policy:p.recoveryPolicy,targetId:'commercial',databaseProjectRef:p.databaseProjectRef,candidate:p.candidate,baseline:p.baseline,schema:p.schema,
  checkpointAt:new Date(Date.now()-1000).toISOString(),reviewedAt:new Date(Date.now()-100).toISOString(),expiresAt:new Date(Date.now()+3600000).toISOString(),
  restrictedAccessVerified:true,credentialProtectionVerified:true,externalDutyConflict:false,fullRestore:'NOT_TESTED',independentCopy:false,diskEncryption:'UNKNOWN',
  acceptedLimits:['VAULT_NOT_CERTIFIED','OWNERSHIP_NOT_CERTIFIED','AUTH_RESTORE_NOT_CERTIFIED','FULL_RESTORE_NOT_CERTIFIED','POST_SNAPSHOT_WRITES_NOT_COVERED','STORAGE_RESTORE_NOT_CERTIFIED','LOCAL_COPY_LOSS_OR_COMPROMISE'],
  storageScope:'NO_STORAGE',storageObjects:0,storageMetadataCorrespondence:'VERIFIED_AT_CHECKPOINT',files:[{kind:'POSTGRES',path:'checkpoint.dump',sha256:digest(bytes)}]};
 mutate(receipt);const text=JSON.stringify(receipt),receiptFile=join(root,'reviewed-receipt.json');writeFileSync(receiptFile,text);
 return{root,receipt,configuration:{receiptFile,receiptSha256:digest(text)}};
}
describe('Commercial API recovery policy — synthetic local files, mocked catalog only',()=>{
 it('supports a separately reviewed code-only local checkpoint without requiring 7z or Drive, while preserving limits',async()=>{
  const h=fixture(),proof=await collectApiRecovery(h.configuration,0);
  expect(proof?.summary).toMatchObject({policy:p.recoveryPolicy,storageScope:'NO_STORAGE',fullRestore:'NOT_TESTED',provenance:'LOCAL_BYTES_AND_OPERATOR_REVIEWED_PROFILE'});
  expect(proof?.summary.limits).toContain('LOCAL_COPY_LOSS_OR_COMPROMISE');
 });
 it.each(['target','candidate','baseline','schema','client_exception','security','credentials','external_conflict','full_restore_claim','vault','ownership','auth','snapshot','storage','custody','expired','traversal'] as const)('blocks missing/wrong %s evidence',async kind=>{
  const h=fixture(r=>{
   if(kind==='target')r.targetId='client-production';if(kind==='candidate')r.candidate='f'.repeat(40);if(kind==='baseline')r.baseline='f'.repeat(40);if(kind==='schema')r.schema='LEGACY_V18';
   if(kind==='client_exception')r.policy='CLIENT_IPHONE_WEB_ROLLBACK_V1';if(kind==='security')r.restrictedAccessVerified=false;if(kind==='credentials')r.credentialProtectionVerified=false;
   if(kind==='external_conflict')r.externalDutyConflict=true;if(kind==='full_restore_claim')r.fullRestore='PASS';if(kind==='vault')r.acceptedLimits=r.acceptedLimits.filter((v:string)=>v!=='VAULT_NOT_CERTIFIED');
   if(kind==='ownership')r.acceptedLimits=r.acceptedLimits.filter((v:string)=>v!=='OWNERSHIP_NOT_CERTIFIED');if(kind==='auth')r.acceptedLimits=r.acceptedLimits.filter((v:string)=>v!=='AUTH_RESTORE_NOT_CERTIFIED');
   if(kind==='snapshot')r.acceptedLimits=r.acceptedLimits.filter((v:string)=>v!=='POST_SNAPSHOT_WRITES_NOT_COVERED');if(kind==='storage')r.storageMetadataCorrespondence='UNKNOWN';
   if(kind==='custody')r.acceptedLimits=r.acceptedLimits.filter((v:string)=>v!=='LOCAL_COPY_LOSS_OR_COMPROMISE');if(kind==='expired')r.expiresAt=new Date(Date.now()-1000).toISOString();
   if(kind==='traversal')r.files[0].path='../checkpoint.dump';
  });expect(await collectApiRecovery(h.configuration,0)).toBeNull();
 });
 it('does not equate checksum identity with full restore or current Storage coverage',async()=>{
  const h=fixture();expect(await collectApiRecovery(h.configuration,1)).toBeNull();
  writeFileSync(join(h.root,'checkpoint.dump'),'changed synthetic bytes');expect(await collectApiRecovery(h.configuration,0)).toBeNull();
 });
 it('requires a pinned receipt and never creates a backup when configuration is absent',async()=>{
  expect(await collectApiRecovery(undefined,0)).toBeNull();const h=fixture();
  expect(await collectApiRecovery({...h.configuration,receiptSha256:'0'.repeat(64)},0)).toBeNull();
 });
});
