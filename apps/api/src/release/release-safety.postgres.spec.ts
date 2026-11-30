import { randomUUID } from 'node:crypto';
import { spawnSync,spawn } from 'node:child_process';
import { mkdtempSync,rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve,join } from 'node:path';
import { createServer } from 'node:net';
import { Controller,Module,Post,Inject } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { afterEach,beforeAll,describe,expect,it,vi } from 'vitest';
import { PostgresTestHarness,type CreatedPostgresTestDatabase } from '../../test/postgres-test-harness';
import { DatabaseService } from '../database/database.service';
import { HealthController } from '../health.controller';
import { ReleaseState } from './release-state';

const harness=new PostgresTestHarness({allowRemote:false,prefixRoot:'bh103_release',sourceConnectionString:process.env.BH103_V14_POSTGRES_URL});
describe.skipIf(!harness.target.allowed)('API release safety on disposable PostgreSQL',()=>{
  const resources:Array<{created:CreatedPostgresTestDatabase;db:DatabaseService[]}>=[];
  beforeAll(()=>harness.ensureDisposableClusterRoles());
  afterEach(async()=>{vi.unstubAllEnvs();for(const resource of resources.splice(0).reverse())await harness.closeAndDrop(resource.created,resource.db);});
  async function fixture(){
    const created=await harness.createDatabase('bh103_release_policy');
    const db=new DatabaseService(new ConfigService({DATA_STORE:'postgres',DATABASE_URL:created.connectionString,API_SCHEMA_POLICY:'apply',API_RELEASE_ID:'local-release-test'}));
    resources.push({created,db:[db]});return {created,db};
  }
  function childEnvironment(url:string,port:number,tag:string){return {PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,
    NODE_ENV:'test',PORT:String(port),DATA_STORE:'postgres',DATABASE_URL:url,API_RELEASE_ID:tag,
    JWT_SECRET:'synthetic-release-only-signing-key-1234567890',DEMO_USERS_ENABLED:'false',
    ATTACHMENTS_ENABLED:'false',WEB_PUSH_ENABLED:'false',WEB_PUSH_DELIVERY_ENABLED:'false'};}
  it('default verify refuses a pristine database without creating schema',async()=>{
    vi.stubEnv('API_SCHEMA_POLICY',undefined);
    const f=await fixture(),db=new DatabaseService(new ConfigService({DATA_STORE:'postgres',DATABASE_URL:f.created.connectionString}));
    resources[0]!.db.push(db);await expect(db.onModuleInit()).rejects.toThrow('migration is not authorized');
    expect((await db.query("SELECT to_regclass('public.schema_migrations') AS object")).rows[0]!.object).toBeNull();
  });
  it('default verify refuses populated v18 without any migration, then explicit apply upgrades and default v23 restart verifies',async()=>{
    const f=await fixture();
    (f.db as unknown as {runSchemaMigrationV19():Promise<void>}).runSchemaMigrationV19=async()=>undefined;
    (f.db as unknown as {runSchemaMigrationV20():Promise<void>}).runSchemaMigrationV20=async()=>undefined;
    (f.db as unknown as {runSchemaMigrationV21():Promise<void>}).runSchemaMigrationV21=async()=>undefined;
    (f.db as unknown as {runSchemaMigrationV22():Promise<void>}).runSchemaMigrationV22=async()=>undefined;
    (f.db as unknown as {runSchemaMigrationV23():Promise<void>}).runSchemaMigrationV23=async()=>undefined;
    await f.db.onModuleInit();expect((await f.db.schemaState()).version).toBe(18);
    const before=(await f.db.query('SELECT * FROM schema_initialization')).rows;
    vi.stubEnv('API_SCHEMA_POLICY',undefined);
    const verify=new DatabaseService(new ConfigService({DATA_STORE:'postgres',DATABASE_URL:f.created.connectionString}));
    resources[0]!.db.push(verify);await expect(verify.onModuleInit()).rejects.toThrow('migration is not authorized');
    expect((await verify.query("SELECT max(version) AS version FROM schema_migrations")).rows[0]!.version).toBe(18);
    expect((await verify.query("SELECT to_regclass('public.task_assignment_cycles') AS object")).rows[0]!.object).toBeNull();
    const directory=mkdtempSync(join(tmpdir(),'barrels-verify-'));
    try {
      const child=spawnSync(process.execPath,[resolve('dist/main.js')],{cwd:directory,env:childEnvironment(f.created.connectionString,39173,'verify-v18-test'),encoding:'utf8',timeout:15000});
      expect(child.status).toBe(1);expect(child.stderr).toContain('API startup failed; release gate CLOSED.');
      expect((await verify.query("SELECT max(version) AS version FROM schema_migrations")).rows[0]!.version).toBe(18);
    } finally {rmdirSync(directory);}
    const apply=new DatabaseService(new ConfigService({DATA_STORE:'postgres',DATABASE_URL:f.created.connectionString,API_SCHEMA_POLICY:'apply'}));
    resources[0]!.db.push(apply);await apply.onModuleInit();
    expect((await apply.schemaState()).version).toBe(23);expect((await apply.query('SELECT * FROM schema_initialization')).rows).toEqual(before);
    const restart=new DatabaseService(new ConfigService({DATA_STORE:'postgres',DATABASE_URL:f.created.connectionString}));
    resources[0]!.db.push(restart);await restart.onModuleInit();expect(await restart.readiness()).toBe(true);
    for(const table of ['task_assignment_cycles','task_justification_requests','task_reassignment_operations','outbox_events','push_deliveries'])
      expect((await restart.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0]!.n).toBe(0);
  },15000);
  it('actual built normal boot verifies v23 and coordinated signal closes tagged PostgreSQL connections',async()=>{
    const f=await fixture();await f.db.onModuleInit();
    const probe=createServer();await new Promise<void>(resolve=>probe.listen(0,'127.0.0.1',resolve));
    const port=(probe.address() as {port:number}).port;await new Promise<void>(resolve=>probe.close(()=>resolve()));
    const directory=mkdtempSync(join(tmpdir(),'barrels-normal-')),tag=`test-${randomUUID().replaceAll('-','')}`;
    const code=`process.on('message',()=>{process.disconnect();process.emit('SIGTERM')});require(${JSON.stringify(resolve('dist/main.js'))});`;
    const child=spawn(process.execPath,['-e',code],{cwd:directory,env:childEnvironment(f.created.connectionString,port,tag),stdio:['ignore','pipe','pipe','ipc']});
    let output='';child.stdout?.on('data',chunk=>{output+=String(chunk);});child.stderr?.on('data',chunk=>{output+=String(chunk);});
    try {
      let ready=false;
      for(let i=0;i<150&&!ready;i++){try{ready=(await fetch(`http://127.0.0.1:${port}/api/v1/health/ready`)).status===200;}catch{}if(!ready)await new Promise(resolve=>setTimeout(resolve,20));}
      expect(ready).toBe(true);
      expect((await f.db.query('SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name=$1',[`barrels-api:${tag}`])).rows[0]!.n).toBeGreaterThan(0);
      const exited=new Promise<number|null>(resolve=>child.once('exit',resolve));
      // POSIX exercises actual OS signal delivery; Windows needs the IPC fallback.
      if(process.platform==='win32')child.send('synthetic-signal');
      else {
        // Disconnect IPC first so it cannot keep the child alive after shutdown.
        child.disconnect();
        expect(child.kill('SIGTERM')).toBe(true);
      }
      expect(await exited).toBe(0);expect(output).toContain('"status":"COMPLETE"');
      expect((await f.db.query('SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name=$1',[`barrels-api:${tag}`])).rows[0]!.n).toBe(0);
      for(const table of ['task_reassignment_operations','outbox_events','push_deliveries'])
        expect((await f.db.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0]!.n).toBe(0);
    } finally {if(child.exitCode===null){const exited=new Promise<void>(resolve=>child.once('exit',()=>resolve()));child.kill();await exited;}rmdirSync(directory);}
  },15000);
  it('tags connections safely and readiness detects structural failure without exposing details',async()=>{
    const f=await fixture();await f.db.onModuleInit();
    expect((await f.db.query('SHOW application_name')).rows[0]!.application_name).toBe('barrels-api:local-release-test');
    const health=new HealthController(f.db);expect(await health.ready()).toEqual({status:'ready',protocols:{reassignment:'reassign-v19-uuid-v1',reconciliation:'reassignment-terminal-v1',taskTimeline:'timeline-correction-v1',conversationPhotos:'photos-v22',communications:'communications-v23',communicationWrites:true}});
    await f.db.query('ALTER TABLE task_reassignment_operations RENAME COLUMN state TO missing_state');
    try {await expect(health.ready()).rejects.toMatchObject({response:{error:'application_not_ready'}});}
    finally{await f.db.query('ALTER TABLE task_reassignment_operations RENAME COLUMN missing_state TO state');}
    expect(await f.db.readiness()).toBe(true);
    const release=new ReleaseState();f.db.attachRelease(release);release.serve();release.beginDrain();
    await expect(health.ready()).rejects.toMatchObject({status:503});
  });
  it('awaits accepted handler/transaction after HTTP disconnect, rejects new work, and closes the pool only after COMPLETE',async()=>{
    const f=await fixture();await f.db.onModuleInit();const release=new ReleaseState();f.db.attachRelease(release);
    let accepted!:()=>void,finish!:()=>void;
    const entered=new Promise<void>(resolve=>{accepted=resolve;}),gate=new Promise<void>(resolve=>{finish=resolve;});
    const id=randomUUID();let handlerError:unknown;
    @Controller('probe') class Probe {
      constructor(@Inject(DatabaseService)private readonly db:DatabaseService){}
      @Post()async work(){accepted();await gate;try {await this.db.transaction(tx=>tx.query(`INSERT INTO work_requests(id,reporter_id,idempotency_key,payload,created_at,updated_at)
        VALUES($1,$2,$3,'{"kind":"PROBLEM_REPORT","status":"NEW"}',now(),now())`,[id,randomUUID(),id]));}catch(error){handlerError=error;throw error;}return {ok:true};}
    }
    @Module({controllers:[Probe],providers:[{provide:DatabaseService,useValue:f.db}]})class FixtureModule{}
    const app=await NestFactory.create(FixtureModule,{logger:false,abortOnError:false});
    app.use(release.admission.bind(release));app.useGlobalInterceptors(release);
    await app.listen(0,'127.0.0.1');release.serve();
    const base=`http://127.0.0.1:${(app.getHttpServer().address() as {port:number}).port}/probe`;
    const abort=new AbortController(),response=fetch(base,{method:'POST',signal:abort.signal}).catch(()=>null);
    try {
      await entered;abort.abort();await response;
      expect(await release.drain(1)).toMatchObject({status:'INCOMPLETE'});
      expect((await fetch(base,{method:'POST'})).status).toBe(503);
      // Substitute only the wait budget result, not the database close method.
      const spy=vi.spyOn(release,'drain').mockResolvedValueOnce({status:'INCOMPLETE',pending:1,unresolved:0});
      await expect(f.db.onApplicationShutdown()).rejects.toThrow('INCOMPLETE');spy.mockRestore();
      // The accepted continuation still needs the open pool to commit.
      finish();
      expect(await release.drain()).toMatchObject({status:'COMPLETE'});
      expect(handlerError).toBeUndefined();
    } finally {finish();await release.drain();await app.close();}
    // Use a separate diagnostic connection after the coordinated pool closure.
    const reader=new DatabaseService(new ConfigService({DATA_STORE:'postgres',DATABASE_URL:f.created.connectionString,API_SCHEMA_POLICY:'verify'}));
    resources[0]!.db.push(reader);await reader.onModuleInit();
    expect((await reader.query('SELECT id FROM work_requests WHERE id=$1',[id])).rows).toHaveLength(1);
  });
});
