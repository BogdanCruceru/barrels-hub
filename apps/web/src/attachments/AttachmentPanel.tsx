import type { AttachmentDto } from "@barrels/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  getTaskSourceReportAttachmentDownload,
  listRequestAttachments,
  listTaskAttachments,
  listTaskSourceReportAttachments,
} from "../api";
import { AttachmentGallery, type AttachmentDownloadResolver } from "./AttachmentGallery";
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
import { groupTaskAttachmentsByCategory, hasPendingAttachments } from "./attachment-ui-policy";
import {
  type AttachmentUploadConcurrencyCoordinator,
  createAttachmentUploadConcurrencyCoordinator,
  type LocalUploadItem,
} from "./attachment-upload-state";

interface AttachmentPanelProps {
  allowRequestUpload?: boolean;
  allowTaskBlockageUpload?: boolean;
  allowTaskProgressUpload?: boolean;
  allowTaskResolutionUpload?: boolean;
  allowTaskSourceReportRead?: boolean;
  allowTaskUploadLifecycleContinuation?: boolean;
  groupByRole?: boolean;
  onTaskUploadPolicyError?: () => Promise<void>;
  targetId: string;
  targetType: "request" | "task";
  token: string;
}

export function AttachmentPanel({
  allowRequestUpload = false,
  allowTaskBlockageUpload = false,
  allowTaskProgressUpload = false,
  allowTaskResolutionUpload = false,
  allowTaskSourceReportRead = false,
  allowTaskUploadLifecycleContinuation = false,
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
  const [taskBlockageLocalItems, setTaskBlockageLocalItems] = useState<readonly LocalUploadItem[]>(
    [],
  );
  const [taskResolutionLocalItems, setTaskResolutionLocalItems] = useState<
    readonly LocalUploadItem[]
  >([]);
  const [sourceReportAttachments, setSourceReportAttachments] = useState<AttachmentDto[]>([]);
  const [sourceReportError, setSourceReportError] = useState(false);
  const [sourceReportLoaded, setSourceReportLoaded] = useState(false);
  const [sourceReportLoading, setSourceReportLoading] = useState(false);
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
  const sourceReportFenceRef = useRef<AttachmentRequestFence | undefined>(undefined);
  sourceReportFenceRef.current ??= new AttachmentRequestFence();
  const sourceReportFence = sourceReportFenceRef.current;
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

  const loadSourceReport = useCallback(async (): Promise<void> => {
    if (
      targetType !== "task" ||
      !allowTaskSourceReportRead ||
      getAttachmentFeatureAvailability() === "disabled" ||
      !lifecycleSnapshotRef.current.expanded
    ) {
      return;
    }
    await runFencedAttachmentRequest({
      fence: sourceReportFence,
      isApplicable: () =>
        targetType === "task" &&
        allowTaskSourceReportRead &&
        getAttachmentFeatureAvailability() !== "disabled" &&
        lifecycleSnapshotRef.current.expanded,
      onComplete() {
        setSourceReportLoaded(true);
        setSourceReportLoading(false);
      },
      onError(caught) {
        if (!disableAttachmentFeatureIfUnavailable(caught)) setSourceReportError(true);
      },
      onStart() {
        setSourceReportLoading(true);
        setSourceReportError(false);
      },
      onSuccess(next) {
        setSourceReportAttachments(next);
        markAttachmentFeatureAvailable();
      },
      request: () => listTaskSourceReportAttachments(token, targetId),
    });
  }, [allowTaskSourceReportRead, sourceReportFence, targetId, targetType, token]);

  const sourceReportDownloadResolver = useCallback<AttachmentDownloadResolver>(
    (requestToken, attachmentId) =>
      getTaskSourceReportAttachmentDownload(requestToken, targetId, attachmentId),
    [targetId],
  );

  useEffect(() => {
    requestFence.mount();
    sourceReportFence.mount();
    autoRefreshController.mount(document, window);
    return () => {
      autoRefreshController.unmount();
      requestFence.unmount();
      sourceReportFence.unmount();
    };
  }, [autoRefreshController, requestFence, sourceReportFence]);

  useEffect(() => {
    const previousTarget = targetIdentityRef.current;
    targetIdentityRef.current = { targetId, targetType };
    if (previousTarget.targetId === targetId && previousTarget.targetType === targetType) return;
    requestFence.invalidate();
    sourceReportFence.invalidate();
    lifecycleSnapshotRef.current.expanded = false;
    setAttachments([]);
    setError(false);
    setExpanded(false);
    setLoaded(false);
    setSourceReportAttachments([]);
    setSourceReportError(false);
    setSourceReportLoaded(false);
    setSourceReportLoading(false);
    setPollingExpired(false);
    pollingStartedAt.current = undefined;
    lifecycleSnapshotRef.current.pollingStartedAt = undefined;
  }, [requestFence, sourceReportFence, targetId, targetType]);

  useEffect(() => {
    if (allowTaskSourceReportRead && targetType === "task") return;
    sourceReportFence.invalidate();
    setSourceReportAttachments([]);
    setSourceReportError(false);
    setSourceReportLoaded(false);
    setSourceReportLoading(false);
  }, [allowTaskSourceReportRead, sourceReportFence, targetType]);

  useEffect(() => {
    if (availability !== "disabled") return;
    requestFence.invalidate();
    sourceReportFence.invalidate();
    setLoading(false);
    setSourceReportLoading(false);
  }, [availability, requestFence, sourceReportFence]);

  useEffect(() => {
    if (expanded && !loaded && availability !== "disabled") void load();
  }, [availability, expanded, load, loaded]);

  useEffect(() => {
    if (
      expanded &&
      targetType === "task" &&
      allowTaskSourceReportRead &&
      !sourceReportLoaded &&
      availability !== "disabled"
    ) {
      void loadSourceReport();
    }
  }, [
    allowTaskSourceReportRead,
    availability,
    expanded,
    loadSourceReport,
    sourceReportLoaded,
    targetType,
  ]);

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

  const taskAttachmentGroups =
    targetType === "task" ? groupTaskAttachmentsByCategory(attachments) : [];
  const taskProgressAttachments =
    taskAttachmentGroups.find((group) => group.category === "PROGRESS")?.attachments ?? [];
  const taskBlockageAttachments =
    taskAttachmentGroups.find((group) => group.category === "BLOCKAGE_EVIDENCE")?.attachments ?? [];
  const taskResolutionAttachments =
    taskAttachmentGroups.find((group) => group.category === "RESOLUTION")?.attachments ?? [];

  const hasUploadSurface =
    (allowRequestUpload && targetType === "request") ||
    ((allowTaskBlockageUpload || allowTaskProgressUpload || allowTaskResolutionUpload) &&
      targetType === "task");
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
              sourceReportFence.invalidate();
              setLoading(false);
              setSourceReportLoading(false);
            } else if (loaded) {
              void load();
              if (sourceReportLoaded && allowTaskSourceReportRead && targetType === "task") {
                void loadSourceReport();
              }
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
      {(allowTaskProgressUpload || taskProgressAttachments.length > 0) && targetType === "task" ? (
        <AttachmentUploader
          allowNewSelection={allowTaskProgressUpload}
          attachmentRole="PROGRESS"
          attachments={attachments}
          concurrencyCoordinator={taskUploadCoordinator}
          contextualAttachments={taskProgressAttachments}
          key="task-progress"
          onLocalItemsChange={setTaskProgressLocalItems}
          onTaskPolicyError={onTaskUploadPolicyError}
          peerLocalItems={[...taskBlockageLocalItems, ...taskResolutionLocalItems]}
          refreshAttachments={load}
          taskId={targetId}
          token={token}
          visible={availability === "enabled" && expanded && loaded}
        />
      ) : null}
      {(allowTaskBlockageUpload ||
        taskBlockageAttachments.length > 0 ||
        (allowTaskUploadLifecycleContinuation && taskBlockageLocalItems.length > 0)) &&
      targetType === "task" ? (
        <AttachmentUploader
          allowNewSelection={allowTaskBlockageUpload}
          attachmentPurpose="BLOCKAGE_EVIDENCE"
          attachmentRole="PROGRESS"
          attachments={attachments}
          concurrencyCoordinator={taskUploadCoordinator}
          contextualAttachments={taskBlockageAttachments}
          key="task-blockage"
          onLocalItemsChange={setTaskBlockageLocalItems}
          onTaskPolicyError={onTaskUploadPolicyError}
          peerLocalItems={[...taskProgressLocalItems, ...taskResolutionLocalItems]}
          refreshAttachments={load}
          showCapacity={!allowTaskProgressUpload}
          taskId={targetId}
          token={token}
          visible={availability === "enabled" && expanded && loaded}
        />
      ) : null}
      {(allowTaskResolutionUpload || taskResolutionAttachments.length > 0) &&
      targetType === "task" ? (
        <AttachmentUploader
          allowNewSelection={allowTaskResolutionUpload}
          attachmentRole="RESOLUTION"
          attachments={attachments}
          concurrencyCoordinator={taskUploadCoordinator}
          contextualAttachments={taskResolutionAttachments}
          key="task-resolution"
          onLocalItemsChange={setTaskResolutionLocalItems}
          onTaskPolicyError={onTaskUploadPolicyError}
          peerLocalItems={[...taskProgressLocalItems, ...taskBlockageLocalItems]}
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
          {targetType === "task" && allowTaskSourceReportRead ? (
            <section className="attachment-role-group task-source-report-attachments">
              <h4>Fotografii sesizare</h4>
              {sourceReportLoading && !sourceReportLoaded ? (
                <p aria-live="polite">Se încarcă fotografiile sesizării…</p>
              ) : null}
              {sourceReportError ? (
                <p className="muted" role="status">
                  Fotografiile sesizării nu sunt disponibile momentan.
                </p>
              ) : null}
              {sourceReportLoaded && !sourceReportError ? (
                <AttachmentGallery
                  attachments={sourceReportAttachments}
                  downloadResolver={sourceReportDownloadResolver}
                  downloadScope={`task-source-report:${targetId}`}
                  token={token}
                />
              ) : null}
            </section>
          ) : null}
          {loaded && targetType === "request" ? (
            <AttachmentGallery
              attachments={attachments}
              groupByRole={groupByRole}
              token={token}
            />
          ) : null}
          {loaded &&
          targetType === "task" &&
          !allowTaskSourceReportRead &&
          attachments.length === 0 ? (
            <p className="attachment-empty">Nu există fotografii.</p>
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
