import type {
  AttachmentDto,
  AttachmentRole,
  AttachmentStatus,
} from "@barrels/contracts";
import { Injectable } from "@nestjs/common";
import type { QueryResultRow } from "pg";
import { DatabaseService } from "../database/database.service";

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

  async claimForProcessing(limit: number, now: string): Promise<AttachmentRecord[]> {
    return this.database.transaction(async (transaction) => {
      const result = await transaction.query<AttachmentRow>(
        `WITH claimable AS (
           SELECT id
           FROM attachments
           WHERE status = 'UPLOADED'
           ORDER BY uploaded_at, created_at, id
           LIMIT $1
           FOR UPDATE SKIP LOCKED
         )
         UPDATE attachments attachment
         SET status = 'PROCESSING', processing_started_at = $2,
             processing_attempt_count = attachment.processing_attempt_count + 1,
             updated_at = $2
         FROM claimable
         WHERE attachment.id = claimable.id
         RETURNING attachment.*`,
        [limit, now],
      );
      return result.rows.map(fromRow);
    });
  }

  async recoverStaleProcessing(staleBefore: string, now: string): Promise<number> {
    const result = await this.database.query<{ id: string }>(
      `UPDATE attachments
       SET status = 'UPLOADED', processing_started_at = NULL,
           failure_code = 'PROCESSING_LEASE_EXPIRED', updated_at = $2
       WHERE status = 'PROCESSING' AND processing_started_at <= $1
       RETURNING id`,
      [staleBefore, now],
    );
    return result.rows.length;
  }

  async markAvailable(
    id: string,
    input: AvailableAttachmentInput,
  ): Promise<AttachmentRecord | undefined> {
    const result = await this.database.query<AttachmentRow>(
      `UPDATE attachments
       SET status = 'AVAILABLE', object_key = $2, detected_mime_type = $3,
           normalized_mime_type = $4, normalized_size_bytes = $5,
           width = $6, height = $7, sha256 = $8, available_at = $9,
           failure_code = NULL, updated_at = $9
       WHERE id = $1 AND status = 'PROCESSING'
       RETURNING *`,
      [
        id,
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
    return result.rows[0] ? fromRow(result.rows[0]) : undefined;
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
