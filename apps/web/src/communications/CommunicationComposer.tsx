import { useRef, useState } from "react";
import type { CommunicationWrite } from "@barrels/contracts";
import { ApiError, communicationApi, recoveryInstance } from "../api";
import { pwaOperations } from "../pwa-update-safety";
import { RecipientSelector, type RecipientSelection } from "./RecipientSelector";

type FileDraft = { id: string; file: File; kind: "PDF" | "PHOTO" };
export function CommunicationComposer({
  token,
  id,
  userId,
  kind,
  onSent,
}: {
  token: string;
  id: string;
  userId: string;
  kind: CommunicationWrite["kind"];
  onSent: () => void;
}) {
  const [subject, setSubject] = useState(""),
    [body, setBody] = useState(""),
    [files, setFiles] = useState<FileDraft[]>([]);
  const [recipients, setRecipients] = useState<RecipientSelection>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [revision, refresh] = useState(0),
    [uncertain, setUncertain] = useState(false);
  const [menu, showMenu] = useState(false),
    [confirmed, setConfirmed] = useState(false);
  const operation = useRef(crypto.randomUUID()),
    pending = useRef<CommunicationWrite | undefined>(undefined),
    sending = useRef(false);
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
    setError("");
  }
  const messageReady = kind === "ADDED" || !!body.trim() || files.length > 0;
  const canSend =
    messageReady &&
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
          await communicationApi(
            token,
            "/" + id + "/media/" + item.id + "/finish",
            {},
            key + ":finish",
          );
        }
        pwaOperations.confirm(key + ":put");
        pwaOperations.confirm(key + ":finish");
        ready.current.add(item.id);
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
  const dirty = kind !== "REPLY" || !!body || !!files.length || busy || uncertain;
  return (
    <section
      className="communication-composer"
      data-pwa-draft={dirty}
      data-pwa-clean-communication={!dirty}
      aria-busy={busy}
    >
      <fieldset disabled={busy || uncertain || confirmed}>
        {kind === "FIRST" && (
          <label>
            Subiect
            <input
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
            <label>
              Mesaj
              <textarea
                rows={2}
                aria-label="Mesaj"
                value={body}
                maxLength={2000}
                onChange={(e) => setBody(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="secondary compact"
              onClick={() => showMenu(!menu)}
              aria-expanded={menu}
              aria-label="Atașează fișiere"
            >
              📎 Atașează
            </button>
            {menu && (
              <div className="communication-file-options">
                {(["Cameră", "Galerie", "Document PDF"] as const).map((label, i) => (
                  <label key={label}>
                    {label}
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
            {files.map((f) => (
              <div key={f.id}>
                {f.file.name} · {Math.ceil(f.file.size / 1024)} KiB{" "}
                <button type="button" onClick={() => void removeFile(f.id)}>
                  Elimină
                </button>
              </div>
            ))}
          </>
        )}
      </fieldset>
      {confirmed && (
        <p role="status">
          {kind === "ADDED"
            ? "Persoanele adăugate vor vedea întregul istoric. "
            : "Trimiți către întreaga companie. "}
          {recipients?.total} destinatari.
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button
        className="primary"
        type="button"
        disabled={busy || !canSend}
        onClick={() => void send()}
      >
        {busy
          ? "Se trimite…"
          : uncertain
            ? "Verifică și reîncearcă"
            : confirmed
              ? "Confirmă trimiterea"
              : kind === "ADDED"
                ? "Adaugă participanți"
                : "Trimite"}
      </button>
      {confirmed && !busy && !uncertain && (
        <button type="button" className="secondary" onClick={() => setConfirmed(false)}>
          Înapoi
        </button>
      )}
    </section>
  );
}
