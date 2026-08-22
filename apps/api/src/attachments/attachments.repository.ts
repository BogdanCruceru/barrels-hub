import { randomUUID } from "node:crypto";
import type { AttachmentDto, AttachmentRole, AttachmentStatus } from "@barrels/contracts";
import { Injectable } from "@nestjs/common";
import type { QueryResultRow } from "pg";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { stagingObjectKey } from "./attachment-object-keys";
import {
  PROCESSING_RETRY_AFTER_ATTEMPT_1_SECONDS,
  PROCESSING_RETRY_AFTER_ATTEMPT_2_SECONDS,
} from "./attachment-processing.policy";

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
  caption?: string;
  createdAt: string;
  declaredMimeType: string;
  declaredSizeBytes: number;
  id: string;
  idempotencyKey: string;
  role: AttachmentRole;
  stagingObjectKey: string;
  taskId?: string;
  uploadedByUserId: string;
  workRequestId?: string;
}

export interface AvailableAttachmentInput {
  availableAt: string;
  detectedMimeType: string;
  height: number;
  normalizedMimeType: string;
  normalizedSizeBytes: number;
  objectKey: string;
  sha256: string;
  width: number;
}

export interface AttachmentRecord extends AttachmentDto {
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
  attachment_role: AttachmentRole;
  available_at: Date | string | null;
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
    processingAttemptCount: row.processing_attempt_count,
    processingStartedAt: iso(row.processing_started_at),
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
): boolean {
  return (
    existing.id === input.id &&
    existing.workRequestId === input.workRequestId &&
    existing.taskId === input.taskId &&
    existing.role === input.role &&
    existing.declaredMimeType === input.declaredMimeType &&
    existing.declaredSizeBytes === input.declaredSizeBytes &&
    existing.stagingObjectKey === input.stagingObjectKey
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

  async createInitiated(input: CreateInitiatedAttachmentInput): Promise<AttachmentRecord> {
    if (Boolean(input.workRequestId) === Boolean(input.taskId)) {
      throw new AttachmentTargetNotFoundError("Atașamentul trebuie să aibă exact un target.");
    }

    return this.database.transaction(async (transaction) => {
      const targetTable = input.workRequestId ? "work_requests" : "tasks";
      const targetId = input.workRequestId ?? input.taskId;
      const target = await transaction.query<{ id: string }>(
        `SELECT id FROM ${targetTable} WHERE id = $1 FOR UPDATE`,
        [targetId],
      );
      if (!target.rows[0]) throw new AttachmentTargetNotFoundError("Targetul nu există.");

      const existing = await transaction.query<AttachmentRow>(
        `SELECT * FROM attachments
         WHERE uploaded_by_user_id = $1 AND idempotency_key = $2`,
        [input.uploadedByUserId, input.idempotencyKey],
      );
      if (existing.rows[0]) {
        const record = fromRow(existing.rows[0]);
        if (!matchesInitiation(record, input)) {
          throw new AttachmentIdempotencyConflictError(
            "Cheia de idempotency a fost folosită pentru alt upload.",
          );
        }
        return record;
      }

      const targetColumn = input.workRequestId ? "work_request_id" : "task_id";
      const count = await transaction.query<CountRow>(
        `SELECT count(*) AS count
         FROM attachments
         WHERE ${targetColumn} = $1 AND status = ANY($2::text[])`,
        [targetId, activeStatuses],
      );
      if (Number(count.rows[0]?.count ?? 0) >= 10) {
        throw new AttachmentLimitExceededError("Sunt permise maximum 10 fotografii.");
      }

      const saved = await transaction.query<AttachmentRow>(
        `INSERT INTO attachments
           (id, work_request_id, task_id, uploaded_by_user_id, idempotency_key,
            staging_object_key, declared_mime_type, declared_size_bytes, attachment_role,
            caption, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'INITIATED', $11, $11)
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
          input.caption ?? null,
          input.createdAt,
        ],
      );
      const row = saved.rows[0];
      if (!row) throw new Error("Atașamentul nu a putut fi creat.");
      return fromRow(row);
    });
  }

  async findById(id: string): Promise<AttachmentRecord | undefined> {
    const result = await this.database.query<AttachmentRow>(
      "SELECT * FROM attachments WHERE id = $1",
      [id],
    );
    return result.rows[0] ? fromRow(result.rows[0]) : undefined;
  }

  async assertSchemaVersion8(): Promise<void> {
    const result = await this.database.query<{ ready: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM schema_migrations WHERE version = 8
       ) AND to_regclass('attachments') IS NOT NULL AS ready`,
    );
    if (result.rows[0]?.ready !== true) {
      throw new AttachmentSchemaNotReadyError("Attachment schema v8 is not ready.");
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

  async listForTask(taskId: string): Promise<AttachmentRecord[]> {
    return this.listForTarget("task_id", taskId);
  }

  async markUploaded(
    id: string,
    uploadedAt: string,
    sizeBytes: number,
    detectedMimeType: string,
  ): Promise<AttachmentRecord | undefined> {
    const result = await this.database.query<AttachmentRow>(
      `UPDATE attachments
       SET status = 'UPLOADED', uploaded_at = $2, size_bytes = $3,
           detected_mime_type = $4, updated_at = $2
       WHERE id = $1 AND status = 'INITIATED'
       RETURNING *`,
      [id, uploadedAt, sizeBytes, detectedMimeType],
    );
    return result.rows[0] ? fromRow(result.rows[0]) : this.findById(id);
  }

  async claimForProcessing(limit: number, maxAttempts: number): Promise<AttachmentRecord[]> {
    return this.database.transaction(async (transaction) => {
      const result = await transaction.query<AttachmentRow>(
        `WITH claimable AS (
           SELECT id
           FROM attachments
           WHERE status = 'UPLOADED'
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
          PROCESSING_RETRY_AFTER_ATTEMPT_2_SECONDS,
        ],
      );
      return result.rows.map(fromRow);
    });
  }

  async recoverStaleProcessing(
    staleAfterSeconds: number,
    maxAttempts: number,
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
       WHERE status = 'PROCESSING'
         AND processing_started_at <= now() - ($1 * interval '1 second')
       RETURNING status`,
      [staleAfterSeconds, maxAttempts],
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
  ): Promise<AttachmentRecord | undefined> {
    return this.database.transaction(async (transaction) => {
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
          input.width,
          input.height,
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
      await this.ensureStagingCleanupEvent(transaction, record.id);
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
      await this.ensureStagingCleanupEvent(transaction, record.id);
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
         AND attachment.status IN ('AVAILABLE', 'REJECTED')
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

  async processNextStagingCleanup(
    deleteExactStagingObject: (objectKey: string) => Promise<void>,
  ): Promise<boolean> {
    return this.database.transaction(async (transaction) => {
      const result = await transaction.query<CleanupRow>(
        `SELECT event.id AS event_id, event.aggregate_id, attachment.staging_object_key
         FROM outbox_events event
         JOIN attachments attachment ON attachment.id = event.aggregate_id
         WHERE event.event_type = $1
           AND event.published_at IS NULL
           AND attachment.status IN ('AVAILABLE', 'REJECTED')
         ORDER BY event.occurred_at, event.id
         LIMIT 1
         FOR UPDATE OF event SKIP LOCKED`,
        [ATTACHMENT_STAGING_CLEANUP_EVENT_TYPE],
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

  async cancel(id: string, cancelledAt: string): Promise<AttachmentRecord | undefined> {
    const result = await this.database.query<AttachmentRow>(
      `UPDATE attachments
       SET status = 'CANCELLED', cancelled_at = $2, updated_at = $2
       WHERE id = $1 AND status IN ('INITIATED', 'UPLOADED', 'FAILED')
       RETURNING *`,
      [id, cancelledAt],
    );
    return result.rows[0] ? fromRow(result.rows[0]) : undefined;
  }

  private async countForTarget(column: "task_id" | "work_request_id", id: string): Promise<number> {
    const result = await this.database.query<CountRow>(
      `SELECT count(*) AS count FROM attachments
       WHERE ${column} = $1 AND status = ANY($2::text[])`,
      [id, activeStatuses],
    );
    return Number(result.rows[0]?.count ?? 0);
  }

  private async listForTarget(
    column: "task_id" | "work_request_id",
    id: string,
  ): Promise<AttachmentRecord[]> {
    const result = await this.database.query<AttachmentRow>(
      `SELECT * FROM attachments WHERE ${column} = $1 ORDER BY created_at, id`,
      [id],
    );
    return result.rows.map(fromRow);
  }

  private async findByIdInTransaction(
    transaction: DatabaseTransaction,
    id: string,
  ): Promise<AttachmentRecord | undefined> {
    const result = await transaction.query<AttachmentRow>(
      "SELECT * FROM attachments WHERE id = $1",
      [id],
    );
    return result.rows[0] ? fromRow(result.rows[0]) : undefined;
  }

  private async ensureStagingCleanupEvent(
    transaction: DatabaseTransaction,
    attachmentId: string,
  ): Promise<void> {
    await transaction.query(
      `INSERT INTO outbox_events
         (id, aggregate_id, event_type, occurred_at, payload, deduplication_key)
       VALUES ($1, $2, $3, now(), '{"v":1}'::jsonb, $4)
       ON CONFLICT (deduplication_key) WHERE deduplication_key IS NOT NULL DO NOTHING`,
      [
        randomUUID(),
        attachmentId,
        ATTACHMENT_STAGING_CLEANUP_EVENT_TYPE,
        `attachment.staging_cleanup:${attachmentId}`,
      ],
    );
  }
}

export function toAttachmentDto(record: AttachmentRecord): AttachmentDto {
  const {
    idempotencyKey: _idempotencyKey,
    objectKey: _objectKey,
    processingAttemptCount: _processingAttemptCount,
    sha256: _sha256,
    stagingObjectKey: _stagingObjectKey,
    ...dto
  } = record;
  return dto;
}
