import { X509Certificate } from 'node:crypto';
import { rootCertificates } from 'node:tls';
import { describe, expect, it } from 'vitest';
import { inspectApiConfiguration, inspectApiDrain, apiEnvironmentStable } from './api-railway-observation';
import { COMMERCIAL_API_BEGIN as p } from './api-release-profile';
import { approvedWebOnlyTarget } from './approved-read-only-targets';
import { matchesApiSourceComparison } from './github-candidate';
import { API_CHANGED_FILES } from './api-release-profile';

const t=approvedWebOnlyTarget('commercial')!,id='44444444-4444-4444-8444-444444444444',deployed='11111111-1111-4111-8111-111111111111',instance='22222222-2222-4222-8222-222222222222';
function fixture(){
 const now=Date.now()-1000,operation={id,baseline:{deploymentId:deployed,instanceId:instance},steps:[{kind:'SIGNAL',recordedAt:now}]} as any;
 const tags={projectId:t.projectId,environmentId:t.environmentId,serviceId:t.apiServiceId,deploymentId:deployed,deploymentInstanceId:instance};
 const row=(message:any,time:number)=>({timestamp:new Date(time).toISOString(),message:JSON.stringify(message),attributes:[],tags:{...tags}});
 const rows=[row({event:'release_operator_signal',operation:id},now+1),row({event:'release_drain',status:'COMPLETE',pending:0,unresolved:0},now+2)];
 const old={id:deployed,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.apiServiceId,meta:{commitHash:p.baseline},status:'SUCCESS',deploymentStopped:true,instances:[{id:instance,status:'EXITED'}]};
 return{operation,rows,old};
}
describe('API Railway evidence parsing — provider fixtures only',()=>{
 it('requires fresh structured drain and actual old EXITED; app.close remains composite evidence',()=>{
  const h=fixture();expect(inspectApiDrain(h.rows,h.operation,h.old)).toMatchObject({status:'COMPLETE',pending:0,unresolved:0,processExit:'EXITED',appCloseEvidence:'COMPOSITE_ONLY',numericExitCodeVerified:false});
  h.old.instances[0]!.status='RUNNING';h.old.deploymentStopped=false;
  expect(inspectApiDrain(h.rows,h.operation,h.old)).toMatchObject({status:'UNVERIFIED',processExit:'UNVERIFIED',relaunch:false});
 });
 it('reads structured attributes when the log message is empty',()=>{
  const h=fixture();for(const row of h.rows){row.attributes=Object.entries(JSON.parse(row.message)).map(([key,value])=>({key,value:JSON.stringify(value)})) as never;row.message=''}
  expect(inspectApiDrain(h.rows,h.operation,h.old).status).toBe('COMPLETE');
 });
 it.each(['missing_marker','wrong_instance','duplicate_marker','duplicate_field','incomplete','unresolved','respawn','crashed','stale','truncated'] as const)('blocks %s',kind=>{
  const h=fixture();
  if(kind==='missing_marker')h.rows.shift();if(kind==='wrong_instance')h.rows[1]!.tags.deploymentInstanceId=id;
  if(kind==='duplicate_marker')h.rows.push(h.rows[0]!);
  if(kind==='duplicate_field')h.rows[1]!.attributes=[{key:'pending',value:'0'}] as never;
  if(kind==='incomplete')h.rows[1]!.message=JSON.stringify({event:'release_drain',status:'INCOMPLETE',pending:1,unresolved:0});
  if(kind==='unresolved')h.rows[1]!.message=JSON.stringify({event:'release_drain',status:'COMPLETE',pending:0,unresolved:1});
  if(kind==='respawn')h.old.instances.push({id,status:'RUNNING'});
  if(kind==='crashed')h.old.status='CRASHED';if(kind==='stale')h.rows[0]!.timestamp=new Date(h.operation.steps[0].recordedAt-1000).toISOString();
  if(kind==='truncated')h.rows=Array(500).fill(h.rows[0]);
  expect(inspectApiDrain(h.rows,h.operation,h.old).status).toBe('UNVERIFIED');
 });
 it('binds only the 15-file no-Web/no-schema candidate against the exact Commercial baseline',()=>{
  const comparison={base_commit:{sha:p.baseline},merge_base_commit:{sha:p.baseline},status:'ahead',total_commits:1,ahead_by:1,behind_by:0,commits:[{sha:p.candidate}],
    files:API_CHANGED_FILES.map(filename=>({filename,status:filename==='docs/COMMERCIAL-BEGIN-SAFE-LOGS-20261116.md'?'added':'modified'}))};
  expect(matchesApiSourceComparison(comparison)).toBe(true);
  expect(matchesApiSourceComparison({...comparison,files:[...comparison.files,{filename:'apps/web/index.html',status:'modified'}]})).toBe(false);
  expect(matchesApiSourceComparison({...comparison,base_commit:{sha:'f'.repeat(40)}})).toBe(false);
 });
 it('compares private snapshot/current variables and rejects TLS/startup/Push/config drift',()=>{
  const ca=rootCertificates.find(pem=>{const cert=new X509Certificate(pem);return cert.ca&&Date.parse(cert.validFrom)<Date.now()&&Date.parse(cert.validTo)>Date.now()})!;
  const variables={DATA_STORE:'postgres',DATABASE_TLS_MODE:'verify-full',DATABASE_TLS_CA_PEM:ca,COMMERCIAL_STARTUP_MODE:'verify-legacy-v20',WEB_PUSH_ENABLED:'true',WEB_PUSH_DELIVERY_ENABLED:'true',ATTACHMENTS_ENABLED:'false',DEMO_USERS_ENABLED:'false'};
  const api={builder:'RAILPACK',buildCommand:'build',startCommand:'start',restartPolicyType:'ON_FAILURE',restartPolicyMaxRetries:10,numReplicas:1,preDeployCommand:[],railwayConfigFile:null};
  const generated={RAILWAY_PUBLIC_DOMAIN:'api.example.invalid',RAILWAY_PRIVATE_DOMAIN:'api.railway.internal',RAILWAY_PROJECT_NAME:'synthetic',RAILWAY_ENVIRONMENT_NAME:'production',RAILWAY_SERVICE_NAME:'api',RAILWAY_PROJECT_ID:t.projectId,RAILWAY_ENVIRONMENT_ID:t.environmentId,RAILWAY_SERVICE_ID:t.apiServiceId,RAILWAY_STATIC_URL:'api.example.invalid',RAILWAY_ENVIRONMENT:'production',RAILWAY_SERVICE_REPORT_TRACK_WEB_URL:'web.example.invalid',RAILWAY_SERVICE_REPORT_TRACK_API_URL:'api.example.invalid'};
  const data={api,variables:{...variables,...generated},configuredVariables:{...variables},snapshot:{variables:{...variables},variablesRedacted:false},old:{meta:{serviceManifest:{build:{builder:'RAILPACK',buildCommand:'build'},deploy:{startCommand:'start',restartPolicyType:'ON_FAILURE',restartPolicyMaxRetries:10}}}}};
  expect(inspectApiConfiguration(data)).toMatch(/^[a-f0-9]{64}$/);
  expect(inspectApiConfiguration({...data,variables:{...data.variables,DATABASE_TLS_MODE:'require'}})).toBeNull();
  expect(inspectApiConfiguration({...data,api:{...api,numReplicas:2}})).toBeNull();
  expect(inspectApiConfiguration({...data,snapshot:{...data.snapshot,variablesRedacted:true}})).toBeNull();
  expect(inspectApiConfiguration({...data,variables:{...data.variables,WEB_PUSH_DELIVERY_ENABLED:'false'}})).toBeNull();
  expect(inspectApiConfiguration({...data,variables:{...data.variables,DATABASE_TLS_CA_PEM:'invalid'},configuredVariables:{...variables,DATABASE_TLS_CA_PEM:'invalid'},snapshot:{variables:{...variables,DATABASE_TLS_CA_PEM:'invalid'},variablesRedacted:false}})).toBeNull();
 });
 it('blocks queued deployments and autodeploy triggers independently of health or queue-row counts',()=>{
  const service={repoTriggers:{edges:[],pageInfo:{hasNextPage:false}}},data={service,webService:service,environmentStagedChanges:{id,environmentId:t.environmentId,status:'STAGED',variablesRedacted:false,patch:{}},deployments:{edges:[],pageInfo:{hasNextPage:false}}};
  expect(apiEnvironmentStable(data)).toBe(true);
  expect(apiEnvironmentStable({...data,service:{repoTriggers:{edges:[{}],pageInfo:{hasNextPage:false}}}})).toBe(false);
  expect(apiEnvironmentStable({...data,environmentStagedChanges:{services:{changed:{startCommand:'other'}}}})).toBe(false);
  expect(apiEnvironmentStable({...data,deployments:{edges:[{node:{id,status:'QUEUED',environmentId:t.environmentId,serviceId:t.apiServiceId}}],pageInfo:{hasNextPage:false}}})).toBe(false);
 });
});
