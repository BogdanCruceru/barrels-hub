import type { AttachmentDto } from "@barrels/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { listRequestAttachments, listTaskAttachments } from "../api";
import { AttachmentGallery } from "./AttachmentGallery";
import { AttachmentUploader } from "./AttachmentUploader";
import {
  disableAttachmentFeatureIfUnavailable,
  getAttachmentFeatureAvailability,
  markAttachmentFeatureAvailable,
  useAttachmentFeatureAvailability,
} from "./attachment-feature-state";
import {
  AttachmentAutoRefreshController,
  type AttachmentAutoRefreshSnapshot,
  AttachmentRequestFence,
  runFencedAttachmentRequest,
} from "./attachment-panel-lifecycle";
import { hasPendingAttachments } from "./attachment-ui-policy";
import {
  type AttachmentUploadConcurrencyCoordinator,
  createAttachmentUploadConcurrencyCoordinator,
  type LocalUploadItem,
} from "./attachment-upload-state";

interface AttachmentPanelProps {
  allowRequestUpload?: boolean;
  allowTaskProgressUpload?: boolean;
  allowTaskResolutionUpload?: boolean;
  groupByRole?: boolean;
  onTaskUploadPolicyError?: () => Promise<void>;
  targetId: string;
  targetType: "request" | "task";
  token: string;
}

