import { randomUUID } from "node:crypto";
import {
  type AttachmentDto,
  type AttachmentPurpose,
  type AttachmentRole,
  type AuthPrincipal,
  type InitiateAttachmentResponseDto,
  requestAttachmentInitiationSchema,
  type SignedDownloadResponseDto,
  type TaskBlockageEpisodeDto,
  type TaskDto,
  taskAttachmentInitiationSchema,
  type WorkRequestDto,
} from "@barrels/contracts";
import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Optional,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { safeFilename } from "../communications/pdf-security";
import { canReadConversationPhotos, canWriteConversationPhotos } from "./conversation-photo.policy";
import { AuditService } from "../audit/audit.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { WorkRequestsRepository } from "../work-requests/work-requests.repository";
import {
  ATTACHMENT_DOWNLOAD_TTL_SECONDS,
  ATTACHMENT_UPLOAD_TTL_SECONDS,
  normalizeAttachmentCaption,
  normalizeDeclaredMimeType,
} from "./attachment-api.policy";
import {
  documentObjectKey,
  isCanonicalAttachmentId,
  normalizedObjectKey,
  conversationObjectKey,
  stagingObjectKey,
} from "./attachment-object-keys";
import { MAX_RAW_BYTES } from "./attachment-processing.policy";
import { ATTACHMENT_RUNTIME, type AttachmentRuntime } from "./attachment-runtime.provider";
import {
  AttachmentIdempotencyConflictError,
  AttachmentLimitExceededError,
  type AttachmentRecord,
  AttachmentsRepository,
  type AttachmentTarget,
  AttachmentTargetNotFoundError,
  AttachmentTransitionConflictError,
  toAttachmentDto,
} from "./attachments.repository";
import { ObjectStorageError } from "./object-storage.port";

type EnabledAttachmentRuntime = Extract<AttachmentRuntime, { enabled: true }>;

function stableException(status: HttpStatus, error: string): HttpException {
  return new HttpException({ error }, status);
}

@Injectable()
export class AttachmentsService {
  constructor(
    private readonly audit: AuditService,
    private readonly authorization: AuthorizationService,
    @Inject(ATTACHMENT_RUNTIME) private readonly runtime: AttachmentRuntime,
    private readonly attachments: AttachmentsRepository,
    private readonly workRequests: WorkRequestsRepository,
    @Optional() private readonly config?: ConfigService,
  ) {}

  async initiateForRequest(
    requestId: string,
    rawInput: unknown,
    principal: AuthPrincipal,
  ): Promise<InitiateAttachmentResponseDto> {
    const runtime = this.enabledRuntime();
    this.assertCanonicalId(requestId, "target_not_found");
    const parsed = requestAttachmentInitiationSchema.safeParse(rawInput);
    if (!parsed.success) throw this.validationError(parsed.error.flatten().fieldErrors);
    return this.initiate(
      {
        ...parsed.data,
        role: "REPORT",
        workRequestId: requestId,
      },
      principal,
      runtime,
    );
  }

  async initiateForTask(
    taskId: string,
    rawInput: unknown,
    principal: AuthPrincipal,
  ): Promise<InitiateAttachmentResponseDto> {
    const runtime = this.enabledRuntime();
    this.assertCanonicalId(taskId, "target_not_found");
    const parsed = taskAttachmentInitiationSchema.safeParse(rawInput);
    if (!parsed.success) throw this.validationError(parsed.error.flatten().fieldErrors);
    return this.initiate(
      {
        ...parsed.data,
        taskId,
      },
      principal,
      runtime,
    );
  }

