import type {
  AttachmentDto,
  AttachmentPurpose,
  AttachmentStatus,
  AuthPrincipal,
  TaskDto,
  WorkRequestDto,
} from "@barrels/contracts";
import { ApiError } from "../api";
import { MAX_REQUEST_ATTACHMENTS } from "./attachment-file-selection";

export {
  MAX_ATTACHMENT_BYTES,
  MAX_REQUEST_ATTACHMENTS,
  declaredMimeTypeForFile,
  fileExtension,
  isHeicOrHeif,
  isPdfSelection,
  sameSelectedFile,
  validateSelectedFile,
  type FileValidationError,
} from "./attachment-file-selection";
export const MAX_CONCURRENT_UPLOADS = 2;

export type TaskUploadRole = "PROGRESS" | "RESOLUTION" | "CONVERSATION";

export interface AttachmentUploadConcurrencyCoordinator {
  release(key: string): void;
  subscribe(listener: () => void): () => void;
  tryAcquire(key: string): boolean;
}

export function createAttachmentUploadConcurrencyCoordinator(): AttachmentUploadConcurrencyCoordinator {
  const active = new Set<string>();
  const listeners = new Set<() => void>();
  return {
    release(key) {
      if (!active.delete(key)) return;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    tryAcquire(key) {
      if (active.has(key)) return true;
      if (active.size >= MAX_CONCURRENT_UPLOADS) return false;
      active.add(key);
      return true;
    },
  };
}

export type LocalUploadState =
  | "SELECTED"
  | "INITIATING"
  | "INITIATED"
  | "UPLOADING"
  | "FINALIZING"
  | "UPLOADED"
  | "PROCESSING"
  | "AVAILABLE"
  | "REJECTED"
  | "FAILED"
  | "CANCELLED"
  | "LOCAL_ERROR";

export type UploadResumeMode = "FINALIZE_FIRST" | "INITIATE";

export interface LocalUploadItem {
  attachmentId?: string;
  clientItemId: string;
  declaredMimeType: string;
  error?: string;
  file: File;
  idempotencyKey: string;
  lifecycleGeneration: number;
  previewObjectUrl?: string;
  progress?: number;
  purpose?: AttachmentPurpose;
  retryAllowed?: boolean;
  role: TaskUploadRole | "REPORT";
  resumeMode: UploadResumeMode;
  state: LocalUploadState;
  targetId: string;
  targetType: "request" | "task";
}

const activeServerStatuses = new Set<AttachmentStatus>([
  "AVAILABLE",
  "FAILED",
  "INITIATED",
  "PROCESSING",
  "UPLOADED",
]);

export function canUploadReportForRequest(
  principal: AuthPrincipal,
  request: WorkRequestDto,
  readOnlyView: boolean,
): boolean {
  return (
    !readOnlyView &&
    principal.userId === request.reporterId &&
    principal.locationIds.includes(request.locationId) &&
    request.status !== "CANCELLED" &&
    request.status !== "CLOSED"
  );
}

const progressUploadStatuses = new Set<TaskDto["status"]>([
  "BLOCKED",
  "IN_PROGRESS",
]);

export function canUploadProgressForTask(principal: AuthPrincipal, task: TaskDto): boolean {
  return (
    principal.userId === task.assigneeId &&
    principal.locationIds.includes(task.locationId) &&
    progressUploadStatuses.has(task.status)
  );
}

export function canUploadResolutionForTask(principal: AuthPrincipal, task: TaskDto): boolean {
  return (
    principal.userId === task.assigneeId &&
    principal.locationIds.includes(task.locationId) &&
    (task.status === "IN_PROGRESS" ||
      (task.status === "RESOLVED" && task.managerDecision !== "CLOSED"))
  );
}

export function canUploadBlockageEvidenceForTask(
  principal: AuthPrincipal,
  task: TaskDto,
): boolean {
  return (
    principal.userId === task.assigneeId &&
    principal.locationIds.includes(task.locationId) &&
    task.status === "BLOCKED"
  );
}

export function canViewSourceReportForTask(principal: AuthPrincipal, task: TaskDto): boolean {
  return (
    principal.userId === task.assigneeId && principal.locationIds.includes(task.locationId)
  );
}

export function isTaskUploadPolicyError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 403 ||
      error.stableCode === "attachment_not_found" ||
      error.stableCode === "attachment_transition_conflict" ||
      error.stableCode === "target_not_found")
  );
}

