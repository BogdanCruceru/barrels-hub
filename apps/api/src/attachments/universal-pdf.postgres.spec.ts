import { randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import type { AttachmentRole, AuthPrincipal, TaskDto, WorkRequestDto, WorkRequestKind } from "@barrels/contracts";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { catalog, document, page, pages } from "../../test/pdf-fixture";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { AuditService } from "../audit/audit.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { DatabaseService } from "../database/database.service";
import { applySchemaMigrationV24 } from "../database/schema-v24";
import { HealthController } from "../health.controller";
import { TaskConversationService } from "../work-requests/task-conversation.service";
import { TaskTimelineService } from "../work-requests/task-timeline.service";
import { WorkRequestsRepository } from "../work-requests/work-requests.repository";
import { AttachmentProcessingService } from "./attachment-processing.service";
import { AttachmentStagingCleanupService } from "./attachment-staging-cleanup.service";
import { conversationObjectKey, documentObjectKey, stagingObjectKey } from "./attachment-object-keys";
import { AttachmentsRepository, documentDraftCleanupType, draftCleanupType } from "./attachments.repository";
import { AttachmentsService } from "./attachments.service";
import { FakeObjectStorageAdapter } from "./fake-object-storage.adapter";
import { SharpImageProcessorAdapter } from "./sharp-image-processor.adapter";

const sourceConnectionString = process.env.BH103_UX_V25_POSTGRES_URL;
const harness = new PostgresTestHarness({ prefixRoot: "bh103_v25", allowRemote: false, sourceConnectionString });
const location = randomUUID();
const person = (name: string, role: AuthPrincipal["roles"][number]): AuthPrincipal => ({
  userId: randomUUID(), displayName: name, roles: [role], locationIds: [location],
});
const staff = person("Executant sintetic", "STAFF");
const manager = person("Manager sintetic", "EXECUTIVE_MANAGER");
const outsider = person("Alt angajat sintetic", "STAFF");
const flags = { TASK_CONVERSATION_ENABLED: "true", ATTACHMENTS_ENABLED: "true", TASK_CONVERSATION_PHOTOS_ENABLED: "true" };
const config = new ConfigService(flags);

let fixture: CreatedPostgresTestDatabase;
let db: DatabaseService;
let requests: WorkRequestsRepository;
let attachments: AttachmentsService;
let processor: AttachmentProcessingService;
let cleanup: AttachmentStagingCleanupService;
let chat: TaskConversationService;
let timeline: TaskTimelineService;
const files = new FakeObjectStorageAdapter();

const pdf = document([catalog(), pages, page()]);
const pdfInput = (bytes = pdf.byteLength, key = randomUUID()) => ({
  declaredMimeType: "application/pdf", declaredSizeBytes: bytes,
  pdfFilename: "../Foaie\u202e \u0218edință?.PDF", idempotencyKey: key,
});

async function request(kind: WorkRequestKind = "PROBLEM_REPORT") {
  const id = randomUUID();
  const now = new Date().toISOString();
  const record: WorkRequestDto = {
    id, code: "REQ-" + id, kind, title: "Probă sintetică", description: "Dovadă de test",
    reporterId: staff.userId, locationId: location, status: "SUBMITTED", createdAt: now, updatedAt: now,
  };
  await requests.save(record, randomUUID());
  return record;
}

async function task() {
  const source = await request();
  const id = randomUUID();
  const item: TaskDto = {
    id, code: "TASK-" + id, sourceRequestId: source.id, sourceRequestCode: source.code,
    title: source.title, description: source.description, assigneeId: staff.userId,
    assigneeName: staff.displayName, locationId: location, status: "IN_PROGRESS", blockedReviewAt: null,
    createdAt: source.createdAt, updatedAt: source.updatedAt,
  };
  await requests.saveTask(item);
  return item;
}

async function processAttachment(id: string, actor: AuthPrincipal, raw: Uint8Array, mime: string) {
  files.seed(stagingObjectKey(id), raw, mime);
  await attachments.finalize(id, actor);
  return processor.processNext();
}

async function reserve(taskId: string, role: Exclude<AttachmentRole, "REPORT">, actor = staff) {
  const result = await attachments.initiateForTask(taskId, { ...pdfInput(), role }, actor);
  return result.attachment.id;
}

async function expire(id: string, type: string) {
  await db.query("UPDATE attachments SET created_at=now()-interval '26 hours' WHERE id=$1", [id]);
  await db.query("UPDATE outbox_events SET occurred_at=now()-interval '1 second' WHERE aggregate_id=$1 AND event_type=$2", [id, type]);
}

describe.skipIf(!sourceConnectionString)("LEGACY v24 private PDF attachments with PostgreSQL and qpdf", () => {
  beforeAll(async () => {
    expect(process.platform).toBe("linux");
    if (!harness.target.allowed) throw new Error("Disposable loopback PostgreSQL is required");
    fixture = await harness.createDatabase("bh103_v25_media");
    const dbConfig = new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: fixture.connectionString, API_SCHEMA_POLICY: "verify" });
    db = new DatabaseService(dbConfig);
    await db.onModuleInit();
    expect((await db.query("SELECT current_setting('bh103.disposable_cluster', true) AS marker")).rows[0]).toEqual({ marker: "on" });
    expect(await db.schemaState()).toMatchObject({ origin: "LEGACY", version: 23 });
    expect((await new HealthController(db).ready()).protocols).not.toHaveProperty("attachmentDocuments");
    await db.transaction(tx => applySchemaMigrationV24({ query: tx.query.bind(tx), exec: async sql => { await tx.query(sql); } }, true));
    await db.transaction(tx => applySchemaMigrationV24({ query: tx.query.bind(tx), exec: async sql => { await tx.query(sql); } }, true));
    await db.onApplicationShutdown();
    db = new DatabaseService(dbConfig);
    await db.onModuleInit();
    expect(await db.schemaState()).toMatchObject({ origin: "LEGACY", version: 24 });
    expect((await new HealthController(db).ready()).protocols.attachmentDocuments).toBe("pdf-v24");
    expect((await db.query<{ version: number }>("SELECT version FROM schema_migrations ORDER BY version")).rows.map(row => row.version))
      .toEqual(Array.from({ length: 24 }, (_, i) => i + 1));

    requests = new WorkRequestsRepository(db);
    const repository = new AttachmentsRepository(db);
    processor = new AttachmentProcessingService(repository, files, new SharpImageProcessorAdapter());
    cleanup = new AttachmentStagingCleanupService(repository, files, true);
    attachments = new AttachmentsService(new AuditService(db), new AuthorizationService(),
      { enabled: true, processingService: processor, cleanupService: cleanup, storage: files }, repository, requests, config);
    chat = new TaskConversationService(db, requests, config);
    timeline = new TaskTimelineService(db, config);
    await db.query("INSERT INTO locations(id, code, name) VALUES($1, 'PDF', 'Atelier sintetic')", [location]);
    for (const actor of [staff, manager, outsider]) {
      await db.query("INSERT INTO users(id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at) VALUES($1,$2,$3,'synthetic',true,$4,$5,now(),now())",
        [actor.userId, actor.displayName, actor.userId, JSON.stringify(actor.roles), JSON.stringify(actor.locationIds)]);
    }
  }, 30_000);

  afterAll(async () => { if (fixture) await harness.closeAndDrop(fixture, db ? [db] : []); });

  it.each(["PROBLEM_REPORT", "APPROVAL_REQUEST", "SUGGESTION"] as const)("preserves policy and returns a private, dimensionless PDF in %s", async kind => {
    const row = await request(kind);
    const input = pdfInput();
    await expect(attachments.initiateForRequest(row.id, input, outsider)).rejects.toMatchObject({ status: 404 });
    const [first, repeated] = await Promise.all([
      attachments.initiateForRequest(row.id, input, staff),
      attachments.initiateForRequest(row.id, input, staff),
    ]);
    const id = first.attachment.id;
    expect(repeated.attachment.id).toBe(id);
    expect(first.upload?.expiresInSeconds).toBe(600);
    expect((await processAttachment(id, staff, pdf, "image/png")).outcome).toBe("AVAILABLE");
    const visible = await attachments.listForRequest(row.id, staff);
    expect(visible).toHaveLength(1);
    expect(visible[0]).toMatchObject({ id, pdfFilename: "Foaie Ședință.pdf", normalizedSizeBytes: pdf.length, normalizedMimeType: "application/pdf" });
    expect(visible[0]?.width).toBeUndefined();
    expect(visible[0]?.height).toBeUndefined();
    expect(visible[0]).not.toHaveProperty("objectKey");
    expect(Buffer.from(files.objectBytes(documentObjectKey(id))!)).toEqual(pdf);
    await expect(attachments.createDownload(id, outsider)).rejects.toMatchObject({ status: 404 });
    expect((await attachments.createDownload(id, staff)).expiresInSeconds).toBe(60);
    await expect(attachments.createDownload(id, staff, true)).rejects.toMatchObject({ status: 404 });
    await expect(db.query("UPDATE attachments SET width=1 WHERE id=$1", [id])).rejects.toMatchObject({ code: "23514" });
    await expect(attachments.cancel(id, staff)).rejects.toMatchObject({ status: 409 });
  });

  it("allows PDF evidence and resolution with existing Task authorization", async () => {
    const item = await task();
    for (const role of ["PROGRESS", "RESOLUTION"] as const) {
      await expect(reserve(item.id, role, outsider)).rejects.toMatchObject({ status: 404 });
      const id = await reserve(item.id, role);
      expect((await processAttachment(id, staff, pdf, "application/pdf")).outcome).toBe("AVAILABLE");
      expect((await attachments.listForTask(item.id, staff)).find(value => value.id === id)?.role).toBe(role);
    }
    expect((await requests.findTaskById(item.id))?.status).toBe("IN_PROGRESS");
  });

  it("publishes one mixed message, reads by current participant and refuses cancellation or reassociation", async () => {
    const item = await task();
    const id = await reserve(item.id, "CONVERSATION");
    expect((await processAttachment(id, staff, pdf, "application/pdf")).outcome).toBe("AVAILABLE");
    await expect(attachments.createDownload(id, staff)).rejects.toMatchObject({ status: 404 });
    expect(await attachments.listConversationDrafts(item.id, manager)).toEqual([]);
    const photo = await sharp({ create: { width: 400, height: 250, channels: 3, background: "#346052" } }).png().toBuffer();
    const reservedPhoto = await attachments.initiateForTask(item.id,
      { role: "CONVERSATION", declaredMimeType: "image/png", declaredSizeBytes: photo.length, idempotencyKey: randomUUID() }, staff);
    const photoId = reservedPhoto.attachment.id;
    expect((await processAttachment(photoId, staff, photo, "image/png")).outcome).toBe("AVAILABLE");
    const input = { clientMessageId: randomUUID(), attachmentIds: [id, photoId] };
    const [first, same] = await Promise.all([chat.send(item.id, staff, input), chat.send(item.id, staff, input)]);
    expect(same.id).toBe(first.id);
    expect((await chat.photoReceipt(item.id, staff, input.clientMessageId)).committed).toBe(true);
    const entries = (await timeline.read(item.id, manager, true, undefined, undefined, true)).entries;
    expect(entries.find(entry => entry.id === first.id)?.photos).toEqual(expect.arrayContaining([
      expect.objectContaining({ id, pdfFilename: "Foaie Ședință.pdf" }),
      expect.objectContaining({ id: photoId, width: 400 }),
    ]));
    expect(files.objectBytes(conversationObjectKey(photoId, true))).toBeDefined();
    expect(files.objectBytes(conversationObjectKey(id, true))).toBeUndefined();
    await expect(attachments.cancel(id, staff)).rejects.toMatchObject({ status: 404 });
    await expect(chat.send(item.id, staff, { ...input, clientMessageId: randomUUID() })).rejects.toThrow();
    await expect(attachments.createDownload(id, outsider)).rejects.toMatchObject({ status: 404 });
    expect((await attachments.createDownload(id, manager)).url).toContain(encodeURIComponent(documentObjectKey(id)));
    await db.query("UPDATE users SET active=false WHERE id=$1", [manager.userId]);
    try {
      await expect(attachments.createDownload(id, manager)).rejects.toMatchObject({ status: 404 });
    } finally { await db.query("UPDATE users SET active=true WHERE id=$1", [manager.userId]); }
    await expect(expire(id, draftCleanupType)).rejects.toThrow("published conversation attachment is immutable");
    await db.query("UPDATE outbox_events SET occurred_at=now()-interval '1 second' WHERE aggregate_id=$1 AND event_type=$2", [id, draftCleanupType]);
    await cleanup.processNext();
    expect(files.objectBytes(documentObjectKey(id))).toBeDefined();
  });

  it("rejects invalid bytes, fences size, and deletes only an abandoned draft", async () => {
    const item = await task();
    const invalid = await reserve(item.id, "CONVERSATION");
    expect((await processAttachment(invalid, staff, Buffer.alloc(pdf.length, 1), "application/pdf")).outcome).toBe("REJECTED");
    expect(files.objectBytes(documentObjectKey(invalid))).toBeUndefined();
    const abandoned = await reserve(item.id, "PROGRESS");
    files.seed(stagingObjectKey(abandoned), pdf.subarray(1), "application/pdf");
    await expect(attachments.finalize(abandoned, staff)).rejects.toMatchObject({ status: 400 });
    const injected = vi.spyOn(files, "deleteDraftDocument");
    try {
      await expire(abandoned, documentDraftCleanupType);
      expect(await cleanup.processNext()).toBe("COMPLETED");
      expect(injected).toHaveBeenCalledWith(abandoned);
      expect(files.objectBytes(stagingObjectKey(abandoned))).toBeUndefined();
      expect((await db.query("SELECT status FROM attachments WHERE id=$1", [abandoned])).rows[0]).toEqual({ status: "CANCELLED" });
    } finally { injected.mockRestore(); }
  });
});
