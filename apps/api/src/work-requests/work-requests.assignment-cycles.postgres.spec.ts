import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, posix, resolve } from "node:path";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import ts from "typescript";
import type { AuthPrincipal, TaskDto, WorkRequestDto } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { Pool } from "pg";
import { afterAll,beforeAll,describe,expect,it,vi } from "vitest";
import { PostgresTestHarness,type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { DatabaseService,type DatabaseTransaction } from "../database/database.service";
import { IdentityService } from "../auth/identity.service";
import { AuditService,OutboxService } from "../audit/audit.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { OrganizationService } from "../organization/organization.service";
import { WorkRequestsRepository } from "./work-requests.repository";
import { WorkRequestsService } from "./work-requests.service";
import { WorkRequestsController } from "./work-requests.controller";
import { AssignmentEligibilityRepository } from "./assignment-eligibility.repository";
import { AdminTaskResponsibleDivisionRepository } from "./admin-task-responsible-division.repository";
import { TaskJustificationRequestsRepository } from "./task-justification-requests.repository";
import { TaskAssignmentCyclesRepository } from "./task-assignment-cycles.repository";
import { LinkedApprovalsService } from "./linked-approvals.service";
import { TaskManagementScopeAuthorization } from "../authorization/task-management-scope.authorization";
import { AdminOrganizationRepository } from "../admin-organization/admin-organization.repository";
import { JwtAuthGuard } from "../auth/auth.guard";
import { AuthService } from "../auth/auth.service";

const oldApiSha="c967a34ccf9f3d6b51b0c36ab9bd5bf98cf9c2e4";
const repositoryRoot=execFileSync("git",["rev-parse","--show-toplevel"],{encoding:"utf8"}).trim();

// Execute the actual historical source graph, including its Zod contracts,
// database initializer, service and repository. No checkout or source rewriting.
function historicalSource() {
  const cache=new Map<string,{exports:any}>();
  function load<T>(path:string):T {
    const hit=cache.get(path);if(hit)return hit.exports as T;
    const source=execFileSync("git",["show",`${oldApiSha}:${path}`],{cwd:repositoryRoot,encoding:"utf8",maxBuffer:2_000_000});
    const module={exports:{} as any};cache.set(path,module);
    if(path.endsWith(".json")){module.exports=JSON.parse(source);return module.exports as T;}
    const requirePackage=createRequire(resolve(repositoryRoot,path));
    const requireSource=(id:string):unknown=>{
      if(id==="@barrels/contracts")return load("packages/contracts/src/index.ts");
      if(id.startsWith(".")) {
        const target=posix.normalize(posix.join(posix.dirname(path),id));
        return load(target.endsWith(".json")?target:`${target}.ts`);
      }
      return requirePackage(id);
    };
    const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,
      experimentalDecorators:true,emitDecoratorMetadata:true,esModuleInterop:true}}).outputText;
    new Function("require","module","exports","__dirname","__filename",compiled)(
      requireSource,module,module.exports,dirname(resolve(repositoryRoot,path)),resolve(repositoryRoot,path));
    return module.exports as T;
  }
  return {load};
}

async function routeServer(controller:typeof WorkRequestsController, serviceToken:typeof WorkRequestsService,
  guardToken:typeof JwtAuthGuard, service:WorkRequestsService, principal:AuthPrincipal) {
  // The actual JwtAuthGuard verifies a synthetic token. Only token verification
  // is supplied here; Nest routing, action authorization and writes are real.
  class RouteFixture {}
  Reflect.defineMetadata("design:paramtypes",[serviceToken],controller);
  const authToken=Reflect.getMetadata("design:paramtypes",guardToken)?.[0]??AuthService;
  Reflect.defineMetadata("design:paramtypes",[authToken],guardToken);
  Module({controllers:[controller],providers:[{provide:serviceToken,useValue:service},
    {provide:authToken,useValue:{verify:async(token:string)=>token==='synthetic'?principal:null}}]})(RouteFixture);
  const app=await NestFactory.create(RouteFixture,{logger:false,abortOnError:false});
  app.setGlobalPrefix("api/v1");
  await app.listen(0,"127.0.0.1");
  const base=`http://127.0.0.1:${(app.getHttpServer().address() as {port:number}).port}/api/v1/requests`;
  return {base,close:()=>app.close()};
}

