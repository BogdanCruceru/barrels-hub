import { ConfigProvider } from "antd";
import { ChatIcon } from "./ChatIcon";
import { recipientCount } from "./presentation";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { CommunicationWrite } from "@barrels/contracts";
import { ApiError, communicationApi, recoveryInstance } from "../api";
import { isPdfSelection, sameSelectedFile } from "../attachments/attachment-upload-state";
import { pwaOperations } from "../pwa-update-safety";
import { RecipientSelector, type RecipientSelection } from "./RecipientSelector";

type FileDraft = { id: string; file: File; kind: "PDF" | "PHOTO" };
function DraftFile({
  item,
  status,
  remove,
  retry,
}: {
  item: FileDraft;
  status: string;
  remove: () => void;
  retry?: () => void;
}) {
  const [preview, setPreview] = useState("");
  useEffect(() => {
    if (item.kind !== "PHOTO" || !URL.createObjectURL) return;
    const url = URL.createObjectURL(item.file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [item]);
  return (
    <li className="communication-draft-file">
      {preview ? (
        <img src={preview} alt="" />
      ) : (
        <b className="communication-file-icon">{item.kind === "PDF" ? "PDF" : "Foto"}</b>
      )}
      <div>
        <strong>{item.file.name}</strong>
        <small>
          {Math.ceil(item.file.size / 1024)} KiB · {status}
        </small>
      </div>
      <button
        type="button"
        className="secondary compact"
        aria-label={"Elimină " + item.file.name}
        onClick={remove}
      >
        Elimină
      </button>
      {retry && <button type="button" className="secondary compact" onClick={retry}>Reîncearcă</button>}
    </li>
  );
}
export function CommunicationComposer({
  token,
  id,
  userId,
  kind,
  initialFiles,
  onSent,
  onSendingChange,
  onAttachmentMenuChange,
}: {
  token: string;
  id: string;
  userId: string;
  kind: CommunicationWrite["kind"];
  initialFiles?: readonly File[];
  onSent: () => void;
  onSendingChange?: (pending: boolean) => void;
  onAttachmentMenuChange?: (open: boolean) => void;
}) {
  const [subject, setSubject] = useState(""),
    [body, setBody] = useState(""),
    [files, setFiles] = useState<FileDraft[]>(() => (initialFiles ?? []).map(file => ({
      file, id: crypto.randomUUID(), kind: isPdfSelection(file) ? "PDF" : "PHOTO",
    })));
  const [staged, setStaged] = useState(Boolean(initialFiles?.length));
  const messageField = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = messageField.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = el.scrollHeight + 2 + "px";
    }
  }, [body]);
  const [recipients, setRecipients] = useState<RecipientSelection>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [recipientRefresh, refreshRecipients] = useState({ revision: 0, expand: false });
  const [uncertain, setUncertain] = useState(false);
  const [menu, showMenu] = useState(false),
    [confirmed, setConfirmed] = useState(false);
  const menuId = useId();
  const menuPanel = useRef<HTMLDivElement>(null);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menu || kind !== "REPLY") return;
    onAttachmentMenuChange?.(true);
    const outside = (e: PointerEvent) => {
      if (e.target instanceof Node && !menuPanel.current?.contains(e.target) && !menuTrigger.current?.contains(e.target))
        showMenu(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") { showMenu(false); menuTrigger.current?.focus(); }
    };
    menuPanel.current?.querySelector("input")?.focus({ preventScroll: true });
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
      onAttachmentMenuChange?.(false);
    };
  }, [menu, kind, onAttachmentMenuChange]);
  const operation = useRef(crypto.randomUUID());
  const pending = useRef<{ write: CommunicationWrite; attachmentsOnly: boolean } | undefined>(undefined);
  const sending = useRef(false);
  const [activeFile, setActiveFile] = useState<string>();
  const [cancellableFile, setCancellableFile] = useState<string>();
  const [fileErrors, setFileErrors] = useState<Record<string, { message: string; retryable: boolean }>>({});
  const activePut = useRef<AbortController | undefined>(undefined);
  const attempted = useRef(new Set<string>());
  const ready = useRef(new Set<string>());
  const draftExists = useRef(false);
  const scope = "barrels:communication:" + recoveryInstance() + ":" + userId + ":" + id;
  const receipt = scope + ":" + operation.current;
  const mediaReceipt = (fileId: string) => scope + ":media:" + fileId;

  function choose(list: FileList | null, type: FileDraft["kind"]) {
    if (!list?.length || sending.current || pending.current || uncertain) return;
    const picked: File[] = [];
    for (const file of Array.from(list)) {
      if (!files.some(item => sameSelectedFile(item.file, file)) && !picked.some(item => sameSelectedFile(item, file))) {
        picked.push(file);
      }
    }
    const selected = picked.filter(file => file.size > 0 && file.size <= 10_485_760 &&
      (type !== "PDF" || isPdfSelection(file))).slice(0, 10 - files.length);
    const selectionError = selected.length !== picked.length
      ? "Selectează fotografii sau PDF-uri valide. Limita este de 10 fișiere și 10 MiB per fișier."
      : "";
    if (!selected.length) {
      setError(selectionError);
      return;
    }
    const batch = selected.map(file => ({ file, id: crypto.randomUUID(), kind: type }));
    setFiles(previous => [...previous, ...batch]);
    showMenu(false);
    if (staged) setError(selectionError);
    else void submit(kind === "REPLY" ? "attachments" : "prepare", batch, selectionError);
  }

  function removeLocalFile(fileId: string) {
    attempted.current.delete(fileId);
    ready.current.delete(fileId);
    setFiles(current => current.filter(item => item.id !== fileId));
    setFileErrors(current => {
      const next = { ...current };
      delete next[fileId];
      return next;
    });
  }

  async function cancelReservation(fileId: string) {
    const key = mediaReceipt(fileId);
    try {
      await communicationApi(token, "/" + id + "/media/" + fileId + "/cancel", {}, key + ":cancel");
    } catch (failure) {
      if (!(failure instanceof ApiError && failure.status === 404)) throw failure;
    }
    for (const phase of ["reserve", "put", "finish", "cancel"]) {
      pwaOperations.confirm(key + ":" + phase);
    }
    removeLocalFile(fileId);
  }

  async function removeFile(fileId: string) {
    if (sending.current || uncertain || pending.current) return;
    if (!attempted.current.has(fileId)) {
      removeLocalFile(fileId);
      return;
    }
    sending.current = true;
    setBusy(true);
    try {
      await cancelReservation(fileId);
      setError("");
    } catch {
      setError("Eliminarea nu a fost confirmată. Reîncearcă după reconectare.");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  async function prepareFile(item: FileDraft) {
    if (ready.current.has(item.id)) return true;
    const key = mediaReceipt(item.id);
    const path = "/" + id + "/media/" + item.id;
    setActiveFile(item.id);
    attempted.current.add(item.id);
    setFileErrors(current => {
      const next = { ...current };
      delete next[item.id];
      return next;
    });
    try {
      const upload = await communicationApi<{ ready: boolean; url?: string }>(
        token,
        "/" + id + "/media",
        { id: item.id, kind: item.kind, filename: item.file.name, bytes: item.file.size },
        key + ":reserve",
      );
      if (!upload.ready) {
        if (!upload.url) throw new Error("Rezervarea nu a furnizat încărcarea.");
        const transfer = new AbortController();
        activePut.current = transfer;
        setCancellableFile(item.id);
        try {
          await pwaOperations.run("PUT", async () => {
            const response = await fetch(upload.url!, {
              method: "PUT",
              body: item.file,
              credentials: "omit",
              cache: "no-store",
              referrerPolicy: "no-referrer",
              signal: transfer.signal,
            });
            if (!response.ok) throw new Error("Încărcarea a eșuat.");
          }, key + ":put");
        } catch (failure) {
          if (!transfer.signal.aborted) throw failure;
          await cancelReservation(item.id);
          return false;
        } finally {
          activePut.current = undefined;
          setCancellableFile(undefined);
        }
        await communicationApi(token, path + "/finish", {}, key + ":finish");
      }
      for (const phase of ["reserve", "put", "finish"]) pwaOperations.confirm(key + ":" + phase);
      ready.current.add(item.id);
      return true;
    } catch (failure) {
      const rejected = failure instanceof ApiError && failure.status === 422;
      setFileErrors(current => ({ ...current, [item.id]: {
        message: rejected ? failure.message + " Elimină fișierul sau înlocuiește-l."
          : "Pregătirea nu a fost confirmată. Verifică rețeaua și reîncearcă.",
        retryable: !rejected,
      } }));
      return false;
    } finally {
      setActiveFile(undefined);
    }
  }

  const messageReady = kind === "ADDED" || !!body.trim() || ((kind === "FIRST" || staged) && files.length > 0);
  const canSend = messageReady &&
    (kind !== "FIRST" || (!!subject.trim() && (staged || files.every(file => ready.current.has(file.id))))) &&
    (kind === "REPLY" || !!recipients?.total);
  const sendLabel = kind === "FIRST" && recipients &&
    (recipients.criteria.all || recipients.total > 1)
    ? "Trimite către " + recipientCount(recipients.total)
    : "Trimite";

  async function submit(mode: "primary" | "prepare" | "attachments" = "primary", selected = files, selectionError = "") {
    if (sending.current || (!pending.current && mode === "primary" && !canSend)) return;
    if (mode === "primary" && kind === "ADDED" && !confirmed && !pending.current) {
      setConfirmed(true);
      return;
    }
    sending.current = true;
    setBusy(true);
    setError(selectionError);
    const marker = operation.current;
    try {
      if (pending.current && uncertain) {
        const known = await communicationApi<{ committed: boolean }>(token, "/" + id + "/receipts/" + marker);
        if (known.committed) {
          pwaOperations.confirm(receipt);
          finish();
          return;
        }
      }
      if (!pending.current) {
        if (kind === "FIRST" && !draftExists.current) {
          await communicationApi(token, "/" + id + "/draft", {}, receipt + ":draft");
          draftExists.current = true;
        }
        const media: string[] = [];
        if (mode !== "primary" || staged) {
          for (const item of selected) {
            if (await prepareFile(item)) media.push(item.id);
          }
          if (mode === "prepare" || (mode === "attachments" && !media.length)) return;
          if (mode === "primary" && media.length !== selected.length) {
            setError("Unele fișiere nu sunt pregătite. Reîncearcă trimiterea sau elimină fișierele cu erori.");
            return;
          }
        }
        const approval = recipients && {
          criteria: recipients.criteria,
          fingerprint: recipients.fingerprint,
          confirmedAll: recipients.criteria.all && (kind === "FIRST" ? mode === "primary" : confirmed),
        };
        const common = {
          body: mode === "attachments" ? "" : body.trim(),
          media: kind === "FIRST" ? files.map(file => file.id) : media,
          operationId: marker,
        };
        const write: CommunicationWrite = kind === "FIRST"
          ? { ...common, kind, subject: subject.trim(), recipients: approval! }
          : kind === "ADDED" ? { kind, operationId: marker, confirmedHistory: true, recipients: approval! }
          : { ...common, kind };
        try {
          localStorage.setItem(receipt, JSON.stringify({ id, operation: marker }));
        } catch {
          setError("Permite stocarea locală pentru verificarea trimiterii după întrerupere.");
          if (mode === "attachments") markPublishError(media);
          return;
        }
        pending.current = { write, attachmentsOnly: mode === "attachments" };
      }
      await communicationApi(token, "/" + id + "/messages", pending.current.write, receipt);
      finish();
    } catch (failure) {
      let message = failure instanceof Error ? failure.message : "Trimiterea a eșuat. Reîncearcă.";
      if (pending.current && failure instanceof ApiError && [400, 401, 403, 404, 409, 422].includes(failure.status)) {
        const { write, attachmentsOnly } = pending.current;
        if (attachmentsOnly && write.kind === "REPLY") markPublishError(write.media);
        forgetReceipt();
        pwaOperations.confirm(receipt);
        pending.current = undefined;
        setUncertain(false);
        setConfirmed(false);
        const recipientConflict = write.kind === "FIRST" && failure.status === 409 &&
          message === "Lista destinatarilor s-a schimbat. Verifică lista actualizată.";
        if (write.kind === "FIRST") setRecipients(undefined);
        if (recipientConflict) message += " Apoi apasă din nou butonul de trimitere.";
        refreshRecipients(({ revision }) => ({ revision: revision + 1, expand: recipientConflict }));
      } else if (pending.current) {
        setUncertain(true);
      } else {
        for (const item of selected) {
          if (!ready.current.has(item.id)) markPublishError([item.id]);
        }
      }
      setError(pending.current ? "Publicarea nu este confirmată. Verifică rezultatul înainte să reîncerci."
        : message);
    } finally {
      sending.current = false;
      setBusy(false);
    }

    function markPublishError(ids: string[]) {
      setFileErrors(current => ({
        ...current,
        ...Object.fromEntries(ids.map(mediaId => [mediaId, { message: "Publicarea nu este confirmată.", retryable: true }])),
      }));
    }

    function forgetReceipt() {
      try { localStorage.removeItem(receipt); } catch { /* A verified result remains valid. */ }
    }

    function finish() {
      const confirmedWrite = pending.current;
      forgetReceipt();
      pending.current = undefined;
      setUncertain(false);
      setConfirmed(false);
      if (confirmedWrite?.write.kind === "REPLY" && (confirmedWrite.attachmentsOnly || staged)) {
        for (const mediaId of confirmedWrite.write.media) removeLocalFile(mediaId);
        if (!confirmedWrite.attachmentsOnly) setBody("");
      } else {
        setBody("");
        if (confirmedWrite?.write.kind === "FIRST") {
          setFiles([]);
          ready.current.clear();
          attempted.current.clear();
        }
      }
      setStaged(false);
      operation.current = crypto.randomUUID();
      onSent();
    }
  }
  const missing =
    kind === "FIRST" && !subject.trim()
      ? "Completează subiectul informării."
      : kind !== "REPLY" && !recipients?.total
        ? "Selectează cel puțin un destinatar."
        : !messageReady
          ? "Scrie un mesaj sau atașează o fotografie ori un PDF."
          : "";
  useEffect(() => {
    onSendingChange?.(busy || uncertain);
    return () => onSendingChange?.(false);
  }, [busy, uncertain, onSendingChange]);
  const locked = busy || uncertain || confirmed;
  const dirty = kind !== "REPLY" || !!body || !!files.length || busy || uncertain;
  return (
    <section
      className={"communication-composer mode-" + kind.toLowerCase()}
      data-pwa-draft={dirty}
      data-navigation-pending={busy}
      data-navigation-uncertain={uncertain}
      data-navigation-draft={Boolean(subject || body || files.length || busy || uncertain || confirmed)}
      data-pwa-clean-communication={!dirty}
      aria-busy={busy}
    >
      <ConfigProvider componentDisabled={locked}>
        <fieldset disabled={locked}>
          {kind === "FIRST" && (
            <label>
              <span>
                Subiect <span aria-hidden="true">*</span>
              </span>
              <input
                aria-label="Subiect"
                placeholder="Subiectul informării"
                value={subject}
                maxLength={180}
                onChange={(e) => setSubject(e.target.value)}
                required
              />
            </label>
          )}
          {kind !== "REPLY" && (
            <RecipientSelector
              token={token}
              id={kind === "ADDED" ? id : undefined}
              onChange={setRecipients}
              revision={recipientRefresh.revision}
              expandOnRefresh={recipientRefresh.expand}
            />
          )}
          {kind !== "ADDED" && (
            <>
              <label className="communication-message-field">
                <span className="message-label">Mesaj</span>
                <textarea
                  ref={messageField}
                  rows={kind === "REPLY" ? 1 : 2}
                  placeholder="Scrie un mesaj…"
                  aria-label="Mesaj"
                  value={body}
                  maxLength={2000}
                  onChange={(e) => setBody(e.target.value)}
                />
              </label>
              {menu && (
                <div className="communication-file-options" role="group" aria-label="Atașamente"
                  id={menuId} ref={menuPanel}>
                  {(["Fotografiază", "Alege fotografii", "Alege documente PDF"] as const).map((label, i) => (
                    <label className="secondary communication-file-choice" key={label}>
                      <span>{label}</span>
                      <input
                        type="file"
                        capture={i === 0 ? "environment" : undefined}
                        accept={i === 2 ? "application/pdf,.pdf" : "image/*"}
                        multiple={i !== 0}
                        onChange={(e) => {
                          choose(e.target.files, i === 2 ? "PDF" : "PHOTO");
                          e.target.value = "";
                        }}
                      />
                    </label>
                  ))}
                </div>
              )}
              {files.length > 0 && (
                <div aria-live="polite" className="communication-selected-files">
                  <small>{files.length} / 10 atașamente</small>
                  {activeFile && <progress aria-label="Atașamente pregătite" max={files.length}
                    value={files.filter(file => ready.current.has(file.id)).length} />}
                  <ul>
                    {files.map((f) => (
                      <DraftFile
                        key={f.id}
                        item={f}
                        status={
                          fileErrors[f.id]?.message ?? (activeFile === f.id ? "Se pregătește…"
                            : ready.current.has(f.id) ? "Pregătit pentru trimitere" : "Selectat pe dispozitiv")
                        }
                        remove={() => void removeFile(f.id)}
                        retry={!staged && fileErrors[f.id]?.retryable
                          ? () => void submit(kind === "REPLY" ? "attachments" : "prepare", [f]) : undefined}
                      />
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </fieldset>
      </ConfigProvider>
      {missing && !uncertain && <small className="communication-hint">{missing}</small>}
      {cancellableFile && <button type="button" className="secondary compact"
        onClick={() => activePut.current?.abort()}>Anulează încărcarea</button>}
      {confirmed && (
        <p role="status">
          Noii participanți vor avea acces la întregul istoric al informării, inclusiv la mesajele,
          fotografiile și documentele PDF transmise anterior. {recipientCount(recipients?.total ?? 0)}.
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="communication-send-actions">
        {kind !== "ADDED" && (
          <button
            type="button"
            className="secondary compact"
            disabled={locked}
            onClick={() => showMenu(!menu)}
            aria-expanded={menu}
            aria-controls={menu ? menuId : undefined}
            ref={menuTrigger}
            aria-label="Atașează fișiere"
          >
            {kind === "REPLY" && <ChatIcon name="attach" />}
            <span className="reply-action-label">📎 Atașează</span>
          </button>
        )}
        <button
          className="primary"
          type="button"
          disabled={busy || (!canSend && !uncertain)}
          onClick={() => void submit()}
        >
          {kind === "REPLY" && <ChatIcon name="send" />}
          <span className={busy || uncertain || confirmed ? "reply-action-status" : "reply-action-label"}>{busy
            ? "Se trimite…"
            : uncertain
              ? "Verifică și reîncearcă"
              : kind === "ADDED"
                ? (confirmed ? "Confirmă adăugarea" : "Adaugă participanți")
                : sendLabel}</span>
        </button>
        {confirmed && !busy && !uncertain && (
          <button type="button" className="secondary" onClick={() => setConfirmed(false)}>
            Anulează
          </button>
        )}
      </div>
    </section>
  );
}
