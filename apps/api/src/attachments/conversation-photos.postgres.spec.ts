import { randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import type { AuthPrincipal, TaskDto, WorkRequestDto } from "@barrels/contracts";
import sharp from "sharp";
import { beforeAll, afterAll, expect, it, describe, vi } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { verifySchemaMigrationV22 } from "../database/schema-v22";
import { DatabaseService } from "../database/database.service";
import { AuditService, OutboxService } from "../audit/audit.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { IdentityService } from "../auth/identity.service";
import { OrganizationService } from "../organization/organization.service";
import { WorkRequestsRepository } from "../work-requests/work-requests.repository";
import { WorkRequestsService } from "../work-requests/work-requests.service";
import { TaskConversationService } from "../work-requests/task-conversation.service";
import { TaskTimelineService } from "../work-requests/task-timeline.service";
import { AttachmentsRepository, ATTACHMENT_STAGING_CLEANUP_EVENT_TYPE, draftCleanupType } from "./attachments.repository";
import { AttachmentsService } from "./attachments.service";
import { AttachmentProcessingService } from "./attachment-processing.service";
import { AttachmentStagingCleanupService } from "./attachment-staging-cleanup.service";
import { SharpImageProcessorAdapter } from "./sharp-image-processor.adapter";
import { FakeObjectStorageAdapter } from "./fake-object-storage.adapter";
import { stagingObjectKey, conversationObjectKey } from "./attachment-object-keys";

const source=process.env.BH103_V14_POSTGRES_URL;
const harness=new PostgresTestHarness({prefixRoot:"bh103_photo",allowRemote:false,sourceConnectionString:source});
const location=randomUUID();
const principal=(name:string,role:AuthPrincipal["roles"][number]):AuthPrincipal=>({userId:randomUUID(),displayName:name,roles:[role],locationIds:[location]});
const manager=principal("Manager sintetic","EXECUTIVE_MANAGER"), staff=principal("Tehnician sintetic","STAFF"), reporter=principal("Raportor sintetic","STAFF");
const flags={TASK_CONVERSATION_ENABLED:"true",ATTACHMENTS_ENABLED:"true",TASK_CONVERSATION_PHOTOS_ENABLED:"true"};
const enabled=new ConfigService(flags);
let db:DatabaseService, fixture:CreatedPostgresTestDatabase, tasks:WorkRequestsRepository, repo:AttachmentsRepository;
let photos:AttachmentsService, chat:TaskConversationService, timeline:TaskTimelineService, reviews:WorkRequestsService;
const objects=new FakeObjectStorageAdapter();
let processor:AttachmentProcessingService, cleanup:AttachmentStagingCleanupService, raw:Buffer;
function attachmentService(config:ConfigService){
  return new AttachmentsService(new AuditService(db),new AuthorizationService(),{enabled:true,processingService:processor,cleanupService:cleanup,storage:objects},repo,tasks,config);
}
async function task(status:TaskDto["status"]="RESOLVED"){
  const at=new Date(Date.now()-3000).toISOString(),id=randomUUID(),sourceRequestId=randomUUID();
  const request:WorkRequestDto={id:sourceRequestId,code:"BR-"+id,kind:"PROBLEM_REPORT",title:"Probă foto sintetică",description:"Verifică indicatorul.",reporterId:reporter.userId,locationId:location,assignedTaskId:id,status:"RESOLVED",createdAt:at,updatedAt:at};
  const value:TaskDto={id,code:"BT-"+id,sourceRequestId,sourceRequestCode:request.code,title:request.title,description:request.description,assigneeId:staff.userId,assigneeName:staff.displayName,locationId:location,status,blockedReviewAt:null,resolvedAt:at,resolutionNotes:"Rezolvare sintetică",createdAt:at,updatedAt:at};
  await tasks.save(request,randomUUID());await tasks.saveTask(value);return value;
}
const initiate=(id:string,actor=manager,key=randomUUID(),size=raw.length)=>photos.initiateForTask(id,{role:"CONVERSATION",declaredMimeType:"image/png",declaredSizeBytes:size,idempotencyKey:key},actor);
async function available(id:string,actor=manager){
  const photo=(await initiate(id,actor)).attachment;
  objects.seed(stagingObjectKey(photo.id),raw,"image/png");
  await photos.finalize(photo.id,actor);
  expect((await processor.processNext()).outcome).toBe("AVAILABLE");
  return photo.id;
}
const correction=(t:TaskDto,ids:string[],text="Verifică și fotografia.")=>({idempotencyKey:randomUUID(),expectedTaskUpdatedAt:t.updatedAt,resolvedAt:t.resolvedAt,assigneeId:t.assigneeId,instruction:{mode:"new",text,attachmentIds:ids}});
async function expire(id:string){
  await db.query("UPDATE attachments SET created_at=now()-interval '26 hours' WHERE id=$1",[id]);
  await db.query("UPDATE outbox_events SET occurred_at=now()-interval '1 second' WHERE aggregate_id=$1 AND event_type=$2",[id,draftCleanupType]);
}
const rows=async(id:string)=>(await db.query("SELECT id,body FROM task_conversation_messages WHERE task_id=$1",[id])).rows;

describe.skipIf(!source)("v22 private conversation photos using PostgreSQL and Sharp",()=>{
  beforeAll(async()=>{
    if(!harness.target.allowed) throw Error("Disposable local database required");
    fixture=await harness.createDatabase("bh103_photo_content");
    db=new DatabaseService(new ConfigService({DATA_STORE:"postgres",DATABASE_URL:fixture.connectionString,API_SCHEMA_POLICY:"apply"}));
    await db.onModuleInit();
    expect((await db.query("SELECT current_setting('server_version_num') v,current_setting('bh103.disposable_cluster') marker")).rows[0]).toEqual({v:"170006",marker:"on"});
    tasks=new WorkRequestsRepository(db);repo=new AttachmentsRepository(db);
    processor=new AttachmentProcessingService(repo,objects,new SharpImageProcessorAdapter());
    cleanup=new AttachmentStagingCleanupService(repo,objects,true);
    photos=attachmentService(enabled);chat=new TaskConversationService(db,tasks,enabled);timeline=new TaskTimelineService(db,enabled);
    reviews=new WorkRequestsService(new AuditService(db),new AuthorizationService(),new OrganizationService(),new OutboxService(db),tasks,new IdentityService(enabled,db),undefined,undefined,undefined,undefined,undefined,chat);
    raw=await sharp({create:{width:1500,height:900,channels:3,background:"#186953"}}).composite([{input:Buffer.from('<svg width="900" height="200"><rect width="900" height="200" fill="white"/><text x="24" y="134" font-size="105">PROBA 22</text></svg>')}]).png().toBuffer();
    await db.query("INSERT INTO locations(id,code,name) VALUES($1,'PHOTO','Sintetic')",[location]);
    for(const p of [manager,staff,reporter]) await db.query("INSERT INTO users(id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at) VALUES($1,$2,$3,'synthetic',true,$4,$5,now(),now())",[p.userId,p.displayName,p.userId,JSON.stringify(p.roles),JSON.stringify(p.locationIds)]);
  },60000);
  afterAll(async()=>{if(fixture) await harness.closeAndDrop(fixture,[db]);});

  it("publishes text, photos alone and mixed content once with the exact same private archive IDs",async()=>{
    const t=await task("ADMIN_CLOSED"), a=await available(t.id), b=await available(t.id);
    expect(await photos.listForTask(t.id,manager,true)).toEqual([]);
    expect((await photos.listConversationDrafts(t.id,manager)).map(x=>x.id)).toEqual([a,b]);
    expect(await photos.listConversationDrafts(t.id,staff)).toEqual([]);
    await expect(photos.createDownload(a,manager)).rejects.toThrow();
    const text=await chat.send(t.id,manager,{clientMessageId:randomUUID(),text:"Text real."});
    const input={clientMessageId:randomUUID(),attachmentIds:[a]};
    const [m,retry]=await Promise.all([chat.send(t.id,manager,input),chat.send(t.id,manager,input)]);
    expect(m.id).toBe(retry.id);expect((await chat.photoReceipt(t.id,manager,input.clientMessageId)).committed).toBe(true);
    expect((await chat.photoReceipt(t.id,staff,input.clientMessageId)).committed).toBe(false);
    const mixed=await chat.send(t.id,manager,{clientMessageId:randomUUID(),text:"Etichetă reală",attachmentIds:[b]});
    const full=await timeline.read(t.id,staff,true,undefined,undefined,true);
    expect(full.entries.map(x=>[x.id,x.text,x.photos?.map(p=>p.id)])).toEqual([[text.id,"Text real.",undefined],[m.id,"",[a]],[mixed.id,"Etichetă reală",[b]]]);
    const archive=await photos.listForTask(t.id,staff,true);
    expect(archive.map(x=>x.id)).toEqual([a,b]);expect(archive[0]?.uploaderName).toBe(manager.displayName);
    expect(await photos.listForTask(t.id,staff,false)).toEqual([]);
    expect((await timeline.read(t.id,staff,true)).entries.map(x=>x.id)).toEqual([text.id,mixed.id]);
    expect((await chat.read(t.id,staff,true)).messages.map(x=>x.id)).toEqual([text.id,mixed.id]);
    expect((await photos.createDownload(a,staff,true)).url).toContain("thumbnail");
    expect((await photos.createDownload(a,staff)).url).toContain("image");
    expect(objects.objectBytes(conversationObjectKey(a,true))!.byteLength).toBeLessThanOrEqual(12288);
    expect(objects.normalizedWriteCount(conversationObjectKey(a))).toBe(1);
    await expect(chat.send(t.id,manager,{...input,attachmentIds:[b]})).rejects.toThrow();
    await expect(chat.send(t.id,manager,{clientMessageId:randomUUID(),attachmentIds:[a,a]})).rejects.toThrow();
    await expect(photos.cancel(a,manager)).rejects.toThrow();
    expect((await photos.listConversationDrafts(t.id,manager))).toEqual([]);
  });

  it("rejects partial uploads, different owners, different Tasks and overlapping concurrent association; preserves draft after failure",async()=>{
    const t=await task(), other=await task(), a=await available(t.id), b=(await initiate(t.id)).attachment.id;
    await expect(photos.finalize(b,manager)).rejects.toThrow();
    await expect(chat.send(t.id,manager,{clientMessageId:randomUUID(),attachmentIds:[a,b]})).rejects.toThrow();
    await expect(chat.send(other.id,manager,{clientMessageId:randomUUID(),attachmentIds:[a]})).rejects.toThrow();
    await expect(chat.send(t.id,staff,{clientMessageId:randomUUID(),attachmentIds:[a]})).rejects.toThrow();
    expect(await rows(t.id)).toEqual([]);
    const two=await Promise.allSettled([1,2].map(()=>chat.send(t.id,manager,{clientMessageId:randomUUID(),attachmentIds:[a]})));
    expect(two.map(r=>r.status).sort()).toEqual(["fulfilled","rejected"]);
    expect(await rows(t.id)).toHaveLength(1);
  });

  it("reopens only with official text and valid photos and rolls back every association on an audit failure",async()=>{
    const t=await task(), a=await available(t.id), b=await available(t.id);
    await expect(reviews.correctInConversation(t.id,correction(t,[a],""),manager)).rejects.toThrow();
    await expect(reviews.correctInConversation(t.id,correction(t,[a,randomUUID()]),manager)).rejects.toThrow();
    const input=correction(t,[b,a]);
    const auditFailure=vi.spyOn(AuditService.prototype,"record").mockRejectedValueOnce(new Error("synthetic interruption"));
    try {await expect(reviews.correctInConversation(t.id,input,manager)).rejects.toThrow();} finally {auditFailure.mockRestore();}
    expect(await rows(t.id)).toEqual([]);expect((await tasks.findTaskById(t.id))?.status).toBe("RESOLVED");
    expect((await photos.listConversationDrafts(t.id,manager)).map(r=>r.id)).toEqual([a,b]);
    const [first,second]=await Promise.all([reviews.correctInConversation(t.id,input,manager),reviews.correctInConversation(t.id,{...input,instruction:{...input.instruction,attachmentIds:[a,b]}},manager)]);
    expect(first).toEqual(second);expect(first.reopenReason).toBe(input.instruction.text);
    const event=(await timeline.read(t.id,staff,true,undefined,undefined,true)).entries.at(-1)!;
    expect(event.kind).toBe("RESOLUTION_CORRECTION");expect(event.photos?.map(p=>p.id)).toEqual([a,b]);
    expect((await chat.photoReceipt(t.id,manager,input.idempotencyKey)).committed).toBe(true);
    const history=await timeline.read(t.id,reporter,true,undefined,undefined,true);
    expect(history.access).toBe("history");expect(history.entries[0]?.text).toBe(input.instruction.text);
    expect(history.entries[0]?.photos).toBeUndefined();expect(history.entries[0]?.photoCount).toBeUndefined();
  });

  it("uses current participation for the archive, generic link, thumbnail, receipt and draft after reassign or revocation",async()=>{
    const t=await task(), a=await available(t.id,staff), pending=(await initiate(t.id,staff)).attachment.id;
    const input={clientMessageId:randomUUID(),attachmentIds:[a]};
    await chat.send(t.id,staff,input);
    expect(await photos.listForTask(t.id,reporter,true)).toEqual([]);
    await expect(photos.createDownload(a,reporter)).rejects.toThrow();await expect(photos.createDownload(a,reporter,true)).rejects.toThrow();
    await db.query("UPDATE tasks SET assignee_id=$2::uuid,payload=jsonb_set(payload,'{assigneeId}',to_jsonb($2::uuid::text)) WHERE id=$1",[t.id,reporter.userId]);
    await expect(photos.createDownload(a,staff)).rejects.toThrow();await expect(photos.listConversationDrafts(t.id,staff)).rejects.toThrow();
    await expect(photos.finalize(pending,staff)).rejects.toThrow();await expect(chat.photoReceipt(t.id,staff,input.clientMessageId)).rejects.toThrow();
    expect((await photos.createDownload(a,reporter,true)).expiresInSeconds).toBe(60);
    await db.query("UPDATE users SET active=false WHERE id=$1",[manager.userId]);
    try {
      await expect(photos.createDownload(a,manager)).rejects.toThrow();
      await expect(initiate(t.id,manager)).rejects.toThrow();
    } finally {await db.query("UPDATE users SET active=true WHERE id=$1",[manager.userId]);}
    await db.query("UPDATE users SET roles=$2::jsonb WHERE id=$1",[manager.userId,JSON.stringify(["STAFF"])]);
    try { await expect(photos.createDownload(a,manager,true)).rejects.toThrow(); }
    finally { await db.query("UPDATE users SET roles=$2::jsonb WHERE id=$1",[manager.userId,JSON.stringify(manager.roles)]); }
  });

  it("keeps 10 operational slots separate from ten chat reservations under concurrent initiation",async()=>{
    const t=await task("IN_PROGRESS");
    const ops=await Promise.all(Array.from({length:10},()=>photos.initiateForTask(t.id,{role:"PROGRESS",declaredSizeBytes:22,idempotencyKey:randomUUID()},staff)));
    expect(ops).toHaveLength(10);
    const keys=Array.from({length:11},()=>randomUUID());
    const result=await Promise.allSettled(keys.map(key=>initiate(t.id,manager,key)));
    expect(result.filter(r=>r.status==="fulfilled")).toHaveLength(10);
    const used=result.findIndex(r=>r.status==="fulfilled");
    const prior=await initiate(t.id,manager,keys[used]!);
    await photos.cancel(prior.attachment.id,manager);
    expect((await initiate(t.id)).attachment.status).toBe("INITIATED");
    expect(await repo.countForTask(t.id)).toBe(10);
  });

  it("reconciles cancelled, expired and half-written objects without touching attached or operational evidence",async()=>{
    const t=await task(), linked=await available(t.id), draft=await available(t.id);
    await chat.send(t.id,manager,{clientMessageId:randomUUID(),attachmentIds:[linked]});
    await expire(draft);
    const remove=async(id:string)=>{await objects.deleteConversationDraftObjects(id);await objects.deleteKnownStagingObject(stagingObjectKey(id));};
    await expect(repo.cleanConversationDraft(async id=>{await objects.deleteConversationDraftObjects(id);throw Error("lost acknowledgement");})).rejects.toThrow("lost acknowledgement");
    expect((await repo.findById(draft))?.status).toBe("CANCELLED");
    await expect(chat.send(t.id,manager,{clientMessageId:randomUUID(),attachmentIds:[draft]})).rejects.toThrow();
    expect(await repo.cleanConversationDraft(remove)).toBe(true);expect(objects.objectBytes(conversationObjectKey(draft))).toBeUndefined();
    expect(objects.objectBytes(conversationObjectKey(linked))).toBeDefined();
    const orphan=(await initiate(t.id)).attachment.id;
    objects.seed(conversationObjectKey(orphan),raw,"image/jpeg");await expire(orphan);
    expect(await repo.cleanConversationDraft(remove)).toBe(true);expect(objects.objectBytes(conversationObjectKey(orphan))).toBeUndefined();
    expect(await repo.cleanConversationDraft(remove)).toBe(false);
  });

  it("pauses new uploads and cleanup while retaining authorized published content in rollback mode",async()=>{
    const t=await task(),a=await available(t.id), other=await available(t.id);
    await chat.send(t.id,manager,{clientMessageId:randomUUID(),attachmentIds:[a]});
    const rollback=new ConfigService({...flags,TASK_CONVERSATION_PHOTOS_ENABLED:"false"});
    const writersOff=attachmentService(rollback),read=new TaskTimelineService(db,rollback);
    expect((await read.read(t.id,staff,true,undefined,undefined,true)).entries[0]?.photos?.[0]?.id).toBe(a);
    expect((await read.read(t.id,staff,false,undefined,undefined,true)).photoUploadEnabled).toBe(false);
    await expect(writersOff.initiateForTask(t.id,{role:"CONVERSATION",idempotencyKey:randomUUID(),declaredSizeBytes:1},manager)).rejects.toThrow();
    await expect(new TaskConversationService(db,tasks,rollback).send(t.id,manager,{clientMessageId:randomUUID(),attachmentIds:[other]})).rejects.toThrow();
    expect((await writersOff.createDownload(a,manager)).expiresInSeconds).toBe(60);
    const paused=new AttachmentStagingCleanupService(repo,objects,false);
    const clean=vi.spyOn(repo,"cleanConversationDraft");try {await paused.processNext();expect(clean).not.toHaveBeenCalled();}finally{clean.mockRestore();}
    const entirelyOff=new ConfigService({...flags,ATTACHMENTS_ENABLED:"false"});
    expect((await new TaskTimelineService(db,entirelyOff).read(t.id,manager,true,undefined,undefined,true)).entries).toEqual([]);
    await expect(attachmentService(entirelyOff).createDownload(a,manager)).rejects.toThrow();
    expect((await new TaskConversationService(db,tasks,entirelyOff).send(t.id,manager,{clientMessageId:randomUUID(),text:"Mesaj obișnuit"})).text).toBe("Mesaj obișnuit");
  });


  it("retries an interrupted thumbnail write into the same keys before a draft can be sent", async () => {
    const t = await task(), id = (await initiate(t.id)).attachment.id;
    const input = {clientMessageId:randomUUID(), attachmentIds:[id]};
    await expect(photos.finalize(id, manager)).rejects.toThrow();
    objects.seed(stagingObjectKey(id), raw, "image/png");
    await photos.finalize(id, manager);
    await expect(chat.send(t.id, manager, input)).rejects.toThrow();
    const original = objects.writeNormalized.bind(objects);
    const broken = vi.spyOn(objects, "writeNormalized").mockImplementation(async (key, bytes, type) => {
      if (key === conversationObjectKey(id, true)) throw new Error("synthetic storage interruption");
      return original(key, bytes, type);
    });
    try { expect((await processor.processNext()).outcome).toBe("RETRY_SCHEDULED"); }
    finally { broken.mockRestore(); }
    expect(objects.objectBytes(conversationObjectKey(id))).toBeDefined();
    expect(objects.objectBytes(conversationObjectKey(id, true))).toBeUndefined();
    expect(await photos.listForTask(t.id, manager, true)).toEqual([]);
    expect((await processor.processNext()).outcome).toBe("IDLE");
    await db.query("UPDATE attachments SET updated_at=now()-interval '31 seconds' WHERE id=$1 AND status='UPLOADED'",[id]);
    expect((await processor.processNext()).outcome).toBe("AVAILABLE");
    expect((await objects.head(conversationObjectKey(id, true)))?.sizeBytes).toBeLessThanOrEqual(12288);
    const expiry = (await db.query("SELECT occurred_at > now()+interval '600 seconds' AS safe FROM outbox_events WHERE aggregate_id=$1 AND event_type=$2",[id,ATTACHMENT_STAGING_CLEANUP_EVENT_TYPE])).rows[0];
    expect(expiry?.safe).toBe(true);
    await chat.send(t.id, manager, input);
    expect((await photos.listForTask(t.id, manager, true)).map(item => item.id)).toEqual([id]);
  });

  it("serializes publication with cancellation and skips locked or linked photos during cleanup", async () => {
    const t = await task(), id = await available(t.id);
    const publish = {clientMessageId:randomUUID(), attachmentIds:[id]};
    const [sent, cancelled] = await Promise.allSettled([chat.send(t.id,manager,publish), photos.cancel(id,manager)]);
    expect([sent,cancelled].filter(result=>result.status==="fulfilled")).toHaveLength(1);
    const stored=await repo.findById(id);
    expect(!!stored?.conversationMessageId).toBe(sent.status==="fulfilled");
    const active=await available(t.id);
    const oldDraft=await available(t.id);
    await expire(oldDraft);
    let entered!:()=>void, release!:()=>void;
    const locked=new Promise<void>(resolve=>{entered=resolve;});
    const resume=new Promise<void>(resolve=>{release=resolve;});
    const removing=repo.cleanConversationDraft(async deleting=>{
      expect(deleting).toBe(oldDraft);entered();await resume;await objects.deleteConversationDraftObjects(deleting);
    });
    await locked;
    try {
      await chat.send(t.id,manager,{clientMessageId:randomUUID(),attachmentIds:[active]});
      const other=await repo.cleanConversationDraft(async()=>{throw Error("second worker claimed a locked draft");});
      expect(other).toBe(false);
    } finally {release();}
    expect(await removing).toBe(true);
    await expect(chat.send(t.id,manager,{clientMessageId:randomUUID(),attachmentIds:[oldDraft]})).rejects.toThrow();
    expect(objects.objectBytes(conversationObjectKey(active))).toBeDefined();
  });


  it("verifies the exact v22 check, private grants, history index and enabled content trigger",async()=>{
    const mutations=[
      "ALTER TABLE attachments DROP CONSTRAINT attachments_conversation_check",
      "ALTER TABLE task_conversation_messages DISABLE TRIGGER conversation_message_content",
      "DROP INDEX task_conversation_messages_history_idx",
      "GRANT SELECT ON attachments TO PUBLIC",
    ];
    for(const statement of mutations){
      await expect(db.transaction(async tx=>{
        await tx.query(statement);
        await verifySchemaMigrationV22({query:tx.query.bind(tx),exec:async sql=>{await tx.query(sql);}},true);
      })).rejects.toThrow("v22 invariant");
    }
    expect((await db.schemaState()).version).toBe(22);
  });

  it("checks both cleanup queues once when idle and retains pending conversation staging during rollback",async()=>{
    const t=await task(), id=await available(t.id);
    const event=await db.query("UPDATE outbox_events SET occurred_at=now()-interval '1 second' WHERE event_type=$1 AND aggregate_id=$2 RETURNING id",[ATTACHMENT_STAGING_CLEANUP_EVENT_TYPE,id]);
    expect(event.rows).toHaveLength(1);
    const paused=new AttachmentStagingCleanupService(repo,objects,false);
    await paused.processNext();expect(objects.objectBytes(stagingObjectKey(id))).toBeDefined();
    expect(await repo.nextCleanupEventType()).toBe(ATTACHMENT_STAGING_CLEANUP_EVENT_TYPE);
    expect(await cleanup.processNext()).toBe("COMPLETED");expect(objects.objectBytes(stagingObjectKey(id))).toBeUndefined();
    expect(objects.objectBytes(conversationObjectKey(id))).toBeDefined();
    const query=vi.spyOn(db,"query");
    try {expect(await cleanup.processNext()).toBe("IDLE");expect(query).toHaveBeenCalledTimes(1);}
    finally {query.mockRestore();}
  });

  it("enforces photo-only content, final status, author and immutable same-task associations in the database",async()=>{
    const t=await task(),a=await available(t.id), other=await task();
    await expect(db.transaction(tx=>tx.query("INSERT INTO task_conversation_messages(id,task_id,author_id,client_message_id,body) VALUES($1,$2,$3,$4,NULL)",[randomUUID(),t.id,manager.userId,randomUUID()]))).rejects.toThrow();
    const m=await chat.send(other.id,manager,{clientMessageId:randomUUID(),text:"Alt Task"});
    await expect(db.query("UPDATE attachments SET conversation_message_id=$1 WHERE id=$2",[m.id,a])).rejects.toThrow();
    const otherAuthor=await chat.send(t.id,staff,{clientMessageId:randomUUID(),text:"Alt autor"});
    await expect(db.query("UPDATE attachments SET conversation_message_id=$1 WHERE id=$2",[otherAuthor.id,a])).rejects.toThrow();
    await chat.send(t.id,manager,{clientMessageId:randomUUID(),attachmentIds:[a]});
    await expect(db.query("UPDATE attachments SET conversation_message_id=NULL WHERE id=$1",[a])).rejects.toThrow();
    await expect(db.query("DELETE FROM attachments WHERE id=$1",[a])).rejects.toThrow();
    await expect(db.query("UPDATE task_conversation_messages SET author_id=$1 WHERE id=(SELECT conversation_message_id FROM attachments WHERE id=$2)",[staff.userId,a])).rejects.toThrow();
  });
});
