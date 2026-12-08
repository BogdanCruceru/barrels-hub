import { createHash } from "node:crypto";
import { UnprocessableEntityException } from "@nestjs/common";
import { validatePdf } from "../communications/pdf-security";
import { conversationObjectKey, documentObjectKey, normalizedObjectKey } from "./attachment-object-keys";
import {
  MAX_NORMALIZED_BYTES,
  MAX_PROCESSING_ATTEMPTS,
  MAX_RAW_BYTES,
  PROCESSING_STALE_AFTER_SECONDS,
} from "./attachment-processing.policy";

export { normalizedObjectKey } from "./attachment-object-keys";

import {
  type AttachmentRecord,
  type AttachmentsRepository,
  type AvailableAttachmentInput,
  matchesAvailable,
} from "./attachments.repository";
import {
  ImageProcessingError,
  type ImageProcessingErrorCode,
  type ImageProcessorPort,
  type ProcessedImage,
} from "./image-processor.port";
import { ObjectReadLimitExceededError, type ObjectStoragePort } from "./object-storage.port";

const permanentProcessingErrors = new Set<ImageProcessingErrorCode>([
  "FILE_TOO_LARGE",
  "UNSUPPORTED_IMAGE_TYPE",
  "INVALID_IMAGE",
  "IMAGE_TOO_MANY_PIXELS",
]);

export type AttachmentProcessingOutcome =
  | "ALREADY_RUNNING"
  | "AVAILABLE"
  | "FAILED"
  | "IDLE"
  | "INVARIANT_CONFLICT"
  | "REJECTED"
  | "RETRY_SCHEDULED"
  | "STALE"
  | "TRANSITION_UNRESOLVED";

export interface AttachmentProcessingResult {
  attachmentId?: string;
  cleanupPending?: boolean;
  outcome: AttachmentProcessingOutcome;
}

function sameAttempt(record: AttachmentRecord | undefined, claim: AttachmentRecord): boolean {
  return (
    record?.status === "PROCESSING" &&
    record.processingAttemptCount === claim.processingAttemptCount
  );
}

export class AttachmentProcessingService {
  private running = false;

  constructor(
    private readonly repository: AttachmentsRepository,
    private readonly storage: ObjectStoragePort,
    private readonly imageProcessor: ImageProcessorPort,
    private readonly clock: () => string = () => new Date().toISOString(),
    private readonly includeConversation = true,
  ) {}

  async assertRuntimeReady(): Promise<void> {
    await this.repository.assertSchemaVersion9();
  }

  async recoverStaleProcessing(): Promise<{ failed: number; released: number }> {
    return this.repository.recoverStaleProcessing(
      PROCESSING_STALE_AFTER_SECONDS,
      MAX_PROCESSING_ATTEMPTS, this.includeConversation,
    );
  }

  async processNext(): Promise<AttachmentProcessingResult> {
    if (this.running) return { outcome: "ALREADY_RUNNING" };
    this.running = true;
    try {
      const claimed = await this.repository.claimForProcessing(1, MAX_PROCESSING_ATTEMPTS, this.includeConversation);
      const attachment = claimed[0];
      if (!attachment) return { outcome: "IDLE" };
      return await this.processClaim(attachment);
    } finally {
      this.running = false;
    }
  }