export function requestAttachmentCapacity(
  attachments: readonly AttachmentDto[],
  localItems: readonly LocalUploadItem[],
): number {
  const serverActiveIds = new Set(
    attachments
      .filter((attachment) => activeServerStatuses.has(attachment.status))
      .map((attachment) => attachment.id),
  );
  const localNotRepresentedByServer = localItems.filter(
    (item) =>
      item.state !== "CANCELLED" &&
      item.state !== "REJECTED" &&
      (!item.attachmentId || !serverActiveIds.has(item.attachmentId)),
  ).length;
  return Math.max(0, MAX_REQUEST_ATTACHMENTS - serverActiveIds.size - localNotRepresentedByServer);
}

export function localStateForAttachment(status: AttachmentStatus): LocalUploadState {
  return status;
}

const safeErrorMessages: Partial<Record<string, string>> = {
  attachment_idempotency_conflict: "Fotografia nu poate relua această încărcare.",
  attachment_limit_reached: "Limita de 10 atașamente a fost atinsă.",
  attachment_pdf_unsupported: "Încărcarea PDF nu este disponibilă momentan.",
  attachment_not_found: "Încărcarea nu mai este disponibilă.",
  attachment_storage_unavailable: "Serviciul de fotografii nu este disponibil momentan.",
  attachment_too_large: "Fotografia depășește limita de 10 MB.",
  attachment_transition_conflict: "Starea fotografiei s-a schimbat. Actualizează lista.",
  invalid_staging_object: "Fișierul încărcat nu este valid.",
  staging_object_missing: "Fișierul trebuie încărcat din nou.",
  target_not_found: "Cererea nu mai permite încărcarea fotografiei.",
};

const safePdfErrorMessages: Partial<Record<string, string>> = {
  ...safeErrorMessages,
  attachment_idempotency_conflict: "Documentul nu poate relua această încărcare.",
  attachment_storage_unavailable: "Serviciul de atașamente nu este disponibil momentan.",
  attachment_too_large: "Documentul depășește limita de 10 MiB.",
  attachment_transition_conflict: "Starea documentului s-a schimbat. Actualizează lista.",
  target_not_found: "Cererea nu mai permite încărcarea documentului.",
};

export function safeAttachmentError(error: unknown, pdf = false): string {
  const subject = pdf ? "Documentul" : "Fotografia";
  if (error instanceof ApiError && error.stableCode) {
    return (pdf ? safePdfErrorMessages : safeErrorMessages)[error.stableCode] ?? subject + " nu a putut fi încărcat" + (pdf ? "." : "ă.");
  }
  return pdf ? "Documentul nu a putut fi încărcat. Verifică rețeaua și încearcă din nou."
    : "Fotografia nu a putut fi încărcată. Verifică rețeaua și încearcă din nou.";
}

export function safeRejectedReason(failureCode: string | undefined): string {
  switch (failureCode) {
    case "INVALID_PDF":
      return "Documentul PDF a fost respins de verificările de siguranță.";
    case "INVALID_IMAGE":
      return "Fișierul nu este o imagine validă.";
    case "UNSUPPORTED_IMAGE_TYPE":
      return "Formatul imaginii nu este acceptat.";
    case "IMAGE_TOO_MANY_PIXELS":
      return "Imaginea depășește limita de 20 MP.";
    case "FILE_TOO_LARGE":
      return "Fotografia depășește limita de 10 MB.";
    default:
      return "Fotografia a fost respinsă de verificările de siguranță.";
  }
}
