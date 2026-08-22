import { useSyncExternalStore } from "react";
import { ApiError } from "../api";

export type AttachmentFeatureAvailability = "disabled" | "enabled" | "unknown";

let availability: AttachmentFeatureAvailability = "unknown";
const listeners = new Set<() => void>();

export function getAttachmentFeatureAvailability(): AttachmentFeatureAvailability {
  return availability;
}

export function setAttachmentFeatureAvailability(
  next: AttachmentFeatureAvailability,
): void {
  if (availability === next) return;
  availability = next;
  for (const listener of listeners) listener();
}

export function isAttachmentsUnavailable(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === 503 &&
    error.stableCode === "attachments_unavailable"
  );
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAttachmentFeatureAvailability(): AttachmentFeatureAvailability {
  return useSyncExternalStore(
    subscribe,
    getAttachmentFeatureAvailability,
    getAttachmentFeatureAvailability,
  );
}
