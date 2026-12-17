import { Alert, Button, ConfigProvider, Radio, Select } from "antd";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import type { CommunicationSummary } from "@barrels/contracts";
import {
  canWriteCommunications,
  communicationApi,
  listTasks,
  readTaskTimeline,
  subscribeReleaseCompatibility,
  supportsAttachmentDocuments,
  supportsConversationPhotos,
  supportsTaskTimeline,
} from "../api";
import { useAttachmentFeatureAvailability } from "../attachments/attachment-feature-state";
import { isHeicOrHeif, isPdfSelection } from "../attachments/attachment-file-selection";
import { useAuth } from "../auth";
import { brand } from "../brand";
import { LoginBrand } from "../BrandIdentity";
import { accessSharedBatch, readShareOwner, type SharedBatch } from "./inbox";
import { shareErrors, validShareId } from "./protocol";
import { listenToShareOwner } from "./session";
import { useShareHandoff } from "./ShareHandoff";
import "./share-target.css";

type Destination = "report" | "new" | "communication" | "task";
type Choice = { value: string; label: string };

const communicationPageSize = 30;

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const change = () => setOnline(navigator.onLine);
    window.addEventListener("online", change);
    window.addEventListener("offline", change);
    return () => {
      window.removeEventListener("online", change);
      window.removeEventListener("offline", change);
    };
  }, []);
  return online;
}

