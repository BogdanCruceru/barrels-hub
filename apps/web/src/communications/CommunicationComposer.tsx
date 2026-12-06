import { ConfigProvider } from "antd";
import { ChatIcon } from "./ChatIcon";
import { recipientCount } from "./presentation";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { CommunicationWrite } from "@barrels/contracts";
import { ApiError, communicationApi, recoveryInstance } from "../api";
import { pwaOperations } from "../pwa-update-safety";
import { RecipientSelector, type RecipientSelection } from "./RecipientSelector";

type FileDraft = { id: string; file: File; kind: "PDF" | "PHOTO" };
function DraftFile({
  item,
  status,
  remove,
}: {
  item: FileDraft;
  status: string;
  remove: () => void;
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
    </li>
  );
}
export function CommunicationComposer({
  token,
  id,
  userId,
  kind,
  onSent,
  onSendingChange,
  onAttachmentMenuChange,
}: {
  token: string;
  id: string;
  userId: string;
  kind: CommunicationWrite["kind"];
  onSent: () => void;
  onSendingChange?: (pending: boolean) => void;
  onAttachmentMenuChange?: (open: boolean) => void;
}) {
  const [subject, setSubject] = useState(""),
    [body, setBody] = useState(""),
    [files, setFiles] = useState<FileDraft[]>([]);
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
  const [revision, refresh] = useState(0),
    [uncertain, setUncertain] = useState(false);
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
  const operation = useRef(crypto.randomUUID()),
    pending = useRef<CommunicationWrite | undefined>(undefined),
    sending = useRef(false);
  const [activeFile, setActiveFile] = useState<string>(),
    [failedFile, setFailedFile] = useState<string>();
  const [rejectedFile, setRejectedFile] = useState<{ id: string; reason: string }>();
  const attempted = useRef(new Set<string>());
  const ready = useRef(new Set<string>()),
    draftExists = useRef(false);
  const receipt =
    "barrels:communication:" +
    recoveryInstance() +
    ":" +
    userId +
    ":" +
    id +
    ":" +
    operation.current;
  function choose(list: FileList | null, type: FileDraft["kind"]) {
    if (!list?.length) return;
    const next = Array.from(list);
    if (next.length + files.length > 10 || next.some((f) => !f.size || f.size > 10485760)) {
      setError("Maximum 10 fișiere și 10 MiB per fișier.");
      return;
    }
    setError("");
    setFiles([...files, ...next.map((file) => ({ file, id: crypto.randomUUID(), kind: type }))]);
    showMenu(false);
  }
  async function removeFile(fileId: string) {
    if (sending.current || uncertain) return;
    if (attempted.current.has(fileId)) {
      const key = receipt + ":" + fileId;
      sending.current = true;
      setBusy(true);
      try {
        await communicationApi(
          token,
          "/" + id + "/media/" + fileId + "/cancel",
          {},
          key + ":cancel",
        );
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 404)) {
          setError("Eliminarea nu a fost confirmată. Reîncearcă după reconectare.");
          return;
        }
      } finally {
        sending.current = false;
        setBusy(false);
      }
      for (const phase of ["reserve", "put", "finish", "cancel"])
        pwaOperations.confirm(key + ":" + phase);
      attempted.current.delete(fileId);
      ready.current.delete(fileId);
    }
    setFiles((current) => current.filter((item) => item.id !== fileId));
    if (rejectedFile?.id === fileId) setRejectedFile(undefined);
    setError("");
  }
  const messageReady = kind === "ADDED" || !!body.trim() || files.length > 0;
  const canSend =
    !rejectedFile && messageReady &&
    (kind !== "FIRST" || !!subject.trim()) &&
    (kind === "REPLY" || !!recipients?.total);
  const needsConfirm = kind === "ADDED" || !!recipients?.criteria.all;
  async function send() {
    if (sending.current || (!canSend && !pending.current)) return;
    if (needsConfirm && !confirmed && !pending.current) {
      setConfirmed(true);
      return;
    }
    sending.current = true;
    setBusy(true);
    setError("");
    const marker = operation.current;
    let uploading: string | undefined;
    let validatingPdf = false;
    try {
      if (uncertain) {
        const known = await communicationApi<{ committed: boolean }>(
          token,
          "/" + id + "/receipts/" + marker,
        );
        if (known.committed) {
          pwaOperations.confirm(receipt);
          finish();
          return;
        }
      }
      if (kind === "FIRST" && !draftExists.current) {
        await communicationApi(token, "/" + id + "/draft", {}, receipt + ":draft");
        draftExists.current = true;
      }
      for (const item of files) {
        if (ready.current.has(item.id)) continue;
        const key = receipt + ":" + item.id;
        uploading = item.id;
        setActiveFile(item.id);
        setFailedFile(undefined);
        attempted.current.add(item.id);
        const upload = await communicationApi<{ ready: boolean; url?: string }>(
          token,
          "/" + id + "/media",
          { id: item.id, kind: item.kind, filename: item.file.name, bytes: item.file.size },
          key + ":reserve",
        );
        if (!upload.ready) {
          if (!upload.url) throw Error("Rezervarea nu a furnizat încărcarea.");
          await pwaOperations.run(
            "PUT",
            async () => {
              const response = await fetch(upload.url!, {
                method: "PUT",
                body: item.file,
                credentials: "omit",
                cache: "no-store",
                referrerPolicy: "no-referrer",
              });
              if (!response.ok) throw Error("Încărcarea a eșuat.");
            },
            key + ":put",
          );
          validatingPdf = item.kind === "PDF";
          await communicationApi(
            token,
            "/" + id + "/media/" + item.id + "/finish",
            {},
            key + ":finish",
          );
          validatingPdf = false;
        }
        pwaOperations.confirm(key + ":put");
        pwaOperations.confirm(key + ":finish");
        ready.current.add(item.id);
        uploading = undefined;
        setActiveFile(undefined);
      }
      const approval = recipients && {
        criteria: recipients.criteria,
        fingerprint: recipients.fingerprint,
        confirmedAll: recipients.criteria.all && confirmed,
      };
      const common = { body: body.trim(), media: files.map((f) => f.id), operationId: marker };
      pending.current ??=
        kind === "FIRST"
          ? { ...common, kind, subject: subject.trim(), recipients: approval! }
          : kind === "ADDED"
            ? { kind, operationId: marker, confirmedHistory: true, recipients: approval! }
            : { ...common, kind };
      // Only operation identifiers survive a forced close. Never store message content or signed URLs.
      localStorage.setItem(receipt, JSON.stringify({ id, operation: marker }));
      await communicationApi(token, "/" + id + "/messages", pending.current, receipt);
      finish();
    } catch (e) {
      if (uploading && validatingPdf && e instanceof ApiError && e.status === 422) {
        setRejectedFile({ id: uploading, reason: e.message });
        setFailedFile(undefined);
        setConfirmed(false);
      } else if (uploading) setFailedFile(uploading);
      if (
        pending.current &&
        e instanceof ApiError &&
        [400, 403, 404, 409, 422].includes(e.status)
      ) {
        localStorage.removeItem(receipt);
        pwaOperations.confirm(receipt);
        pending.current = undefined;
        setUncertain(false);
        setConfirmed(false);
        refresh((v) => v + 1);
      } else if (pending.current) setUncertain(true);
      setError(e instanceof Error ? e.message : "Trimiterea a eșuat. Reîncearcă.");
    } finally {
      sending.current = false;
      setBusy(false);
      setActiveFile(undefined);
    }
    function finish() {
      localStorage.removeItem(receipt);
      pending.current = undefined;
      setUncertain(false);
      setConfirmed(false);
      setBody("");
      setFiles([]);
      ready.current.clear();
      attempted.current.clear();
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
              revision={revision}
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
                  {(["Cameră", "Galerie", "Document PDF"] as const).map((label, i) => (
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
                  <ul>
                    {files.map((f) => (
                      <DraftFile
                        key={f.id}
                        item={f}
                        status={
                          ready.current.has(f.id)
                            ? "Pregătit pentru trimitere"
                            : activeFile === f.id
                              ? "Se încarcă…"
                              : rejectedFile?.id === f.id
                                ? rejectedFile.reason + " Elimină fișierul sau înlocuiește-l cu alt document."
                              : failedFile === f.id
                                ? "Încărcare eșuată · reîncearcă trimiterea"
                                : "Selectat pe dispozitiv"
                        }
                        remove={() => void removeFile(f.id)}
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
      {confirmed && (
        <p role="status">
          {kind === "ADDED"
            ? "Noii participanți vor avea acces la întregul istoric al informării, inclusiv la mesajele, fotografiile și documentele PDF transmise anterior. "
            : "Trimiți către întreaga companie. "}
          {recipientCount(recipients?.total ?? 0)}.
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
          disabled={busy || !canSend}
          onClick={() => void send()}
        >
          {kind === "REPLY" && <ChatIcon name="send" />}
          <span className={busy || uncertain || confirmed ? "reply-action-status" : "reply-action-label"}>{busy
            ? "Se trimite…"
            : uncertain
              ? "Verifică și reîncearcă"
              : confirmed
                ? kind === "ADDED"
                  ? "Confirmă adăugarea"
                  : "Confirmă trimiterea"
                : kind === "ADDED"
                  ? "Adaugă participanți"
                  : "Trimite"}</span>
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