  async finalize(attachmentId: string, principal: AuthPrincipal): Promise<AttachmentDto> {
    const runtime = this.enabledRuntime();
    this.assertCanonicalId(attachmentId, "attachment_not_found");
    const attachment = await this.findOwnedAttachment(attachmentId, principal.userId);
    await this.assertCurrentUploadAuthorization(attachment, principal);

    const expectedStagingKey = this.expectedStagingKey(attachment);
    if (attachment.status === "CANCELLED") {
      throw stableException(HttpStatus.CONFLICT, "attachment_transition_conflict");
    }

    let sizeBytes = attachment.sizeBytes;
    if (attachment.status === "INITIATED") {
      let head: Awaited<ReturnType<EnabledAttachmentRuntime["storage"]["head"]>>;
      try {
        head = await runtime.storage.head(expectedStagingKey);
      } catch {
        throw new ServiceUnavailableException({ error: "attachment_storage_unavailable" });
      }
      if (!head) throw stableException(HttpStatus.CONFLICT, "staging_object_missing");
      if (!Number.isSafeInteger(head.sizeBytes) || head.sizeBytes < 1) {
        throw new BadRequestException({ error: "invalid_staging_object" });
      }
      if (head.sizeBytes > MAX_RAW_BYTES) {
        throw new PayloadTooLargeException({ error: "attachment_too_large" });
      }
      if (attachment.pdfFilename && head.sizeBytes !== attachment.declaredSizeBytes) {
        throw new BadRequestException({ error: "invalid_staging_object" });
      }
      sizeBytes = head.sizeBytes;
    }

    if (sizeBytes === undefined) {
      throw new BadRequestException({ error: "invalid_staging_object" });
    }

    try {
      const saved = await this.attachments.markUploaded(
        attachment.id,
        new Date().toISOString(),
        sizeBytes,
        {
          authorizeTarget: (target) =>
            this.assertTargetAllowsUpload(
              target,
              attachment.role,
              principal,
              false,
              attachment.purpose,
              attachment,
            ),
          expectedUploaderId: principal.userId,
        },
      );
      if (!saved) throw this.notFound("attachment_not_found");
      return toAttachmentDto(saved);
    } catch (error) {
      this.rethrowRepositoryError(error, "attachment_not_found");
    }
  }

  async cancel(attachmentId: string, principal: AuthPrincipal): Promise<AttachmentDto> {
    this.enabledRuntime();
    this.assertCanonicalId(attachmentId, "attachment_not_found");
    try {
      const target = await this.attachments.findById(attachmentId);
      if (target?.role === "CONVERSATION") {
        if (!canWriteConversationPhotos(this.config)) throw this.notFound("attachment_not_found");
        return toAttachmentDto(await this.attachments.cancelConversationDraft(attachmentId,principal.userId));
      }
      const cancelled = await this.attachments.cancel(
        attachmentId,
        new Date().toISOString(),
        principal.userId,
      );
      if (!cancelled) throw this.notFound("attachment_not_found");
      return toAttachmentDto(cancelled);
    } catch (error) {
      this.rethrowRepositoryError(error, "attachment_not_found");
    }
  }

  async listForRequest(requestId: string, principal: AuthPrincipal): Promise<AttachmentDto[]> {
    this.enabledRuntime();
    this.assertCanonicalId(requestId, "target_not_found");
    const request = await this.workRequests.findById(requestId);
    if (!request || !(await this.workRequests.canReadRequest(principal, request))) {
      throw this.notFound("target_not_found");
    }
    return (await this.attachments.listForRequest(requestId))
      .filter((attachment) => attachment.status !== "CANCELLED")
      .map(toAttachmentDto);
  }

  async listForTask(taskId: string, principal: AuthPrincipal, photos = false): Promise<AttachmentDto[]> {
    this.enabledRuntime();
    this.assertCanonicalId(taskId, "target_not_found");
    const task = await this.workRequests.findTaskById(taskId);
    if (!task) throw this.notFound("target_not_found");
    const sourceRequest = await this.workRequests.findById(task.sourceRequestId);
    if (
      !sourceRequest ||
      !(await this.workRequests.canReadTask(principal, task))
    ) {
      throw this.notFound("target_not_found");
    }
    return (photos && canReadConversationPhotos(this.config)
      ? await this.attachments.listArchiveForTask(taskId,principal.userId,true)
      : await this.attachments.listForTask(taskId))
      .filter((attachment) => attachment.status !== "CANCELLED")
      .map(toAttachmentDto);
  }

  async listConversationDrafts(taskId: string, principal: AuthPrincipal): Promise<AttachmentDto[]> {
    this.enabledRuntime();
    this.assertCanonicalId(taskId,"target_not_found");
    if (!canWriteConversationPhotos(this.config) || !(await this.attachments.participant(taskId,principal.userId))) throw this.notFound("target_not_found");
    return (await this.attachments.conversationDrafts(taskId,principal.userId)).map(toAttachmentDto);
  }

