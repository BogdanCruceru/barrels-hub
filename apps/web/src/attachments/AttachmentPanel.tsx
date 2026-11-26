import type { AttachmentDto, TaskBlockageEpisodeDto } from "@barrels/contracts";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  getTaskSourceReportAttachmentDownload,
  listRequestAttachments,
  listTaskAttachments,
  listTaskBlockageHistory,
  listTaskSourceReportAttachments,
} from "../api";
import { type AttachmentDownloadResolver, AttachmentGallery } from "./AttachmentGallery";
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
  promoteTaskBlockagePanel?: boolean;
  requestPhotoLabel?: string;
  taskPhotoLabel?: string;
  taskBlockageAction?: ReactNode;
  taskBlockedAt?: string;
  taskBlockReason?: string;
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
  promoteTaskBlockagePanel = false,
  requestPhotoLabel = "Fotografii sesizare",
  taskPhotoLabel = "Fotografii",
  taskBlockageAction,
  taskBlockedAt,
  taskBlockReason,
  targetId,
  targetType,
  token,
}: AttachmentPanelProps): React.JSX.Element | null {
  const availability = useAttachmentFeatureAvailability();
  const [attachments, setAttachments] = useState<AttachmentDto[]>([]);
  const [blockageHistory, setBlockageHistory] = useState<TaskBlockageEpisodeDto[]>([]);
  const [blockageHistoryError, setBlockageHistoryError] = useState(false);
  const [blockageHistoryLoaded, setBlockageHistoryLoaded] = useState(false);
  const [blockageHistoryLoading, setBlockageHistoryLoading] = useState(false);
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
  const [sourceDenied,setSourceDenied]=useState(false);
  const [sourceReportLoaded, setSourceReportLoaded] = useState(false);
  const [sourceReportLoading, setSourceReportLoading] = useState(false);
  const [online, setOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine !== false,
  );
  const [pollingExpired, setPollingExpired] = useState(false);
  const [visible, setVisible] = useState(() =>
    typeof document === "undefined" ? true : document.visibilityState !== "hidden",
  );
  const attachmentContextActive =
    expanded || (promoteTaskBlockagePanel && targetType === "task");
  const pollingStartedAt = useRef<number | undefined>(undefined);
  const taskUploadCoordinatorRef = useRef<AttachmentUploadConcurrencyCoordinator | undefined>(
    undefined,
  );
  taskUploadCoordinatorRef.current ??= createAttachmentUploadConcurrencyCoordinator();
  const taskUploadCoordinator = taskUploadCoordinatorRef.current;
  const targetIdentityRef = useRef({ targetId, targetType });
  const taskBlockedAtRef = useRef(taskBlockedAt);
  const loadRef = useRef<() => Promise<void>>(async () => undefined);
  const requestFenceRef = useRef<AttachmentRequestFence | undefined>(undefined);
  requestFenceRef.current ??= new AttachmentRequestFence();
  const requestFence = requestFenceRef.current;
  const blockageHistoryFenceRef = useRef<AttachmentRequestFence | undefined>(undefined);
  blockageHistoryFenceRef.current ??= new AttachmentRequestFence();
  const blockageHistoryFence = blockageHistoryFenceRef.current;
  const sourceReportFenceRef = useRef<AttachmentRequestFence | undefined>(undefined);
  sourceReportFenceRef.current ??= new AttachmentRequestFence();
  const sourceReportFence = sourceReportFenceRef.current;
  const lifecycleSnapshotRef = useRef<AttachmentAutoRefreshSnapshot>({
    expanded: attachmentContextActive,
    online,
    pending: false,
    pollingExpired,
    pollingStartedAt: pollingStartedAt.current,
    visible,
  });

  const pending = hasPendingAttachments(attachments);
  lifecycleSnapshotRef.current = {
    expanded: attachmentContextActive,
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
      (targetType !== "task" && !lifecycleSnapshotRef.current.expanded)
    ) {
      return;
    }
    await runFencedAttachmentRequest({
      fence: requestFence,
      isApplicable: () =>
        getAttachmentFeatureAvailability() !== "disabled" && (targetType === "task" || lifecycleSnapshotRef.current.expanded),
      onComplete() {
        setLoaded(true);
        setLoading(false);
      },
      onError(caught) {
        setAttachments([]);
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
  const loadSourceReport = useCallback(async (): Promise<void> => {
    if (
      targetType !== "task" ||
      !allowTaskSourceReportRead ||
      getAttachmentFeatureAvailability() === "disabled"
    ) {
      return;
    }
    await runFencedAttachmentRequest({
      fence: sourceReportFence,
      isApplicable: () =>
        targetType === "task" &&
        allowTaskSourceReportRead && getAttachmentFeatureAvailability() !== "disabled",
      onComplete() {
        setSourceReportLoaded(true);
        setSourceReportLoading(false);
      },
      onError(caught) {
        setSourceReportAttachments([]);
        setSourceDenied(caught instanceof ApiError && [403,404].includes(caught.status));
        if (!disableAttachmentFeatureIfUnavailable(caught)) setSourceReportError(true);
      },
      onStart() {
        setSourceReportLoading(true);
        setSourceReportError(false);
      },
      onSuccess(next) {
        setSourceDenied(false);setSourceReportAttachments(next);
        markAttachmentFeatureAvailable();
      },
      request: () => listTaskSourceReportAttachments(token, targetId),
    });
  }, [allowTaskSourceReportRead, sourceReportFence, targetId, targetType, token]);

  const loadBlockageHistory = useCallback(async (): Promise<void> => {
    if (targetType !== "task" || !lifecycleSnapshotRef.current.expanded) return;
    await runFencedAttachmentRequest({
      fence: blockageHistoryFence,
      isApplicable: () => targetType === "task" && lifecycleSnapshotRef.current.expanded,
      onComplete() {
        setBlockageHistoryLoaded(true);
        setBlockageHistoryLoading(false);
      },
      onError() {
        setBlockageHistoryError(true);
      },
      onStart() {
        setBlockageHistoryLoading(true);
        setBlockageHistoryError(false);
      },
      onSuccess(next) {
        setBlockageHistory(next);
      },
      request: () => listTaskBlockageHistory(token, targetId),
    });
  }, [blockageHistoryFence, targetId, targetType, token]);

  const refreshTaskAttachmentContext = useCallback(async (): Promise<void> => {
    await Promise.all([load(), loadBlockageHistory()]);
  }, [load, loadBlockageHistory]);
  loadRef.current = targetType === "task" ? refreshTaskAttachmentContext : load;

  const sourceReportDownloadResolver = useCallback<AttachmentDownloadResolver>(
    (requestToken, attachmentId) =>
      getTaskSourceReportAttachmentDownload(requestToken, targetId, attachmentId),
    [targetId],
  );

  useEffect(() => {
    requestFence.mount();
    blockageHistoryFence.mount();
    sourceReportFence.mount();
    autoRefreshController.mount(document, window);
    return () => {
      autoRefreshController.unmount();
      requestFence.unmount();
      blockageHistoryFence.unmount();
      sourceReportFence.unmount();
    };
  }, [autoRefreshController, blockageHistoryFence, requestFence, sourceReportFence]);

  useEffect(() => {
    const previousTarget = targetIdentityRef.current;
    targetIdentityRef.current = { targetId, targetType };
    if (previousTarget.targetId === targetId && previousTarget.targetType === targetType) return;
    requestFence.invalidate();
    blockageHistoryFence.invalidate();
    sourceReportFence.invalidate();
    setBlockageHistory([]);
    setBlockageHistoryError(false);
    setBlockageHistoryLoaded(false);
    setBlockageHistoryLoading(false);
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
  }, [blockageHistoryFence, requestFence, sourceReportFence, targetId, targetType]);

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
    if ((targetType === "task" || attachmentContextActive) && !loaded && availability !== "disabled") void load();
  }, [attachmentContextActive, availability, load, loaded, targetType]);

  useEffect(() => {
    if (attachmentContextActive && targetType === "task" && !blockageHistoryLoaded) {
      void loadBlockageHistory();
    }
  }, [attachmentContextActive, blockageHistoryLoaded, loadBlockageHistory, targetType]);

  useEffect(() => {
    const changed = taskBlockedAtRef.current !== taskBlockedAt;
    taskBlockedAtRef.current = taskBlockedAt;
    if (!changed) return;
    if (!attachmentContextActive || targetType !== "task") return;
    blockageHistoryFence.invalidate();
    setBlockageHistoryLoaded(false);
    void loadBlockageHistory();
  }, [
    attachmentContextActive,
    blockageHistoryFence,
    loadBlockageHistory,
    taskBlockedAt,
    targetType,
  ]);

  useEffect(() => {
    if (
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

  const pollingLifecycleKey = `${availability}:${attachmentContextActive}:${online}:${pending}:${pollingExpired}:${visible}`;
  useEffect(() => {
    if (!pollingLifecycleKey) return;
    autoRefreshController.syncPolling();
  }, [autoRefreshController, pollingLifecycleKey]);

  const chatPhotos=attachments.filter(photo=>photo.role==="CONVERSATION");
  const operationalPhotos=attachments.filter(photo=>photo.role!=="CONVERSATION");
  useEffect(()=>{
    const refresh=(event:Event)=>{if(targetType==="task" && (event as CustomEvent).detail===targetId) void load();};
    window.addEventListener("barrels:task-photos-changed",refresh);
    return ()=>window.removeEventListener("barrels:task-photos-changed",refresh);
  },[targetType,targetId,load]);
  const taskAttachmentGroups =
    targetType === "task" ? groupTaskAttachmentsByCategory(attachments) : [];
  const taskProgressAttachments =
    taskAttachmentGroups.find((group) => group.category === "PROGRESS")?.attachments ?? [];
  const taskResolutionAttachments =
    taskAttachmentGroups.find((group) => group.category === "RESOLUTION")?.attachments ?? [];
  const parsedTaskBlockedAt = taskBlockedAt ? new Date(taskBlockedAt) : undefined;
  const canonicalTaskBlockedAt =
    parsedTaskBlockedAt && Number.isFinite(parsedTaskBlockedAt.getTime())
      ? parsedTaskBlockedAt.toISOString()
      : undefined;
  const currentBlockageEpisode = canonicalTaskBlockedAt
    ? blockageHistory.find((episode) => episode.blockedAt === canonicalTaskBlockedAt)
    : undefined;
  const generalBlockageEpisodes =
    promoteTaskBlockagePanel && currentBlockageEpisode
      ? blockageHistory.filter((episode) => episode.id !== currentBlockageEpisode.id)
      : blockageHistory;

  function renderBlockageEvidence(episode: TaskBlockageEpisodeDto): ReactNode {
    const currentEpisode = episode.blockedAt === canonicalTaskBlockedAt;
    const showUploader =
      currentEpisode &&
      (allowTaskBlockageUpload ||
        (allowTaskUploadLifecycleContinuation && taskBlockageLocalItems.length > 0));
    if (showUploader) {
      return (
        <AttachmentUploader
          allowNewSelection={allowTaskBlockageUpload}
          attachmentPurpose="BLOCKAGE_EVIDENCE"
          attachmentRole="PROGRESS"
          attachments={operationalPhotos}
          concurrencyCoordinator={taskUploadCoordinator}
          contextualAttachments={episode.attachments}
          key={`task-blockage:${episode.id}`}
          onLocalItemsChange={setTaskBlockageLocalItems}
          onTaskPolicyError={onTaskUploadPolicyError}
          peerLocalItems={[...taskProgressLocalItems, ...taskResolutionLocalItems]}
          refreshAttachments={refreshTaskAttachmentContext}
          showCapacity={!allowTaskProgressUpload}
          taskId={targetId}
          token={token}
          visible={availability === "enabled" && loaded}
        />
      );
    }
    if (availability === "enabled" && episode.attachments.length > 0) {
      return (
        <AttachmentGallery
          ariaLabel="Justificare blocaj"
          attachments={episode.attachments}
          downloadScope={`task-blockage:${episode.id}`}
          token={token}
        />
      );
    }
    return availability === "enabled" ? (
      <p className="attachment-empty">Nu există fotografii.</p>
    ) : null;
  }

  function renderBlockageEpisode(episode: TaskBlockageEpisodeDto): ReactNode {
    return (
      <section
        className="task-blockage-episode"
        data-blockage-episode-id={episode.id}
        key={episode.id}
      >
        <h4>Blocaj</h4>
        <p className="task-blockage-reason">
          <strong>Motivul blocajului:</strong> <span className="task-authored-text">{episode.reason}</span>
        </p>
        {renderBlockageEvidence(episode)}
      </section>
    );
  }

  const sourceReportAvailable = !allowTaskSourceReportRead ||
    (sourceReportLoaded && !sourceReportLoading && (!sourceReportError || sourceDenied));
  const photoCountUnavailable = availability === "disabled" || error ||
    (allowTaskSourceReportRead && sourceReportError && !sourceDenied);
  const photoCount = availability === "enabled" && loaded && !loading && !error && sourceReportAvailable
    ? new Set([...attachments, ...(allowTaskSourceReportRead ? sourceReportAttachments : [])]
      .filter(photo => photo.status === "AVAILABLE" &&
        (photo.normalizedMimeType === "image/jpeg" || photo.normalizedMimeType === "image/png"))
      .map(photo => photo.id)).size
    : undefined;
  const photoLabel = availability === "disabled" ? taskPhotoLabel + " (0)" : photoCountUnavailable ? taskPhotoLabel + " (număr indisponibil)" : photoCount === undefined ? taskPhotoLabel : `${taskPhotoLabel} (${photoCount})`;

  return (
    <section className="attachment-panel">
      {promoteTaskBlockagePanel && targetType === "task" ? (
        <section
          aria-label="Blocaj curent"
          className="task-blockage-episode task-blockage-current"
          data-blockage-episode-id={currentBlockageEpisode?.id}
        >
          <h3>Blocaj</h3>
          <p className="task-blockage-reason">
            <strong>Motivul blocajului:</strong>{" "}
            <span className="task-authored-text">{taskBlockReason ?? currentBlockageEpisode?.reason ?? "Motiv indisponibil."}</span>
          </p>
          {blockageHistoryLoading && !blockageHistoryLoaded ? (
            <p aria-live="polite">Se încarcă dovezile blocajului…</p>
          ) : null}
          {blockageHistoryError ? (
            <div className="attachment-load-error" role="alert">
              <p>Dovezile blocajului nu au putut fi încărcate.</p>
              <button
                className="secondary compact"
                onClick={() => void loadBlockageHistory()}
                type="button"
              >
                Încearcă din nou
              </button>
            </div>
          ) : null}
          {currentBlockageEpisode && !blockageHistoryError
            ? renderBlockageEvidence(currentBlockageEpisode)
            : null}
        </section>
      ) : null}
      {availability === "disabled" && targetType !== "task" ? (
        <p className="muted" role="status">
          {photoLabel}. Fotografiile nu sunt disponibile momentan.
        </p>
      ) : (
        <button
          aria-expanded={expanded}
          className="secondary compact attachment-toggle"
          onClick={() => {
            const nextExpanded = !expanded;
            lifecycleSnapshotRef.current.expanded =
              nextExpanded || (promoteTaskBlockagePanel && targetType === "task");
            if (!nextExpanded && !promoteTaskBlockagePanel) {
              blockageHistoryFence.invalidate();
              setBlockageHistoryLoading(false);
              if (targetType === "request") {
                requestFence.invalidate();
                setLoading(false);
              }
            } else if (nextExpanded && loaded) {
              if (targetType === "task") void refreshTaskAttachmentContext();
              else void load();
              if (sourceReportLoaded && sourceReportError) void loadSourceReport();
            } else if (nextExpanded && targetType === "task" && blockageHistoryLoaded) {
              void loadBlockageHistory();
            }
            setExpanded(nextExpanded);
          }}
          type="button"
        >
          {photoLabel}
        </button>
      )}
      {(availability !== "disabled" || targetType === "task") && expanded ? (
        <div className="attachment-panel-content">
          {availability === "disabled" && targetType === "task" ? (
            <p className="muted" role="status">
              Fotografiile nu sunt disponibile momentan.
            </p>
          ) : null}
          {availability !== "disabled" && loading && !loaded ? (
            <p aria-live="polite">Se încarcă fotografiile…</p>
          ) : null}
          {error ? (
            <div className="attachment-load-error" role="alert">
              <p>Fotografiile nu au putut fi încărcate.</p>
              <button className="secondary compact" onClick={() => void load()} type="button">
                Încearcă din nou
              </button>
            </div>
          ) : null}
          {availability !== "disabled" && targetType === "request" && loaded ? (
            <section className="attachment-role-group request-report-attachments">
              <h4>{requestPhotoLabel}</h4>
              {allowRequestUpload ? (
                <AttachmentUploader
                  attachments={attachments}
                  refreshAttachments={load}
                  requestId={targetId}
                  token={token}
                  visible
                />
              ) : null}
              <AttachmentGallery
                ariaLabel={requestPhotoLabel}
                attachments={attachments}
                groupByRole={groupByRole}
                token={token}
              />
            </section>
          ) : null}
          {availability !== "disabled" && targetType === "task" && allowTaskSourceReportRead ? (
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
          {targetType === "task" &&
          (allowTaskProgressUpload || taskProgressAttachments.length > 0) ? (
            <AttachmentUploader
              allowNewSelection={allowTaskProgressUpload}
              attachmentRole="PROGRESS"
              attachments={operationalPhotos}
              concurrencyCoordinator={taskUploadCoordinator}
              contextualAttachments={taskProgressAttachments}
              key="task-progress"
              onLocalItemsChange={setTaskProgressLocalItems}
              onTaskPolicyError={onTaskUploadPolicyError}
              peerLocalItems={[...taskBlockageLocalItems, ...taskResolutionLocalItems]}
              refreshAttachments={refreshTaskAttachmentContext}
              taskId={targetId}
              token={token}
              visible={availability === "enabled" && loaded}
            />
          ) : null}
          {targetType === "task" &&
          !promoteTaskBlockagePanel &&
          blockageHistoryLoading &&
          !blockageHistoryLoaded ? (
            <p aria-live="polite">Se încarcă istoricul blocajelor…</p>
          ) : null}
          {targetType === "task" && !promoteTaskBlockagePanel && blockageHistoryError ? (
            <div className="attachment-load-error" role="alert">
              <p>Istoricul blocajelor nu a putut fi încărcat.</p>
              <button
                className="secondary compact"
                onClick={() => void loadBlockageHistory()}
                type="button"
              >
                Încearcă din nou
              </button>
            </div>
          ) : null}
          {targetType === "task" &&
          blockageHistoryLoaded &&
          !blockageHistoryError &&
          (generalBlockageEpisodes.length > 0 || taskBlockageAction) ? (
            <div className="task-blockage-history">
              {generalBlockageEpisodes.map(renderBlockageEpisode)}
              {taskBlockageAction}
            </div>
          ) : targetType === "task" ? (
            taskBlockageAction
          ) : null}
          {targetType === "task" &&
          (allowTaskResolutionUpload || taskResolutionAttachments.length > 0) ? (
            <AttachmentUploader
              allowNewSelection={allowTaskResolutionUpload}
              attachmentRole="RESOLUTION"
              attachments={operationalPhotos}
              concurrencyCoordinator={taskUploadCoordinator}
              contextualAttachments={taskResolutionAttachments}
              key="task-resolution"
              onLocalItemsChange={setTaskResolutionLocalItems}
              onTaskPolicyError={onTaskUploadPolicyError}
              peerLocalItems={[...taskProgressLocalItems, ...taskBlockageLocalItems]}
              refreshAttachments={refreshTaskAttachmentContext}
              showCapacity={!allowTaskProgressUpload}
              taskId={targetId}
              token={token}
              visible={availability === "enabled" && loaded}
            />
          ) : null}
          {targetType==="task" && chatPhotos.length>0 && <section className="attachment-role-group"><h4>Fotografii din conversație</h4>
            <AttachmentGallery attachments={chatPhotos} token={token} /></section>}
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
