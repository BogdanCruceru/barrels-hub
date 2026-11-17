import { X509Certificate } from 'node:crypto';
import { rootCertificates } from 'node:tls';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { approvedWebOnlyTarget } from './approved-read-only-targets';

const transport=vi.hoisted(()=>({calls:[] as any[],data:null as any}));
vi.mock('./railway-exact-sha-http',()=>({fixedHttps:async(request:any)=>{
  const body=JSON.parse(request.body);transport.calls.push(body);
  if(body.query.includes('projectToken'))return{kind:'response',status:200,body:JSON.stringify({data:{projectToken:{projectId:'e46cb947-e96d-4fbe-8812-cefb98b64425',environmentId:'05f0f479-ad4a-4594-a747-465f008784bb'}}})};
  // Railway's observed EnvironmentPatch is an OBJECT, never a scalar. This
  // reproduces its HTTP 400 response without contacting any provider.
  if(/environmentStagedChanges\s*\([^)]*\)(?!\s*\{)/.test(body.query))return{kind:'response',status:400,body:JSON.stringify({errors:[{extensions:{code:'GRAPHQL_VALIDATION_FAILED'}}]})};
  return{kind:'response',status:200,body:JSON.stringify({data:transport.data})};
}}));
import { readApiRailway, inspectApiConfiguration, apiEnvironmentStable } from './api-railway-observation';

const t=approvedWebOnlyTarget('commercial')!;
function configurationFixture(){
  const ca=rootCertificates.find(pem=>{const c=new X509Certificate(pem);return c.ca&&Date.parse(c.validFrom)<Date.now()&&Date.parse(c.validTo)>Date.now()})!;
  const configuredVariables:Record<string,string>={DATA_STORE:'postgres',DATABASE_TLS_MODE:'verify-full',DATABASE_TLS_CA_PEM:ca,
    COMMERCIAL_STARTUP_MODE:'verify-legacy-v20',WEB_PUSH_ENABLED:'true',WEB_PUSH_DELIVERY_ENABLED:'true',ATTACHMENTS_ENABLED:'false',DEMO_USERS_ENABLED:'false',APP_VALUE:'synthetic-only'};
  const generated={RAILWAY_PUBLIC_DOMAIN:'report-track-api-production.up.railway.app',RAILWAY_PRIVATE_DOMAIN:'report-track-api.railway.internal',
    RAILWAY_PROJECT_NAME:'report-track-commercial',RAILWAY_ENVIRONMENT_NAME:'production',RAILWAY_SERVICE_NAME:'report-track-api',
    RAILWAY_PROJECT_ID:t.projectId,RAILWAY_ENVIRONMENT_ID:t.environmentId,RAILWAY_SERVICE_ID:t.apiServiceId,
    RAILWAY_STATIC_URL:'report-track-api-production.up.railway.app',RAILWAY_ENVIRONMENT:'production',
    RAILWAY_SERVICE_REPORT_TRACK_WEB_URL:'report-track-web-production.up.railway.app',RAILWAY_SERVICE_REPORT_TRACK_API_URL:'report-track-api-production.up.railway.app'};
  return {configuredVariables,variables:{...configuredVariables,...generated} as Record<string,string>,snapshot:{variables:{...configuredVariables},variablesRedacted:false},
    api:{builder:'RAILPACK',buildCommand:'build',startCommand:'start',restartPolicyType:'ON_FAILURE',restartPolicyMaxRetries:10,numReplicas:1,preDeployCommand:[],railwayConfigFile:null},
    old:{meta:{serviceManifest:{build:{builder:'RAILPACK',buildCommand:'build'},deploy:{startCommand:'start',restartPolicyType:'ON_FAILURE',restartPolicyMaxRetries:10}}}}};
}
function environmentFixture(){
  const service={repoTriggers:{edges:[],pageInfo:{hasNextPage:false}}};
  return {service:{...service,id:t.apiServiceId,projectId:t.projectId},webService:{...service,id:t.webServiceId,projectId:t.projectId},
    environment:{id:t.environmentId,projectId:t.projectId},api:{serviceId:t.apiServiceId,environmentId:t.environmentId},web:{serviceId:t.webServiceId,environmentId:t.environmentId},
    environmentStagedChanges:{id:'11111111-1111-4111-8111-111111111111',environmentId:t.environmentId,status:'STAGED',variablesRedacted:false,patch:{}},
    deployments:{edges:[],pageInfo:{hasNextPage:false}}};
}
afterEach(()=>{transport.calls=[];transport.data=null});