  async listTaskBlockageHistory(
    taskId: string,
    principal: AuthPrincipal,
  ): Promise<TaskBlockageEpisodeDto[]> {
    this.assertCanonicalId(taskId, "target_not_found");
    const task = await this.workRequests.findTaskById(taskId);
    const sourceRequest = task ? await this.workRequests.findById(task.sourceRequestId) : undefined;
    if (
      !task ||
      !sourceRequest ||
      !(await this.workRequests.canReadTask(principal, task))
    ) {
      throw this.notFound("target_not_found");
    }

    const notifications = await this.workRequests.listTaskBlockageNotifications(taskId);
    const episodesByTimestamp = new Map<string, TaskBlockageEpisodeDto>();
    for (const notification of notifications) {
      const blockedAt = this.canonicalTimestamp(notification.createdAt);
      const prefix = `${notification.assigneeName} a raportat un blocaj: `;
      if (
        !blockedAt ||
        episodesByTimestamp.has(blockedAt) ||
        !notification.message.startsWith(prefix)
      ) {
        throw new ConflictException({ error: "blockage_history_inconsistent" });
      }
      const reason = notification.message.slice(prefix.length).trim();
      if (!reason) throw new ConflictException({ error: "blockage_history_inconsistent" });
      episodesByTimestamp.set(blockedAt, {
        attachments: [],
        blockedAt,
        id: notification.id,
        reason,
      });
    }

    if (this.runtime.enabled) {
      const blockageAttachments = (await this.attachments.listForTask(taskId)).filter(
        (attachment) =>
          attachment.status !== "CANCELLED" &&
          attachment.role === "PROGRESS" &&
          attachment.purpose === "BLOCKAGE_EVIDENCE",
      );
      for (const attachment of blockageAttachments) {
        const blockedAt = this.canonicalTimestamp(attachment.blockageStartedAt);
        const episode = blockedAt ? episodesByTimestamp.get(blockedAt) : undefined;
        if (!episode) {
          throw new ConflictException({ error: "blockage_history_inconsistent" });
        }
        episode.attachments.push(toAttachmentDto(attachment));
      }
    }

    return [...episodesByTimestamp.values()];
  }

  async listSourceReportForTask(
    taskId: string,
    principal: AuthPrincipal,
  ): Promise<AttachmentDto[]> {
    this.enabledRuntime();
    this.assertCanonicalId(taskId, "target_not_found");
    const { sourceRequest } = await this.sourceReportContext(taskId, principal);
    return (await this.attachments.listReportForRequest(sourceRequest.id))
      .filter(
        (attachment) => attachment.role === "REPORT" && attachment.status !== "CANCELLED",
      )
      .map(toAttachmentDto);
  }

  async createSourceReportDownload(
    taskId: string,
    attachmentId: string,
    principal: AuthPrincipal,
  ): Promise<SignedDownloadResponseDto> {
    const runtime = this.enabledRuntime();
    this.assertCanonicalId(taskId, "target_not_found");
    this.assertCanonicalId(attachmentId, "attachment_not_found");
    const { sourceRequest } = await this.sourceReportContext(taskId, principal);
    const attachment = await this.attachments.findById(attachmentId);
    if (
      !attachment ||
      attachment.workRequestId !== sourceRequest.id ||
      attachment.role !== "REPORT"
    ) {
      throw this.notFound("attachment_not_found");
    }
    return this.issueDownload(attachment, principal, runtime);
  }

  async createDownload(
    attachmentId: string,
    principal: AuthPrincipal,
    thumbnail = false,
  ): Promise<SignedDownloadResponseDto> {
    const runtime = this.enabledRuntime();
    this.assertCanonicalId(attachmentId, "attachment_not_found");
    const attachment = await this.attachments.findById(attachmentId);
    if (!attachment) throw this.notFound("attachment_not_found");
    if (thumbnail && attachment.role !== "CONVERSATION") throw this.notFound("attachment_not_found");
    await this.assertCanReadAttachment(attachment, principal);
    return this.issueDownload(attachment, principal, runtime, thumbnail);
  }

