import type { AttachmentDto, InitiateAttachmentResponseDto } from "@barrels/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, cancelAttachment, finalizeAttachment, initiateRequestAttachment } from "../api";
import {
  disableAttachmentFeatureIfUnavailable,
  useAttachmentFeatureAvailability,
} from "./attachment-feature-state";
import { uploadFileToSignedUrl } from "./attachment-upload";
import {
  declaredMimeTypeForFile,
  isHeicOrHeif,
  type LocalUploadItem,
  localStateForAttachment,
  MAX_CONCURRENT_UPLOADS,
  requestAttachmentCapacity,
  safeAttachmentError,
  safeRejectedReason,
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

interface AttachmentUploaderProps {
  attachments: readonly AttachmentDto[];
  refreshAttachments: () => Promise<void>;
  requestId: string;
  token: string;
  visible: boolean;
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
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

export function AttachmentUploader({
  attachments,
  refreshAttachments,
  requestId,
  token,
  visible,
}: AttachmentUploaderProps): React.JSX.Element | null {
  const availability = useAttachmentFeatureAvailability();
  const [items, setItems] = useState<LocalUploadItem[]>([]);
  const [selectionError, setSelectionError] = useState("");
  const activeItemsRef = useRef(new Set<string>());
  const abortControllersRef = useRef(new Map<string, AbortController>());
  const itemsRef = useRef(items);
  const mountedRef = useRef(false);
  const previousRequestIdRef = useRef(requestId);
  itemsRef.current = items;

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
              ? "Fotografia nu a putut fi procesată."
              : undefined,
        progress: attachment.status === "UPLOADED" ? 100 : undefined,
        state: localStateForAttachment(attachment.status),
      };
      updateItem(clientItemId, update);
    },
    [updateItem],
  );

  const initiate = useCallback(
    (item: LocalUploadItem): Promise<InitiateAttachmentResponseDto> =>
      initiateRequestAttachment(token, requestId, {
        declaredMimeType: item.declaredMimeType,
        declaredSizeBytes: item.file.size,
        idempotencyKey: item.idempotencyKey,
      }),
    [requestId, token],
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
      signal: AbortSignal,
    ): Promise<void> => {
      const nextItem = { ...item, attachmentId: response.attachment.id };
      applyServerResult(item.clientItemId, response.attachment);
      if (response.attachment.status !== "INITIATED") {
        await refreshAttachments();
        return;
      }
      if (response.upload?.method !== "PUT") {
        throw new Error("Signed upload instruction is missing.");
      }
      updateItem(item.clientItemId, { progress: undefined, state: "UPLOADING" });
      await uploadFileToSignedUrl({
        file: item.file,
        onProgress: ({ percent }) => updateItem(item.clientItemId, { progress: percent }),
        signal,
        url: response.upload.url,
      });
      if (signal.aborted) return;
      const finalized = await finalize(nextItem);
      if (signal.aborted) return;
      applyServerResult(item.clientItemId, finalized);
      await refreshAttachments();
    },
    [applyServerResult, finalize, refreshAttachments, updateItem],
  );

  const runPipeline = useCallback(
    async (initialItem: LocalUploadItem, signal: AbortSignal): Promise<void> => {
      let item = initialItem;
      try {
        if (item.resumeMode === "FINALIZE_FIRST" && item.attachmentId) {
          try {
            const finalized = await finalize(item);
            if (signal.aborted) return;
            applyServerResult(item.clientItemId, finalized);
            await refreshAttachments();
            return;
          } catch (error) {
            if (!(error instanceof ApiError && error.stableCode === "staging_object_missing")) {
              throw error;
            }
          }
        }

        updateItem(item.clientItemId, { error: undefined, state: "INITIATING" });
        const initiated = await initiate(item);
        if (signal.aborted) return;
        item = { ...item, attachmentId: initiated.attachment.id };
        updateItem(item.clientItemId, {
          attachmentId: initiated.attachment.id,
          resumeMode: "FINALIZE_FIRST",
          state: "INITIATED",
        });
        await uploadAndFinalize(item, initiated, signal);
      } catch (error) {
        if (signal.aborted) return;
        if (disableAttachmentFeatureIfUnavailable(error)) {
          updateItem(item.clientItemId, {
            error: "Fotografiile nu sunt disponibile momentan.",
            state: "LOCAL_ERROR",
          });
          return;
        }
        if (error instanceof ApiError && error.stableCode === "attachment_limit_reached") {
          await refreshAttachments().catch(() => undefined);
        }
        updateItem(item.clientItemId, {
          error: safeAttachmentError(error),
          resumeMode: item.attachmentId ? "FINALIZE_FIRST" : "INITIATE",
          state: "LOCAL_ERROR",
        });
      }
    },
    [applyServerResult, finalize, initiate, refreshAttachments, updateItem, uploadAndFinalize],
  );

  const startWaitingUploads = useCallback((): void => {
    if (!mountedRef.current || availability !== "enabled") return;
    const waiting = itemsRef.current.filter((item) => item.state === "SELECTED");
    for (const item of waiting) {
      if (activeItemsRef.current.size >= MAX_CONCURRENT_UPLOADS) break;
      if (activeItemsRef.current.has(item.clientItemId)) continue;
      activeItemsRef.current.add(item.clientItemId);
      const controller = new AbortController();
      abortControllersRef.current.set(item.clientItemId, controller);
      void runPipeline(item, controller.signal).finally(() => {
        activeItemsRef.current.delete(item.clientItemId);
        abortControllersRef.current.delete(item.clientItemId);
        if (mountedRef.current) setItems((current) => [...current]);
      });
    }
  }, [availability, runPipeline]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const controller of abortControllersRef.current.values()) controller.abort();
      abortControllersRef.current.clear();
      activeItemsRef.current.clear();
      for (const item of itemsRef.current) revokePreview(item);
    };
  }, [revokePreview]);

  useEffect(() => {
    if (previousRequestIdRef.current === requestId) return;
    for (const controller of abortControllersRef.current.values()) controller.abort();
    for (const item of itemsRef.current) revokePreview(item);
    abortControllersRef.current.clear();
    activeItemsRef.current.clear();
    previousRequestIdRef.current = requestId;
    setItems([]);
    setSelectionError("");
  }, [requestId, revokePreview]);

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
        if (server.status === "AVAILABLE" || server.status === "CANCELLED") {
          revokePreview(item);
          changed = true;
          return [];
        }
        const nextState = localStateForAttachment(server.status);
        const nextError =
          server.status === "REJECTED"
            ? safeRejectedReason(server.failureCode)
            : server.status === "FAILED"
              ? "Fotografia nu a putut fi procesată."
              : item.error;
        if (nextState === item.state && nextError === item.error) return [item];
        changed = true;
        return [{ ...item, error: nextError, state: nextState }];
      });
      return changed ? next : current;
    });
  }, [attachments, revokePreview]);

  const selectFiles = (files: FileList | null): void => {
    if (!files || availability !== "enabled") return;
    setSelectionError("");
    const capacity = requestAttachmentCapacity(attachments, itemsRef.current);
    const selected = Array.from(files);
    const accepted = selected.slice(0, capacity);
    if (selected.length > capacity) {
      setSelectionError("Poți selecta numai fotografiile care încap în limita de 10.");
    }
    const next: LocalUploadItem[] = [];
    for (const file of accepted) {
      const validationError = validateSelectedFile(file);
      if (validationError) {
        setSelectionError(validationError.message);
        continue;
      }
      const uploadIdentity = crypto.randomUUID();
      next.push({
        clientItemId: uploadIdentity,
        declaredMimeType: declaredMimeTypeForFile(file),
        file,
        idempotencyKey: uploadIdentity,
        previewObjectUrl: isHeicOrHeif(file) ? undefined : URL.createObjectURL(file),
        resumeMode: "INITIATE",
        state: "SELECTED",
      });
    }
    if (next.length > 0) setItems((current) => [...current, ...next]);
  };

  const retry = (item: LocalUploadItem): void => {
    updateItem(item.clientItemId, {
      error: undefined,
      resumeMode: item.attachmentId ? "FINALIZE_FIRST" : "INITIATE",
      state: "SELECTED",
    });
  };

  const cancel = async (item: LocalUploadItem): Promise<void> => {
    if (!item.attachmentId) {
      removeItem(item.clientItemId);
      return;
    }
    try {
      const cancelled = await cancelAttachment(token, item.attachmentId);
      applyServerResult(item.clientItemId, cancelled);
      await refreshAttachments();
    } catch (error) {
      if (disableAttachmentFeatureIfUnavailable(error)) return;
      updateItem(item.clientItemId, { error: safeAttachmentError(error), state: "LOCAL_ERROR" });
    }
  };

  if (!visible || availability !== "enabled") return null;
  const capacity = requestAttachmentCapacity(attachments, items);

  return (
    <section className="attachment-uploader" aria-label="Adaugă fotografii la sesizare">
      <div className="attachment-picker-actions">
        <label
          className={`secondary compact attachment-file-action${capacity === 0 ? " disabled" : ""}`}
        >
          Fă fotografie
          <input
            accept="image/*"
            aria-label="Fă fotografie"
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
          Alege din galerie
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
        <span className="attachment-capacity">{capacity} din 10 locuri disponibile</span>
      </div>
      {selectionError ? (
        <p className="error" role="alert">
          {selectionError}
        </p>
      ) : null}
      {items.length > 0 ? (
        <ul className="attachment-upload-list" aria-live="polite">
          {items.map((item) => (
            <li className="attachment-upload-item" key={item.clientItemId}>
              {item.previewObjectUrl ? (
                <img alt="Previzualizare fotografie selectată" src={item.previewObjectUrl} />
              ) : (
                <div className="attachment-heic-placeholder">Fotografie HEIC selectată</div>
              )}
              <div className="attachment-upload-copy">
                <strong>{visibleState(item)}</strong>
                <span>{formatBytes(item.file.size)}</span>
                {item.state === "UPLOADING" && item.progress !== undefined ? (
                  <progress
                    aria-label="Progres încărcare fotografie"
                    max={100}
                    value={item.progress}
                  />
                ) : null}
                {item.error ? <small className="error">{item.error}</small> : null}
                <div className="attachment-upload-actions">
                  {item.state === "LOCAL_ERROR" && availability === "enabled" ? (
                    <button className="secondary compact" onClick={() => retry(item)} type="button">
                      Încearcă din nou
                    </button>
                  ) : null}
                  {!item.attachmentId &&
                  (item.state === "SELECTED" || item.state === "LOCAL_ERROR") ? (
                    <button
                      className="ghost compact"
                      onClick={() => removeItem(item.clientItemId)}
                      type="button"
                    >
                      Elimină selecția
                    </button>
                  ) : null}
                  {item.attachmentId &&
                  (item.state === "INITIATED" ||
                    item.state === "UPLOADED" ||
                    item.state === "FAILED" ||
                    item.state === "LOCAL_ERROR") ? (
                    <button
                      className="ghost compact"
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
    </section>
  );
}