const harness=new PostgresTestHarness({allowRemote:false,prefixRoot:"bh103_cycles",sourceConnectionString:process.env.BH103_V14_POSTGRES_URL});
describe.skipIf(!harness.target.allowed)("assignment context and HTTP command idempotency on real PostgreSQL",()=>{
  let created:CreatedPostgresTestDatabase,db:DatabaseService,repo:WorkRequestsRepository,service:WorkRequestsService,pool:Pool;
  beforeAll(async()=>{
    await harness.ensureDisposableClusterRoles();created=await harness.createDatabase("bh103_cycles_commands");
    db=new DatabaseService(new ConfigService({DATA_STORE:"postgres",DATABASE_URL:created.connectionString}));await db.onModuleInit();
    repo=new WorkRequestsRepository(db);
    service=new WorkRequestsService(new AuditService(db),new AuthorizationService(),new OrganizationService(db,new AdminOrganizationRepository(db)),new OutboxService(db),repo,
      new IdentityService(new ConfigService({NODE_ENV:"test"}),db),undefined,new AdminTaskResponsibleDivisionRepository(db,repo),new AssignmentEligibilityRepository(db));
    pool=new Pool({connectionString:created.connectionString,statement_timeout:10000,lock_timeout:5000});
  },60000);
  afterAll(async()=>{await pool?.end();if(created)await harness.closeAndDrop(created,[db]);});
  async function fixture(native=true,storage={db,repo}){
    const {db,repo}=storage;
    const locationId=randomUUID(),divisionId=randomUUID(),stamp=new Date(Date.now()-60000).toISOString();
    await db.query("INSERT INTO locations(id,code,name) VALUES($1,$2,'Synthetic')",[locationId,`L_${locationId.replaceAll('-','').toUpperCase()}`]);
    await db.query("INSERT INTO divisions(id,code,name) VALUES($1,$2,'Synthetic')",[divisionId,`D_${divisionId.replaceAll('-','').toUpperCase()}`]);
    await db.query("INSERT INTO location_divisions(id,location_id,division_id) VALUES($1,$2,$3)",[randomUUID(),locationId,divisionId]);
    async function user(role:string):Promise<AuthPrincipal>{
      const id=randomUUID();await db.query(`INSERT INTO users(id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at)
        VALUES($1,'Synthetic',$2,'not-a-login-hash',true,$3::jsonb,$4::jsonb,$5,$5)`,[id,id,JSON.stringify([role]),JSON.stringify([locationId]),stamp]);
      await db.query("INSERT INTO user_location_divisions(id,user_id,location_id,division_id) VALUES($1,$2,$3,$4)",[randomUUID(),id,locationId,divisionId]);
      return {userId:id,displayName:'Synthetic',roles:[role as "EXECUTIVE_MANAGER"],locationIds:[locationId]};
    }
    const manager=await user('EXECUTIVE_MANAGER'),actor=await user('TECHNICAL'),other=await user('TECHNICAL');
    const request:WorkRequestDto={id:randomUUID(),code:'SYN',reporterId:manager.userId,locationId,kind:'PROBLEM_REPORT',status:'ASSIGNED',title:'Synthetic',description:'Synthetic',createdAt:stamp,updatedAt:stamp};
    const task:TaskDto={id:randomUUID(),code:'SYN',sourceRequestId:request.id,sourceRequestCode:request.code,locationId,responsibleDivisionId:divisionId,assigneeId:actor.userId,assigneeName:'Synthetic',status:'ASSIGNED',title:'Synthetic',description:'Synthetic',dueAt:stamp,blockedReviewAt:null,createdAt:stamp,updatedAt:stamp};
    await repo.save({...request,assignedTaskId:task.id},randomUUID());
    await db.transaction(tx=>repo.saveTask(task,tx,native?manager.userId:undefined));
    return {task,request,manager,actor,other};
  }
  const context=async(id:string)=>(await db.query(`SELECT t.current_assignment_cycle_id AS id,c.* FROM tasks t
    JOIN task_assignment_cycles c ON c.id=t.current_assignment_cycle_id WHERE t.id=$1`,[id])).rows[0]!;
  const counts=async(id:string)=>(await db.query(`SELECT
    (SELECT count(*)::int FROM task_assignment_cycles WHERE task_id=$1) AS cycles,
    (SELECT count(*)::int FROM task_reassignment_operations WHERE task_id=$1) AS operations,
    (SELECT count(*)::int FROM audit_events WHERE resource_id=$1) AS audit,
    (SELECT count(*)::int FROM outbox_events WHERE aggregate_id=$1) AS outbox`,[id])).rows[0]!;
  const command=(id=randomUUID())=>({operationId:id,assigneeId:'',dueAt:new Date(Date.now()+3600000).toISOString()});

  const writeSnapshot=async(database:DatabaseService)=>{
    const tables=['tasks','work_requests','audit_events','outbox_events','manager_notifications','push_deliveries'];
    if((await database.query("SELECT to_regclass('public.task_assignment_cycles') AS object")).rows[0]!.object)
      tables.push('task_assignment_cycles','task_reassignment_operations','task_justification_requests');
    return Promise.all(tables.map(async table=>
      (await database.query(`SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY id),'[]'::jsonb) AS rows FROM ${table} t`)).rows[0]!.rows));
  };
  const post=async(base:string,path:string,input:unknown)=>fetch(`${base}${path}`,{
    method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer synthetic'},body:JSON.stringify(input),
  });

  it("A/C: actual Slice 1 Nest routes and v18 writes accept old Web but cannot match the v19 route",async()=>{
    const old=historicalSource();
    const {DatabaseService:OldDatabase}=old.load<typeof import('../database/database.service')>('apps/api/src/database/database.service.ts');
    const {WorkRequestsRepository:OldRepository}=old.load<typeof import('./work-requests.repository')>('apps/api/src/work-requests/work-requests.repository.ts');
    const {WorkRequestsService:OldService}=old.load<typeof import('./work-requests.service')>('apps/api/src/work-requests/work-requests.service.ts');
    const {WorkRequestsController:OldController}=old.load<typeof import('./work-requests.controller')>('apps/api/src/work-requests/work-requests.controller.ts');
    const {JwtAuthGuard:OldGuard}=old.load<typeof import('../auth/auth.guard')>('apps/api/src/auth/auth.guard.ts');
    const {AuditService:OldAudit,OutboxService:OldOutbox}=old.load<typeof import('../audit/audit.service')>('apps/api/src/audit/audit.service.ts');
    const {AuthorizationService:OldAuthorization}=old.load<typeof import('../authorization/authorization.service')>('apps/api/src/authorization/authorization.service.ts');
    const {OrganizationService:OldOrganization}=old.load<typeof import('../organization/organization.service')>('apps/api/src/organization/organization.service.ts');
    const {AdminOrganizationRepository:OldCatalog}=old.load<typeof import('../admin-organization/admin-organization.repository')>('apps/api/src/admin-organization/admin-organization.repository.ts');
    const {IdentityService:OldIdentity}=old.load<typeof import('../auth/identity.service')>('apps/api/src/auth/identity.service.ts');
    const {AdminTaskResponsibleDivisionRepository:OldDivision}=old.load<typeof import('./admin-task-responsible-division.repository')>('apps/api/src/work-requests/admin-task-responsible-division.repository.ts');
    const {AssignmentEligibilityRepository:OldEligibility}=old.load<typeof import('./assignment-eligibility.repository')>('apps/api/src/work-requests/assignment-eligibility.repository.ts');
    const child=await harness.createDatabase('bh103_cycles_old_routes');
    const oldDb=new OldDatabase(new ConfigService({DATA_STORE:'postgres',DATABASE_URL:child.connectionString}));
    let server:Awaited<ReturnType<typeof routeServer>>|undefined;
    try {
      await oldDb.onModuleInit();expect((await oldDb.schemaState()).version).toBe(18);
      const oldRepo=new OldRepository(oldDb),f=await fixture(false,{db:oldDb,repo:oldRepo});
      const oldService=new OldService(new OldAudit(oldDb),new OldAuthorization(),new OldOrganization(oldDb,new OldCatalog(oldDb)),
        new OldOutbox(oldDb),oldRepo,new OldIdentity(new ConfigService({NODE_ENV:'test'}),oldDb),undefined,
        new OldDivision(oldDb,oldRepo),new OldEligibility(oldDb));
      server=await routeServer(OldController,OldService,OldGuard,oldService,f.manager);
      const input={assigneeId:f.actor.userId,dueAt:command().dueAt};
      const baseline=await post(server.base,`/tasks/${f.task.id}/reassign`,input);
      expect(baseline.status).toBe(201);expect(await baseline.json()).toMatchObject({id:f.task.id,status:'ASSIGNED'});
      const before=await writeSnapshot(oldDb);
      for(const suffix of ['', '/']) {
        const response=await post(server.base,`/tasks/${f.task.id}/reassign-v19${suffix}`,{...input,operationId:randomUUID()});
        expect(response.status).toBe(404);
      }
      expect((await post(server.base,`/tasks/${f.task.id}/reassignment-operations/${randomUUID()}/reconcile`,input)).status).toBe(404);
      expect(await writeSnapshot(oldDb)).toEqual(before);
      // Positive control: the actual historical schema strips the UUID on its
      // legacy route. This is precisely why the new Web must never fall back.
      expect((await post(server.base,`/tasks/${f.task.id}/reassign`,{...input,operationId:randomUUID()})).status).toBe(201);
      expect((await oldDb.query("SELECT count(*)::int AS n FROM audit_events WHERE resource_id=$1 AND action='task.reassigned'",[f.task.id])).rows[0]!.n).toBe(2);
    } finally {await server?.close();await harness.closeAndDrop(child,[oldDb]);}
  },60000);

  it("B/D: real new Nest routes reject legacy/missing/invalid IDs without writes and retain durable retries",async()=>{
    const f=await fixture(),server=await routeServer(WorkRequestsController,WorkRequestsService,JwtAuthGuard,service,f.manager);
    const input={...command(),assigneeId:f.actor.userId};
    try {
      const before=await writeSnapshot(db);
      const {operationId,...legacy}=input;
      expect((await post(server.base,`/tasks/${f.task.id}/reassign`,legacy)).status).toBe(409);
      for(const payload of [legacy,{...input,operationId:'not-a-uuid'},{...input,operationId:null}])
        expect((await post(server.base,`/tasks/${f.task.id}/reassign-v19`,payload)).status).toBe(400);
      expect(await writeSnapshot(db)).toEqual(before);
      const results=await Promise.all([post(server.base,`/tasks/${f.task.id}/reassign-v19`,input),post(server.base,`/tasks/${f.task.id}/reassign-v19`,input)]);
      expect(results.map(response=>response.status)).toEqual([201,201]);
      expect(await results[0]!.json()).toEqual(await results[1]!.json());
      expect(await counts(f.task.id)).toMatchObject({cycles:2,operations:1,audit:1,outbox:1});
      const saved=await writeSnapshot(db);
      const receipt=await post(server.base,`/tasks/${f.task.id}/reassignment-operations/${operationId}/reconcile`,input);
      expect(receipt.status).toBe(201);expect(await receipt.json()).toEqual({operationId,state:'COMPLETED'});
      expect(await writeSnapshot(db)).toEqual(saved);
      await db.query("UPDATE users SET location_ids='[]' WHERE id=$1",[f.manager.userId]);
      const revoked=await writeSnapshot(db);
      expect((await post(server.base,`/tasks/${f.task.id}/reassign-v19`,input)).status).toBe(403);
      expect((await post(server.base,`/tasks/${f.task.id}/reassignment-operations/${operationId}/reconcile`,input)).status).toBe(403);
      expect(await writeSnapshot(db)).toEqual(revoked);
      await db.query("UPDATE users SET location_ids=$2::jsonb,roles='[\"TECHNICAL\"]' WHERE id=$1",
        [f.manager.userId,JSON.stringify([f.task.locationId])]);
      const noAuthority=await writeSnapshot(db);
      expect((await post(server.base,`/tasks/${f.task.id}/reassign-v19`,{...input,operationId:randomUUID()})).status).toBe(403);
      expect(await writeSnapshot(db)).toEqual(noAuthority);
    } finally {await server.close();}
  });

  it("native creation records actor, independent identity and known assignment time",async()=>{
    const f=await fixture(),c=await context(f.task.id);expect(c.provenance).toBe('NATIVE');expect(c.assigning_actor_id).toBe(f.manager.userId);expect(c.assigned_at).not.toBeNull();expect(c.id).not.toBe(f.task.updatedAt);
  });
  it("controller replay returns the exact committed result after a lost response, including stale service version",async()=>{
    const f=await fixture(),input={...command(),assigneeId:f.other.userId},controller=new WorkRequestsController(service);
    const first=await controller.reassignTask(f.task.id,input,f.manager),after=await counts(f.task.id);
    expect(await controller.reassignTask(f.task.id,input,f.manager)).toEqual(first);expect(await counts(f.task.id)).toEqual(after);
    const restartedDb=new DatabaseService(new ConfigService({DATA_STORE:'postgres',DATABASE_URL:created.connectionString}));
    try{
      await restartedDb.onModuleInit();
      const restartedRepo=new WorkRequestsRepository(restartedDb);
      expect(await restartedRepo.findReassignmentReplay({operationId:input.operationId,actorId:f.manager.userId,taskId:f.task.id,assigneeId:input.assigneeId,dueAt:input.dueAt},()=>undefined)).toEqual(first);
    }finally{await restartedDb.onApplicationShutdown();}
    await db.query("UPDATE tasks SET payload=jsonb_set(payload,'{status}','\"RESOLVED\"') WHERE id=$1",[f.task.id]);
    expect(await controller.reassignTask(f.task.id,input,f.manager)).toEqual(first);
    expect(await counts(f.task.id)).toEqual(after);
    expect(after).toMatchObject({cycles:2,operations:1,audit:1,outbox:1});
  });
  it("concurrent duplicates commit one cycle and one side-effect chain",async()=>{
    const f=await fixture(),input={...command(),assigneeId:f.actor.userId};
    const results=await Promise.all([service.reassignTask(f.task.id,input,f.manager),service.reassignTask(f.task.id,input,f.manager)]);
    expect(results[0]).toEqual(results[1]);expect(await counts(f.task.id)).toMatchObject({cycles:2,operations:1,audit:1,outbox:1});
  });
  it("concurrent HTTP retries reach the controller with one durable result",async()=>{
    const f=await fixture(),input={...command(),assigneeId:f.actor.userId},controller=new WorkRequestsController(service);
    // Transport fixture supplies a synthetic authenticated context. Canonical
    // authorization and transactions below are the real service/repository.
    const server=createServer(async(req,res)=>{
      if(req.method!=='POST'||req.headers.authorization!=='Bearer synthetic'){res.writeHead(401).end();return;}
      try{let body='';for await(const chunk of req)body+=String(chunk);const result=await controller.reassignTask(f.task.id,JSON.parse(body),f.manager);res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));}
      catch{res.writeHead(409).end();}
    });
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
    try{
      const address=server.address() as {port:number};
      const send=()=>fetch(`http://127.0.0.1:${address.port}/requests/tasks/${f.task.id}/reassign`,{method:'POST',headers:{Authorization:'Bearer synthetic','Content-Type':'application/json'},body:JSON.stringify(input)});
      const responses=await Promise.all([send(),send()]);expect(responses.map(r=>r.status)).toEqual([200,200]);
      expect(await responses[0]!.json()).toEqual(await responses[1]!.json());expect(await counts(f.task.id)).toMatchObject({cycles:2,operations:1,audit:1,outbox:1});
    }finally{await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
  });
  it("different simultaneous operations preserve the optimistic Task conflict",async()=>{
    const f=await fixture(),version=f.task.updatedAt;
    const input={actorId:f.manager.userId,assigneeId:f.actor.userId,assigneeName:'Synthetic',dueAt:command().dueAt,taskId:f.task.id,expectedTaskUpdatedAt:version,updatedAt:version,authorizeTaskWrite:()=>undefined,validateEligibility:async()=>undefined};
    const results=await Promise.allSettled([repo.reassignTask({...input,operationId:randomUUID()}),repo.reassignTask({...input,operationId:randomUUID()})]);
    expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);expect(results.filter(r=>r.status==='rejected')).toHaveLength(1);expect(await counts(f.task.id)).toMatchObject({cycles:2,operations:1});
  });
  it("an earlier access revocation serializes before reassignment and leaves zero effects",async()=>{
    const f=await fixture(),before=await counts(f.task.id),client=await pool.connect();let settled=false;
    await client.query('BEGIN');await client.query("UPDATE users SET location_ids='[]' WHERE id=$1",[f.manager.userId]);
    const pending=service.reassignTask(f.task.id,{...command(),assigneeId:f.other.userId},f.manager).then(()=>{settled=true;return null;},e=>{settled=true;return e;});
    try{
      let waiting=false;
      for(let i=0;i<100&&!waiting&&!settled;i++){
        waiting=(await pool.query("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE 'SELECT id FROM users WHERE id=ANY%'")).rows.length>0;
        if(!waiting)await new Promise(resolve=>setTimeout(resolve,10));
      }
      expect(waiting).toBe(true);await client.query('COMMIT');expect(await pending).toMatchObject({status:403});expect(await counts(f.task.id)).toEqual(before);
    }finally{await client.query('ROLLBACK');client.release();await pending;}
  });
  it("initial direct assignment, fulfillment and follow-up each create one native cycle",async()=>{
    const f=await fixture(),deadline=command().dueAt;
    const request=await service.create({kind:'PROBLEM_REPORT',title:'Synthetic native assignment',description:'Synthetic only',locationId:f.task.locationId,responsibleDivisionId:f.task.responsibleDivisionId,assigneeId:f.actor.userId,dueAt:deadline},randomUUID(),f.manager);
    const initial=(await repo.findTaskById(request.assignedTaskId!))!;expect((await context(initial.id)).assigning_actor_id).toBe(f.manager.userId);
    await service.transitionTask(initial.id,{action:'ACKNOWLEDGE'},f.actor);
    const identity=new IdentityService(new ConfigService({NODE_ENV:'test'}),db),catalog=new AdminTaskResponsibleDivisionRepository(db,repo);
    const linked=new LinkedApprovalsService(repo,catalog,new TaskManagementScopeAuthorization(new AuthorizationService()),new AuditService(db),new AssignmentEligibilityRepository(db),identity);
    const approval=await linked.create(initial.id,{title:'Synthetic approval',description:'Synthetic',requestedDecision:'Synthetic permission',approvalAuthorityType:'EXECUTIVE',blocksCompletion:false},randomUUID(),f.actor);
    const approved=await linked.decide(initial.id,approval.id,{decision:'APPROVE',fulfillmentAssigneeId:f.other.userId,fulfillmentDueAt:deadline,fulfillmentDivisionId:f.task.responsibleDivisionId},f.manager);
    const child=approved.fulfillmentTask!;expect((await context(child.id)).provenance).toBe('NATIVE');expect((await context(child.id)).assigning_actor_id).toBe(f.manager.userId);
    await expect(service.transitionTask(child.id,{action:'BLOCK',note:'Synthetic'},f.other)).rejects.toMatchObject({status:409});
    await db.query('UPDATE tasks SET due_at=$2 WHERE id=$1',[f.task.id,deadline]);
    await service.transitionTask(f.task.id,{action:'ACKNOWLEDGE'},f.actor);
    await service.transitionTask(f.task.id,{action:'START'},f.actor);
    const resolved=await service.transitionTask(f.task.id,{action:'RESOLVE',note:'Synthetic result'},f.actor);
    const follow=await service.createTaskFollowUp(f.task.id,{instruction:'Synthetic follow-up',assigneeId:f.actor.userId,responsibleDivisionId:f.task.responsibleDivisionId,dueAt:deadline,expectedTaskUpdatedAt:resolved.updatedAt,idempotencyKey:randomUUID()},f.manager);
    expect((await context(follow.task.id)).provenance).toBe('NATIVE');expect((await counts(follow.task.id)).cycles).toBe(1);
  });
  it("new intentional same-executor commands produce distinct cycles",async()=>{
    const f=await fixture();const ids=[];
    for(let i=0;i<2;i++){await service.reassignTask(f.task.id,{...command(),assigneeId:f.actor.userId},f.manager);ids.push((await context(f.task.id)).id);}
    expect(ids[0]).not.toBe(ids[1]);expect((await counts(f.task.id)).cycles).toBe(3);
  });
  it("deadline mutation racing reassignment cannot commit a stale Task version",async()=>{
    const f=await fixture(),input={...command(),assigneeId:f.other.userId};
    const results=await Promise.allSettled([
      repo.reassignTask({operationId:input.operationId,actorId:f.manager.userId,assigneeId:f.other.userId,assigneeName:'Synthetic',dueAt:input.dueAt,taskId:f.task.id,expectedTaskUpdatedAt:f.task.updatedAt,updatedAt:new Date(Date.now()+1000).toISOString(),authorizeTaskWrite:()=>undefined,validateEligibility:async()=>undefined}),
      repo.updateTask({...f.task,dueAt:new Date(Date.now()+7200000).toISOString(),updatedAt:new Date(Date.now()+2000).toISOString()},{updatedAt:f.task.updatedAt,status:f.task.status}),
    ]);
    expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
    expect((await db.query('SELECT count(*)::int AS n FROM task_assignment_cycles WHERE task_id=$1 AND ended_at IS NULL',[f.task.id])).rows[0]!.n).toBe(1);
  });
  it.each(['payload','actor','task'])("rejects reuse with different %s without writes",async difference=>{
    const f=await fixture(),input={...command(),assigneeId:f.actor.userId};await service.reassignTask(f.task.id,input,f.manager);
    const before=await counts(f.task.id);const g=difference==='task'?await fixture():f;
    await expect(service.reassignTask(g.task.id,difference==='payload'?{...input,assigneeId:f.other.userId}:input,difference==='actor'?{...f.actor,roles:['EXECUTIVE_MANAGER']}:g.manager)).rejects.toThrow();
    expect(await counts(f.task.id)).toEqual(before);
  });
  it.each(['active','location'])("reauthorizes %s before exposing replay",async field=>{
    const f=await fixture(),input={...command(),assigneeId:f.actor.userId};await service.reassignTask(f.task.id,input,f.manager);const before=await counts(f.task.id);
    await db.query(field==='active'?"UPDATE users SET active=false WHERE id=$1":"UPDATE users SET location_ids='[]'::jsonb WHERE id=$1",[f.manager.userId]);
    await expect(service.reassignTask(f.task.id,input,f.manager)).rejects.toThrow();expect(await counts(f.task.id)).toEqual(before);
  });
  it("rejects missing legacy operation IDs without mutation",async()=>{
    const f=await fixture(),before=await counts(f.task.id);await expect(service.reassignTask(f.task.id,{assigneeId:f.actor.userId,dueAt:command().dueAt},f.manager)).rejects.toMatchObject({response:{error:'reassignment_operation_id_required'}});expect(await counts(f.task.id)).toEqual(before);
  });
  it("deadline A-B-A preserves cycle, increments revisions and invalidates only overdue requests",async()=>{
    const f=await fixture(),initial=await context(f.task.id),requests=new TaskJustificationRequestsRepository();
    await db.transaction(async tx=>{await requests.ensurePending(tx,{taskId:f.task.id,recipientId:f.actor.userId,kind:'OVERDUE_BLOCKAGE'});await requests.ensurePending(tx,{taskId:f.task.id,recipientId:f.actor.userId,kind:'UNACKNOWLEDGED_ASSIGNMENT'});});
    const b=new Date(Date.now()-30000).toISOString();
    await db.query("UPDATE tasks SET due_at=$2 WHERE id=$1",[f.task.id,b]);
    await db.transaction(tx=>requests.ensurePending(tx,{taskId:f.task.id,recipientId:f.actor.userId,kind:'OVERDUE_BLOCKAGE'}));
    await db.query("UPDATE tasks SET due_at=$2 WHERE id=$1",[f.task.id,f.task.dueAt]);
    await db.transaction(tx=>requests.ensurePending(tx,{taskId:f.task.id,recipientId:f.actor.userId,kind:'OVERDUE_BLOCKAGE'}));
    await db.query("UPDATE tasks SET due_at=due_at,updated_at=clock_timestamp() WHERE id=$1",[f.task.id]);
    const current=await context(f.task.id);expect(current.id).toBe(initial.id);expect(current.deadline_revision).toBe('2');expect(current.assigned_at).toEqual(initial.assigned_at);
    const states=(await db.query("SELECT kind,state,deadline_revision FROM task_justification_requests WHERE assignment_cycle_id=$1 ORDER BY deadline_revision",[initial.id])).rows;
    expect(states.filter(r=>r.kind==='OVERDUE_BLOCKAGE').map(r=>r.state)).toEqual(['INVALIDATED','INVALIDATED','PENDING']);expect(states.find(r=>r.kind==='UNACKNOWLEDGED_ASSIGNMENT')?.state).toBe('PENDING');
  });
  it("MARK_SEEN, ACKNOWLEDGE and START preserve cycle and revision",async()=>{
    const f=await fixture(),initial=await context(f.task.id);await db.query("UPDATE tasks SET due_at=clock_timestamp()+interval '1 hour' WHERE id=$1",[f.task.id]);
    for(const action of ['MARK_SEEN','ACKNOWLEDGE','START'])await service.transitionTask(f.task.id,{action},f.actor);
    expect((await context(f.task.id)).id).toBe(initial.id);expect((await counts(f.task.id)).cycles).toBe(1);
  });
  it("BLOCK followed by RESUME preserves cycle and increments the real deadline revision",async()=>{
    const f=await fixture(),initial=await context(f.task.id);await service.transitionTask(f.task.id,{action:'BLOCK',note:'Synthetic reason'},f.actor);
    await service.transitionTask(f.task.id,{action:'RESUME',dueAt:new Date(Date.now()+3600000).toISOString()},f.actor);
    expect((await context(f.task.id)).id).toBe(initial.id);expect((await context(f.task.id)).deadline_revision).toBe('1');
  });
  it.each(['UPDATE tasks','UPDATE work_requests','INSERT INTO audit_events','INSERT INTO outbox_events','UPDATE task_reassignment_operations'])("rolls back operation and cycle after %s failure",async marker=>{
    const f=await fixture(),before=await counts(f.task.id),original=db.transaction.bind(db);
    const spy=vi.spyOn(db,'transaction').mockImplementation(work=>original(tx=>work({query:async(sql,values)=>{const result=await tx.query(sql,values);if(sql.includes(marker))throw new Error('synthetic failure');return result;}} as DatabaseTransaction)));
    try{await expect(service.reassignTask(f.task.id,{...command(),assigneeId:f.other.userId},f.manager)).rejects.toThrow('synthetic failure');}finally{spy.mockRestore();}
    expect(await counts(f.task.id)).toEqual(before);expect((await context(f.task.id)).assignee_id).toBe(f.actor.userId);
  });
  it("observed legacy creation never invents assignment actor/time",async()=>{
    const f=await fixture(false),c=await context(f.task.id);expect(c.provenance).toBe('OBSERVED_LEGACY');expect(c.assigned_at).toBeNull();expect(c.assigning_actor_id).toBeNull();
  });

  const reconcile=(f:Awaited<ReturnType<typeof fixture>>,input:ReturnType<typeof command>)=>
    service.reconcileTaskReassignment(f.task.id,input.operationId,input,f.manager);

  it("completed execution is reconciled after a lost response without replaying effects",async()=>{
    const f=await fixture(),input={...command(),assigneeId:f.actor.userId};
    await service.reassignTask(f.task.id,input,f.manager);const before=await counts(f.task.id);
    expect(await reconcile(f,input)).toEqual({operationId:input.operationId,state:'COMPLETED'});
    expect(await reconcile(f,input)).toEqual({operationId:input.operationId,state:'COMPLETED'});
    expect(await counts(f.task.id)).toEqual(before);
  });

  it("concurrent reconcilers create one durable fence and every delayed execution is refused",async()=>{
    const f=await fixture(),input={...command(),assigneeId:f.actor.userId};
    const before=(await db.query(`SELECT
      (SELECT count(*) FROM task_justification_requests) AS requests,
      (SELECT count(*) FROM manager_notifications) AS inbox,
      (SELECT count(*) FROM push_deliveries) AS push`)).rows;
    const results=await Promise.all([reconcile(f,input),reconcile(f,input),reconcile(f,input)]);
    expect(results.every(result=>result.state==='ABORTED')).toBe(true);
    await expect(service.reassignTask(f.task.id,input,f.manager)).rejects.toMatchObject({response:{error:'reassignment_operation_aborted'}});
    expect(await counts(f.task.id)).toMatchObject({cycles:1,operations:1,audit:0,outbox:0});
    expect((await db.query(`SELECT (SELECT count(*) FROM task_justification_requests) AS requests,
      (SELECT count(*) FROM manager_notifications) AS inbox,(SELECT count(*) FROM push_deliveries) AS push`)).rows).toEqual(before);
  });

  it.each(['execution','reconciliation'] as const)("real lock race: %s wins before the competing transaction",async winner=>{
    const f=await fixture(),input={...command(),assigneeId:f.other.userId},original=db.transaction.bind(db);
    let release!:()=>void,acquired!:()=>void;
    const held=new Promise<void>(resolve=>{release=resolve;}),locked=new Promise<void>(resolve=>{acquired=resolve;});
    let intercepted=false;
    const spy=vi.spyOn(db,'transaction').mockImplementation(work=>original(tx=>work({query:async(sql,values)=>{
      const result=await tx.query(sql,values);
      if(!intercepted && (winner==='execution' ? sql.includes('UPDATE task_reassignment_operations') :
        sql.includes('INSERT INTO task_reassignment_operations')&&sql.includes("'ABORTED'"))) {
        intercepted=true;acquired();await held;
      }
      return result;
    }} as DatabaseTransaction)));
    const execution=()=>service.reassignTask(f.task.id,input,f.manager).then(result=>({result}),error=>({error}));
    let first:ReturnType<typeof execution>|ReturnType<typeof reconcile>|undefined,second:typeof first;
    try {
      first=winner==='execution'?execution():reconcile(f,input);
      await locked;
      second=winner==='execution'?reconcile(f,input):execution();
      let waiting=false;
      for(let i=0;i<100&&!waiting;i++) {
        waiting=(await pool.query("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%FROM tasks WHERE id%FOR UPDATE%'")).rows.length>0;
        if(!waiting)await new Promise(resolve=>setTimeout(resolve,10));
      }
      expect(waiting).toBe(true);release();
      const results=await Promise.all([first,second]);
      expect(results.find(result=>'state' in result)).toMatchObject({state:winner==='execution'?'COMPLETED':'ABORTED'});
      if(winner==='reconciliation') expect(results.find(result=>'error' in result)).toMatchObject({error:{response:{error:'reassignment_operation_aborted'}}});
      expect(await counts(f.task.id)).toMatchObject({cycles:winner==='execution'?2:1,operations:1,audit:winner==='execution'?1:0,outbox:winner==='execution'?1:0});
    } finally {release();await Promise.allSettled([first,second].filter(Boolean));spy.mockRestore();}
  });

  it("lost reconciliation HTTP response can be retried without losing the durable fence",async()=>{
    const f=await fixture(),input={...command(),assigneeId:f.other.userId},controller=new WorkRequestsController(service);let lost=false;
    const server=createServer(async(req,res)=>{
      try {
        const result=await controller.reconcileTaskReassignment(f.task.id,input.operationId,input,f.manager);
        if(!lost){lost=true;res.destroy();return;}
        res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));
      } catch {res.writeHead(409).end();}
    });
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
    try {
      const port=(server.address() as {port:number}).port,url=`http://127.0.0.1:${port}/requests/tasks/${f.task.id}/reassignment-operations/${input.operationId}/reconcile`;
      await expect(fetch(url,{method:'POST'})).rejects.toThrow();
      expect(await (await fetch(url,{method:'POST'})).json()).toEqual({operationId:input.operationId,state:'ABORTED'});
      await expect(service.reassignTask(f.task.id,input,f.manager)).rejects.toMatchObject({response:{error:'reassignment_operation_aborted'}});
      expect(await counts(f.task.id)).toMatchObject({cycles:1,operations:1,audit:0,outbox:0});
    } finally {await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
  });

  it.each(['actor','task','payload'])("reconciliation rejects different %s even with current management authority",async difference=>{
    const f=await fixture(),input={...command(),assigneeId:f.actor.userId};await reconcile(f,input);
    const before=await counts(f.task.id);let taskId=f.task.id,actor=f.manager,attempt=input;
    if(difference==='actor') {
      await db.query(`UPDATE users SET roles='["EXECUTIVE_MANAGER"]' WHERE id=$1`,[f.other.userId]);
      actor={...f.other,roles:['EXECUTIVE_MANAGER']};
    }
    if(difference==='task') {
      const g=await fixture();taskId=g.task.id;
      actor={...f.manager,locationIds:[...f.manager.locationIds,g.task.locationId]};
      await db.query('UPDATE users SET location_ids=$2::jsonb WHERE id=$1',[actor.userId,JSON.stringify(actor.locationIds)]);
    }
    if(difference==='payload')attempt={...input,assigneeId:f.other.userId};
    await expect(service.reconcileTaskReassignment(taskId,input.operationId,attempt,actor)).rejects.toMatchObject({response:{error:'reassignment_idempotency_conflict'}});
    expect(await counts(f.task.id)).toEqual(before);
  });

  it.each(['inactive','revoked'])("reconciliation denies %s actor without exposing results or creating a fence",async cause=>{
    const f=await fixture(),input={...command(),assigneeId:f.other.userId},before=await counts(f.task.id);
    await db.query(cause==='inactive'?'UPDATE users SET active=false WHERE id=$1':"UPDATE users SET location_ids='[]' WHERE id=$1",[f.manager.userId]);
    await expect(reconcile(f,input)).rejects.toMatchObject({status:403});expect(await counts(f.task.id)).toEqual(before);
  });

  it("definitive deadline rejection can be fenced and followed by a new intentional command",async()=>{
    const f=await fixture(),input={...command(),assigneeId:f.actor.userId,dueAt:new Date(Date.now()-1000).toISOString()};
    await expect(service.reassignTask(f.task.id,input,f.manager)).rejects.toMatchObject({status:400});
    expect(await reconcile(f,input)).toMatchObject({state:'ABORTED'});
    await service.reassignTask(f.task.id,{...command(),assigneeId:f.actor.userId},f.manager);
    expect(await counts(f.task.id)).toMatchObject({cycles:2,operations:2,audit:1,outbox:1});
  });

  it("a failed reconciliation transaction cannot leave a partial fence",async()=>{
    const f=await fixture(),input={...command(),assigneeId:f.actor.userId},original=db.transaction.bind(db);
    const spy=vi.spyOn(db,'transaction').mockImplementation(work=>original(tx=>work({query:async(sql,values)=>{
      const result=await tx.query(sql,values);if(sql.includes('INSERT INTO task_reassignment_operations'))throw new Error('synthetic reconciliation rollback');return result;
    }} as DatabaseTransaction)));
    try{await expect(reconcile(f,input)).rejects.toThrow('synthetic reconciliation rollback');}finally{spy.mockRestore();}
    expect((await counts(f.task.id)).operations).toBe(0);
    await service.reassignTask(f.task.id,input,f.manager);
    expect(await reconcile(f,input)).toMatchObject({state:'COMPLETED'});
  });
  it("ABORTED survives API persistence restart and database constraints reject inconsistent terminal records",async()=>{
    const f=await fixture(),input={...command(),assigneeId:f.actor.userId};await reconcile(f,input);
    await expect(db.query("UPDATE task_reassignment_operations SET result='{}' WHERE id=$1",[input.operationId])).rejects.toThrow();
    await expect(db.query("UPDATE task_reassignment_operations SET state='COMPLETED',completed_at=now() WHERE id=$1",[input.operationId])).rejects.toThrow();
    const restarted=new DatabaseService(new ConfigService({DATA_STORE:'postgres',DATABASE_URL:created.connectionString}));
    try {
      await restarted.onModuleInit();const other=new WorkRequestsRepository(restarted);
      expect(await other.reconcileReassignment({operationId:input.operationId,actorId:f.manager.userId,taskId:f.task.id,assigneeId:input.assigneeId,dueAt:input.dueAt},()=>undefined)).toMatchObject({state:'ABORTED'});
      await expect(other.reassignTask({operationId:input.operationId,actorId:f.manager.userId,taskId:f.task.id,assigneeId:input.assigneeId,assigneeName:'Synthetic',dueAt:input.dueAt,expectedTaskUpdatedAt:f.task.updatedAt,updatedAt:f.task.updatedAt,authorizeTaskWrite:()=>undefined,validateEligibility:async()=>undefined})).rejects.toMatchObject({response:{error:'reassignment_operation_aborted'}});
    } finally {await restarted.onApplicationShutdown();}
    expect(await counts(f.task.id)).toMatchObject({cycles:1,operations:1,audit:0,outbox:0});
  });
});
