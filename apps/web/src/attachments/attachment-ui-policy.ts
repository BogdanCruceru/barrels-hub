import type {
  AttachmentDto,
  AttachmentRole,
  AttachmentStatus,
  WorkRequestKind,
} from "@barrels/contracts";
import type { AttachmentFeatureAvailability } from "./attachment-feature-state";

export const ATTACHMENT_POLL_INTERVAL_MS = 3_000;
export const ATTACHMENT_MAX_POLLING_MS = 20 * 60 * 1_000;

const pendingStatuses = new Set<AttachmentStatus>(["UPLOADED", "PROCESSING"]);

export const attachmentStatusLabels: Record<AttachmentStatus, string> = {
  AVAILABLE: "Disponibilă",
  CANCELLED: "Anulată",
  FAILED: "Procesarea nu a reușit",
  INITIATED: "Încărcare începută",
  PROCESSING: "Se procesează",
  REJECTED: "Fotografie respinsă",
  UPLOADED: "Încărcată, așteaptă procesarea",
};

export const attachmentRoleLabels: Record<AttachmentRole, string> = {
  CONVERSATION: "Conversație",
  PROGRESS: "Progres",
  REPORT: "Fotografii sesizare",
  RESOLUTION: "Dovezi de rezolvare",
};

export const requestPhotoLabels: Record<WorkRequestKind, string> = {
  APPROVAL_REQUEST: "Fotografii justificative",
  PROBLEM_REPORT: "Fotografii sesizare",
  SUGGESTION: "Fotografii sugestie",
};

export type TaskAttachmentCategory = "PROGRESS" | "BLOCKAGE_EVIDENCE" | "RESOLUTION";

export const taskAttachmentCategoryLabels: Record<TaskAttachmentCategory, string> = {
  BLOCKAGE_EVIDENCE: "Justificare blocaj",
  PROGRESS: "Progres",
  RESOLUTION: "Dovezi de rezolvare",
};

export function hasPendingAttachments(attachments: readonly AttachmentDto[]): boolean {
  return attachments.some((attachment) => pendingStatuses.has(attachment.status));
}

export function shouldPollAttachments(input: {
  attachments: readonly AttachmentDto[];
  availability: AttachmentFeatureAvailability;
  expanded: boolean;
  online: boolean;
  pollingExpired: boolean;
  visible: boolean;
}): boolean {
  return (
    input.expanded &&
    input.availability !== "disabled" &&
    input.online &&
    input.visible &&
    !input.pollingExpired &&
    hasPendingAttachments(input.attachments)
  );
}

export function canRefreshSignedDownload(refreshCount: number): boolean {
  return refreshCount < 1;
}

export function attachmentNeedsDownload(attachment: AttachmentDto): boolean {
  return attachment.status === "AVAILABLE";
}

export function groupAttachmentsByRole(
  attachments: readonly AttachmentDto[],
): Array<{ attachments: AttachmentDto[]; role: AttachmentRole }> {
  const roles: AttachmentRole[] = ["REPORT", "PROGRESS", "RESOLUTION", "CONVERSATION"];
  return roles
    .map((role) => ({
      attachments: attachments.filter((attachment) => attachment.role === role),
      role,
    }))
    .filter((group) => group.attachments.length > 0);
}

export function groupTaskAttachmentsByCategory(
  attachments: readonly AttachmentDto[],
): Array<{ attachments: AttachmentDto[]; category: TaskAttachmentCategory }> {
  const categories: TaskAttachmentCategory[] = ["PROGRESS", "BLOCKAGE_EVIDENCE", "RESOLUTION"];
  return categories
    .map((category) => ({
      attachments: attachments.filter((attachment) => {
        if (category === "BLOCKAGE_EVIDENCE") {
          return attachment.role === "PROGRESS" && attachment.purpose === "BLOCKAGE_EVIDENCE";
        }
        if (category === "PROGRESS") {
          return (
            attachment.role === "PROGRESS" &&
            (attachment.purpose === undefined || attachment.purpose === null)
          );
        }
        return attachment.role === "RESOLUTION";
      }),
      category,
    }))
    .filter((group) => group.attachments.length > 0);
}