export function AttachmentPanel({
  allowRequestUpload = false,
  allowTaskProgressUpload = false,
  allowTaskResolutionUpload = false,
  groupByRole = false,
  onTaskUploadPolicyError,
  targetId,
  targetType,
  token,
}: AttachmentPanelProps): React.JSX.Element | null {
  const availability = useAttachmentFeatureAvailability();
  const [attachments, setAttachments] = useState<AttachmentDto[]>([]);
  const [error, setError] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [taskProgressLocalItems, setTaskProgressLocalItems] = useState<readonly LocalUploadItem[]>(
    [],
  );
  const [taskResolutionLocalItems, setTaskResolutionLocalItems] = useState<
    readonly LocalUploadItem[]
  >([]);
  const [online, setOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine !== false,
  );
  const [pollingExpired, setPollingExpired] = useState(false);
  const [visible, setVisible] = useState(() =>
    typeof document === "undefined" ? true : document.visibilityState !== "hidden",
  );
  const pollingStartedAt = useRef<number | undefined>(undefined);
  const taskUploadCoordinatorRef = useRef<AttachmentUploadConcurrencyCoordinator | undefined>(
    undefined,
  );
  taskUploadCoordinatorRef.current ??= createAttachmentUploadConcurrencyCoordinator();
  const taskUploadCoordinator = taskUploadCoordinatorRef.current;
  const targetIdentityRef = useRef({ targetId, targetType });
  const loadRef = useRef<() => Promise<void>>(async () => undefined);
  const requestFenceRef = useRef<AttachmentRequestFence | undefined>(undefined);
  requestFenceRef.current ??= new AttachmentRequestFence();
  const requestFence = requestFenceRef.current;
  const lifecycleSnapshotRef = useRef<AttachmentAutoRefreshSnapshot>({
    expanded,
    online,
    pending: false,
    pollingExpired,
    pollingStartedAt: pollingStartedAt.current,
    visible,
  });

  const pending = hasPendingAttachments(attachments);
  lifecycleSnapshotRef.current = {
    expanded,
    online,
    pending,
    pollingExpired,
    pollingStartedAt: pollingStartedAt.current,
    visible,
  };

  const autoRefreshControllerRef = useRef<AttachmentAutoRefreshController | undefined>(undefined);
  autoRefreshControllerRef.current ??= new AttachmentAutoRefreshController({
    expirePolling() {
      lifecycleSnapshotRef.current.pollingExpired = true;
      setPollingExpired(true);
    },
    now: () => Date.now(),
    readOnline: () => navigator.onLine !== false,
    readSnapshot: () => lifecycleSnapshotRef.current,
    readVisible: () => document.visibilityState !== "hidden",
    refresh: () => void loadRef.current(),
    setOnline(nextOnline) {
      lifecycleSnapshotRef.current.online = nextOnline;
      setOnline(nextOnline);
    },
    setVisible(nextVisible) {
      lifecycleSnapshotRef.current.visible = nextVisible;
      setVisible(nextVisible);
    },
  });
  const autoRefreshController = autoRefreshControllerRef.current;

  const load = useCallback(async (): Promise<void> => {
    if (
      getAttachmentFeatureAvailability() === "disabled" ||
      !lifecycleSnapshotRef.current.expanded
    ) {
      return;
    }
    await runFencedAttachmentRequest({
      fence: requestFence,
      isApplicable: () =>
        getAttachmentFeatureAvailability() !== "disabled" && lifecycleSnapshotRef.current.expanded,
      onComplete() {
        setLoaded(true);
        setLoading(false);
      },
      onError(caught) {
        if (!disableAttachmentFeatureIfUnavailable(caught)) {
          setError(true);
        }
      },
      onStart() {
        setLoading(true);
        setError(false);
      },
      onSuccess(next) {
        setAttachments(next);
        markAttachmentFeatureAvailable();
      },
      request: () =>
        targetType === "request"
          ? listRequestAttachments(token, targetId)
          : listTaskAttachments(token, targetId),
    });
  }, [requestFence, targetId, targetType, token]);
  loadRef.current = load;

  useEffect(() => {
    requestFence.mount();
    autoRefreshController.mount(document, window);
    return () => {
      autoRefreshController.unmount();
      requestFence.unmount();
    };
  }, [autoRefreshController, requestFence]);

  useEffect(() => {
    const previousTarget = targetIdentityRef.current;
    targetIdentityRef.current = { targetId, targetType };
    if (previousTarget.targetId === targetId && previousTarget.targetType === targetType) return;
    requestFence.invalidate();
    lifecycleSnapshotRef.current.expanded = false;
    setAttachments([]);
    setError(false);
    setExpanded(false);
    setLoaded(false);
    setPollingExpired(false);
    pollingStartedAt.current = undefined;
    lifecycleSnapshotRef.current.pollingStartedAt = undefined;
  }, [requestFence, targetId, targetType]);

  useEffect(() => {
    if (availability !== "disabled") return;
    requestFence.invalidate();
    setLoading(false);
  }, [availability, requestFence]);

  useEffect(() => {
    if (expanded && !loaded && availability !== "disabled") void load();
  }, [availability, expanded, load, loaded]);

  useEffect(() => {
    if (!pending) {
      pollingStartedAt.current = undefined;
      lifecycleSnapshotRef.current.pollingStartedAt = undefined;
      setPollingExpired(false);
      return;
    }
    pollingStartedAt.current ??= Date.now();
    lifecycleSnapshotRef.current.pollingStartedAt = pollingStartedAt.current;
  }, [pending]);

  const pollingLifecycleKey = `${availability}:${expanded}:${online}:${pending}:${pollingExpired}:${visible}`;
  useEffect(() => {
    if (!pollingLifecycleKey) return;
    autoRefreshController.syncPolling();
  }, [autoRefreshController, pollingLifecycleKey]);

  const hasUploadSurface =
    (allowRequestUpload && targetType === "request") ||
    ((allowTaskProgressUpload || allowTaskResolutionUpload) && targetType === "task");
  if (availability === "disabled" && !hasUploadSurface) return null;

  return (
    <section className="attachment-panel">
      {availability === "disabled" ? (
        <p className="muted" role="status">
          Fotografiile nu sunt disponibile momentan.
        </p>
      ) : (
        <button
          aria-expanded={expanded}
          className="secondary compact attachment-toggle"
          onClick={() => {
            const nextExpanded = !lifecycleSnapshotRef.current.expanded;
            lifecycleSnapshotRef.current.expanded = nextExpanded;
            if (!nextExpanded) {
              requestFence.invalidate();
              setLoading(false);
            } else if (loaded) {
              void load();
            }
            setExpanded(nextExpanded);
          }}
          type="button"
        >
          Fotografii{loaded ? ` (${attachments.length})` : ""}
        </button>
      )}
      {allowRequestUpload && targetType === "request" ? (
        <AttachmentUploader
          attachments={attachments}
          refreshAttachments={load}
          requestId={targetId}
          token={token}
          visible={availability === "enabled" && expanded && loaded}
        />
      ) : null}
      {allowTaskProgressUpload && targetType === "task" ? (
        <AttachmentUploader
          attachmentRole="PROGRESS"
          attachments={attachments}
          concurrencyCoordinator={taskUploadCoordinator}
          key="task-progress"
          onLocalItemsChange={setTaskProgressLocalItems}
          onTaskPolicyError={onTaskUploadPolicyError}
          peerLocalItems={taskResolutionLocalItems}
          refreshAttachments={load}
          taskId={targetId}
          token={token}
          visible={availability === "enabled" && expanded && loaded}
        />
      ) : null}
      {allowTaskResolutionUpload && targetType === "task" ? (
        <AttachmentUploader
          attachmentRole="RESOLUTION"
          attachments={attachments}
          concurrencyCoordinator={taskUploadCoordinator}
          key="task-resolution"
          onLocalItemsChange={setTaskResolutionLocalItems}
          onTaskPolicyError={onTaskUploadPolicyError}
          peerLocalItems={taskProgressLocalItems}
          refreshAttachments={load}
          showCapacity={!allowTaskProgressUpload}
          taskId={targetId}
          token={token}
          visible={availability === "enabled" && expanded && loaded}
        />
      ) : null}
      {availability !== "disabled" && expanded ? (
        <div className="attachment-panel-content">
          {loading && !loaded ? <p aria-live="polite">Se încarcă fotografiile…</p> : null}
          {error ? (
            <div className="attachment-load-error" role="alert">
              <p>Fotografiile nu au putut fi încărcate.</p>
              <button className="secondary compact" onClick={() => void load()} type="button">
                Încearcă din nou
              </button>
            </div>
          ) : null}
          {loaded ? (
            <AttachmentGallery attachments={attachments} groupByRole={groupByRole} token={token} />
          ) : null}
          {pollingExpired ? (
            <div className="attachment-polling-stopped" role="status">
              <span>Actualizarea automată s-a oprit.</span>
              <button className="secondary compact" onClick={() => void load()} type="button">
                Actualizează
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