  private async issueDownload(
    attachment: AttachmentRecord,
    principal: AuthPrincipal,
    runtime: EnabledAttachmentRuntime,
    thumbnail = false,
  ): Promise<SignedDownloadResponseDto> {
    if (
      attachment.status !== "AVAILABLE" ||
      !attachment.objectKey ||
      !attachment.normalizedMimeType
    ) {
      throw stableException(HttpStatus.CONFLICT, "attachment_not_available");
    }

    const mediaType = attachment.normalizedMimeType;
    const pdf = mediaType === "application/pdf" && !!attachment.pdfFilename;
    if (thumbnail && pdf) throw this.notFound("attachment_not_found");
    if (!pdf && mediaType !== "image/jpeg" && mediaType !== "image/png") {
      throw stableException(HttpStatus.CONFLICT, "attachment_not_available");
    }
    let expectedObjectKey: string;
    try {
      expectedObjectKey = mediaType === "application/pdf" ? documentObjectKey(attachment.id)
        : attachment.role === "CONVERSATION" ? conversationObjectKey(attachment.id)
        : normalizedObjectKey(attachment.id, attachment.processingAttemptCount, mediaType);
    } catch {
      throw stableException(HttpStatus.CONFLICT, "attachment_not_available");
    }
    if (attachment.objectKey !== expectedObjectKey) {
      throw stableException(HttpStatus.CONFLICT, "attachment_not_available");
    }

    let url: string;
    try {
      ({ url } = await runtime.storage.createSignedDownload(
        thumbnail ? conversationObjectKey(attachment.id,true) : expectedObjectKey,
        ATTACHMENT_DOWNLOAD_TTL_SECONDS,
      ));
    } catch {
      throw new ServiceUnavailableException({ error: "attachment_storage_unavailable" });
    }
    await this.audit.record({
      action: "attachment.download_url_issued",
      actorId: principal.userId,
      metadata: {
        attachmentId: attachment.id,
        purpose: attachment.purpose,
        role: attachment.role,
        status: attachment.status,
        targetId: attachment.workRequestId ?? attachment.taskId,
        targetType: attachment.workRequestId ? "request" : "task",
      },
      resourceId: attachment.id,
      resourceType: "attachment",
    });
    return { expiresInSeconds: ATTACHMENT_DOWNLOAD_TTL_SECONDS, url };
  }

  private async initiate(
    input: {
      caption?: string;
      declaredMimeType?: string;
      declaredSizeBytes: number;
      idempotencyKey: string;
      pdfFilename?: string;
      purpose?: AttachmentPurpose;
      role: AttachmentRole;
      taskId?: string;
      workRequestId?: string;
    },
    principal: AuthPrincipal,
    runtime: EnabledAttachmentRuntime,
  ): Promise<InitiateAttachmentResponseDto> {
    const declaredMimeType = normalizeDeclaredMimeType(input.declaredMimeType);
    if (input.pdfFilename && (declaredMimeType !== "application/pdf" || !this.attachments.supportsDocuments)) {
      throw new BadRequestException({ error: "attachment_pdf_unsupported" });
    }
    const pdfFilename = input.pdfFilename ? safeFilename(input.pdfFilename, "PDF") : undefined;
    const id = randomUUID();
    let upload: InitiateAttachmentResponseDto["upload"];
    const sign = async (record: AttachmentRecord) => {
      const key = this.expectedStagingKey(record);
      if ((record.role === "CONVERSATION" || record.pdfFilename) && Date.parse(record.createdAt) <= Date.now() - 86_400_000) {
        throw this.notFound("attachment_not_found");
      }
      try {
        const signed = record.pdfFilename
          ? await runtime.storage.createSignedUpload(key, record.declaredSizeBytes)
          : await runtime.storage.createSignedUpload(key);
        upload = {expiresInSeconds: ATTACHMENT_UPLOAD_TTL_SECONDS, method: "PUT", url: signed.url};
      } catch { throw new ServiceUnavailableException({ error: "attachment_storage_unavailable" }); }
    };
    try {
      const attachment = await this.attachments.createInitiated({
        authorizeTarget: (target, existing) =>
          this.assertTargetAllowsUpload(
            target,
            input.role,
            principal,
            true,
            input.purpose,
            existing,
          ),
        caption: normalizeAttachmentCaption(input.caption),
        createdAt: new Date().toISOString(),
        declaredMimeType,
        declaredSizeBytes: input.declaredSizeBytes,
        id,
        idempotencyKey: input.idempotencyKey,
        ...(pdfFilename ? { pdfFilename } : {}),
        purpose: input.purpose,
        role: input.role,
        stagingObjectKey: stagingObjectKey(id),
        taskId: input.taskId,
        uploadedByUserId: principal.userId,
        workRequestId: input.workRequestId,
      }, input.role === "CONVERSATION" ? sign : undefined);
      if (attachment.status === "INITIATED" && input.role !== "CONVERSATION") await sign(attachment);
      return { attachment: toAttachmentDto(attachment), ...(upload ? {upload} : {}) };
    } catch (error) {
      this.rethrowRepositoryError(error, "target_not_found");
    }
  }

