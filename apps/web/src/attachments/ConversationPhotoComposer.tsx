import { useCallback, useEffect, useRef, useState } from "react";
import type { AttachmentDto } from "@barrels/contracts";
import { ApiError, cancelAttachment, finalizeAttachment, listConversationDrafts } from "../api";
import { AttachmentUploader } from "./AttachmentUploader";
import { markAttachmentFeatureAvailable } from "./attachment-feature-state";
import { attachmentStatusLabels } from "./attachment-ui-policy";
import type { LocalUploadItem } from "./attachment-upload-state";

export interface PhotoSelection {
  ids: string[];
  pending: boolean;
}

interface ComposerProps {
  token: string;
  taskId: string;
  disabled: boolean;
  onChange(value: PhotoSelection): void;
}

export function ConversationPhotoComposer({ token, taskId, disabled, onChange }: ComposerProps) {
  const [open, setOpen] = useState(false);
  const [drafts, setDrafts] = useState<AttachmentDto[]>([]);
  const [items, setItems] = useState<readonly LocalUploadItem[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [failure, setFailure] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const deadline = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++generation.current;
    try {
      const rows = await listConversationDrafts(token, taskId);
      if (request !== generation.current) return;
      markAttachmentFeatureAvailable();
      setDrafts(rows);
      setFailure(false);
      setLoaded(true);
    } catch (error) {
      if (request !== generation.current) return;
      setDrafts([]);
      setFailure(true);
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) setLoaded(false);
    }
  }, [token, taskId]);

  useEffect(() => {
    if (open) void refresh();
    return () => { generation.current++; };
  }, [open, refresh]);

  const processing = drafts.some(photo => photo.status === "PROCESSING" || photo.status === "UPLOADED");
  useEffect(() => {
    if (!open || !processing) {
      deadline.current = 0;
      return;
    }
    if (!deadline.current) deadline.current = Date.now() + 60_000;
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      clearTimeout(timer);
      if (document.visibilityState === "hidden" || !navigator.onLine || Date.now() >= deadline.current) return;
      timer = setTimeout(() => {
        if (document.visibilityState !== "hidden" && navigator.onLine && Date.now() <= deadline.current) void refresh();
      }, 2500);
    }
    schedule();
    document.addEventListener("visibilitychange", schedule);
    window.addEventListener("online", schedule);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
      window.removeEventListener("online", schedule);
    };
  }, [open, processing, drafts, refresh]);

  useEffect(() => {
    const active = items.filter(item => item.state !== "CANCELLED");
    const selected = new Set([...chosen, ...active.flatMap(item => item.attachmentId ? [item.attachmentId] : [])]);
    const ids = drafts.filter(photo => selected.has(photo.id) && photo.status === "AVAILABLE").map(photo => photo.id).sort();
    const pending = !loaded || failure || busy || active.some(item => !item.attachmentId) || ids.length !== selected.size;
    onChange({ ids, pending: open && pending });
  }, [open, items, chosen, drafts, failure, loaded, busy, onChange]);

  async function reconcile(photo: AttachmentDto, action: "verify" | "cancel") {
    setBusy(true);
    try {
      if (action === "cancel") {
        await cancelAttachment(token, photo.id);
        setChosen(previous => previous.filter(id => id !== photo.id));
      } else {
        await finalizeAttachment(token, photo.id);
      }
      await refresh();
    } catch {
      setFailure(true);
    } finally {
      setBusy(false);
    }
  }

  if (!open) return (
    <button type="button" className="secondary compact" disabled={disabled} onClick={() => setOpen(true)}>Atașează fotografii</button>
  );
  const recovered = drafts.filter(photo => !items.some(item => item.attachmentId === photo.id));
  return (
    <fieldset disabled={disabled || busy} className="conversation-photo-drafts">
      <legend>Fotografii pentru mesaj</legend>
      {loaded && <AttachmentUploader allowUnknownAvailability attachmentRole="CONVERSATION" attachments={drafts}
        onLocalItemsChange={setItems} refreshAttachments={refresh} retainTerminalItems taskId={taskId} token={token} visible />}
      {recovered.map(photo => (
        <div key={photo.id} className="action-row">
          {photo.status === "AVAILABLE" ? (
            <label>
              <input type="checkbox" checked={chosen.includes(photo.id)} onChange={event => {
                const checked = event.target.checked;
                setChosen(previous => checked ? [...previous, photo.id] : previous.filter(id => id !== photo.id));
              }} />
              Include fotografia din {new Date(photo.createdAt).toLocaleString("ro-RO")}
            </label>
          ) : <span>{attachmentStatusLabels[photo.status]}</span>}
          {photo.status === "INITIATED" && <button type="button" onClick={() => void reconcile(photo, "verify")}>Verifică încărcarea</button>}
          <button type="button" onClick={() => void reconcile(photo, "cancel")}>Elimină fotografia</button>
        </div>
      ))}
      {failure && <p role="alert">Fotografiile nu au putut fi confirmate.</p>}
      {(processing || failure) && <button type="button" onClick={() => void refresh()}>Actualizează fotografiile</button>}
      <button type="button" className="ghost compact" onClick={() => {
        setOpen(false);
        setItems([]);
        setChosen([]);
        setLoaded(false);
      }}>Continuă fără fotografii</button>
    </fieldset>
  );
}
