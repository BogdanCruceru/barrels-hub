import type {
  AttachmentDto,
  AttachmentPurpose,
  InitiateAttachmentResponseDto,
} from "@barrels/contracts";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  ApiError,
  cancelAttachment,
  finalizeAttachment,
  initiateRequestAttachment,
  initiateTaskAttachment,
  subscribeReleaseCompatibility,
  supportsAttachmentDocuments,
} from "../api";
import { AttachmentGallery } from "./AttachmentGallery";
import {
  disableAttachmentFeatureIfUnavailable,
  getAttachmentFeatureAvailability,
  useAttachmentFeatureAvailability,
} from "./attachment-feature-state";
import { uploadFileToSignedUrl } from "./attachment-upload";
import { attachmentUploadReceipt, pwaOperations } from "../pwa-update-safety";
import {
  type AttachmentUploadConcurrencyCoordinator,
  createAttachmentUploadConcurrencyCoordinator,
  declaredMimeTypeForFile,
  isHeicOrHeif,
  isPdfSelection,
  isTaskUploadPolicyError,
  type LocalUploadItem,
  localStateForAttachment,
  requestAttachmentCapacity,
  safeAttachmentError,
  safeRejectedReason,
  sameSelectedFile,
  type TaskUploadRole,
  validateSelectedFile,
} from "./attachment-upload-state";

const galleryAccept = [
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".heic",
  ".heif",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
].join(",");

interface AttachmentUploaderBaseProps {
  allowUnknownAvailability?: boolean;
  allowNewSelection?: boolean;
  attachments: readonly AttachmentDto[];
  concurrencyCoordinator?: AttachmentUploadConcurrencyCoordinator;
  contextualAttachments?: readonly AttachmentDto[];
  initialFiles?: readonly File[];
  onTaskPolicyError?: () => Promise<void>;
  onLocalItemsChange?: (items: readonly LocalUploadItem[]) => void;
  peerLocalItems?: readonly LocalUploadItem[];
  preserveSelectedRequestItemsOnTargetChange?: boolean;
  refreshAttachments: () => Promise<void>;
  retainTerminalItems?: boolean;
  retiredAttachmentIds?: readonly string[];
  retryAllLabel?: string;
  showCapacity?: boolean;
  startUploads?: boolean;
  token: string;
  visible: boolean;
}

type AttachmentUploaderProps = AttachmentUploaderBaseProps &
  (
    | { attachmentRole?: never; requestId: string; taskId?: never }
    | {
        attachmentPurpose?: AttachmentPurpose;
        attachmentRole: TaskUploadRole;
        requestId?: never;
        taskId: string;
      }
  );

interface UploadLifecycleIdentity {
  generation: number;
  purpose?: AttachmentPurpose;
  role: TaskUploadRole | "REPORT";
  targetId: string;
  targetType: "request" | "task";
}