  private async processClaim(claim: AttachmentRecord): Promise<AttachmentProcessingResult> {
    let rawBytes: Uint8Array;
    try {
      rawBytes = await this.storage.read(claim.stagingObjectKey, { maxBytes: MAX_RAW_BYTES });
    } catch (error) {
      if (error instanceof ObjectReadLimitExceededError) {
        return this.reject(claim, "FILE_TOO_LARGE");
      }
      return this.handleTransient(claim, "STAGING_READ_FAILED");
    }

    if (claim.pdfFilename) return this.processDocument(claim, rawBytes);

    // A signed PUT may overwrite staging after finalize. Size fencing detects any
    // mutation that changes the finalized byte count before full image decoding.
    // A same-size overwrite remains possible until expiry; all resulting bytes still
    // pass through the complete image validation and normalization pipeline.
    if (claim.sizeBytes === undefined || rawBytes.byteLength !== claim.sizeBytes) {
      return this.reject(claim, "INVALID_IMAGE");
    }

    let processed: ProcessedImage;
    try {
      processed = await this.imageProcessor.process({
        bytes: rawBytes,
        declaredMediaType: claim.declaredMimeType,
        ...(claim.role === "CONVERSATION" ? {thumbnail:true} : {}),
      });
    } catch (error) {
      if (error instanceof ImageProcessingError && permanentProcessingErrors.has(error.code)) {
        return this.reject(claim, error.code);
      }
      const failureCode =
        error instanceof ImageProcessingError ? error.code : "IMAGE_PROCESSING_FAILED";
      return this.handleTransient(claim, failureCode);
    }

    const normalizedSizeBytes = processed.normalizedBytes.byteLength;
    if (normalizedSizeBytes > MAX_NORMALIZED_BYTES) {
      return this.reject(claim, "FILE_TOO_LARGE");
    }
    if (normalizedSizeBytes === 0 || normalizedSizeBytes !== processed.sizeBytes) {
      return this.handleTransient(claim, "IMAGE_PROCESSING_FAILED");
    }

    const conversation = claim.role === "CONVERSATION";
    const objectKey = conversation ? conversationObjectKey(claim.id) : normalizedObjectKey(
      claim.id,
      claim.processingAttemptCount,
      processed.canonicalMediaType,
    );
    const sha256 = createHash("sha256").update(processed.normalizedBytes).digest("hex");
    try {
      if (conversation) {
        const thumbnail = processed.thumbnail;
        if (!thumbnail?.byteLength || thumbnail.byteLength > 12*1024) throw new Error("INVALID_THUMBNAIL");
        const written = await this.repository.withConversationProcessingClaim(claim, async () => {
          await this.storage.writeNormalized(objectKey,processed.normalizedBytes,processed.canonicalMediaType);
          await this.storage.writeNormalized(conversationObjectKey(claim.id,true),thumbnail,"image/jpeg");
        });
        if (!written) return {attachmentId:claim.id,outcome:"STALE"};
      } else {
        await this.storage.writeNormalized(objectKey,processed.normalizedBytes,processed.canonicalMediaType);
      }
    } catch {
      return this.handleTransient(claim, "NORMALIZED_WRITE_FAILED");
    }

    const available: AvailableAttachmentInput = {
      availableAt: this.clock(),
      detectedMimeType: processed.detectedMediaType,
      height: processed.height,
      normalizedMimeType: processed.canonicalMediaType,
      normalizedSizeBytes,
      objectKey,
      sha256,
      width: processed.width,
    };
    try {
      const saved = await this.repository.markAvailable(
        claim.id,
        claim.processingAttemptCount,
        available,
      );
      if (!saved) return this.reconcileAvailableTransition(claim, available);
    } catch {
      return this.reconcileAvailableTransition(claim, available);
    }

    return {
      attachmentId: claim.id,
      cleanupPending: true,
      outcome: "AVAILABLE",
    };
  }

  private async processDocument(claim: AttachmentRecord, raw: Uint8Array): Promise<AttachmentProcessingResult> {
    if (raw.byteLength !== claim.sizeBytes || raw.byteLength !== claim.declaredSizeBytes) {
      return this.reject(claim, "INVALID_PDF");
    }

    try {
      await validatePdf(raw);
    } catch (error) {
      return error instanceof UnprocessableEntityException
        ? this.reject(claim, "INVALID_PDF")
        : this.handleTransient(claim, "PDF_VALIDATION_UNAVAILABLE");
    }

    const available: AvailableAttachmentInput = {
      availableAt: this.clock(),
      detectedMimeType: "application/pdf",
      normalizedMimeType: "application/pdf",
      normalizedSizeBytes: raw.byteLength,
      objectKey: documentObjectKey(claim.id),
      sha256: createHash("sha256").update(raw).digest("hex"),
    };
    try {
      const saved = await this.repository.markAvailable(claim.id, claim.processingAttemptCount, available,
        () => this.storage.writeNormalized(available.objectKey, raw, available.normalizedMimeType));
      if (saved) return { attachmentId: claim.id, cleanupPending: true, outcome: "AVAILABLE" };
    } catch {
      return this.reconcileAvailableTransition(claim, available);
    }
    return this.reconcileAvailableTransition(claim, available);
  }