  private enabledRuntime(): EnabledAttachmentRuntime {
    if (!this.runtime.enabled) {
      throw new ServiceUnavailableException({ error: "attachments_unavailable" });
    }
    return this.runtime;
  }

  private expectedStagingKey(attachment: AttachmentRecord): string {
    let expected: string;
    try {
      expected = stagingObjectKey(attachment.id);
    } catch {
      throw new BadRequestException({ error: "invalid_staging_object" });
    }
    if (attachment.stagingObjectKey !== expected) {
      throw new BadRequestException({ error: "invalid_staging_object" });
    }
    return expected;
  }

  private assertTargetAllowsUpload(
    target: AttachmentTarget,
    role: AttachmentRole,
    principal: AuthPrincipal,
    initiating: boolean,
    purpose?: AttachmentPurpose,
    existing?: AttachmentRecord,
  ): void {
    // The repository checks the current participant under the same Task lock for chat writes.
    if (role === "CONVERSATION") {
      if (!canWriteConversationPhotos(this.config) || target.type !== "task" || purpose) throw new AttachmentTargetNotFoundError();
      return;
    }
    const allowed =
      target.type === "request"
        ? !purpose &&
          role === "REPORT" &&
          this.authorization.canUploadRequestAttachment(principal, target.request)
        : this.taskTargetAllowsUpload(
            target.task,
            role,
            purpose,
            existing,
            principal,
            initiating,
          );
    if (!allowed) {
      throw new AttachmentTargetNotFoundError(
        initiating ? "Targetul nu există." : "Atașamentul nu există.",
      );
    }
  }

  private taskTargetAllowsUpload(
    task: TaskDto,
    role: AttachmentRole,
    purpose: AttachmentPurpose | undefined,
    existing: AttachmentRecord | undefined,
    principal: AuthPrincipal,
    initiating: boolean,
  ): boolean {
    const baseAllowed =
      role !== "REPORT" &&
      this.authorization.canUploadTaskAttachment(principal, task, role);
    if (!baseAllowed || !purpose) return baseAllowed;
    if (purpose !== "BLOCKAGE_EVIDENCE" || role !== "PROGRESS") return false;

    const blockageStartedAt = this.canonicalTimestamp(task.blockedAt);
    if (!existing) return task.status === "BLOCKED" && Boolean(blockageStartedAt);
    if (existing.purpose !== purpose || existing.role !== role) return true;
    if (
      (task.status !== "BLOCKED" && task.status !== "IN_PROGRESS") ||
      !blockageStartedAt ||
      !existing.blockageStartedAt
    ) {
      return false;
    }
    if (existing.blockageStartedAt !== blockageStartedAt) {
      if (!initiating) return false;
      throw new AttachmentIdempotencyConflictError(
        "Cheia de idempotency aparține altui episod de blocaj.",
      );
    }
    return true;
  }

  private async assertCurrentUploadAuthorization(
    attachment: AttachmentRecord,
    principal: AuthPrincipal,
  ): Promise<void> {
    if (attachment.role === "CONVERSATION") {
      if (!canWriteConversationPhotos(this.config) || !attachment.taskId || attachment.conversationMessageId ||
        !(await this.attachments.participant(attachment.taskId,principal.userId))) throw this.notFound("attachment_not_found");
      return;
    }
    if (attachment.workRequestId) {
      const request = await this.workRequests.findById(attachment.workRequestId);
      if (
        !request ||
        attachment.role !== "REPORT" ||
        !this.authorization.canUploadRequestAttachment(principal, request)
      ) {
        throw this.notFound("attachment_not_found");
      }
      return;
    }
    const task = attachment.taskId
      ? await this.workRequests.findTaskById(attachment.taskId)
      : undefined;
    if (
      !task ||
      attachment.role === "REPORT" ||
      !this.taskTargetAllowsUpload(
        task,
        attachment.role,
        attachment.purpose,
        attachment,
        principal,
        false,
      )
    ) {
      throw this.notFound("attachment_not_found");
    }
  }