function uploadPipelineKey(item: LocalUploadItem, lifecycle: UploadLifecycleIdentity): string {
  return `${lifecycle.targetType}:${lifecycle.targetId}:${lifecycle.role}:${lifecycle.purpose ?? "none"}:${lifecycle.generation}:${item.clientItemId}`;
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KiB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MiB`;
}

function visibleState(item: LocalUploadItem): string {
  switch (item.state) {
    case "SELECTED":
      return "Selectată";
    case "INITIATING":
      return "Se pregătește încărcarea…";
    case "INITIATED":
      return "Încărcare pregătită";
    case "UPLOADING":
      return item.progress === undefined ? "Se încarcă…" : `Se încarcă… ${item.progress}%`;
    case "FINALIZING":
      return "Se confirmă încărcarea…";
    case "UPLOADED":
      return "Încărcată, așteaptă procesarea";
    case "PROCESSING":
      return "Se procesează";
    case "AVAILABLE":
      return "Disponibilă";
    case "REJECTED":
      return "Fotografie respinsă";
    case "FAILED":
      return "Fotografia nu a putut fi procesată.";
    case "CANCELLED":
      return "Anulată";
    case "LOCAL_ERROR":
      return item.error ?? "Fotografia nu a putut fi încărcată.";
  }
}

export function AttachmentUploader(props: AttachmentUploaderProps): React.JSX.Element | null {
  const {
    allowUnknownAvailability = false,
    allowNewSelection = true,
    attachments,
    concurrencyCoordinator: sharedConcurrencyCoordinator,
    contextualAttachments = [],
    initialFiles,
    onLocalItemsChange,
    onTaskPolicyError,
    peerLocalItems = [],
    preserveSelectedRequestItemsOnTargetChange = false,
    refreshAttachments,
    retainTerminalItems = false,
    retiredAttachmentIds,
    retryAllLabel,
    showCapacity = true,
    startUploads = true,
    token,
    visible,
  } = props;
  const targetType = props.taskId ? "task" : "request";
  const targetId = props.taskId ?? props.requestId;
  const role = props.taskId ? props.attachmentRole : "REPORT";
  const purpose = props.taskId ? props.attachmentPurpose : undefined;
  const targetIdentity = `${targetType}:${targetId}:${role}:${purpose ?? "none"}`;
  const availability = useAttachmentFeatureAvailability();
  const [items, setItems] = useState<LocalUploadItem[]>([]);
  const [selectionError, setSelectionError] = useState("");
  const activeItemsRef = useRef(new Set<string>());
  const localConcurrencyCoordinatorRef = useRef<AttachmentUploadConcurrencyCoordinator | undefined>(
    undefined,
  );
  localConcurrencyCoordinatorRef.current ??= createAttachmentUploadConcurrencyCoordinator();
  const concurrencyCoordinator =
    sharedConcurrencyCoordinator ?? localConcurrencyCoordinatorRef.current;
  const abortControllersRef = useRef(new Map<string, AbortController>());
  const itemsRef = useRef(items);
  const mountedRef = useRef(false);
  const previousTargetIdentityRef = useRef(targetIdentity);
  const lifecycleRef = useRef<UploadLifecycleIdentity>({
    generation: 0,
    purpose,
    role,
    targetId,
    targetType,
  });

  useEffect(() => {
    itemsRef.current = items;
    onLocalItemsChange?.(items);
  }, [items, onLocalItemsChange]);

  useEffect(
    () => () => {
      onLocalItemsChange?.([]);
    },
    [onLocalItemsChange],
  );

  const isPipelineCurrent = useCallback(
    (item: LocalUploadItem, lifecycle: UploadLifecycleIdentity): boolean => {
      const current = lifecycleRef.current;
      const featureAvailable = getAttachmentFeatureAvailability();
      return (
        mountedRef.current &&
        (featureAvailable === "enabled" ||
          (allowUnknownAvailability && featureAvailable === "unknown")) &&
        current.generation === lifecycle.generation &&
        current.purpose === lifecycle.purpose &&
        current.role === lifecycle.role &&
        current.targetId === lifecycle.targetId &&
        current.targetType === lifecycle.targetType &&
        item.lifecycleGeneration === lifecycle.generation &&
        item.purpose === lifecycle.purpose &&
        item.role === lifecycle.role &&
        item.targetId === lifecycle.targetId &&
        item.targetType === lifecycle.targetType &&
        itemsRef.current.some(
          (currentItem) =>
            currentItem.clientItemId === item.clientItemId &&
            currentItem.lifecycleGeneration === lifecycle.generation &&
            currentItem.purpose === lifecycle.purpose &&
            currentItem.role === lifecycle.role &&
            currentItem.targetId === lifecycle.targetId &&
            currentItem.targetType === lifecycle.targetType,
        )
      );
    },
    [allowUnknownAvailability],
  );

  const updateItem = useCallback((clientItemId: string, update: Partial<LocalUploadItem>): void => {
    if (!mountedRef.current) return;
    setItems((current) =>
      current.map((item) => (item.clientItemId === clientItemId ? { ...item, ...update } : item)),
    );
  }, []);

  const revokePreview = useCallback((item: LocalUploadItem): void => {
    if (item.previewObjectUrl) URL.revokeObjectURL(item.previewObjectUrl);
  }, []);

  const removeItem = useCallback(
    (clientItemId: string): void => {
      setItems((current) => {
        const removed = current.find((item) => item.clientItemId === clientItemId);
        if (removed) revokePreview(removed);
        return current.filter((item) => item.clientItemId !== clientItemId);
      });
    },
    [revokePreview],
  );

  const applyServerResult = useCallback(
    (clientItemId: string, attachment: AttachmentDto): void => {
      const update: Partial<LocalUploadItem> = {
        attachmentId: attachment.id,
        error:
          attachment.status === "REJECTED"
            ? safeRejectedReason(attachment.failureCode)
            : attachment.status === "FAILED"
              ? attachment.pdfFilename ? "Documentul nu a putut fi verificat." : "Fotografia nu a putut fi procesată."
              : undefined,
        progress: attachment.status === "UPLOADED" ? 100 : undefined,
        state: localStateForAttachment(attachment.status),
      };
      updateItem(clientItemId, update);
    },
    [updateItem],
  );

  const initiate = useCallback(
    (item: LocalUploadItem): Promise<InitiateAttachmentResponseDto> => {
      const input = {
        declaredMimeType: item.declaredMimeType,
        declaredSizeBytes: item.file.size,
        idempotencyKey: item.idempotencyKey,
        ...(item.declaredMimeType === "application/pdf" ? { pdfFilename: item.file.name } : {}),
      };
      if (item.targetType === "task") {
        if (item.role === "REPORT") throw new Error("Invalid task attachment role.");
        return initiateTaskAttachment(token, item.targetId, {
          ...input,
          purpose: item.purpose,
          role: item.role,
        });
      }
      if (item.role !== "REPORT") throw new Error("Invalid request attachment role.");
      return initiateRequestAttachment(token, item.targetId, input);
    },
    [token],
  );

  const finalize = useCallback(
    async (item: LocalUploadItem): Promise<AttachmentDto> => {
      if (!item.attachmentId) throw new Error("Attachment identity is missing.");
      updateItem(item.clientItemId, { state: "FINALIZING" });
      return finalizeAttachment(token, item.attachmentId);
    },
    [token, updateItem],
  );

  const uploadAndFinalize = useCallback(
    async (
      item: LocalUploadItem,
      response: InitiateAttachmentResponseDto,
      lifecycle: UploadLifecycleIdentity,
      signal: AbortSignal,
    ): Promise<void> => {
      if (!isPipelineCurrent(item, lifecycle) || signal.aborted) return;
      const nextItem = { ...item, attachmentId: response.attachment.id };
      applyServerResult(item.clientItemId, response.attachment);
      if (response.attachment.status !== "INITIATED") {
        if (!isPipelineCurrent(item, lifecycle) || signal.aborted) return;
        await refreshAttachments();
        return;
      }
      if (response.upload?.method !== "PUT") {
        throw new Error("Signed upload instruction is missing.");
      }
      if (!isPipelineCurrent(item, lifecycle) || signal.aborted) return;
      updateItem(item.clientItemId, { progress: undefined, state: "UPLOADING" });
      await uploadFileToSignedUrl({
        file: item.file,
          onProgress: ({ percent }) => updateItem(item.clientItemId, { progress: percent }),
        receipt: attachmentUploadReceipt(response.attachment.id, "transfer"),
        signal,
        url: response.upload.url,
      });
      if (!isPipelineCurrent(item, lifecycle) || signal.aborted) return;
      const finalized = await finalize(nextItem);
      if (!isPipelineCurrent(item, lifecycle) || signal.aborted) return;
      applyServerResult(item.clientItemId, finalized);
      if (!isPipelineCurrent(item, lifecycle) || signal.aborted) return;
      await refreshAttachments();
    },
    [applyServerResult, finalize, isPipelineCurrent, refreshAttachments, updateItem],
  );

  const runPipeline = useCallback(
    async (
      initialItem: LocalUploadItem,
      lifecycle: UploadLifecycleIdentity,
      signal: AbortSignal,
    ): Promise<void> => {
      let item = initialItem;
      try {
        if (!isPipelineCurrent(item, lifecycle) || signal.aborted) return;
        if (item.resumeMode === "FINALIZE_FIRST" && item.attachmentId) {
          if (!isPipelineCurrent(item, lifecycle) || signal.aborted) return;
          try {
            const finalized = await finalize(item);
            if (!isPipelineCurrent(item, lifecycle) || signal.aborted) return;
            applyServerResult(item.clientItemId, finalized);
            if (!isPipelineCurrent(item, lifecycle) || signal.aborted) return;
            await refreshAttachments();
            return;
          } catch (error) {
            if (!(error instanceof ApiError && error.stableCode === "staging_object_missing")) {
              throw error;
            }
            if (!isPipelineCurrent(item, lifecycle) || signal.aborted) return;
          }
        }

        if (!isPipelineCurrent(item, lifecycle) || signal.aborted) return;
        updateItem(item.clientItemId, { error: undefined, state: "INITIATING" });
        const initiated = await initiate(item);
        if (!isPipelineCurrent(item, lifecycle) || signal.aborted) return;
        item = { ...item, attachmentId: initiated.attachment.id };
        updateItem(item.clientItemId, {
          attachmentId: initiated.attachment.id,
          resumeMode: "FINALIZE_FIRST",
          state: "INITIATED",
        });
        if (!isPipelineCurrent(item, lifecycle) || signal.aborted) return;
        await uploadAndFinalize(item, initiated, lifecycle, signal);
      } catch (error) {
        if (!isPipelineCurrent(item, lifecycle) || signal.aborted) return;
        if (disableAttachmentFeatureIfUnavailable(error)) {
          updateItem(item.clientItemId, {
            error: "Fotografiile nu sunt disponibile momentan.",
            state: "LOCAL_ERROR",
          });
          return;
        }
        if (error instanceof ApiError && error.stableCode === "attachment_limit_reached") {
          await refreshAttachments().catch(() => undefined);
          if (!isPipelineCurrent(item, lifecycle) || signal.aborted) return;
        }
        if (item.targetType === "task" && isTaskUploadPolicyError(error)) {
          await Promise.allSettled([refreshAttachments(), onTaskPolicyError?.()]);
          if (!isPipelineCurrent(item, lifecycle) || signal.aborted) return;
          updateItem(item.clientItemId, {
            error: "Taskul s-a modificat. Actualizează și încearcă din nou.",
            retryAllowed: false,
            state: "LOCAL_ERROR",
          });
          return;
        }
        updateItem(item.clientItemId, {
          error:
            item.purpose === "BLOCKAGE_EVIDENCE"
              ? "Taskul a fost blocat, dar fotografia nu a fost încărcată. Poți încerca din nou."
              : safeAttachmentError(error, item.declaredMimeType === "application/pdf"),
          retryAllowed: true,
          resumeMode: item.attachmentId ? "FINALIZE_FIRST" : "INITIATE",
          state: "LOCAL_ERROR",
        });
      }
    },
    [
      applyServerResult,
      finalize,
      initiate,
      isPipelineCurrent,
      onTaskPolicyError,
      refreshAttachments,
      updateItem,
      uploadAndFinalize,
    ],
  );

  const startWaitingUploads = useCallback((): void => {
    const featureAvailable =
      availability === "enabled" ||
      (allowUnknownAvailability && availability === "unknown");
    if (!mountedRef.current || !startUploads || !featureAvailable) return;
    const lifecycle = lifecycleRef.current;
    const waiting = itemsRef.current.filter(
      (item) =>
        item.state === "SELECTED" &&
        (allowNewSelection || Boolean(item.attachmentId)) &&
        item.lifecycleGeneration === lifecycle.generation &&
        item.purpose === lifecycle.purpose &&
        item.role === lifecycle.role &&
        item.targetId === lifecycle.targetId &&
        item.targetType === lifecycle.targetType,
    );
    for (const item of waiting) {
      const pipelineKey = uploadPipelineKey(item, lifecycle);
      if (activeItemsRef.current.has(pipelineKey)) continue;
      if (!concurrencyCoordinator.tryAcquire(pipelineKey)) break;
      activeItemsRef.current.add(pipelineKey);
      const controller = new AbortController();
      abortControllersRef.current.set(pipelineKey, controller);
      void runPipeline(item, lifecycle, controller.signal).finally(() => {
        activeItemsRef.current.delete(pipelineKey);
        abortControllersRef.current.delete(pipelineKey);
        concurrencyCoordinator.release(pipelineKey);
        if (mountedRef.current) setItems((current) => [...current]);
      });
    }
  }, [
    allowNewSelection,
    allowUnknownAvailability,
    availability,
    concurrencyCoordinator,
    runPipeline,
    startUploads,
  ]);

  useEffect(
    () =>
      concurrencyCoordinator.subscribe(() => {
        if (mountedRef.current) setItems((current) => [...current]);
      }),
    [concurrencyCoordinator],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      lifecycleRef.current = {
        generation: lifecycleRef.current.generation + 1,
        purpose: lifecycleRef.current.purpose,
        role: lifecycleRef.current.role,
        targetId: lifecycleRef.current.targetId,
        targetType: lifecycleRef.current.targetType,
      };
      for (const controller of abortControllersRef.current.values()) controller.abort();
      abortControllersRef.current.clear();
      activeItemsRef.current.clear();
      for (const item of itemsRef.current) revokePreview(item);
    };
  }, [revokePreview]);

  useEffect(() => {
    if (previousTargetIdentityRef.current === targetIdentity) return;
    const nextGeneration = lifecycleRef.current.generation + 1;
    const canPreserveSelectedRequestItems =
      preserveSelectedRequestItemsOnTargetChange &&
      lifecycleRef.current.targetType === "request" &&
      targetType === "request" &&
      itemsRef.current.every(
        (item) => !item.attachmentId && item.state === "SELECTED" && item.targetType === "request",
      );
    lifecycleRef.current = {
      generation: nextGeneration,
      purpose,
      role,
      targetId,
      targetType,
    };
    for (const controller of abortControllersRef.current.values()) controller.abort();
    if (canPreserveSelectedRequestItems) {
      const retargeted = itemsRef.current.map((item) => ({
        ...item,
        lifecycleGeneration: nextGeneration,
        targetId,
      }));
      itemsRef.current = retargeted;
      previousTargetIdentityRef.current = targetIdentity;
      setItems(retargeted);
      setSelectionError("");
      return;
    }
    for (const item of itemsRef.current) revokePreview(item);
    itemsRef.current = [];
    previousTargetIdentityRef.current = targetIdentity;
    setItems([]);
    setSelectionError("");
  }, [
    preserveSelectedRequestItemsOnTargetChange,
    purpose,
    revokePreview,
    role,
    targetId,
    targetIdentity,
    targetType,
  ]);

  useEffect(() => {
    if (availability !== "disabled") return;
    lifecycleRef.current = {
      generation: lifecycleRef.current.generation + 1,
      purpose: lifecycleRef.current.purpose,
      role: lifecycleRef.current.role,
      targetId: lifecycleRef.current.targetId,
      targetType: lifecycleRef.current.targetType,
    };
    for (const controller of abortControllersRef.current.values()) controller.abort();
  }, [availability]);

  useEffect(() => {
    if (!retiredAttachmentIds?.length) return;
    for (const item of itemsRef.current) {
      if (item.attachmentId && retiredAttachmentIds.includes(item.attachmentId)) removeItem(item.clientItemId);
    }
  }, [removeItem, retiredAttachmentIds]);

  useEffect(() => {
    if (items.some((item) => item.state === "SELECTED")) startWaitingUploads();
  }, [items, startWaitingUploads]);

  useEffect(() => {
    setItems((current) => {
      let changed = false;
      const next = current.flatMap((item) => {
        if (!item.attachmentId) return [item];
        const server = attachments.find((attachment) => attachment.id === item.attachmentId);
        if (!server) return [item];
        if (
          !retainTerminalItems &&
          (server.status === "AVAILABLE" || server.status === "CANCELLED")
        ) {
          revokePreview(item);
          changed = true;
          return [];
        }
        const nextState = localStateForAttachment(server.status);
        const nextError =
          server.status === "REJECTED"
            ? safeRejectedReason(server.failureCode)
            : server.status === "FAILED"
              ? server.pdfFilename ? "Documentul nu a putut fi verificat." : "Fotografia nu a putut fi procesată."
              : item.error;
        if (nextState === item.state && nextError === item.error) return [item];
        changed = true;
        return [{ ...item, error: nextError, state: nextState }];
      });
      return changed ? next : current;
    });
  }, [attachments, retainTerminalItems, revokePreview]);

  const documents = useSyncExternalStore(subscribeReleaseCompatibility, supportsAttachmentDocuments);
  const initialSelectionApplied = useRef(false);

  const selectFiles = (files: FileList | readonly File[] | null, mode: "photo" | "pdf" | "shared" = "photo"): void => {
    const featureAvailable =
      availability === "enabled" ||
      (allowUnknownAvailability && availability === "unknown");
    if (!files || !allowNewSelection || !featureAvailable || (mode === "pdf" && !documents)) return;
    setSelectionError("");
    const capacity = requestAttachmentCapacity(attachments, [
      ...itemsRef.current,
      ...peerLocalItems,
    ]);
    const selected: File[] = [];
    for (const file of Array.from(files)) {
      if (itemsRef.current.some(item => item.state !== "CANCELLED" && item.state !== "REJECTED" && sameSelectedFile(item.file, file)) ||
        selected.some(existing => sameSelectedFile(existing, file))) continue;
      selected.push(file);
    }
    const accepted = selected.slice(0, capacity);
    if (selected.length > capacity) {
      setSelectionError("Poți selecta numai fișierele care încap în limita de 10 atașamente.");
    }
    const next: LocalUploadItem[] = [];
    for (const file of accepted) {
      const pdf = mode === "pdf" || (mode === "shared" && isPdfSelection(file));
      if (pdf && !documents) {
        setSelectionError("Documentele PDF nu sunt disponibile pentru această destinație.");
        continue;
      }
      const validationError = validateSelectedFile(file, pdf);
      if (validationError) {
        setSelectionError(validationError.message);
        continue;
      }
      const uploadIdentity = crypto.randomUUID();
      next.push({
        clientItemId: uploadIdentity,
        declaredMimeType: pdf ? "application/pdf" : declaredMimeTypeForFile(file),
        file,
        idempotencyKey: uploadIdentity,
        lifecycleGeneration: lifecycleRef.current.generation,
        previewObjectUrl: pdf || isHeicOrHeif(file) ? undefined : URL.createObjectURL(file),
        purpose,
        role,
        resumeMode: "INITIATE",
        state: "SELECTED",
        targetId,
        targetType,
      });
    }
    if (next.length > 0) setItems((current) => [...current, ...next]);
  };

  useEffect(() => {
    if (!initialFiles?.length || initialSelectionApplied.current || !allowNewSelection ||
        (availability !== "enabled" && !(allowUnknownAvailability && availability === "unknown"))) return;
    // Let the uploader's lifecycle settle before assigning each import its generation.
    let active = true;
    queueMicrotask(() => {
      if (!active || !mountedRef.current || initialSelectionApplied.current) return;
      initialSelectionApplied.current = true;
      selectFiles(initialFiles, "shared");
    });
    return () => { active = false; };
  });

  const retry = (item: LocalUploadItem): void => {
    const featureAvailable =
      getAttachmentFeatureAvailability() === "enabled" ||
      (allowUnknownAvailability && getAttachmentFeatureAvailability() === "unknown");
    if (
      !featureAvailable ||
      item.lifecycleGeneration !== lifecycleRef.current.generation ||
      item.purpose !== lifecycleRef.current.purpose ||
      item.role !== lifecycleRef.current.role ||
      item.targetId !== lifecycleRef.current.targetId ||
      item.targetType !== lifecycleRef.current.targetType ||
      (!allowNewSelection && !item.attachmentId) ||
      item.retryAllowed === false
    ) {
      return;
    }
    updateItem(item.clientItemId, {
      error: undefined,
      resumeMode: item.attachmentId ? "FINALIZE_FIRST" : "INITIATE",
      state: "SELECTED",
    });
  };

  const retryableItems = items.filter(
    (item) => item.state === "LOCAL_ERROR" && item.retryAllowed !== false,
  );

  const cancel = async (item: LocalUploadItem): Promise<void> => {
    const reserveReceipt = attachmentUploadReceipt(item.idempotencyKey, "reserve");
    if (!item.attachmentId && !pwaOperations.isUncertain(reserveReceipt)) {
      removeItem(item.clientItemId);
      return;
    }
    const lifecycle = lifecycleRef.current;
    if (!isPipelineCurrent(item, lifecycle)) return;
    const pipelineKey = uploadPipelineKey(item, lifecycle);
    if (item.state === "UPLOADING") abortControllersRef.current.get(pipelineKey)?.abort();
    updateItem(item.clientItemId, { state: "FINALIZING" });
    try {
      const id = item.attachmentId ?? (await initiate(item)).attachment.id;
      if (!isPipelineCurrent(item, lifecycle)) return;
      updateItem(item.clientItemId, { attachmentId: id });
      const cancelled = await cancelAttachment(token, id);
      if (!isPipelineCurrent(item, lifecycle)) return;
      applyServerResult(item.clientItemId, cancelled);
      if (!isPipelineCurrent(item, lifecycle)) return;
      await refreshAttachments();
    } catch (error) {
      if (disableAttachmentFeatureIfUnavailable(error)) return;
      if (!item.attachmentId && !pwaOperations.isUncertain(reserveReceipt) &&
        error instanceof ApiError && [401, 403, 404].includes(error.status)) {
        removeItem(item.clientItemId);
        return;
      }
      updateItem(item.clientItemId, { error: safeAttachmentError(error, item.declaredMimeType === "application/pdf"), state: "LOCAL_ERROR" });
    }
  };

  const featureAvailable =
    availability === "enabled" ||
    (allowUnknownAvailability && availability === "unknown");
  if (!visible || !featureAvailable) return null;
  const capacity = requestAttachmentCapacity(attachments, [...items, ...peerLocalItems]);
  const contextualGalleryLabel =
    role === "RESOLUTION"
      ? "Dovezi de rezolvare"
      : purpose === "BLOCKAGE_EVIDENCE"
        ? "Justificare blocaj"
        : "Progres";

  return (
    <section
      className="attachment-uploader"
      data-navigation-draft={items.some(item => item.state === "SELECTED" || item.state === "LOCAL_ERROR")}
      data-navigation-pending={items.some(item => ["INITIATING", "UPLOADING", "FINALIZING"].includes(item.state))}
      aria-label={
        targetType === "request"
          ? "Adaugă fotografii la sesizare"
          : role === "CONVERSATION" ? "Adaugă fotografii în conversație" : role === "RESOLUTION"
            ? "Adaugă fotografie rezolvare"
            : purpose === "BLOCKAGE_EVIDENCE"
              ? "Adaugă fotografie pentru justificarea blocajului"
              : "Adaugă fotografie progres"
      }
    >
      {targetType === "task" ? (
        <strong className="attachment-upload-role">
          {role === "CONVERSATION" ? "Fotografii pentru mesaj" : role === "RESOLUTION"
            ? "Fotografie rezolvare"
            : purpose === "BLOCKAGE_EVIDENCE"
              ? "Fotografie pentru justificarea blocajului"
              : "Fotografie progres"}
        </strong>
      ) : null}
      {allowNewSelection ? <div className="attachment-picker-actions">
        <label
          className={`secondary compact attachment-file-action${capacity === 0 ? " disabled" : ""}`}
        >
          Fotografiază
          <input
            accept="image/*"
            aria-label="Fotografiază"
            capture="environment"
            disabled={capacity === 0}
            onChange={(event) => {
              selectFiles(event.currentTarget.files);
              event.currentTarget.value = "";
            }}
            type="file"
          />
        </label>
        <label
          className={`secondary compact attachment-file-action${capacity === 0 ? " disabled" : ""}`}
        >
          Alege fotografii
          <input
            accept={galleryAccept}
            aria-label="Alege fotografii din galerie"
            disabled={capacity === 0}
            multiple
            onChange={(event) => {
              selectFiles(event.currentTarget.files);
              event.currentTarget.value = "";
            }}
            type="file"
          />
        </label>
        {documents ? (
          <label className={`secondary compact attachment-file-action${capacity === 0 ? " disabled" : ""}`}>
            Alege documente PDF
            <input
              accept="application/pdf,.pdf"
              aria-label="Alege documente PDF"
              disabled={capacity === 0}
              multiple
              onChange={(event) => {
                selectFiles(event.currentTarget.files, "pdf");
                event.currentTarget.value = "";
              }}
              type="file"
            />
          </label>
        ) : null}
        {showCapacity ? (
          <span className="attachment-capacity">{capacity} din 10 locuri disponibile</span>
        ) : null}
      </div> : null}
      {selectionError ? (
        <p className="error" role="alert">
          {selectionError}
        </p>
      ) : null}
      {items.length > 0 ? (
        <ul className="attachment-upload-list" aria-live="polite">
          {items.map((item) => (
            <li className="attachment-upload-item" key={item.clientItemId}>
              {item.declaredMimeType === "application/pdf" ? (
                <div className="attachment-heic-placeholder" aria-hidden="true">PDF</div>
              ) : item.previewObjectUrl ? (
                <img alt="Previzualizare fotografie selectată" src={item.previewObjectUrl} />
              ) : (
                <div className="attachment-heic-placeholder">Fotografie HEIC selectată</div>
              )}
              <div className="attachment-upload-copy">
                <strong>{visibleState(item)}</strong>
                {item.declaredMimeType === "application/pdf" ? <span>{item.file.name}</span> : null}
                <span>{formatBytes(item.file.size)}</span>
                {item.state === "UPLOADING" && item.progress !== undefined ? (
                  <progress
                    aria-label={item.declaredMimeType === "application/pdf" ? "Progres încărcare PDF" : "Progres încărcare fotografie"}
                    max={100}
                    value={item.progress}
                  />
                ) : null}
                {item.error ? <small className="error">{item.error}</small> : null}
                <div className="attachment-upload-actions">
                  {item.state === "LOCAL_ERROR" &&
                  item.retryAllowed !== false &&
                  (allowNewSelection || Boolean(item.attachmentId)) &&
                  availability === "enabled" ? (
                    <button className="secondary compact" onClick={() => retry(item)} type="button">
                      Încearcă din nou
                    </button>
                  ) : null}
                  {!item.attachmentId &&
                  (item.state === "SELECTED" || item.state === "LOCAL_ERROR") ? (
                    <button
                      className="secondary compact"
                      onClick={() => void cancel(item)}
                      type="button"
                    >
                      Elimină selecția
                    </button>
                  ) : null}
                  {item.attachmentId &&
                  (item.retryAllowed !== false || role === "CONVERSATION") &&
                  ((role === "CONVERSATION" && item.state !== "CANCELLED" && item.state !== "FINALIZING") || item.state === "INITIATED" ||
                    item.state === "UPLOADING" || item.state === "UPLOADED" ||
                    item.state === "FAILED" ||
                    item.state === "LOCAL_ERROR") ? (
                    <button
                      className="secondary compact"
                      onClick={() => void cancel(item)}
                      type="button"
                    >
                      Anulează încărcarea
                    </button>
                  ) : null}
                </div>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {retryAllLabel && retryableItems.length > 0 ? (
        <button
          className="secondary compact"
          onClick={() => {
            for (const item of retryableItems) retry(item);
          }}
          type="button"
        >
          {retryAllLabel}
        </button>
      ) : null}
      {targetType === "task" && contextualAttachments.length > 0 ? (
        <AttachmentGallery
          ariaLabel={contextualGalleryLabel}
          attachments={contextualAttachments}
          token={token}
        />
      ) : null}
    </section>
  );
}