describe('API Railway contract — synthetic transport and configuration only',()=>{
  it('reads the EnvironmentPatch object instead of failing Railway GraphQL validation',async()=>{
    transport.data=environmentFixture();const data=await readApiRailway(async()=>'synthetic-project-token');
    expect(apiEnvironmentStable(data)).toBe(true);
    const query=transport.calls.find(c=>c.query.includes('ApiReleaseObservation')).query;
    expect(query).toMatch(/environmentStagedChanges\s*\([^)]*\)\s*\{/);
    expect(query).toContain('patch(decryptVariables:false)');
    expect(query).toContain('configuredVariables:variables(');expect(query).toContain('unrendered:true');
  });
  it('accepts matching application definitions despite separately generated Railway metadata',()=>{
    expect(inspectApiConfiguration(configurationFixture())).toMatch(/^[a-f0-9]{64}$/);
  });
  it('accepts Railway’s observed <empty> patch identifier only with the complete empty-patch evidence',()=>{
    const d=environmentFixture();d.environmentStagedChanges.id='<empty>';expect(apiEnvironmentStable(d)).toBe(true);
    d.environmentStagedChanges.patch={sharedVariables:{SYNTHETIC:'changed'}};expect(apiEnvironmentStable(d)).toBe(false);
  });
  it.each(['service_change','shared_variable','clear_value','empty_service','unknown_patch','null_patch','array_patch','missing_patch',
    'applying','committed','failed','unknown_status','wrong_environment','missing_id','redacted','missing_redaction'] as const)
  ('blocks staged or unverified evidence: %s',kind=>{
    const d=environmentFixture(),s:any=d.environmentStagedChanges;
    if(kind==='service_change')s.patch={services:{[t.apiServiceId]:{deploy:{startCommand:'other'}}}};
    if(kind==='shared_variable')s.patch={sharedVariables:{SYNTHETIC:'changed'}};
    if(kind==='clear_value')s.patch={services:{[t.apiServiceId]:{deploy:{startCommand:null}}}};
    if(kind==='empty_service')s.patch={services:{[t.apiServiceId]:{}}};
    if(kind==='unknown_patch')s.patch={unknown:null};if(kind==='null_patch')s.patch=null;if(kind==='array_patch')s.patch=[];
    if(kind==='missing_patch')delete s.patch;
    if(kind==='applying')s.status='APPLYING';if(kind==='committed')s.status='COMMITTED';if(kind==='failed')s.status='FAILED';
    if(kind==='unknown_status')s.status='UNKNOWN';if(kind==='wrong_environment')s.environmentId=t.projectId;
    if(kind==='missing_id')delete s.id;if(kind==='redacted')s.variablesRedacted=true;if(kind==='missing_redaction')delete s.variablesRedacted;
    expect(apiEnvironmentStable(d)).toBe(false);
  });
  it.each(['changed_application','added_application','removed_application','unknown_rendered','unknown_railway','configured_reserved_name',
    'wrong_project','wrong_environment','wrong_service','missing_generated','empty_generated','missing_definitions','redacted','snapshot_drift','non_string','unresolved_reference'] as const)
  ('blocks application differences or uncertain variable provenance: %s',kind=>{
    const d:any=configurationFixture();
    if(kind==='changed_application')d.variables.APP_VALUE=d.configuredVariables.APP_VALUE='unauthorized';
    if(kind==='added_application')d.variables.NEW_APP=d.configuredVariables.NEW_APP='unauthorized';
    if(kind==='removed_application'){delete d.variables.APP_VALUE;delete d.configuredVariables.APP_VALUE}
    if(kind==='unknown_rendered')d.variables.NEW_APP='unexpected';
    if(kind==='unknown_railway')d.variables.RAILWAY_NEW_UNKNOWN='unexpected';
    if(kind==='configured_reserved_name')d.configuredVariables.RAILWAY_PUBLIC_DOMAIN=d.variables.RAILWAY_PUBLIC_DOMAIN;
    if(kind==='wrong_project')d.variables.RAILWAY_PROJECT_ID=t.environmentId;
    if(kind==='wrong_environment')d.variables.RAILWAY_ENVIRONMENT_ID=t.projectId;
    if(kind==='wrong_service')d.variables.RAILWAY_SERVICE_ID=t.webServiceId;
    if(kind==='missing_generated')delete d.variables.RAILWAY_PUBLIC_DOMAIN;
    if(kind==='empty_generated')d.variables.RAILWAY_PUBLIC_DOMAIN='';
    if(kind==='missing_definitions')delete d.configuredVariables;
    if(kind==='redacted')d.snapshot.variablesRedacted=true;
    if(kind==='snapshot_drift')d.snapshot.variables.APP_VALUE='other';
    if(kind==='non_string')d.variables.APP_VALUE=null;
    if(kind==='unresolved_reference')d.configuredVariables.APP_VALUE=d.snapshot.variables.APP_VALUE='${{OTHER.VALUE}}';
    expect(inspectApiConfiguration(d)).toBeNull();
  });
  it('binds generated metadata to the confirmation hash rather than ignoring its changes',()=>{
    const d=configurationFixture(),first=inspectApiConfiguration(d);d.variables.RAILWAY_PROJECT_NAME='reviewed-name-change';
    expect(inspectApiConfiguration(d)).toMatch(/^[a-f0-9]{64}$/);expect(inspectApiConfiguration(d)).not.toBe(first);
  });
  it('strictly compares a configured RAILWAY-prefixed application variable even when its name is unknown',()=>{
    const d:any=configurationFixture();d.variables.RAILWAY_APP_VALUE=d.configuredVariables.RAILWAY_APP_VALUE=d.snapshot.variables.RAILWAY_APP_VALUE='synthetic';
    expect(inspectApiConfiguration(d)).toMatch(/^[a-f0-9]{64}$/);
    d.variables.RAILWAY_APP_VALUE=d.configuredVariables.RAILWAY_APP_VALUE='unauthorized';expect(inspectApiConfiguration(d)).toBeNull();
  });
  it.each(['DATABASE_TLS_MODE','WEB_PUSH_DELIVERY_ENABLED','COMMERCIAL_STARTUP_MODE','DATABASE_TLS_CA_PEM'] as const)
  ('retains mandatory %s protection even when all variable copies agree',key=>{
    const d=configurationFixture();for(const vars of [d.variables,d.configuredVariables,d.snapshot.variables])vars[key]='unsafe';
    expect(inspectApiConfiguration(d)).toBeNull();
  });
});
