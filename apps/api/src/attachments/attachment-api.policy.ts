import type { AttachmentRole, TaskDto, WorkRequestDto } from "@barrels/contracts";

export const ATTACHMENT_UPLOAD_TTL_SECONDS = 600 as const;
export const ATTACHMENT_DOWNLOAD_TTL_SECONDS = 60 as const;
export const CANCELLED_STAGING_CLEANUP_DELAY_SECONDS = ATTACHMENT_UPLOAD_TTL_SECONDS + 10;

const requestUploadDeniedStatuses = new Set<WorkRequestDto["status"]>(["CANCELLED", "CLOSED"]);
const taskProgressStatuses = new Set<TaskDto["status"]>([
  "ASSIGNED",
  "ACKNOWLEDGED",
  "IN_PROGRESS",
  "BLOCKED",
]);

export function requestAllowsAttachmentUpload(request: WorkRequestDto): boolean {
  return !requestUploadDeniedStatuses.has(request.status);
}

export function taskAllowsAttachmentUpload(task: TaskDto, role: AttachmentRole): boolean {
  if (role === "PROGRESS") return taskProgressStatuses.has(task.status);
  if (role !== "RESOLUTION") return false;
  return (
    task.status === "IN_PROGRESS" ||
    (task.status === "RESOLVED" && task.managerDecision !== "CLOSED")
  );
}

export function normalizeDeclaredMimeType(value: string | undefined): string {
  const normalized = value?.trim().toLowerCase();
  return normalized || "application/octet-stream";
}

export function normalizeAttachmentCaption(value: string | undefined): string | undefined {
  const normalized = value?.trim();
  return normalized || undefined;
}
