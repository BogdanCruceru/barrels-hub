import { X509Certificate } from 'node:crypto';
import { rootCertificates } from 'node:tls';
import { describe, expect, it } from 'vitest';
import { inspectNativePilotConfiguration, inspectAutomaticApiConfiguration, apiOperatorEnvironment, inspectApiDrain } from './api-railway-observation';
import { COMMERCIAL_API_BEGIN as p } from './api-release-profile';
import { approvedWebOnlyTarget } from './approved-read-only-targets';

const t=approvedWebOnlyTarget('commercial')!;
function fixture(){
  const ca=rootCertificates.find(pem=>{const c=new X509Certificate(pem);return c.ca&&Date.parse(c.validFrom)<Date.now()&&Date.parse(c.validTo)>Date.now()})!;
  const configured={DATA_STORE:'postgres',DATABASE_TLS_MODE:'verify-full',DATABASE_TLS_CA_PEM:ca,COMMERCIAL_STARTUP_MODE:'verify-legacy-v20',
    WEB_PUSH_ENABLED:'true',WEB_PUSH_DELIVERY_ENABLED:'true',ATTACHMENTS_ENABLED:'false',DEMO_USERS_ENABLED:'false',PRIVATE_APPLICATION_VARIABLE:'synthetic-only'};
  const generated={RAILWAY_PUBLIC_DOMAIN:'api.example.invalid',RAILWAY_PRIVATE_DOMAIN:'api.railway.internal',RAILWAY_PROJECT_NAME:'synthetic',RAILWAY_ENVIRONMENT_NAME:'production',RAILWAY_SERVICE_NAME:'api',
    RAILWAY_PROJECT_ID:t.projectId,RAILWAY_ENVIRONMENT_ID:t.environmentId,RAILWAY_SERVICE_ID:t.apiServiceId,RAILWAY_STATIC_URL:'api.example.invalid',RAILWAY_ENVIRONMENT:'production',
    RAILWAY_SERVICE_REPORT_TRACK_WEB_URL:'web.example.invalid',RAILWAY_SERVICE_REPORT_TRACK_API_URL:'api.example.invalid'};
  return{api:{builder:'RAILPACK',buildCommand:'build',startCommand:'node apps/api/dist/main.js',healthcheckPath:'/api/v1/health/ready',healthcheckTimeout:300,
    drainingSeconds:60,overlapSeconds:0,restartPolicyType:'ON_FAILURE',restartPolicyMaxRetries:10,numReplicas:1,preDeployCommand:[],railwayConfigFile:null},
    variables:{...configured,...generated},configuredVariables:{...configured},snapshot:{variables:{...configured},variablesRedacted:false},
    old:{meta:{commitHash:p.baseline,serviceManifest:{build:{builder:'RAILPACK',buildCommand:'build'},deploy:{startCommand:'pnpm --filter @barrels/api start',
      healthcheckPath:null,healthcheckTimeout:null,drainingSeconds:null,overlapSeconds:null,restartPolicyType:'ON_FAILURE',restartPolicyMaxRetries:10}}}}};
}
describe('Commercial pilot configuration — synthetic provider metadata',()=>{
  it('requires native settings in the effective old manifest, not just the saved service',()=>{
    const f:any=fixture();expect(inspectAutomaticApiConfiguration(f)).toBeNull();
    Object.assign(f.old.meta.serviceManifest.deploy,{startCommand:f.api.startCommand,healthcheckPath:f.api.healthcheckPath,healthcheckTimeout:300,drainingSeconds:60,overlapSeconds:0});
    expect(inspectAutomaticApiConfiguration(f)).toMatch(/^[a-f0-9]{64}$/);
    f.old.meta.serviceManifest.deploy.drainingSeconds=0;expect(inspectAutomaticApiConfiguration(f)).toBeNull();
  });
  it('requires COMPLETE/0/0 and native EXITED after the recorded stop, without inventing an operator signal marker',()=>{
    const id='44444444-4444-4444-8444-444444444444',dep='11111111-1111-4111-8111-111111111111',instance='22222222-2222-4222-8222-222222222222',at=Date.now()-1000;
    const operation:any={id,baseline:{deploymentId:dep,instanceId:instance,process:{kind:'RAILWAY_NATIVE_V1',instanceId:instance}},steps:[{kind:'REMOVE',recordedAt:at}]};
    const tags={projectId:t.projectId,environmentId:t.environmentId,serviceId:t.apiServiceId,deploymentId:dep,deploymentInstanceId:instance};
    const rows=[{timestamp:new Date(at+1).toISOString(),message:JSON.stringify({event:'release_drain',status:'COMPLETE',pending:0,unresolved:0}),tags,attributes:[]}];
    const old={id:dep,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.apiServiceId,meta:{commitHash:p.baseline},status:'SUCCESS',deploymentStopped:true,instances:[{id:instance,status:'EXITED'}]};
    expect(inspectApiDrain(rows,operation,old)).toMatchObject({status:'COMPLETE',signalMarkers:0});
    old.instances[0]!.status='RUNNING';expect(inspectApiDrain(rows,operation,old).status).toBe('UNVERIFIED');
    old.instances[0]!.status='EXITED';rows[0]!.message=JSON.stringify({event:'release_drain',status:'INCOMPLETE',pending:1,unresolved:0});
    expect(inspectApiDrain(rows,operation,old).status).toBe('UNVERIFIED');
  });
  it('admits only the reviewed next-deployment settings and retains all application variables in the binding',()=>{
    const f=fixture();expect(inspectNativePilotConfiguration(f)).toMatch(/^[a-f0-9]{64}$/);
    const environment=apiOperatorEnvironment(f)!;expect(environment.keys).toContain('PRIVATE_APPLICATION_VARIABLE');
    expect(JSON.stringify(environment)).not.toContain('synthetic-only');
  });
  it.each(['start','health','timeout','grace','overlap','restart','replicas','predeploy','old_snapshot','variables','generated_unknown','redacted'])('blocks %s drift',kind=>{
    const f:any=fixture();
    if(kind==='start')f.api.startCommand='pnpm start';if(kind==='health')f.api.healthcheckPath='/api/v1/health';if(kind==='timeout')f.api.healthcheckTimeout=10;
    if(kind==='grace')f.api.drainingSeconds=0;if(kind==='overlap')f.api.overlapSeconds=5;if(kind==='restart')f.api.restartPolicyType='NEVER';
    if(kind==='replicas')f.api.numReplicas=2;if(kind==='predeploy')f.api.preDeployCommand=['migrate'];if(kind==='old_snapshot')f.old.meta.serviceManifest.deploy.startCommand='other';
    if(kind==='variables')f.variables.PRIVATE_APPLICATION_VARIABLE='unauthorized';if(kind==='generated_unknown')f.variables.RAILWAY_UNKNOWN='unknown';
    if(kind==='redacted')f.snapshot.variablesRedacted=true;
    expect(inspectNativePilotConfiguration(f)).toBeNull();
  });
  it('requires the assisted marker to bind its journal evidence and exact process, not an operator success claim',()=>{
    const id='44444444-4444-4444-8444-444444444444',dep='11111111-1111-4111-8111-111111111111',instance='22222222-2222-4222-8222-222222222222',at=Date.now()-1000;
    const operation:any={id,evidenceHash:'a'.repeat(64),baseline:{deploymentId:dep,instanceId:instance,process:{kind:'OPERATOR_CONSOLE_V1',instanceId:instance}},steps:[{kind:'SIGNAL',recordedAt:at}]};
    const tags={projectId:t.projectId,environmentId:t.environmentId,serviceId:t.apiServiceId,deploymentId:dep,deploymentInstanceId:instance};
    const marker={event:'release_operator_signal',operation:id,protocol:'OPERATOR_CONSOLE_V1',evidenceHash:operation.evidenceHash,pid:9,startTicks:'123'};
    const rows=[{timestamp:new Date(at+1).toISOString(),message:JSON.stringify(marker),tags,attributes:[]},{timestamp:new Date(at+2).toISOString(),message:JSON.stringify({event:'release_drain',status:'COMPLETE',pending:0,unresolved:0}),tags,attributes:[]}];
    const old={id:dep,projectId:t.projectId,environmentId:t.environmentId,serviceId:t.apiServiceId,meta:{commitHash:p.baseline},status:'SUCCESS',deploymentStopped:true,instances:[{id:instance,status:'EXITED'}]};
    expect(inspectApiDrain(rows,operation,old).status).toBe('COMPLETE');
    rows[0]!.message=JSON.stringify({...marker,evidenceHash:'b'.repeat(64)});expect(inspectApiDrain(rows,operation,old).status).toBe('UNVERIFIED');
    rows[0]!.message=JSON.stringify({event:'release_operator_signal',operation:id});expect(inspectApiDrain(rows,operation,old).status).toBe('UNVERIFIED');
  });
});
