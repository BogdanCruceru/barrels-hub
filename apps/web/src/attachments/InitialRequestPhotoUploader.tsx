import type { AttachmentDto, WorkRequestKind } from "@barrels/contracts";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { listRequestAttachments, subscribeReleaseCompatibility, supportsAttachmentDocuments } from "../api";
import { AttachmentUploader } from "./AttachmentUploader";
import {
  disableAttachmentFeatureIfUnavailable,
  markAttachmentFeatureAvailable,
  useAttachmentFeatureAvailability,
} from "./attachment-feature-state";
import { ATTACHMENT_POLL_INTERVAL_MS, requestPhotoLabels } from "./attachment-ui-policy";
import { type LocalUploadItem } from "./attachment-upload-state";

const draftRequestTargetId = "draft-request";
const failedStates = new Set<LocalUploadItem["state"]>([
  "CANCELLED",
  "FAILED",
  "LOCAL_ERROR",
  "REJECTED",
]);

export interface InitialRequestPhotoStatus {
  failed: number;
  pending: number;
  retryable: number;
  selected: number;
  succeeded: number;
}

const emptyStatus: InitialRequestPhotoStatus = {
  failed: 0,
  pending: 0,
  retryable: 0,
  selected: 0,
  succeeded: 0,
};

export function initialRequestPhotoStatus(
  items: readonly LocalUploadItem[],
): InitialRequestPhotoStatus {
  if (items.length === 0) return emptyStatus;
  const succeeded = items.filter((item) => item.state === "AVAILABLE").length;
  const failed = items.filter((item) => failedStates.has(item.state)).length;
  return {
    failed,
    pending: items.length - succeeded - failed,
    retryable: items.filter((item) => item.state === "LOCAL_ERROR" && item.retryAllowed !== false)
      .length,
    selected: items.length,
    succeeded,
  };
}

export function InitialRequestPhotoUploader({
  initialFiles,
  kind,
  onStatusChange,
  requestId,
  token,
}: {
  initialFiles?: readonly File[];
  kind: WorkRequestKind;
  onStatusChange: (status: InitialRequestPhotoStatus) => void;
  requestId?: string;
  token: string;
}): React.JSX.Element {
  const availability = useAttachmentFeatureAvailability();
  const [attachments, setAttachments] = useState<AttachmentDto[]>([]);
  const [items, setItems] = useState<readonly LocalUploadItem[]>([]);
  const status = useMemo(() => initialRequestPhotoStatus(items), [items]);

  const loadAttachments = useCallback(async (): Promise<void> => {
    if (!requestId) return;
    try {
      const loaded = await listRequestAttachments(token, requestId);
      markAttachmentFeatureAvailable();
      setAttachments(loaded);
    } catch (error) {
      disableAttachmentFeatureIfUnavailable(error);
      throw error;
    }
  }, [requestId, token]);

  useEffect(() => onStatusChange(status), [onStatusChange, status]);

  useEffect(() => {
    setAttachments([]);
    if (requestId) void loadAttachments().catch(() => undefined);
  }, [loadAttachments, requestId]);

  const polling = Boolean(requestId) && availability !== "disabled" && items.some(
    item => item.attachmentId && (item.state === "UPLOADED" || item.state === "PROCESSING"),
  );
  useEffect(() => {
    if (!polling) return;
    let active = true;
    let timeout = window.setTimeout(poll, ATTACHMENT_POLL_INTERVAL_MS);
    async function poll() {
      if (navigator.onLine && !document.hidden) await loadAttachments().catch(() => undefined);
      if (active) timeout = window.setTimeout(poll, ATTACHMENT_POLL_INTERVAL_MS);
    }
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [loadAttachments, polling]);

  const documents = useSyncExternalStore(subscribeReleaseCompatibility, supportsAttachmentDocuments);
  const label = documents ? (kind === "PROBLEM_REPORT" ? "Atașamente sesizare" : "Atașamente justificative") : requestPhotoLabels[kind];
  return (
    <section aria-label={label} className="initial-request-photo-uploader">
      <h2>{label}</h2>
      {availability === "disabled" ? (
        <p className="muted" role="status">
          Fotografiile nu sunt disponibile momentan.
        </p>
      ) : (
        <AttachmentUploader
          allowUnknownAvailability
          attachments={attachments}
          initialFiles={initialFiles}
          onLocalItemsChange={setItems}
          preserveSelectedRequestItemsOnTargetChange
          refreshAttachments={loadAttachments}
          requestId={requestId ?? draftRequestTargetId}
          retainTerminalItems
          retryAllLabel={documents ? "Reîncearcă fișierele" : "Reîncearcă fotografiile"}
          startUploads={Boolean(requestId)}
          token={token}
          visible
        />
      )}
    </section>
  );
}
