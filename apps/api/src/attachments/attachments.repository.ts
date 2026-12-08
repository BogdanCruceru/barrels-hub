import { randomUUID } from "node:crypto";
import type {
  AttachmentDto,
  AttachmentPurpose,
  AttachmentRole,
  AttachmentStatus,
  TaskDto,
  WorkRequestDto,
} from "@barrels/contracts";
import { Injectable } from "@nestjs/common";
import type { QueryResultRow } from "pg";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { CANCELLED_STAGING_CLEANUP_DELAY_SECONDS } from "./attachment-api.policy";
import { stagingObjectKey } from "./attachment-object-keys";
import {
  PROCESSING_RETRY_AFTER_ATTEMPT_1_SECONDS,
  PROCESSING_RETRY_AFTER_ATTEMPT_2_SECONDS,
} from "./attachment-processing.policy";

import { hasPhotoParticipant } from "./conversation-photo.policy";
import { TASK_CONVERSATION_PARTICIPANT_SQL, TASK_READ_PREDICATE_SQL } from "../authorization/task-read.policy";

export const draftCleanupType = "attachment.conversation_draft_cleanup";
export const documentDraftCleanupType = "attachment.document_draft_cleanup";
const activeStatuses: AttachmentStatus[] = [
  "INITIATED",
  "UPLOADED",
  "PROCESSING",
  "AVAILABLE",
  "FAILED",
];

export class AttachmentLimitExceededError extends Error {}
export class AttachmentTargetNotFoundError extends Error {}
export class AttachmentIdempotencyConflictError extends Error {}
export class AttachmentTransitionConflictError extends Error {}
export class AttachmentSchemaNotReadyError extends Error {}
export class AttachmentCleanupInvariantError extends Error {}

export const ATTACHMENT_STAGING_CLEANUP_EVENT_TYPE = "attachment.staging_cleanup_requested";

export interface CreateInitiatedAttachmentInput {
  authorizeTarget?: AttachmentTargetAuthorizer;
  caption?: string;
  createdAt: string;
  declaredMimeType: string;
  declaredSizeBytes: number;
  id: string;
  idempotencyKey: string;
  pdfFilename?: string;
  purpose?: AttachmentPurpose;
  role: AttachmentRole;
  stagingObjectKey: string;
  taskId?: string;
  uploadedByUserId: string;
  workRequestId?: string;
}

export type AttachmentTarget =
  | { request: WorkRequestDto; type: "request" }
  | { task: TaskDto; type: "task" };

export type AttachmentTargetAuthorizer = (
  target: AttachmentTarget,
  existing?: AttachmentRecord,
) => void;

export interface MarkUploadedAttachmentOptions {
  authorizeTarget?: AttachmentTargetAuthorizer;
  expectedUploaderId?: string;
}

export interface AvailableAttachmentInput {
  availableAt: string;
  detectedMimeType: string;
  height?: number;
  normalizedMimeType: string;
  normalizedSizeBytes: number;
  objectKey: string;
  sha256: string;
  width?: number;
}

export interface AttachmentRecord extends AttachmentDto {
  blockageStartedAt?: string;
  idempotencyKey: string;
  objectKey?: string;
  processingAttemptCount: number;
  sha256?: string;
  stagingObjectKey: string;
}

export interface PendingStagingCleanup {
  attachmentId: string;
  eventId: string;
  stagingObjectKey: string;
}

export interface StaleProcessingRecoveryResult {
  failed: number;
  released: number;
}

interface AttachmentRow extends QueryResultRow {
  attachment_purpose: AttachmentPurpose | null;
  attachment_role: AttachmentRole;
  available_at: Date | string | null;
  blockage_started_at: Date | string | null;
  cancelled_at: Date | string | null;
  caption: string | null;
  created_at: Date | string;
  declared_mime_type: string;
  declared_size_bytes: string | number;
  detected_mime_type: string | null;
  failure_code: string | null;
  height: number | null;
  id: string;
  idempotency_key: string;
  normalized_mime_type: string | null;
  normalized_size_bytes: string | number | null;
  object_key: string | null;
  pdf_filename?: string | null;
  processing_attempt_count: number;
  processing_started_at: Date | string | null;
  rejected_at: Date | string | null;
  sha256: string | null;
  size_bytes: string | number | null;
  staging_object_key: string;
  status: AttachmentStatus;
  task_id: string | null;
  updated_at: Date | string;
  uploaded_at: Date | string | null;
  uploaded_by_user_id: string;
  width: number | null;
  work_request_id: string | null;
}

interface CountRow extends QueryResultRow {
  count: string | number;
}

interface CleanupRow extends QueryResultRow {
  aggregate_id: string;
  event_id: string;
  staging_object_key: string;
}

interface StatusRow extends QueryResultRow {
  status: AttachmentStatus;
}