  private async sourceReportContext(
    taskId: string,
    principal: AuthPrincipal,
  ): Promise<{ sourceRequest: WorkRequestDto; task: TaskDto }> {
    const task = await this.workRequests.findTaskById(taskId);
    if (!task || !(await this.workRequests.canReadTask(principal, task)) || !this.authorization.canReadTaskSourceReport(principal, task)) {
      throw this.notFound("target_not_found");
    }
    const sourceRequest = task.sourceRequestId
      ? await this.workRequests.findById(task.sourceRequestId)
      : undefined;
    if (
      !sourceRequest ||
      sourceRequest.id !== task.sourceRequestId ||
      sourceRequest.locationId !== task.locationId
    ) {
      throw this.notFound("target_not_found");
    }
    return { sourceRequest, task };
  }

  private canonicalTimestamp(value: string | undefined): string | undefined {
    if (!value) return undefined;
    const timestamp = new Date(value);
    return Number.isFinite(timestamp.getTime()) ? timestamp.toISOString() : undefined;
  }

  private async assertCanReadAttachment(
    attachment: AttachmentRecord,
    principal: AuthPrincipal,
  ): Promise<void> {
    if (attachment.role === "CONVERSATION") {
      if (!canReadConversationPhotos(this.config) || !attachment.taskId || !attachment.conversationMessageId ||
          !(await this.attachments.participant(attachment.taskId,principal.userId))) throw this.notFound("attachment_not_found");
      return;
    }
    if (attachment.workRequestId) {
      const request = await this.workRequests.findById(attachment.workRequestId);
      if (!request || !(await this.workRequests.canReadRequest(principal, request))) {
        throw this.notFound("attachment_not_found");
      }
      return;
    }
    const task = attachment.taskId
      ? await this.workRequests.findTaskById(attachment.taskId)
      : undefined;
    const sourceRequest = task ? await this.workRequests.findById(task.sourceRequestId) : undefined;
    if (
      !task ||
      !sourceRequest ||
      !(await this.workRequests.canReadTask(principal, task))
    ) {
      throw this.notFound("attachment_not_found");
    }
  }

  private async findOwnedAttachment(
    attachmentId: string,
    userId: string,
  ): Promise<AttachmentRecord> {
    const attachment = await this.attachments.findById(attachmentId);
    if (!attachment || attachment.uploadedByUserId !== userId) {
      throw this.notFound("attachment_not_found");
    }
    return attachment;
  }

  private validationError(fields: Record<string, string[] | undefined>): BadRequestException {
    return new BadRequestException({ error: "validation_failed", fields });
  }

  private notFound(error: "attachment_not_found" | "target_not_found"): NotFoundException {
    return new NotFoundException({ error });
  }

  private assertCanonicalId(
    value: string,
    error: "attachment_not_found" | "target_not_found",
  ): void {
    if (!isCanonicalAttachmentId(value)) throw this.notFound(error);
  }

  private rethrowRepositoryError(
    error: unknown,
    notFoundCode: "attachment_not_found" | "target_not_found",
  ): never {
    if (error instanceof HttpException) throw error;
    if (error instanceof AttachmentTargetNotFoundError) throw this.notFound(notFoundCode);
    if (error instanceof AttachmentLimitExceededError) {
      throw new ConflictException({ error: "attachment_limit_reached" });
    }
    if (error instanceof AttachmentIdempotencyConflictError) {
      throw new ConflictException({ error: "attachment_idempotency_conflict" });
    }
    if (error instanceof AttachmentTransitionConflictError) {
      throw new ConflictException({ error: "attachment_transition_conflict" });
    }
    if (error instanceof ObjectStorageError) {
      throw new ServiceUnavailableException({ error: "attachment_storage_unavailable" });
    }
    throw error;
  }
}
