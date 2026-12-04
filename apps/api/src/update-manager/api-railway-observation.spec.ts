import { X509Certificate } from 'node:crypto';
import { rootCertificates } from 'node:tls';
import { describe, expect, it } from 'vitest';
import { inspectApiConfiguration, inspectApiDrain, apiEnvironmentStable, inspectDevtestApiLifecycle } from './api-railway-observation';
import { COMMERCIAL_API_BEGIN as p, COMMERCIAL_PENDING_RETIREMENT as target } from './api-release-profile';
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
 it.each(['exact','only_stopped','removing','retained_replica','wrong_service','wrong_attempt','other_replica','missing_drain','contradiction'] as const)(
  'accepts provider retirement only with the full pinned proof: %s',kind=>{
  const h=fixture();
  h.operation.id=target.attemptId;h.operation.candidate=p.candidate;h.operation.steps[0].kind='REMOVE';
  h.operation.baseline={deploymentId:target.deploymentId,instanceId:target.instanceId,apiSha:p.baseline,
   process:{kind:'RAILWAY_NATIVE_V1',instanceId:target.instanceId}};
  h.old.id=target.deploymentId;h.old.status='REMOVED';h.old.instances=[{id:target.instanceId,status:'REMOVED'}];
  h.rows.shift();h.rows[0]!.tags.deploymentId=target.deploymentId;h.rows[0]!.tags.deploymentInstanceId=target.instanceId;
  if(kind==='only_stopped'){h.old.status='SUCCESS';h.old.instances[0]!.status='STOPPED'}
  if(kind==='removing')h.old.status='REMOVING';
  if(kind==='retained_replica')h.old.instances[0]!.status='STOPPED';
  if(kind==='wrong_service')h.old.serviceId=t.webServiceId;
  if(kind==='wrong_attempt')h.operation.id=id;
  if(kind==='other_replica')h.old.instances.push({id:instance,status:'RUNNING'});
  if(kind==='missing_drain')h.rows=[];
  if(kind==='contradiction')h.rows[0]!.message=JSON.stringify({event:'release_drain',status:'COMPLETE',pending:0,unresolved:1});
  const proof=inspectApiDrain(h.rows,h.operation,h.old);
  expect(proof.status).toBe(kind==='exact'?'COMPLETE':'UNVERIFIED');
  expect(proof.processExit).toBe('UNVERIFIED');
  if(kind==='exact')expect(proof.providerRetirement).toBe('REMOVED');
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

it("keeps saved DevTest settings distinct from the running deployment and rejects a different provider identity", () => {
  const fixed = approvedWebOnlyTarget("development-test")!;
  const scope = { projectId: fixed.projectId, environmentId: fixed.environmentId };
  const apiScope = { ...scope, serviceId: fixed.apiServiceId };
  const webScope = { ...scope, serviceId: fixed.webServiceId };
  const native = { startCommand: "node apps/api/dist/main.js", healthcheckPath: "/api/v1/health/ready",
    healthcheckTimeout: 300, drainingSeconds: 60, overlapSeconds: 0 };
  const fixture = {
    environment: { id: fixed.environmentId, projectId: fixed.projectId },
    environmentStagedChanges: null,
    api: { ...apiScope, ...native, builder: "RAILPACK", numReplicas: 1, activeDeployments: [{ ...apiScope,
      id: deployed, status: "SUCCESS", deploymentStopped: false, instances: [{ id: instance, status: "RUNNING" }],
      canRollback: true, canRedeploy: true, meta: { commitHash: "a".repeat(40),
        serviceManifest: { build: { builder: "RAILPACK" }, deploy: { ...native, startCommand: "pnpm start", overlapSeconds: null } } },
    }] },
    web: { ...webScope, activeDeployments: [{ ...webScope, id, status: "SUCCESS", meta: { commitHash: "b".repeat(40) } }] },
  };
  expect(inspectDevtestApiLifecycle(fixture)).toMatchObject({
    stagedEmpty: true, singleReplica: true, rollbackAvailable: true,
    saved: { directNode: true, zeroOverlap: true }, running: { directNode: false, zeroOverlap: false },
  });
  expect(inspectDevtestApiLifecycle({ ...fixture, environmentStagedChanges: undefined })).toMatchObject({ stagedEmpty: false });
  expect(inspectDevtestApiLifecycle({ ...fixture, environmentStagedChanges: {
    environmentId: fixed.environmentId, status: "STAGED", variablesRedacted: false, patch: { startCommand: null },
  } })).toMatchObject({ stagedEmpty: false });
  const dockerfile = { ...fixture, api: { ...fixture.api, builder: "DOCKERFILE", dockerfilePath: "Dockerfile.api",
    activeDeployments: [{ ...fixture.api.activeDeployments[0], meta: { commitHash: "a".repeat(40),
      serviceManifest: { build: { builder: "DOCKERFILE", dockerfilePath: "Dockerfile.api" }, deploy: native } } }] } };
  expect(inspectDevtestApiLifecycle(dockerfile)).toMatchObject({
    saved: { supportedBuilder: true, directNode: true }, running: { supportedBuilder: true, directNode: true },
    lifecycle: { sameBuilder: true },
  });
  expect(inspectDevtestApiLifecycle({ ...dockerfile, api: { ...dockerfile.api, dockerfilePath: "Dockerfile.web" } }))
    .toMatchObject({ saved: { supportedBuilder: false } });
  fixture.api.activeDeployments[0]!.environmentId = "foreign";
  expect(inspectDevtestApiLifecycle(fixture)).toBeNull();
});

it("binds DevTest drain evidence to the exact API deployment, replica and scoped logs", () => {
  const fixed = approvedWebOnlyTarget("development-test")!;
  const at = Date.now() - 1500;
  const h = fixture();
  const sha = "d".repeat(40);
  Object.assign(h.operation, { targetId: fixed.id, baseline: { deploymentId: deployed, instanceId: instance,
    apiSha: sha, process: { kind: "RAILWAY_NATIVE_V1", instanceId: instance } },
    steps: [{ kind: "REMOVE", recordedAt: at }] });
  const scope = { projectId: fixed.projectId, environmentId: fixed.environmentId, serviceId: fixed.apiServiceId };
  const old = { ...h.old, ...scope, meta: { commitHash: sha } };
  const row = { ...h.rows[1]!, timestamp: new Date(at + 10).toISOString(),
    tags: { ...scope, deploymentId: deployed, deploymentInstanceId: instance } };
  expect(inspectApiDrain([row], h.operation, old)).toMatchObject({ status: "COMPLETE", processExit: "EXITED" });
  expect(inspectApiDrain([{ ...row, tags: { ...row.tags, serviceId: fixed.webServiceId } }], h.operation, old))
    .toMatchObject({ status: "UNVERIFIED", contradictions: true });
  expect(inspectApiDrain([row], h.operation, { ...old, deploymentStopped: false }))
    .toMatchObject({ status: "UNVERIFIED", processExit: "UNVERIFIED" });
});
