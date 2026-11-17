import { execFile } from 'node:child_process';
import { lstatSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { approvedWebOnlyTarget } from './approved-read-only-targets';
import { COMMERCIAL_API_BEGIN as profile, apiUuid, apiDigest, consoleProcess, nativeProcess, type ApiBaseline } from './api-release-profile';

export type ApiSshConfiguration = Readonly<{ identityFile: string; knownHostsFile: string }>;
export type ProcessInspection = Readonly<{ process: ApiBaseline['process']; tls: boolean; schema: boolean;
  push: boolean; attachmentsDisabled: boolean; uncertainWork: number; storageObjects: number; stdoutPipe:boolean; signalPermission:boolean }>;
export type ApiSignalCommand = { operationId: string; process: ApiBaseline['process']; windowEnds: number;
  approvedAt?: number; evidenceHash?: string; environmentHash?: string; environmentKeys?: readonly string[] };
/** No free command, host, user, PID, shell fragment or credential enters from HTTP. */
export function buildApiProcessCommand(instanceId: string, deploymentId: string, sha: string,
  signal?: ApiSignalCommand): string {
  if(signal&&nativeProcess(signal.process))throw Error('API_PROCESS_TARGET_INVALID');
  if (!apiUuid(instanceId) || !apiUuid(deploymentId) || (sha !== profile.baseline && sha !== profile.candidate) ||
      (signal && (!apiUuid(signal.operationId) || !Number.isSafeInteger(signal.windowEnds)))) throw Error('API_PROCESS_TARGET_INVALID');
  if (signal && consoleProcess(signal.process) && (signal.process.instanceId !== instanceId || !Number.isSafeInteger(signal.approvedAt) ||
      signal.approvedAt! >= signal.windowEnds || !apiDigest(signal.evidenceHash) || !apiDigest(signal.environmentHash) ||
      !Array.isArray(signal.environmentKeys) || !signal.environmentKeys.length || signal.environmentKeys.length > 128 ||
      new Set(signal.environmentKeys).size !== signal.environmentKeys.length || signal.environmentKeys.some(k => !/^[A-Z][A-Z0-9_]{0,95}$/.test(k))))
    throw Error('API_PROCESS_TARGET_INVALID');
  const target = approvedWebOnlyTarget(profile.targetId)!;
  const expected = { projectId: target.projectId, environmentId: target.environmentId, serviceId: target.apiServiceId,
    deploymentId, instanceId, sha, databaseProjectRef:profile.databaseProjectRef, signal: signal ?? null };
  const script = `
const fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module');
const expected=${JSON.stringify(expected)};
function fail(){throw Error('API_PROCESS_GUARD_FAILED')}
function inspect(){
 const found=[];
 for(const name of fs.readdirSync('/proc')){
  if(!/^[0-9]+$/.test(name)||Number(name)===process.pid)continue;
  try{
   const argv=fs.readFileSync('/proc/'+name+'/cmdline','utf8').split('\\0').filter(Boolean);
   const cwd=fs.readlinkSync('/proc/'+name+'/cwd');
   if(argv.length!==2||!['/app','/app/apps/api'].includes(cwd)||path.resolve(cwd,argv[1])!=='/app/apps/api/dist/main.js')continue;
   const executable=fs.readlinkSync('/proc/'+name+'/exe');
   if(!/^\\/(?:[a-zA-Z0-9._-]+\\/)*node$/.test(executable)||!['node',executable].includes(argv[0]))continue;
   const stat=fs.readFileSync('/proc/'+name+'/stat','utf8'),startTicks=stat.slice(stat.lastIndexOf(')')+2).split(' ')[19];
   const env=Object.fromEntries(fs.readFileSync('/proc/'+name+'/environ','utf8').split('\\0').filter(Boolean).map(s=>{const i=s.indexOf('=');return[s.slice(0,i),s.slice(i+1)]}));
   const fields={RAILWAY_PROJECT_ID:expected.projectId,RAILWAY_ENVIRONMENT_ID:expected.environmentId,RAILWAY_SERVICE_ID:expected.serviceId,RAILWAY_DEPLOYMENT_ID:expected.deploymentId,RAILWAY_REPLICA_ID:expected.instanceId,RAILWAY_GIT_COMMIT_SHA:expected.sha};
   if(!Object.entries(fields).every(([k,v])=>env[k]===v))fail();
   found.push({process:{pid:Number(name),startTicks,executable,cwd,argv},env});
  }catch(error){if(error.message==='API_PROCESS_GUARD_FAILED')throw error}
 }
 if(found.length!==1)fail();return found[0];
}
(async()=>{
 const found=inspect();
 if(expected.signal){
  if(Date.now()>=expected.signal.windowEnds)fail();
  const assisted=expected.signal.process.kind==='OPERATOR_CONSOLE_V1';
  if(assisted){
   if(expected.signal.process.instanceId!==expected.instanceId)fail();
   const {createHash}=require('node:crypto'),{execFileSync}=require('node:child_process');
   const actual=Object.fromEntries([...expected.signal.environmentKeys].sort().map(k=>{if(typeof found.env[k]!=='string')fail();return[k,found.env[k]]}));
   if(createHash('sha256').update(JSON.stringify(actual)).digest('hex')!==expected.signal.environmentHash)fail();
   const hz=Number(execFileSync('/usr/bin/getconf',['CLK_TCK'],{encoding:'utf8',timeout:1000,maxBuffer:64}));
   const uptime=Number(fs.readFileSync('/proc/uptime','utf8').split(' ')[0]);
   const age=1000*(uptime-Number(found.process.startTicks)/hz);
   if(!Number.isSafeInteger(hz)||hz<=0||!Number.isFinite(age)||age<=expected.signal.windowEnds-expected.signal.approvedAt+60000)fail();
   if(JSON.stringify(inspect().process)!==JSON.stringify(found.process)||Date.now()>=expected.signal.windowEnds)fail();
   const fence='/tmp/barrels-update-manager-'+expected.signal.operationId;
   const fd=fs.openSync(fence,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_NOFOLLOW,0o600);
   try{fs.writeFileSync(fd,expected.signal.evidenceHash);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
  }else if(JSON.stringify(found.process)!==JSON.stringify(expected.signal.process))fail();
  const stdout='/proc/'+found.process.pid+'/fd/1';if(!fs.statSync(stdout).isFIFO())fail();
  if(Date.now()>=expected.signal.windowEnds||JSON.stringify(inspect().process)!==JSON.stringify(found.process))fail();
  fs.writeFileSync(stdout,JSON.stringify({event:'release_operator_signal',operation:expected.signal.operationId,
   ...(assisted?{protocol:'OPERATOR_CONSOLE_V1',evidenceHash:expected.signal.evidenceHash,pid:found.process.pid,startTicks:found.process.startTicks}: {})})+'\\n');
  if(Date.now()>=expected.signal.windowEnds||JSON.stringify(inspect().process)!==JSON.stringify(found.process))fail();
  process.kill(found.process.pid,'SIGTERM');
  process.stdout.write(JSON.stringify({status:'ACKNOWLEDGED',operationId:expected.signal.operationId}));return;
 }
 const env=found.env;
 const databaseUrl=new URL(env.DATABASE_URL);
 if(!(databaseUrl.hostname==='db.'+expected.databaseProjectRef+'.supabase.co'||
   /^[a-z0-9.-]+\\.pooler\\.supabase\\.com$/.test(databaseUrl.hostname)&&decodeURIComponent(databaseUrl.username)==='postgres.'+expected.databaseProjectRef))fail();
 const stdout='/proc/'+found.process.pid+'/fd/1';
 const stdoutPipe=fs.statSync(stdout).isFIFO();fs.accessSync(stdout,fs.constants.W_OK);
 const signalPermission=process.getuid()===0||process.getuid()===fs.statSync('/proc/'+found.process.pid).uid;
 if(env.NODE_TLS_REJECT_UNAUTHORIZED==='0'||env.DATA_STORE!=='postgres'||env.COMMERCIAL_STARTUP_MODE!=='verify-legacy-v20'||env.DATABASE_TLS_MODE!=='verify-full'||
    ![undefined,'verify'].includes(env.API_SCHEMA_POLICY)||![undefined,'normal'].includes(env.API_RELEASE_MODE)||
    ![undefined,'false'].includes(env.ATTACHMENTS_ENABLED)||![undefined,'false'].includes(env.DEMO_USERS_ENABLED))fail();
 const req=createRequire('/app/apps/api/dist/main.js'),{Pool}=req('pg'),{ConfigService}=req('@nestjs/config');
 const {postgresTlsOptions}=req('./database/database-tls.js'),{verifyCommercialLegacyV20}=req('./database/commercial-v20-readonly.js');
 const pool=new Pool({connectionString:env.DATABASE_URL,...postgresTlsOptions(new ConfigService(env),env.DATABASE_URL),max:1,connectionTimeoutMillis:2000,query_timeout:5000});
 let client;
 try{
  client=await pool.connect();await client.query('BEGIN READ ONLY');
  await verifyCommercialLegacyV20({query:(s,v)=>client.query(s,v?[...v]:undefined),exec:async()=>fail()});
  const rows=await client.query("SELECT (SELECT count(*)::int FROM task_reassignment_operations WHERE state='PENDING') AS reassignments,(SELECT count(*)::int FROM push_deliveries WHERE status='PROCESSING') AS push,(SELECT count(*)::int FROM attachments WHERE status IN ('PROCESSING','UPLOADED')) AS attachments,(SELECT count(*)::int FROM storage.objects) AS storage");
  const stream=client.connection.stream,tls=stream.encrypted===true&&stream.authorized===true;
  await client.query('ROLLBACK');
  const count=rows.rows[0];if(!Object.values(count).every(v=>Number.isSafeInteger(v)&&v>=0))fail();
  process.stdout.write(JSON.stringify({process:found.process,tls,schema:true,push:env.WEB_PUSH_ENABLED==='true'&&env.WEB_PUSH_DELIVERY_ENABLED==='true',attachmentsDisabled:true,uncertainWork:count.reassignments+count.push+count.attachments,storageObjects:count.storage,stdoutPipe,signalPermission}));
 }finally{if(client)client.release(true);await pool.end()}
})().catch(()=>{process.stderr.write('API_PROCESS_UNVERIFIED');process.exitCode=1});
`;
  // Base64 is the only shell-interpreted payload; no user-controlled quoting.
  return `node -e 'eval(Buffer.from("${Buffer.from(script).toString('base64')}","base64").toString())'`;
}
export function apiSshArguments(configuration: ApiSshConfiguration, instanceId: string, command: string): string[] {
  if (!apiUuid(instanceId) || !configuration || !isAbsolute(configuration.identityFile) || !isAbsolute(configuration.knownHostsFile) ||
      /[\r\n\0"]/.test(configuration.identityFile + configuration.knownHostsFile) || !/^node -e 'eval\(Buffer\.from\("[A-Za-z0-9+/=]+","base64"\)\.toString\(\)\)'$/.test(command))
    throw Error('API_SSH_CONFIGURATION_REQUIRED');
  return ['-F', process.platform === 'win32' ? 'NUL' : '/dev/null', '-T',
    '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'UpdateHostKeys=no',
    '-o', `UserKnownHostsFile="${configuration.knownHostsFile.replaceAll('\\','/')}"`, '-o', 'GlobalKnownHostsFile=' + (process.platform === 'win32' ? 'NUL' : '/dev/null'),
    '-o', 'PasswordAuthentication=no', '-o', 'KbdInteractiveAuthentication=no', '-o', 'IdentitiesOnly=yes',
    '-o', 'ConnectionAttempts=1', '-o', 'ConnectTimeout=8', '-i', configuration.identityFile,
    `${instanceId}@ssh.railway.com`, command];
}
/** Existing registered key/trusted host required. No key registration, TOFU or retry. */
export async function runApiSsh(configuration: ApiSshConfiguration | undefined, instanceId: string, command: string): Promise<unknown> {
  if (!configuration) throw Error('API_SSH_CONFIGURATION_REQUIRED');
  for (const file of [configuration.identityFile, configuration.knownHostsFile]) {
    const stat = lstatSync(file); if (!stat.isFile() || stat.isSymbolicLink()) throw Error('API_SSH_CONFIGURATION_REQUIRED');
  }
  const args = apiSshArguments(configuration, instanceId, command);
  const executable = process.platform === 'win32' ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe') : '/usr/bin/ssh';
  return new Promise((resolve, reject) => {
    execFile(executable, args, { shell: false, windowsHide: true, timeout: 15_000, maxBuffer: 131072,
      env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR, USERPROFILE: process.env.USERPROFILE,
        HOME: process.env.HOME, SSH_AUTH_SOCK: process.env.SSH_AUTH_SOCK, PATH: process.env.SystemRoot || '/usr/bin:/bin' } },
    (error, stdout) => {
      if (error) return reject(Error('API_SSH_UNCERTAIN'));
      try { resolve(JSON.parse(stdout)); } catch { reject(Error('API_SSH_INVALID_RESPONSE')); }
    });
  });
}