  private async reconcileAvailableTransition(
    claim: AttachmentRecord,
    input: AvailableAttachmentInput,
  ): Promise<AttachmentProcessingResult> {
    const current = await this.safeFind(claim.id);
    if (current === null) {
      return { attachmentId: claim.id, outcome: "TRANSITION_UNRESOLVED" };
    }
    if (current && matchesAvailable(current, input)) {
      return {
        attachmentId: claim.id,
        cleanupPending: true,
        outcome: "AVAILABLE",
      };
    }
    if (current?.status === "AVAILABLE") {
      return { attachmentId: claim.id, outcome: "INVARIANT_CONFLICT" };
    }
    if (sameAttempt(current, claim)) {
      return this.handleTransient(claim, "AVAILABLE_TRANSITION_FAILED");
    }
    return { attachmentId: claim.id, outcome: "STALE" };
  }

  private async reject(
    claim: AttachmentRecord,
    failureCode: ImageProcessingErrorCode | "INVALID_PDF",
  ): Promise<AttachmentProcessingResult> {
    try {
      const saved = await this.repository.markRejected(
        claim.id,
        claim.processingAttemptCount,
        failureCode,
        this.clock(),
      );
      if (!saved) return this.reconcileRejectedTransition(claim, failureCode);
    } catch {
      return this.reconcileRejectedTransition(claim, failureCode);
    }

    return {
      attachmentId: claim.id,
      cleanupPending: true,
      outcome: "REJECTED",
    };
  }

  private async reconcileRejectedTransition(
    claim: AttachmentRecord,
    failureCode: ImageProcessingErrorCode | "INVALID_PDF",
  ): Promise<AttachmentProcessingResult> {
    const current = await this.safeFind(claim.id);
    if (current === null) {
      return { attachmentId: claim.id, outcome: "TRANSITION_UNRESOLVED" };
    }
    if (current?.status === "REJECTED" && current.failureCode === failureCode) {
      return {
        attachmentId: claim.id,
        cleanupPending: true,
        outcome: "REJECTED",
      };
    }
    if (sameAttempt(current, claim)) {
      return this.handleTransient(claim, "REJECTED_TRANSITION_FAILED");
    }
    return { attachmentId: claim.id, outcome: "STALE" };
  }

  private async handleTransient(
    claim: AttachmentRecord,
    failureCode: string,
  ): Promise<AttachmentProcessingResult> {
    const targetStatus =
      claim.processingAttemptCount < MAX_PROCESSING_ATTEMPTS ? "UPLOADED" : "FAILED";

    for (let transitionTry = 0; transitionTry < 2; transitionTry += 1) {
      try {
        const saved =
          targetStatus === "UPLOADED"
            ? await this.repository.releaseForRetry(
                claim.id,
                claim.processingAttemptCount,
                failureCode,
                MAX_PROCESSING_ATTEMPTS,
              )
            : await this.repository.markFailed(claim.id, claim.processingAttemptCount, failureCode);
        if (saved) {
          return {
            attachmentId: claim.id,
            outcome: targetStatus === "UPLOADED" ? "RETRY_SCHEDULED" : "FAILED",
          };
        }
      } catch {
        // A database error may have happened before or after commit; reconcile below.
      }

      const current = await this.safeFind(claim.id);
      if (current === null) {
        return { attachmentId: claim.id, outcome: "TRANSITION_UNRESOLVED" };
      }
      if (
        current?.status === targetStatus &&
        current.processingAttemptCount === claim.processingAttemptCount &&
        current.failureCode === failureCode
      ) {
        return {
          attachmentId: claim.id,
          outcome: targetStatus === "UPLOADED" ? "RETRY_SCHEDULED" : "FAILED",
        };
      }
      if (!sameAttempt(current, claim)) {
        return { attachmentId: claim.id, outcome: "STALE" };
      }
    }

    return { attachmentId: claim.id, outcome: "TRANSITION_UNRESOLVED" };
  }

  private async safeFind(id: string): Promise<AttachmentRecord | null | undefined> {
    try {
      return await this.repository.findById(id);
    } catch {
      return null;
    }
  }
}
