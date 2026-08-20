import { createHash } from "node:crypto";
import {
  MAX_NORMALIZED_BYTES,
  MAX_PROCESSING_ATTEMPTS,
  MAX_RAW_BYTES,
} from "./attachment-processing.policy";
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

export function normalizedObjectKey(
  attachmentId: string,
  mediaType: ProcessedImage["canonicalMediaType"],
): string {
  return `objects/${attachmentId}/image.${mediaType === "image/png" ? "png" : "jpg"}`;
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
  ) {}

  async processNext(): Promise<AttachmentProcessingResult> {
    if (this.running) return { outcome: "ALREADY_RUNNING" };
    this.running = true;
    try {
      const claimed = await this.repository.claimForProcessing(
        1,
        this.clock(),
        MAX_PROCESSING_ATTEMPTS,
      );
      const attachment = claimed[0];
      if (!attachment) return { outcome: "IDLE" };
      return await this.processClaim(attachment);
    } finally {
      this.running = false;
    }
  }

  async cleanupNextPending(): Promise<boolean> {
    const cleanup = await this.repository.findPendingStagingCleanup();
    if (!cleanup) return false;
    return this.completeCleanup(cleanup.attachmentId);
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

    let processed: ProcessedImage;
    try {
      processed = await this.imageProcessor.process({
        bytes: rawBytes,
        declaredMediaType: claim.declaredMimeType,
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

    const objectKey = normalizedObjectKey(claim.id, processed.canonicalMediaType);
    const sha256 = createHash("sha256").update(processed.normalizedBytes).digest("hex");
    try {
      await this.storage.writeNormalized(
        objectKey,
        processed.normalizedBytes,
        processed.canonicalMediaType,
      );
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

    const cleanupComplete = await this.completeCleanup(claim.id);
    return {
      attachmentId: claim.id,
      cleanupPending: !cleanupComplete,
      outcome: "AVAILABLE",
    };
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
      const cleanupComplete = await this.completeCleanup(claim.id);
      return {
        attachmentId: claim.id,
        cleanupPending: !cleanupComplete,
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
    failureCode: ImageProcessingErrorCode,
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

    const cleanupComplete = await this.completeCleanup(claim.id);
    return {
      attachmentId: claim.id,
      cleanupPending: !cleanupComplete,
      outcome: "REJECTED",
    };
  }

  private async reconcileRejectedTransition(
    claim: AttachmentRecord,
    failureCode: ImageProcessingErrorCode,
  ): Promise<AttachmentProcessingResult> {
    const current = await this.safeFind(claim.id);
    if (current === null) {
      return { attachmentId: claim.id, outcome: "TRANSITION_UNRESOLVED" };
    }
    if (current?.status === "REJECTED" && current.failureCode === failureCode) {
      const cleanupComplete = await this.completeCleanup(claim.id);
      return {
        attachmentId: claim.id,
        cleanupPending: !cleanupComplete,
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
                this.clock(),
                MAX_PROCESSING_ATTEMPTS,
              )
            : await this.repository.markFailed(
                claim.id,
                claim.processingAttemptCount,
                failureCode,
                this.clock(),
              );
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

  private async completeCleanup(attachmentId: string): Promise<boolean> {
    try {
      const cleanup = await this.repository.findPendingStagingCleanup(attachmentId);
      if (!cleanup) return true;
      await this.storage.deleteKnownStagingObject(cleanup.stagingObjectKey);
      return await this.repository.markStagingCleanupComplete(cleanup.eventId, this.clock());
    } catch {
      return false;
    }
  }

  private async safeFind(id: string): Promise<AttachmentRecord | null | undefined> {
    try {
      return await this.repository.findById(id);
    } catch {
      return null;
    }
  }
}
