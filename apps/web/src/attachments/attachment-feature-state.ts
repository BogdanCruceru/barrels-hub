import { useSyncExternalStore } from "react";
import { ApiError } from "../api";

export type AttachmentFeatureAvailability = "disabled" | "enabled" | "unknown";

let availability: AttachmentFeatureAvailability = "unknown";
const listeners = new Set<() => void>();

export function getAttachmentFeatureAvailability(): AttachmentFeatureAvailability {
  return availability;
}

function transitionAttachmentFeatureAvailability(next: AttachmentFeatureAvailability): void {
  if (availability === next || (availability === "disabled" && next === "enabled")) return;
  availability = next;
  for (const listener of listeners) listener();
}

export function markAttachmentFeatureAvailable(): void {
  transitionAttachmentFeatureAvailability("enabled");
}

export function markAttachmentFeatureDisabled(): void {
  transitionAttachmentFeatureAvailability("disabled");
}

export function resetAttachmentFeatureAvailabilityForTests(): void {
  transitionAttachmentFeatureAvailability("unknown");
}

export function isAttachmentsUnavailable(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === 503 &&
    error.stableCode === "attachments_unavailable"
  );
}

export function disableAttachmentFeatureIfUnavailable(error: unknown): boolean {
  if (!isAttachmentsUnavailable(error)) return false;
  markAttachmentFeatureDisabled();
  return true;
}

export function subscribeAttachmentFeatureAvailability(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAttachmentFeatureAvailability(): AttachmentFeatureAvailability {
  return useSyncExternalStore(
    subscribeAttachmentFeatureAvailability,
    getAttachmentFeatureAvailability,
    getAttachmentFeatureAvailability,
  );
}