function SharedFileRow({ file, remove, disabled }: { file: File; remove(): void; disabled: boolean }) {
  const pdf = isPdfSelection(file);
  const [preview, setPreview] = useState<string>();
  useEffect(() => {
    if (pdf || isHeicOrHeif(file) || !URL.createObjectURL) return;
    const objectUrl = URL.createObjectURL(file);
    setPreview(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file, pdf]);
  return (
    <li className="share-file">
      {preview ? <img src={preview} alt="" /> : <span className="share-file-kind">{pdf ? "PDF" : "Foto"}</span>}
      <span className="share-file-name">
        <strong>{file.name}</strong>
        <small>{Math.ceil(file.size / 1024).toLocaleString("ro-RO")} KiB</small>
      </span>
      <Button aria-label={"Elimină " + file.name} disabled={disabled} onClick={remove}>Elimină</Button>
    </li>
  );
}

export function SignInToShare() {
  return (
    <main className="login-shell">
      <section className="login-card">
        <LoginBrand />
        <div className="login-content">
          <h1>Importă fișiere</h1>
          <p>{shareErrors.session}</p>
          <Link className="primary" to="/login" replace>Autentificare</Link>
        </div>
      </section>
    </main>
  );
}

export function ShareTargetPage() {
  const { token, principal, reloadAccess } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const handoff = useShareHandoff();
  const online = useOnline();
  const userId = principal?.userId;
  const search = new URLSearchParams(location.search);
  const id = search.get("import");
  const errorCode = search.get("error");
  const initialError = errorCode && Object.hasOwn(shareErrors, errorCode)
    ? shareErrors[errorCode as keyof typeof shareErrors] : shareErrors.unavailable;
  const verify = location.state?.verifyShareSession === true;
  const [batch, setBatch] = useState<SharedBatch>();
  const [removed, setRemoved] = useState<number[]>([]);
  const [failure, setFailure] = useState("");
  const [retry, setRetry] = useState(0);
  const [destination, setDestination] = useState<Destination>();
  const [selected, setSelected] = useState("");
  const [offset, setOffset] = useState(0);
  const [archived, setArchived] = useState(false);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [loading, setLoading] = useState(false);
  const [targetError, setTargetError] = useState("");
  const [moving, setMoving] = useState(false);
  const inFlight = useRef(false);
  const leaving = useRef(false);
  useEffect(() => { leaving.current = false; return () => { leaving.current = true; }; }, []);

  const canCommunicate = useSyncExternalStore(subscribeReleaseCompatibility, canWriteCommunications);
  const timeline = useSyncExternalStore(subscribeReleaseCompatibility, supportsTaskTimeline);
  const taskAttachments = useSyncExternalStore(subscribeReleaseCompatibility, supportsConversationPhotos);
  const documents = useSyncExternalStore(subscribeReleaseCompatibility, supportsAttachmentDocuments);
  const attachments = useAttachmentFeatureAvailability();
  const received = batch?.files.filter((_, index) => !removed.includes(index)) ?? [];
  const requiresPdf = received.some(isPdfSelection);
  const needsChoice = destination === "communication" || destination === "task";
  const reportAllowed = attachments !== "disabled" && !!principal?.locationIds.length && (!requiresPdf || documents);
  const taskAllowed = timeline && taskAttachments && attachments !== "disabled" && (!requiresPdf || documents);
  const canProceed = destination === "report" ? reportAllowed : destination === "task" ? taskAllowed : canCommunicate;

  useEffect(() => {
    if (!userId || !validShareId(id)) return;
    let active = true;
    async function read() {
      if (verify) await reloadAccess();
      const local = await accessSharedBatch(id!, userId!);
      if (!active) return;
      if (local) setBatch(local);
      else setFailure(shareErrors.unavailable);
    }
    if (online) {
      setFailure("");
      void read().catch(() => { if (active) setFailure("Sesiunea nu a putut fi verificată. Reîncearcă."); });
    }
    return () => { active = false; };
  }, [id, online, reloadAccess, retry, userId, verify]);

  useEffect(() => {
    if (!batch) return;
    let live = true;
    const expire = () => {
      setBatch(undefined);
      setFailure(shareErrors.unavailable);
      void accessSharedBatch(batch.id, batch.owner.userId!, true).catch(() => undefined);
    };
    const timeout = window.setTimeout(expire, Math.max(0, batch.expiresAt - Date.now()));
    const verifyOwner = () => {
      if (Date.now() >= batch.expiresAt) { expire(); return; }
      void readShareOwner().then(owner => {
        if (live && owner?.epoch !== batch.owner.epoch) expire();
      }, () => { if (live) expire(); });
    };
    const cleanup = listenToShareOwner(verifyOwner);
    verifyOwner();
    return () => { live = false; window.clearTimeout(timeout); cleanup(); };
  }, [batch]);

  useEffect(() => {
    if (!needsChoice || !token || !online || !canProceed) return;
    const abort = new AbortController();
    setLoading(true);
    setChoices([]);
    setTargetError("");
    const data = destination === "task"
      ? listTasks(token, { signal: abort.signal, cache: "no-store" }).then(rows =>
        rows.map(task => ({ value: task.id, label: task.code + " · " + task.title })))
      : communicationApi<CommunicationSummary[]>(token, "?archived=" + archived + "&offset=" + offset,
        undefined, undefined, abort.signal).then(rows => rows.map(item => ({ value: item.id, label: item.subject })));
    void data.then(rows => {
      if (!abort.signal.aborted) setChoices(rows);
    }).catch(() => {
      if (!abort.signal.aborted) setTargetError("Lista nu a putut fi încărcată. Reîncearcă.");
    }).finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [archived, canProceed, destination, needsChoice, offset, online, retry, token]);

  async function proceed() {
    if (!token || !userId || !batch || !handoff || !received.length || !navigator.onLine || inFlight.current ||
        !destination || !canProceed || (needsChoice && !selected)) return;
    inFlight.current = true;
    setMoving(true);
    setTargetError("");
    try {
      let next = "/new?kind=PROBLEM_REPORT";
      if (destination === "new") next = "/communications/new";
      if (destination === "communication") {
        await communicationApi<CommunicationSummary>(token, "/" + encodeURIComponent(selected));
        next = "/communications/" + encodeURIComponent(selected);
      }
      if (destination === "task") {
        const access = await readTaskTimeline(token, selected, false, {});
        if (access.access !== "conversation" || !access.photoUploadEnabled) {
          setTargetError("Nu poți publica atașamente în conversația acestui Task. Alege alt Task.");
          return;
        }
        next = "/tasks?taskId=" + encodeURIComponent(selected) + "&conversation=1";
      }
      if (leaving.current) return;
      const claimed = await accessSharedBatch(batch.id, userId, true);
      if (!claimed || claimed.owner.epoch !== batch.owner.epoch) {
        setBatch(undefined);
        setFailure(shareErrors.unavailable);
        return;
      }
      if (!leaving.current) handoff.openDestination(claimed, received, next);
    } catch {
      setTargetError("Destinația nu poate fi deschisă. Verifică accesul sau alege altă destinație.");
    } finally {
      inFlight.current = false;
      setMoving(false);
    }
  }

  function cancel() {
    if (userId && validShareId(id)) void accessSharedBatch(id, userId, true).catch(() => undefined);
    void navigate("/", { replace: true });
  }

  const problem = !validShareId(id) ? initialError : failure;
  const count = received.length;
  return (
    <ConfigProvider theme={brand.id === "report-track" ? {} : { token: { colorPrimary: brand.themeColor } }}>
    <section className="page share-page" data-pwa-draft={validShareId(id) && (!problem || !!batch)}>
      <header className="share-heading">
        <img src={brand.icons.regular192} alt="" />
        <div><p>{brand.productName}</p><h1>Importă fișiere</h1></div>
      </header>
      {!online && <Alert type="warning" showIcon message="Ești offline. Reconectează-te pentru a continua importul." />}
      {problem && <Alert type="warning" showIcon message={problem} />}
      {failure.endsWith("Reîncearcă.") && online &&
        <Button onClick={() => setRetry(value => value + 1)}>Încearcă din nou</Button>}
      {!batch && validShareId(id) && !problem && online && <p role="status">Se verifică importul…</p>}
      {batch && <>
        <div className="share-panel">
          <h2>{count} {count === 1 ? "fișier primit" : "fișiere primite"}</h2>
          {batch.rejected > 0 && <Alert type="warning" showIcon
            message={batch.rejected === 1 ? "Un fișier a fost omis. Verifică formatul și dimensiunea." :
              batch.rejected + " fișiere au fost omise. Verifică formatul și dimensiunea."} />}
          <ul className="share-files">
            {batch.files.map((file, index) => removed.includes(index) ? null : <SharedFileRow
              key={index} file={file} disabled={moving} remove={() => setRemoved(previous => [...previous, index])} />)}
          </ul>
        </div>
        <div className="share-panel">
          <h2>Unde vrei să le adaugi?</h2>
          <Radio.Group className="share-destinations" value={destination} disabled={moving} onChange={event => {
            setDestination(event.target.value as Destination);
            setSelected("");
            setOffset(0);
            setArchived(false);
            setTargetError("");
          }}>
            <Radio value="report" disabled={!reportAllowed}>Raportează o problemă</Radio>
            <Radio value="new" disabled={!canCommunicate}>Informare nouă</Radio>
            <Radio value="communication" disabled={!canCommunicate}>Informare existentă</Radio>
            <Radio value="task" disabled={!taskAllowed}>Task existent · Conversație</Radio>
          </Radio.Group>
          {requiresPdf && !documents && <p className="muted">Sesizările și Taskurile pot primi doar fotografii în această versiune.</p>}
          {needsChoice && <>
            <Select showSearch optionFilterProp="label" options={choices} value={selected || undefined}
              aria-label={destination === "task" ? "Alege Taskul" : "Alege informarea"}
              placeholder={destination === "task" ? "Caută un Task" : "Caută o informare"}
              loading={loading} disabled={moving || !online || loading}
              notFoundContent="Nu există rezultate în lista curentă." onChange={value => {
                setSelected(value);
                setTargetError("");
              }} />
            {destination === "communication" && <div className="share-pagination">
              <Button type="link" disabled={moving || loading} onClick={() => {
                setArchived(!archived);
                setOffset(0);
                setSelected("");
              }}>{archived ? "Informări active" : "Informări arhivate"}</Button>
              {offset > 0 && <Button disabled={moving || loading} onClick={() => {
                setSelected(""); setOffset(offset - communicationPageSize);
              }}>Înapoi</Button>}
              {choices.length === communicationPageSize && <Button disabled={moving || loading} onClick={() => {
                setSelected(""); setOffset(offset + communicationPageSize);
              }}>Mai departe</Button>}
            </div>}
          </>}
          {targetError && <Alert type="warning" showIcon message={targetError} />}
          {needsChoice && targetError && !choices.length &&
            <Button disabled={!online || loading} onClick={() => setRetry(value => value + 1)}>Reîncarcă lista</Button>}
        </div>
      </>}
      <div className="share-actions">
        <Button disabled={moving} onClick={cancel}>Anulează</Button>
        {batch && <Button type="primary" aria-label="Continuă" loading={moving}
          disabled={!count || !destination || !canProceed || !online || (needsChoice && (!selected || loading))}
          onClick={() => void proceed()}>Continuă</Button>}
      </div>
    </section>
    </ConfigProvider>
  );
}