function iso(value: Date | string | null): string | undefined {
  if (value === null) return undefined;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function optionalNumber(value: string | number | null): number | undefined {
  return value === null ? undefined : Number(value);
}

function fromRow(row: AttachmentRow): AttachmentRecord {
  return {
    availableAt: iso(row.available_at),
    ...(row.conversation_message_id ? {conversationMessageId:row.conversation_message_id} : {}),
    ...(row.uploader_name ? {uploaderName:row.uploader_name} : {}),
    blockageStartedAt: iso(row.blockage_started_at),
    cancelledAt: iso(row.cancelled_at),
    caption: row.caption ?? undefined,
    createdAt: iso(row.created_at) ?? "",
    declaredMimeType: row.declared_mime_type,
    declaredSizeBytes: Number(row.declared_size_bytes),
    detectedMimeType: row.detected_mime_type ?? undefined,
    failureCode: row.failure_code ?? undefined,
    height: row.height ?? undefined,
    id: row.id,
    idempotencyKey: row.idempotency_key,
    normalizedMimeType: row.normalized_mime_type ?? undefined,
    normalizedSizeBytes: optionalNumber(row.normalized_size_bytes),
    objectKey: row.object_key ?? undefined,
    ...(row.pdf_filename ? { pdfFilename: row.pdf_filename } : {}),
    processingAttemptCount: row.processing_attempt_count,
    processingStartedAt: iso(row.processing_started_at),
    purpose: row.attachment_purpose ?? undefined,
    rejectedAt: iso(row.rejected_at),
    role: row.attachment_role,
    sha256: row.sha256 ?? undefined,
    sizeBytes: optionalNumber(row.size_bytes),
    stagingObjectKey: row.staging_object_key,
    status: row.status,
    taskId: row.task_id ?? undefined,
    updatedAt: iso(row.updated_at) ?? "",
    uploadedAt: iso(row.uploaded_at),
    uploadedByUserId: row.uploaded_by_user_id,
    width: row.width ?? undefined,
    workRequestId: row.work_request_id ?? undefined,
  };
}

function matchesInitiation(
  existing: AttachmentRecord,
  input: CreateInitiatedAttachmentInput,
  blockageStartedAt: string | undefined,
): boolean {
  return (
    existing.uploadedByUserId === input.uploadedByUserId &&
    existing.workRequestId === input.workRequestId &&
    existing.taskId === input.taskId &&
    existing.role === input.role &&
    existing.purpose === input.purpose &&
    existing.blockageStartedAt === blockageStartedAt &&
    existing.declaredMimeType === input.declaredMimeType &&
    existing.declaredSizeBytes === input.declaredSizeBytes &&
    existing.pdfFilename === input.pdfFilename &&
    existing.caption === input.caption
  );
}

export function matchesAvailable(
  existing: AttachmentRecord,
  input: AvailableAttachmentInput,
): boolean {
  return (
    existing.status === "AVAILABLE" &&
    existing.objectKey === input.objectKey &&
    existing.detectedMimeType === input.detectedMimeType &&
    existing.normalizedMimeType === input.normalizedMimeType &&
    existing.normalizedSizeBytes === input.normalizedSizeBytes &&
    existing.width === input.width &&
    existing.height === input.height &&
    existing.sha256 === input.sha256 &&
    existing.availableAt === input.availableAt
  );
}

@Injectable()
export class AttachmentsRepository {
  constructor(private readonly database: DatabaseService) {}

  get supportsDocuments(): boolean { return this.database.supportsAttachmentDocuments; }

  async createInitiated(
    input: CreateInitiatedAttachmentInput,
    signReservation?: (attachment: AttachmentRecord) => Promise<void>,
  ): Promise<AttachmentRecord> {
    if (Boolean(input.workRequestId) === Boolean(input.taskId)) {
      throw new AttachmentTargetNotFoundError("Atașamentul trebuie să aibă exact un target.");
    }

    return this.database.transaction(async (transaction) => {
      const targetId = input.workRequestId ?? input.taskId;
      const target = await this.lockTarget(
        transaction,
        input.workRequestId ? "request" : "task",
        targetId ?? "",
      );

      const existing = await transaction.query<AttachmentRow>(
        `SELECT * FROM attachments
         WHERE uploaded_by_user_id = $1 AND idempotency_key = $2 FOR UPDATE`,
        [input.uploadedByUserId, input.idempotencyKey],
      );
      const existingRecord = existing.rows[0] ? fromRow(existing.rows[0]) : undefined;
      if (input.role === "CONVERSATION" && (!input.taskId || !(await hasPhotoParticipant(transaction,input.taskId,input.uploadedByUserId,true)) ||
          (existingRecord && (existingRecord.conversationMessageId || Date.parse(existingRecord.createdAt) <= Date.now()-86_400_000)))) throw new AttachmentTargetNotFoundError();
      input.authorizeTarget?.(target, existingRecord);
      const blockageStartedAt = this.blockageStartedAtForInitiation(target, input);
      if (existing.rows[0]) {
        const record = existingRecord;
        if (!record || !matchesInitiation(record, input, blockageStartedAt)) {
          throw new AttachmentIdempotencyConflictError(
            "Cheia de idempotency a fost folosită pentru alt upload.",
          );
        }
        if (record.status === "INITIATED") await signReservation?.(record);
        return record;
      }

      const targetColumn = input.workRequestId ? "work_request_id" : "task_id";
      const count = await transaction.query<CountRow>(
        `SELECT count(*) AS count
         FROM attachments
         WHERE ${targetColumn} = $1 AND status = ANY($2::text[]) AND (attachment_role='CONVERSATION')=$3`,
        [targetId, activeStatuses, input.role === "CONVERSATION"],
      );
      if (Number(count.rows[0]?.count ?? 0) >= 10) {
        throw new AttachmentLimitExceededError("Sunt permise maximum 10 fotografii.");
      }

      const document = input.pdfFilename !== undefined;
      const saved = await transaction.query<AttachmentRow>(
        `INSERT INTO attachments
           (id, work_request_id, task_id, uploaded_by_user_id, idempotency_key,
            staging_object_key, declared_mime_type, declared_size_bytes, attachment_role,
            attachment_purpose, blockage_started_at, caption, status, created_at, updated_at${document ? ", pdf_filename" : ""})
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
                 'INITIATED', $13, $13${document ? ', $14' : ''})
         ON CONFLICT (uploaded_by_user_id, idempotency_key) DO NOTHING
         RETURNING *`,
        [
          input.id,
          input.workRequestId ?? null,
          input.taskId ?? null,
          input.uploadedByUserId,
          input.idempotencyKey,
          input.stagingObjectKey,
          input.declaredMimeType,
          input.declaredSizeBytes,
          input.role,
          input.purpose ?? null,
          blockageStartedAt ?? null,
          input.caption ?? null,
          input.createdAt,
          ...(document ? [input.pdfFilename] : []),
        ],
      );
      const row = saved.rows[0];
      if (!row) {
        const raced = await transaction.query<AttachmentRow>(
          `SELECT * FROM attachments
           WHERE uploaded_by_user_id = $1 AND idempotency_key = $2`,
          [input.uploadedByUserId, input.idempotencyKey],
        );
        const record = raced.rows[0] ? fromRow(raced.rows[0]) : undefined;
        if (!record || !matchesInitiation(record, input, blockageStartedAt)) {
          throw new AttachmentIdempotencyConflictError(
            "Cheia de idempotency a fost folosită pentru alt upload.",
          );
        }
        if (record.status === "INITIATED") await signReservation?.(record);
        return record;
      }
      const record = fromRow(row);
      const cleanupType = record.role === "CONVERSATION" ? draftCleanupType
        : record.pdfFilename ? documentDraftCleanupType : undefined;
      if (cleanupType) await transaction.query(`INSERT INTO outbox_events(id,aggregate_id,event_type,occurred_at,payload,deduplication_key)
        VALUES($1,$2,$3,now()+interval '24 hours 610 seconds','{"v":1}'::jsonb,$4)`,
        [randomUUID(), record.id, cleanupType, cleanupType + ":" + record.id]);
      await this.insertAttachmentAuditEvent(transaction, "attachment.initiated", record, {
        declaredSizeBytes: record.declaredSizeBytes,
        purpose: record.purpose,
      });
      await signReservation?.(record);
      return record;
    });
  }

  async findById(id: string): Promise<AttachmentRecord | undefined> {
    const result = await this.database.query<AttachmentRow>(
      "SELECT * FROM attachments WHERE id = $1",
      [id],
    );
    return result.rows[0] ? fromRow(result.rows[0]) : undefined;
  }

  async assertSchemaVersion9(): Promise<void> {
    if (!(await this.database.hasSchemaCapability(9))) {
      throw new AttachmentSchemaNotReadyError("Attachment schema v9 is not ready.");
    }
    const result = await this.database.query<{ ready: boolean }>(
      `SELECT to_regclass('attachments') IS NOT NULL
         AND EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = current_schema()
             AND table_name = 'attachments'
             AND column_name = 'attachment_purpose'
         )
         AND EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = current_schema()
             AND table_name = 'attachments'
             AND column_name = 'blockage_started_at'
         ) AS ready`,
    );
    if (result.rows[0]?.ready !== true) {
      throw new AttachmentSchemaNotReadyError("Attachment schema v9 is not ready.");
    }
  }

  async findByIdempotency(
    uploadedByUserId: string,
    idempotencyKey: string,
  ): Promise<AttachmentRecord | undefined> {
    const result = await this.database.query<AttachmentRow>(
      `SELECT * FROM attachments
       WHERE uploaded_by_user_id = $1 AND idempotency_key = $2`,
      [uploadedByUserId, idempotencyKey],
    );
    return result.rows[0] ? fromRow(result.rows[0]) : undefined;
  }

  async countForRequest(workRequestId: string): Promise<number> {
    return this.countForTarget("work_request_id", workRequestId);
  }

  async countForTask(taskId: string): Promise<number> {
    return this.countForTarget("task_id", taskId);
  }

  async listForRequest(workRequestId: string): Promise<AttachmentRecord[]> {
    return this.listForTarget("work_request_id", workRequestId);
  }

  async listReportForRequest(workRequestId: string): Promise<AttachmentRecord[]> {
    const result = await this.database.query<AttachmentRow>(
      `SELECT a.*,u.display_name AS uploader_name FROM attachments a LEFT JOIN users u ON u.id=a.uploaded_by_user_id
       WHERE a.work_request_id = $1 AND a.attachment_role = 'REPORT'
       ORDER BY a.created_at, a.id`,
      [workRequestId],
    );
    return result.rows.map(fromRow);
  }

  async listForTask(taskId: string): Promise<AttachmentRecord[]> {
    return this.listForTarget("task_id", taskId);
  }

  async participant(taskId: string, userId: string) {
    return hasPhotoParticipant(this.database,taskId,userId);
  }

  async conversationDrafts(taskId: string, userId: string) {
    const result = await this.database.query<AttachmentRow>(`SELECT a.* FROM attachments a
      JOIN tasks t ON t.id=a.task_id JOIN users u ON u.id=$2
      WHERE t.id=$1 AND ${TASK_CONVERSATION_PARTICIPANT_SQL}
      AND a.attachment_role='CONVERSATION' AND a.uploaded_by_user_id=$2 AND a.conversation_message_id IS NULL
      AND a.status <> 'CANCELLED' AND a.created_at>now()-interval '24 hours' ORDER BY a.created_at,a.id`,[taskId,userId]);
    return result.rows.map(fromRow);
  }

  async listArchiveForTask(taskId: string, userId: string, photos: boolean) {
    const result = await this.database.query<AttachmentRow>(`SELECT a.*,author.display_name AS uploader_name FROM attachments a
      JOIN tasks t ON t.id=a.task_id JOIN users u ON u.id=$2 LEFT JOIN users author ON author.id=a.uploaded_by_user_id
      WHERE t.id=$1 AND ${TASK_READ_PREDICATE_SQL} AND a.status <> 'CANCELLED' AND
        (a.attachment_role<>'CONVERSATION' OR ($3 AND a.conversation_message_id IS NOT NULL AND a.status='AVAILABLE'
         AND ${TASK_CONVERSATION_PARTICIPANT_SQL})) ORDER BY a.created_at,a.id`,[taskId,userId,photos]);
    return result.rows.map(fromRow);
  }

  async withConversationProcessingClaim(claim: AttachmentRecord, write: () => Promise<void>): Promise<boolean> {
    return this.database.transaction(async tx => {
      const result = await tx.query(`SELECT id FROM attachments WHERE id=$1 AND attachment_role='CONVERSATION'
        AND status='PROCESSING' AND processing_attempt_count=$2 AND conversation_message_id IS NULL FOR UPDATE`,[claim.id,claim.processingAttemptCount]);
      if (!result.rows.length) return false;
      await write();
      return true;
    });
  }

  async cancelConversationDraft(id: string, userId: string) {
    return this.database.transaction(async tx => {
      const current = await this.findByIdInTransaction(tx,id);
      if (!current?.taskId || current.role!=="CONVERSATION") throw new AttachmentTargetNotFoundError();
      await this.lockTarget(tx,"task",current.taskId);
      if (!(await hasPhotoParticipant(tx,current.taskId,userId,true))) throw new AttachmentTargetNotFoundError();
      const row = await tx.query<AttachmentRow>(`UPDATE attachments SET status='CANCELLED',cancelled_at=COALESCE(cancelled_at,now()),
        processing_started_at=NULL,updated_at=now() WHERE id=$1 AND uploaded_by_user_id=$2 AND conversation_message_id IS NULL
        AND attachment_role='CONVERSATION' RETURNING *`,[id,userId]);
      if (!row.rows[0]) throw new AttachmentTargetNotFoundError();
      await tx.query("UPDATE outbox_events SET occurred_at=least(occurred_at,now()+interval '610 seconds') WHERE aggregate_id=$1 AND event_type=$2 AND published_at IS NULL",[id,draftCleanupType]);
      return fromRow(row.rows[0]);
    });
  }

  async cleanConversationDraft(remove: (id: string, pdf: boolean) => Promise<void>): Promise<boolean> {
    return this.cleanDraft(draftCleanupType, remove);
  }

  async cleanDocumentDraft(remove: (id: string) => Promise<void>): Promise<boolean> {
    return this.cleanDraft(documentDraftCleanupType, remove);
  }

  private async cleanDraft(type: typeof draftCleanupType | typeof documentDraftCleanupType,
    remove: (id: string, pdf: boolean) => Promise<void>): Promise<boolean> {
    const unpublished = type === draftCleanupType
      ? "a.attachment_role='CONVERSATION' AND a.conversation_message_id IS NULL"
      : "a.pdf_filename IS NOT NULL AND a.attachment_role<>'CONVERSATION' AND a.status<>'AVAILABLE'";
    // Commit the cancellation before the first Storage delete. A crash can leave only an
    // unpublished cleanup event and private objects that are safe to delete on the next run.
    const id = await this.database.transaction(async tx => {
      const picked = await tx.query<{id:string}>(`SELECT a.id FROM outbox_events e JOIN attachments a ON a.id=e.aggregate_id
        WHERE e.event_type=$1 AND e.published_at IS NULL AND e.occurred_at<=clock_timestamp() AND
          ${unpublished} AND a.status<>'PROCESSING'
          AND (a.status='CANCELLED' OR a.created_at < clock_timestamp()-interval '24 hours 610 seconds')
        ORDER BY e.occurred_at,e.id LIMIT 1 FOR UPDATE OF a,e SKIP LOCKED`, [type]);
      if (!picked.rows[0]) return;
      const id=picked.rows[0].id;
      await tx.query("UPDATE attachments SET status='CANCELLED',cancelled_at=COALESCE(cancelled_at,now()),updated_at=now() WHERE id=$1 AND status<>'CANCELLED'",[id]);
      return id;
    });
    if (!id) return false;
    return this.database.transaction(async tx => {
      const due = await tx.query<{ id: string; pdf?: boolean }>(`SELECT e.id
        ${this.supportsDocuments ? ", (a.pdf_filename IS NOT NULL) AS pdf" : ""}
        FROM attachments a JOIN outbox_events e ON e.aggregate_id=a.id
        WHERE a.id=$1 AND a.status='CANCELLED' AND ${unpublished}
          AND e.event_type=$2 AND e.published_at IS NULL AND e.occurred_at<=now() FOR UPDATE OF a,e SKIP LOCKED`, [id, type]);
      if (!due.rows.length) return false;
      await remove(id, due.rows[0]?.pdf === true);
      await tx.query("UPDATE outbox_events SET published_at=now() WHERE id=$1",[due.rows[0]!.id]);
      return true;
    });
  }

  async markUploaded(
    id: string,
    uploadedAt: string,
    sizeBytes: number,
    options: MarkUploadedAttachmentOptions = {},
  ): Promise<AttachmentRecord | undefined> {
    return this.database.transaction(async (transaction) => {
      const initial = await this.findByIdInTransaction(transaction, id);
      if (!initial) return undefined;
      const target = await this.lockAttachmentTarget(transaction, initial);
      const current = await this.findByIdInTransaction(transaction, id, true);
      if (!current) return undefined;
      if (current.role === "CONVERSATION" && (!current.taskId || !options.expectedUploaderId || current.conversationMessageId ||
          Date.parse(current.createdAt) <= Date.now()-86_400_000 || !(await hasPhotoParticipant(transaction,current.taskId,options.expectedUploaderId,true)))) throw new AttachmentTargetNotFoundError();
      if (options.expectedUploaderId && current.uploadedByUserId !== options.expectedUploaderId) {
        throw new AttachmentTargetNotFoundError("Atașamentul nu există.");
      }
      options.authorizeTarget?.(target);
      if (current.pdfFilename && Date.parse(current.createdAt) <= Date.now() - 86_400_000) {
        throw new AttachmentTargetNotFoundError();
      }
      if (current.status === "CANCELLED") {
        throw new AttachmentTransitionConflictError("Atașamentul este anulat.");
      }
      if (current.status !== "INITIATED") return current;

      const result = await transaction.query<AttachmentRow>(
        `UPDATE attachments
         SET status = 'UPLOADED', uploaded_at = $2, size_bytes = $3,
             detected_mime_type = NULL, updated_at = $2
         WHERE id = $1 AND status = 'INITIATED'
         RETURNING *`,
        [id, uploadedAt, sizeBytes],
      );
      const row = result.rows[0];
      if (!row) throw new AttachmentTransitionConflictError("Finalizarea uploadului a eșuat.");
      const record = fromRow(row);
      await this.insertAttachmentAuditEvent(transaction, "attachment.upload_finalized", record, {
        sizeBytes,
      });
      return record;
    });
  }

  async claimForProcessing(limit: number, maxAttempts: number, includeConversation = true): Promise<AttachmentRecord[]> {
    return this.database.transaction(async (transaction) => {
      const result = await transaction.query<AttachmentRow>(
        `WITH claimable AS (
           SELECT id
           FROM attachments
           WHERE status = 'UPLOADED' AND (attachment_role<>'CONVERSATION' OR
             ($5::boolean AND created_at > now()-interval '24 hours'))
             AND processing_attempt_count < $2
             AND (
               processing_attempt_count = 0
               OR (
                 processing_attempt_count = 1
                 AND updated_at <= now() - ($3 * interval '1 second')
               )
               OR (
                 processing_attempt_count = 2
                 AND updated_at <= now() - ($4 * interval '1 second')
               )
             )
           ORDER BY uploaded_at, created_at, id
           LIMIT $1
           FOR UPDATE SKIP LOCKED
         )
         UPDATE attachments attachment
         SET status = 'PROCESSING', processing_started_at = now(),
             processing_attempt_count = attachment.processing_attempt_count + 1,
             updated_at = now()
         FROM claimable
         WHERE attachment.id = claimable.id
         RETURNING attachment.*`,
        [
          limit,
          maxAttempts,
          PROCESSING_RETRY_AFTER_ATTEMPT_1_SECONDS,
          PROCESSING_RETRY_AFTER_ATTEMPT_2_SECONDS, includeConversation,
        ],
      );
      return result.rows.map(fromRow);
    });
  }

  async recoverStaleProcessing(
    staleAfterSeconds: number,
    maxAttempts: number,
    includeConversation = true,
  ): Promise<StaleProcessingRecoveryResult> {
    const result = await this.database.query<StatusRow>(
      `UPDATE attachments
       SET status = CASE
             WHEN processing_attempt_count < $2 THEN 'UPLOADED'
             ELSE 'FAILED'
           END,
           processing_started_at = NULL,
           failure_code = CASE
             WHEN processing_attempt_count < $2 THEN 'PROCESSING_LEASE_EXPIRED'
             ELSE 'MAX_PROCESSING_ATTEMPTS'
           END,
           updated_at = now()
       WHERE status = 'PROCESSING' AND ($3::boolean OR attachment_role<>'CONVERSATION')
         AND processing_started_at <= now() - ($1 * interval '1 second')
       RETURNING status`,
      [staleAfterSeconds, maxAttempts, includeConversation],
    );
    return result.rows.reduce<StaleProcessingRecoveryResult>(
      (counts, row) => {
        if (row.status === "FAILED") counts.failed += 1;
        if (row.status === "UPLOADED") counts.released += 1;
        return counts;
      },
      { failed: 0, released: 0 },
    );
  }

  async markAvailable(
    id: string,
    expectedAttempt: number,
    input: AvailableAttachmentInput,
    writeDocument?: () => Promise<void>,
  ): Promise<AttachmentRecord | undefined> {
    return this.database.transaction(async (transaction) => {
      if (writeDocument) {
        const claim = await transaction.query(`SELECT id FROM attachments
          WHERE id=$1 AND status='PROCESSING' AND processing_attempt_count=$2
            AND pdf_filename IS NOT NULL AND conversation_message_id IS NULL FOR UPDATE`, [id, expectedAttempt]);
        if (!claim.rows.length) return undefined;
        await writeDocument();
      }
      const result = await transaction.query<AttachmentRow>(
        `UPDATE attachments
         SET status = 'AVAILABLE', object_key = $3, detected_mime_type = $4,
             normalized_mime_type = $5, normalized_size_bytes = $6,
             width = $7, height = $8, sha256 = $9, available_at = $10,
             processing_started_at = NULL, failure_code = NULL, updated_at = $10
         WHERE id = $1 AND status = 'PROCESSING' AND processing_attempt_count = $2
         RETURNING *`,
        [
          id,
          expectedAttempt,
          input.objectKey,
          input.detectedMimeType,
          input.normalizedMimeType,
          input.normalizedSizeBytes,
          input.width ?? null,
          input.height ?? null,
          input.sha256,
          input.availableAt,
        ],
      );
      let record = result.rows[0] ? fromRow(result.rows[0]) : undefined;
      if (!record) {
        record = await this.findByIdInTransaction(transaction, id);
        if (record?.status === "AVAILABLE" && !matchesAvailable(record, input)) {
          throw new AttachmentTransitionConflictError(
            "Atașamentul AVAILABLE are alte valori finale.",
          );
        }
        if (!record || !matchesAvailable(record, input)) return undefined;
      }
      await this.ensureStagingCleanupEvent(transaction, record.id,
        record.role === "CONVERSATION" || record.pdfFilename ? CANCELLED_STAGING_CLEANUP_DELAY_SECONDS : 0);
      if (record.pdfFilename && record.role !== "CONVERSATION") {
        await this.completeDocumentDraftCleanup(transaction, record.id);
      }
      return record;
    });
  }

  async markRejected(
    id: string,
    expectedAttempt: number,
    failureCode: string,
    rejectedAt: string,
  ): Promise<AttachmentRecord | undefined> {
    return this.database.transaction(async (transaction) => {
      const result = await transaction.query<AttachmentRow>(
        `UPDATE attachments
         SET status = 'REJECTED', rejected_at = $4, processing_started_at = NULL,
             failure_code = $3, updated_at = $4
         WHERE id = $1 AND status = 'PROCESSING' AND processing_attempt_count = $2
         RETURNING *`,
        [id, expectedAttempt, failureCode, rejectedAt],
      );
      let record = result.rows[0] ? fromRow(result.rows[0]) : undefined;
      if (!record) {
        record = await this.findByIdInTransaction(transaction, id);
        if (record?.status !== "REJECTED" || record.failureCode !== failureCode) {
          return undefined;
        }
      }
      await this.ensureStagingCleanupEvent(transaction, record.id,
        record.role === "CONVERSATION" || record.pdfFilename ? CANCELLED_STAGING_CLEANUP_DELAY_SECONDS : 0);
      return record;
    });
  }

  async releaseForRetry(
    id: string,
    expectedAttempt: number,
    failureCode: string,
    maxAttempts: number,
  ): Promise<AttachmentRecord | undefined> {
    const result = await this.database.query<AttachmentRow>(
      `UPDATE attachments
       SET status = 'UPLOADED', processing_started_at = NULL,
           failure_code = $3, updated_at = now()
       WHERE id = $1 AND status = 'PROCESSING'
         AND processing_attempt_count = $2
         AND processing_attempt_count < $4
       RETURNING *`,
      [id, expectedAttempt, failureCode, maxAttempts],
    );
    if (result.rows[0]) return fromRow(result.rows[0]);
    const existing = await this.findById(id);
    return existing?.status === "UPLOADED" &&
      existing.processingAttemptCount === expectedAttempt &&
      existing.failureCode === failureCode
      ? existing
      : undefined;
  }

  async markFailed(
    id: string,
    expectedAttempt: number,
    failureCode: string,
  ): Promise<AttachmentRecord | undefined> {
    const result = await this.database.query<AttachmentRow>(
      `UPDATE attachments
       SET status = 'FAILED', processing_started_at = NULL,
           failure_code = $3, updated_at = now()
       WHERE id = $1 AND status = 'PROCESSING' AND processing_attempt_count = $2
       RETURNING *`,
      [id, expectedAttempt, failureCode],
    );
    if (result.rows[0]) return fromRow(result.rows[0]);
    const existing = await this.findById(id);
    return existing?.status === "FAILED" &&
      existing.processingAttemptCount === expectedAttempt &&
      existing.failureCode === failureCode
      ? existing
      : undefined;
  }

  async findPendingStagingCleanup(
    attachmentId?: string,
  ): Promise<PendingStagingCleanup | undefined> {
    const result = await this.database.query<CleanupRow>(
      `SELECT event.id AS event_id, event.aggregate_id, attachment.staging_object_key
       FROM outbox_events event
       JOIN attachments attachment ON attachment.id = event.aggregate_id
       WHERE event.event_type = $1
         AND event.published_at IS NULL
         AND event.occurred_at <= now()
         AND attachment.status IN ('AVAILABLE', 'REJECTED', 'CANCELLED')
         AND ($2::uuid IS NULL OR attachment.id = $2)
       ORDER BY event.occurred_at, event.id
       LIMIT 1`,
      [ATTACHMENT_STAGING_CLEANUP_EVENT_TYPE, attachmentId ?? null],
    );
    const row = result.rows[0];
    return row
      ? {
          attachmentId: row.aggregate_id,
          eventId: row.event_id,
          stagingObjectKey: row.staging_object_key,
        }
      : undefined;
  }

  async markStagingCleanupComplete(eventId: string, completedAt: string): Promise<boolean> {
    const result = await this.database.query<{ id: string }>(
      `UPDATE outbox_events
       SET published_at = COALESCE(published_at, $2)
       WHERE id = $1 AND event_type = $3
       RETURNING id`,
      [eventId, completedAt, ATTACHMENT_STAGING_CLEANUP_EVENT_TYPE],
    );
    return result.rows.length === 1;
  }


  async nextCleanupEventType(includeConversation = true): Promise<string | undefined> {
    const documentClause = this.supportsDocuments ? `
        OR (e.event_type=$4 AND a.pdf_filename IS NOT NULL AND a.attachment_role<>'CONVERSATION'
          AND a.status NOT IN ('AVAILABLE','PROCESSING')
          AND (a.status='CANCELLED' OR a.created_at < now()-interval '24 hours 610 seconds'))` : "";
    const result = await this.database.query<{event_type: string}>(`
      SELECT e.event_type FROM outbox_events e JOIN attachments a ON a.id=e.aggregate_id
      WHERE e.published_at IS NULL AND e.occurred_at<=now() AND (
        (e.event_type=$1 AND ($3::boolean OR a.attachment_role<>'CONVERSATION')
          AND a.status IN ('AVAILABLE','REJECTED','CANCELLED')) OR
        (e.event_type=$2 AND $3::boolean AND a.attachment_role='CONVERSATION' AND a.conversation_message_id IS NULL
          AND a.status<>'PROCESSING' AND (a.status='CANCELLED' OR a.created_at < now()-interval '24 hours 610 seconds'))
        ${documentClause})
      ORDER BY e.occurred_at,e.id LIMIT 1`, [ATTACHMENT_STAGING_CLEANUP_EVENT_TYPE, draftCleanupType, includeConversation,
      ...(this.supportsDocuments ? [documentDraftCleanupType] : [])]);
    return result.rows[0]?.event_type;
  }

  async processNextStagingCleanup(
    deleteExactStagingObject: (objectKey: string) => Promise<void>,
    includeConversation = true,
  ): Promise<boolean> {
    return this.database.transaction(async (transaction) => {
      const result = await transaction.query<CleanupRow>(
        `SELECT event.id AS event_id, event.aggregate_id, attachment.staging_object_key
         FROM outbox_events event
         JOIN attachments attachment ON attachment.id = event.aggregate_id
         WHERE event.event_type = $1
           AND ($2::boolean OR attachment.attachment_role<>'CONVERSATION')
           AND event.published_at IS NULL
           AND event.occurred_at <= now()
           AND attachment.status IN ('AVAILABLE', 'REJECTED', 'CANCELLED')
         ORDER BY event.occurred_at, event.id
         LIMIT 1
         FOR UPDATE OF event SKIP LOCKED`,
        [ATTACHMENT_STAGING_CLEANUP_EVENT_TYPE, includeConversation],
      );
      const cleanup = result.rows[0];
      if (!cleanup) return false;

      let expectedStagingKey: string;
      try {
        expectedStagingKey = stagingObjectKey(cleanup.aggregate_id);
      } catch (error) {
        throw new AttachmentCleanupInvariantError("Cleanup aggregate id is invalid.", {
          cause: error,
        });
      }
      if (cleanup.staging_object_key !== expectedStagingKey) {
        throw new AttachmentCleanupInvariantError("Cleanup staging key invariant failed.");
      }

      await deleteExactStagingObject(expectedStagingKey);
      const published = await transaction.query<{ id: string }>(
        `UPDATE outbox_events
         SET published_at = now()
         WHERE id = $1 AND event_type = $2 AND published_at IS NULL
         RETURNING id`,
        [cleanup.event_id, ATTACHMENT_STAGING_CLEANUP_EVENT_TYPE],
      );
      if (published.rows.length !== 1) {
        throw new AttachmentCleanupInvariantError("Cleanup event publish invariant failed.");
      }
      return true;
    });
  }

  async cancel(
    id: string,
    cancelledAt: string,
    expectedUploaderId?: string,
  ): Promise<AttachmentRecord | undefined> {
    return this.database.transaction(async (transaction) => {
      const current = await this.findByIdInTransaction(transaction, id, true);
      if (!current) return undefined;
      if (expectedUploaderId && current.uploadedByUserId !== expectedUploaderId) {
        throw new AttachmentTargetNotFoundError("Atașamentul nu există.");
      }
      if (current.status === "CANCELLED") return current;
      if (!(["INITIATED", "UPLOADED", "FAILED"] as AttachmentStatus[]).includes(current.status)) {
        throw new AttachmentTransitionConflictError("Atașamentul nu mai poate fi anulat.");
      }
      const result = await transaction.query<AttachmentRow>(
        `UPDATE attachments
         SET status = 'CANCELLED', cancelled_at = $2, updated_at = $2
         WHERE id = $1 AND status IN ('INITIATED', 'UPLOADED', 'FAILED')
         RETURNING *`,
        [id, cancelledAt],
      );
      const row = result.rows[0];
      if (!row) throw new AttachmentTransitionConflictError("Anularea atașamentului a eșuat.");
      const record = fromRow(row);
      await this.ensureStagingCleanupEvent(
        transaction,
        record.id,
        CANCELLED_STAGING_CLEANUP_DELAY_SECONDS,
      );
      if (record.pdfFilename) await transaction.query(
        "UPDATE outbox_events SET occurred_at=least(occurred_at,now()+interval '610 seconds') WHERE aggregate_id=$1 AND event_type=$2 AND published_at IS NULL",
        [record.id, documentDraftCleanupType],
      );
      await this.insertAttachmentAuditEvent(transaction, "attachment.cancelled", record);
      return record;
    });
  }

  private async countForTarget(column: "task_id" | "work_request_id", id: string): Promise<number> {
    const result = await this.database.query<CountRow>(
      `SELECT count(*) AS count FROM attachments
       WHERE ${column} = $1 AND attachment_role<>'CONVERSATION' AND status = ANY($2::text[])`,
      [id, activeStatuses],
    );
    return Number(result.rows[0]?.count ?? 0);
  }

  private async listForTarget(
    column: "task_id" | "work_request_id",
    id: string,
  ): Promise<AttachmentRecord[]> {
    const result = await this.database.query<AttachmentRow>(
      `SELECT a.*,u.display_name AS uploader_name FROM attachments a LEFT JOIN users u ON u.id=a.uploaded_by_user_id WHERE a.${column} = $1 AND a.attachment_role<>'CONVERSATION' ORDER BY a.created_at, a.id`,
      [id],
    );
    return result.rows.map(fromRow);
  }

  private async findByIdInTransaction(
    transaction: DatabaseTransaction,
    id: string,
    forUpdate = false,
  ): Promise<AttachmentRecord | undefined> {
    const result = await transaction.query<AttachmentRow>(
      `SELECT * FROM attachments WHERE id = $1${forUpdate ? " FOR UPDATE" : ""}`,
      [id],
    );
    return result.rows[0] ? fromRow(result.rows[0]) : undefined;
  }

  private async lockAttachmentTarget(
    transaction: DatabaseTransaction,
    attachment: AttachmentRecord,
  ): Promise<AttachmentTarget> {
    return this.lockTarget(
      transaction,
      attachment.workRequestId ? "request" : "task",
      attachment.workRequestId ?? attachment.taskId ?? "",
    );
  }

  private async lockTarget(
    transaction: DatabaseTransaction,
    type: "request" | "task",
    id: string,
  ): Promise<AttachmentTarget> {
    if (type === "request") {
      const result = await transaction.query<{ payload: WorkRequestDto }>(
        "SELECT payload FROM work_requests WHERE id = $1 FOR UPDATE",
        [id],
      );
      const request = result.rows[0]?.payload;
      if (!request) throw new AttachmentTargetNotFoundError("Targetul nu există.");
      return { request, type };
    }
    const result = await transaction.query<{
      assignee_id: string;
      due_at: Date | string | null;
      location_id: string;
      payload: Omit<TaskDto, "dueAt">;
      source_request_id: string;
    }>(
      `SELECT payload, due_at, assignee_id, location_id, source_request_id
       FROM tasks WHERE id = $1 FOR UPDATE`,
      [id],
    );
    const row = result.rows[0];
    if (!row) throw new AttachmentTargetNotFoundError("Targetul nu există.");
    return {
      task: {
        ...row.payload,
        assigneeId: row.assignee_id,
        dueAt: row.due_at ? new Date(row.due_at).toISOString() : undefined,
        locationId: row.location_id,
        sourceRequestId: row.source_request_id,
      },
      type,
    };
  }

  private blockageStartedAtForInitiation(
    target: AttachmentTarget,
    input: CreateInitiatedAttachmentInput,
  ): string | undefined {
    if (!input.purpose) return undefined;
    if (
      input.purpose !== "BLOCKAGE_EVIDENCE" ||
      input.role !== "PROGRESS" ||
      target.type !== "task" ||
      !target.task.blockedAt
    ) {
      throw new AttachmentTargetNotFoundError("Targetul nu există.");
    }
    const timestamp = new Date(target.task.blockedAt);
    if (!Number.isFinite(timestamp.getTime())) {
      throw new AttachmentTargetNotFoundError("Targetul nu există.");
    }
    return timestamp.toISOString();
  }

  private async completeDocumentDraftCleanup(tx: DatabaseTransaction, id: string): Promise<void> {
    await tx.query("UPDATE outbox_events SET published_at=now() WHERE aggregate_id=$1 AND event_type=$2 AND published_at IS NULL",
      [id, documentDraftCleanupType]);
  }

  private async ensureStagingCleanupEvent(
    transaction: DatabaseTransaction,
    attachmentId: string,
    delaySeconds = 0,
  ): Promise<void> {
    await transaction.query(
      `INSERT INTO outbox_events
         (id, aggregate_id, event_type, occurred_at, payload, deduplication_key)
       VALUES ($1, $2, $3, now() + ($5 * interval '1 second'), '{"v":1}'::jsonb, $4)
       ON CONFLICT (deduplication_key) WHERE deduplication_key IS NOT NULL DO NOTHING`,
      [
        randomUUID(),
        attachmentId,
        ATTACHMENT_STAGING_CLEANUP_EVENT_TYPE,
        `attachment.staging_cleanup:${attachmentId}`,
        delaySeconds,
      ],
    );
  }

  private async insertAttachmentAuditEvent(
    transaction: DatabaseTransaction,
    action: string,
    attachment: AttachmentRecord,
    metadata: Record<string, unknown> = {},
  ): Promise<void> {
    await transaction.query(
      `INSERT INTO audit_events
         (id, actor_id, action, resource_id, resource_type, occurred_at, metadata)
       VALUES ($1, $2, $3, $4, 'attachment', now(), $5::jsonb)`,
      [
        randomUUID(),
        attachment.uploadedByUserId,
        action,
        attachment.id,
        JSON.stringify({
          attachmentId: attachment.id,
          role: attachment.role,
          status: attachment.status,
          targetId: attachment.workRequestId ?? attachment.taskId,
          targetType: attachment.workRequestId ? "request" : "task",
          ...metadata,
        }),
      ],
    );
  }
}

export function toAttachmentDto(record: AttachmentRecord): AttachmentDto {
  const {
    blockageStartedAt: _blockageStartedAt,
    idempotencyKey: _idempotencyKey,
    objectKey: _objectKey,
    processingAttemptCount: _processingAttemptCount,
    sha256: _sha256,
    stagingObjectKey: _stagingObjectKey,
    ...dto
  } = record;
  return dto;
}
