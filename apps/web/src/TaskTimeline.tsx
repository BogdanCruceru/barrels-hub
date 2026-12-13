import { Button, Input, Modal } from "antd";
import { BackButton } from "./app-navigation";
import type { ConversationCorrectionInput, TaskConversationMessageInput, TaskDto, TaskTimelineEntryDto } from "@barrels/contracts";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ApiError, correctTaskInConversation, getConversationPhotoReceipt, sendTaskConversationMessage } from "./api";
import { AttachmentGallery } from "./attachments/AttachmentGallery";
import { ConversationPhotoComposer, type PhotoSelection } from "./attachments/ConversationPhotoComposer";
import { useTaskTimeline } from "./useTaskTimeline";
import { pwaOperations } from "./pwa-update-safety";

const labels = {
  MESSAGE: "Mesaj", CONTINUE: "Continuarea lucrului", REASSIGN: "Reatribuire",
  RESOLUTION_CORRECTION: "Corectare solicitată", FOLLOW_UP_CREATED: "Task suplimentar creat",
};
function timestamp(at: string) {
  return new Date(at).toLocaleString("ro-RO", { dateStyle: "short", timeStyle: "short" });
}
function afterResolution(at: string, resolvedAt?: string) {
  if (!resolvedAt) return false;
  const wholeMilliseconds = Date.parse(at) - Date.parse(resolvedAt);
  if (wholeMilliseconds !== 0) return wholeMilliseconds > 0;
  // The timeline retains PostgreSQL microseconds. Task versions are millisecond ISO timestamps.
  return Number(at.slice(23,26)) > 0;
}
function clearPhotoReceipt(slot: string | undefined, expected: string) {
  if (!slot) return;
  try {
    if (localStorage.getItem(slot) === expected) localStorage.removeItem(slot);
  } catch {
    // An already confirmed server operation stays confirmed if local storage becomes unavailable.
  }
}

type ConversationCommand =
  | {mode: "chat"; body: TaskConversationMessageInput; automatic?: true}
  | {mode: "correction"; body: ConversationCorrectionInput};
type AttachmentCommand = Extract<ConversationCommand, { mode: "chat" }>;
const noPublishedAttachments: readonly string[] = [];

function description(item: TaskTimelineEntryDto) {
  return item.relatedMessageId ? "Task redeschis pe baza unui mesaj anterior." : item.text || (item.photoCount ? (item.photoCount === 1 ? "Un atașament" : item.photoCount+" atașamente") : "");
}

function TimelineEntry({item,token}: {item:TaskTimelineEntryDto;token:string}) {
  return <article data-timeline-entry={item.kind + item.id} className={"task-conversation-message" + (item.kind === "MESSAGE" ? "" : " task-operational-entry")}>
    {item.kind !== "MESSAGE" && <strong>{labels[item.kind]}</strong>}
    <div className="task-conversation-meta"><strong>{item.authorName}</strong><time dateTime={item.at}>{timestamp(item.at)}</time></div>
    {description(item) && <p className="task-authored-text">{description(item)}</p>}
    {!!item.photos?.length && <AttachmentGallery attachments={item.photos} token={token} ariaLabel="Atașamente în conversație"/>}
    {item.reassignedToName && <p>Executant nou: {item.reassignedToName}</p>}
    {item.followUpTaskId && <Link to={"/tasks?taskId=" + encodeURIComponent(item.followUpTaskId)}>Deschide Taskul suplimentar</Link>}
  </article>;
}

export function TaskTimeline({ task, token, actorId, open, correction, expectedVersion, initialFiles, onOpen, onClose, onNormal, onCorrection, onUpdated }: {
  task: TaskDto; token: string; actorId?:string; open: boolean; correction: boolean; expectedVersion: string | null;
  initialFiles?: readonly File[];
  onOpen(): void; onClose(): void; onNormal(): void; onCorrection(version: string): void; onUpdated(task: TaskDto): void;
}): React.JSX.Element {
  const {page, busy, error, denied, moreNew, load} = useTaskTimeline(task.id, token, open);
  const [draft, setDraft] = useState("");
  const [photos,setPhotos]=useState<PhotoSelection>({ids:[],pending:false});
  const [composerVersion,setComposerVersion]=useState(0);
  const stagedFiles = !correction && composerVersion === 0 ? initialFiles : undefined;
  const [reuse, setReuse] = useState(false);
  const [selected, setSelected] = useState("");
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [height, setHeight] = useState<number>();
  const pending = useRef<ConversationCommand | null>(null);
  const attemptedAttachments = useRef(new Set<string>());
  const [publishedAttachments, setPublishedAttachments] = useState<readonly string[]>(noPublishedAttachments);
  const [failedAttachments, setFailedAttachments] = useState<AttachmentCommand>();
  const inFlight = useRef(false);
  const mounted = useRef(false);
  const isOpen = useRef(open);
  isOpen.current = open;
  const log = useRef<HTMLDivElement>(null);
  const anchor = useRef<{element: HTMLElement; offset: number} | null>(null);
  const stick = useRef(true);
  const chat = page?.access === "conversation";
  // Only operation IDs are kept across app closure. Message text, photo bytes and signed URLs stay out of storage.
  const receiptSlot=actorId ? "barrels:photo-send:"+actorId+":"+task.id : undefined;
  const [recovery,setRecovery]=useState<{key:string;mode:"correction"|"chat";state:"checking"|"missing"|"unavailable"}>();
  const [receiptCheck,setReceiptCheck]=useState(0);
  const checkedReceipt=useRef<string | undefined>(undefined);
  useEffect(()=>{
    if(!open || !chat || !receiptSlot || pending.current || page?.photoUploadEnabled === undefined) return;
    let raw:string|null; try {raw=localStorage.getItem(receiptSlot);} catch {return;}
    if(!raw || raw===checkedReceipt.current) return;
    const [mode,key]=raw.split("/");
    if((mode!=="chat" && mode!=="correction") || !key || !/^[0-9a-f-]{36}$/i.test(key)) return;
    let live=true;
    setRecovery({key,mode,state:"checking"});
    void getConversationPhotoReceipt(token,task.id,key).then(result=>{
      if(!live) return;
      checkedReceipt.current=raw;
      if(result.committed){
        clearPhotoReceipt(receiptSlot,raw);
        setRecovery(undefined); setMessage("Trimiterea anterioară este confirmată.");
        window.dispatchEvent(new CustomEvent("barrels:task-photos-changed",{detail:task.id}));
        void load("after");
      } else setRecovery({key,mode,state:"missing"});
    }).catch(()=>{if(live) setRecovery({key,mode,state:"unavailable"});});
    return ()=>{live=false;};
  },[open,chat,receiptSlot,token,task.id,page?.photoUploadEnabled,receiptCheck,load]);
  const heading = chat ? "Conversație" : "Istoric";
  const current = page?.canRequestCorrection && task.status === "RESOLVED" && !task.managerDecision && !!task.resolvedAt &&
    !!expectedVersion && Date.parse(expectedVersion) === Date.parse(task.updatedAt);
  const eligible = (page?.entries ?? []).filter(item => item.kind === "MESSAGE" && item.ownMessage &&
    afterResolution(item.at, task.resolvedAt) && item.text.trim() && item.text.length <= 2000);
  const selectedMessage = eligible.find(item => item.id === selected);
  const last = page?.entries.at(-1);
  const retry = uncertain && (pending.current?.mode === (correction ? "correction" : "chat"));
  const recovering = recovery && (!photos.ids.length || recovery.state!=="missing" || recovery.mode !== (correction ? "correction" : "chat"));
  const canSend = chat && !recovering && !error && !inFlight.current && (retry || (!pending.current && (correction
    ? current && (reuse ? !!selectedMessage : !!draft.trim() && !photos.pending) : !photos.pending && (!!draft.trim() || photos.ids.length>0))));

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (page?.access === "history" || denied) {
      pending.current = null; setUncertain(false); setDraft(""); setSelected(""); setReuse(false); setMessage("");
    }
  }, [page?.access, denied]);
  useEffect(() => {
    if (!pending.current) { setDraft(""); setSelected(""); setReuse(false); setMessage(""); }
    setPhotos({ids:[],pending:false});
    attemptedAttachments.current.clear();
    setPublishedAttachments(noPublishedAttachments);
    setFailedAttachments(undefined);
    stick.current = true;
    anchor.current = null;
  }, [correction, open, expectedVersion]);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!open || !viewport) return;
    const update = () => setHeight(viewport.height);
    update();
    viewport.addEventListener("resize",update);
    return () => viewport.removeEventListener("resize",update);
  }, [open]);
  useLayoutEffect(() => {
    const box = log.current;
    if (!open || !box) return;
    if (anchor.current && !busy) {
      const {element, offset} = anchor.current;
      if (box.contains(element)) box.scrollTop = element.offsetTop - offset;
      anchor.current = null;
    } else if (!anchor.current && stick.current) box.scrollTop = box.scrollHeight;
  }, [page, busy, open, height]);
  function older() {
    if (busy || !log.current) return;
    const box = log.current;
    const element = box.querySelector<HTMLElement>("[data-timeline-entry]");
    if (element) anchor.current = {element, offset:element.offsetTop - box.scrollTop};
    stick.current = false;
    void load("before");
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSend || inFlight.current) return;
    const command: ConversationCommand = pending.current ?? (correction ? {mode:"correction" as const, body: {
      idempotencyKey:recovery?.key ?? crypto.randomUUID(), assigneeId:task.assigneeId, resolvedAt:task.resolvedAt!, expectedTaskUpdatedAt:expectedVersion!,
      instruction: reuse ? {mode:"reuse" as const, messageId:selectedMessage!.id} : {mode:"new" as const, text:draft.trim(), ...(photos.ids.length ? {attachmentIds:photos.ids} : {})},
    }} : {mode:"chat" as const, body:{clientMessageId:recovery?.key ?? crypto.randomUUID(), ...(photos.ids.length ? {attachmentIds:photos.ids,...(draft.trim() ? {text:draft.trim()} : {})} : {text:draft.trim()})}});
    await publish(command, retry);
  }

  async function publish(command: ConversationCommand, verifyReceipt: boolean) {
    if (inFlight.current) return;
    const automatic = command.mode === "chat" && command.automatic;
    const sentPhotos=command.mode==="chat" ? "attachmentIds" in command.body : command.body.instruction.mode==="new" && !!command.body.instruction.attachmentIds?.length;
    const stored=command.mode+"/"+(command.mode==="chat" ? command.body.clientMessageId : command.body.idempotencyKey);
    if (sentPhotos && receiptSlot) {
      try {localStorage.setItem(receiptSlot,stored);} catch {setMessage("Permite stocarea locală pentru a recupera trimiterea atașamentelor după întrerupere.");
        if (command.mode === "chat" && command.automatic) setFailedAttachments(command);
        return;}
    }
    pending.current = command;
    inFlight.current = true;
    setSending(true);
    setMessage("");
    try {
      let updated: TaskDto | undefined;
      const key = command.mode === "chat" ? command.body.clientMessageId : command.body.idempotencyKey;
      const confirmed = verifyReceipt && sentPhotos && (await getConversationPhotoReceipt(token, task.id, key)).committed;
      if (confirmed) {
        if (command.mode === "correction") { onNormal(); window.dispatchEvent(new Event("barrels:tasks-changed")); }
      } else if (command.mode === "correction") updated = await correctTaskInConversation(token, task.id, command.body);
      else await sendTaskConversationMessage(token, task.id, command.body);
      if (mounted.current && pending.current === command) {
        pending.current = null;
        setUncertain(false);
        if (command.mode === "chat" && command.automatic && "attachmentIds" in command.body) {
          const ids = command.body.attachmentIds ?? [];
          setPublishedAttachments(previous => [...previous, ...ids]);
          setFailedAttachments(undefined);
        } else {
          setDraft(""); setSelected(""); setReuse(false);
          if (command.mode === "correction" || sentPhotos) {
            setPhotos({ids:[],pending:false});
            setComposerVersion(v=>v+1);
          }
        }
        stick.current = true;
        if (updated) {
          onUpdated(updated);
          if (isOpen.current) onNormal();
        }

      }
      if (sentPhotos) clearPhotoReceipt(receiptSlot,stored);
      setRecovery(undefined);
      if(sentPhotos) window.dispatchEvent(new CustomEvent("barrels:task-photos-changed",{detail:task.id}));
      window.dispatchEvent(new CustomEvent("barrels:notifications-changed",{detail:updated ? "timeline-read" : undefined}));
      if (updated) window.dispatchEvent(new Event("barrels:tasks-changed"));
    } catch (failure) {
      if (!mounted.current || pending.current !== command) return;
      if (failure instanceof ApiError && failure.status >= 400 && failure.status < 500 && ![408,429].includes(failure.status)) {
        if (sentPhotos) clearPhotoReceipt(receiptSlot,stored);
        if (command.mode === "chat") pwaOperations.confirm(`conversation/${task.id}/${command.body.clientMessageId}`);
        setRecovery(undefined); pending.current = null; setUncertain(false);
        if (command.mode === "chat" && command.automatic) setFailedAttachments(command);
        setMessage(automatic ? "Atașamentele nu au fost publicate. Verifică accesul și încearcă din nou."
          : failure.status === 409 ? "Rezolvarea sau mesajul s-a schimbat. Verifică starea actuală a Taskului."
          : "Operațiunea a fost refuzată. Verifică accesul și instrucțiunea.");
        void load("latest");
        if (failure.status === 409) window.dispatchEvent(new Event("barrels:tasks-changed"));
      } else {
        setUncertain(true);
        setMessage(automatic ? "Publicarea atașamentelor nu este confirmată. Verifică rezultatul."
          : "Rezultatul nu este confirmat. Reîncearcă aceeași trimitere.");
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setSending(false);
    }
  }

  useEffect(() => {
    if (!open || correction || !chat || !receiptSlot || error || recovery || pending.current || inFlight.current ||
      photos.pending || !photos.autoIds?.length) return;
    const ids = photos.autoIds.filter(id => !attemptedAttachments.current.has(id));
    if (ids.length === 0) return;
    for (const id of ids) attemptedAttachments.current.add(id);
    void publish({ mode: "chat", automatic: true, body: { clientMessageId: crypto.randomUUID(), attachmentIds: ids } }, false);
  });

  const style = height ? {"--task-chat-viewport":height + "px"} as CSSProperties : undefined;
  return <section className="task-conversation" aria-label={heading}
    data-pwa-draft={Boolean(draft || selected || photos.pending || photos.ids.length || photos.autoIds?.length || uncertain || sending || recovery)}
    data-navigation-pending={sending || (photos.pending && !photos.waitingForUpload)}
    data-navigation-uncertain={Boolean(uncertain || recovery)}>
    {page ? <button className="task-conversation-preview" type="button" aria-haspopup="dialog" onClick={onOpen}>
      <span className="task-conversation-heading"><strong>{heading}</strong>
        {!!page.unreadCount && <span className="task-conversation-unread">{page.unreadCount} necitite</span>}</span>
      {last ? <><span className="task-conversation-meta">{last.kind !== "MESSAGE" && labels[last.kind] + " · "}{last.authorName} · {timestamp(last.at)}</span>
        <span className="task-conversation-excerpt">{description(last)}</span></> : <span className="task-conversation-meta">Nicio înregistrare</span>}
    </button> : !open && error ? <p role="status">{error} <Button type="link" onClick={() => void load()}>Reîncearcă</Button></p> : null}
    <Modal centered open={open} onCancel={onClose} footer={null} width={640} style={style} className="task-conversation-modal"
      wrapClassName="task-conversation-overlay" closable={{"aria-label":"Închide fereastra"}}
      afterOpenChange={visible => { if (visible && stick.current && log.current) log.current.scrollTop = log.current.scrollHeight; }}
      title={<div className="page-title"><BackButton />{correction && chat ? "Solicită corectare" : heading}</div>}>
      <div className="task-conversation-body">
        <div ref={log} className="task-conversation-log task-timeline-log" aria-label="Cronologia Taskului" tabIndex={0}
          onScroll={() => { const box = log.current; if (box && !anchor.current) stick.current = box.scrollHeight - box.scrollTop - box.clientHeight < 32; }}>
          {page?.hasMore && <Button type="text" disabled={busy} onClick={older}>Înregistrări mai vechi</Button>}
          {!page && !error && <p role="status">Se încarcă istoricul…</p>}
          {page && !page.entries.length && <p className="muted">Nicio înregistrare</p>}
          {page?.entries.map(item => <TimelineEntry key={item.kind + item.id} item={item} token={token} />)}
          {moreNew && <Button type="text" disabled={busy} onClick={() => void load("after")}>Înregistrări mai noi</Button>}
          {error && <p role="alert">{error} <Button onClick={() => void load()}>Reîncearcă</Button></p>}
        </div>
        {correction && page?.access === "history" && <p role="status">Ai acces la istoric. Corectarea prin conversație nu este disponibilă pentru acest Task.</p>}
        {chat && <form className="task-conversation-composer" onSubmit={event => void submit(event)}>
          {correction && <div><strong>{task.code} · {current ? "Rezolvat" : "Verificare rezolvare"}</strong>
            <p>{current || retry ? "Instrucțiunea trimisă devine motivul oficial al redeschiderii." : "Rezolvarea nu mai este disponibilă pentru corectare."}</p></div>}
          {(!correction || current || retry) && (correction && reuse ? <div className="task-reuse-choices">
            <label>Mesajul tău din această rezolvare<select value={selected} disabled={sending || retry} onChange={event => setSelected(event.target.value)}>
              <option value="">Alege un mesaj</option>{eligible.map(item => <option key={item.id} value={item.id}>{timestamp(item.at)} · {item.text.slice(0,70)}</option>)}
            </select></label>
            {selectedMessage && <p className="task-authored-text"><strong>Motiv oficial</strong><br/>{selectedMessage.text}</p>}
            {!eligible.length && <p className="muted">Niciun mesaj eligibil în înregistrările afișate.</p>}
            {page?.hasMore && page.entries[0] && afterResolution(page.entries[0].at,task.resolvedAt) &&
              <Button type="link" disabled={busy} onClick={older}>Caută în mesaje mai vechi</Button>}
          </div> : <label>{correction ? "Instrucțiunea de corectare" : "Mesaj"}
            <Input.TextArea aria-label={correction ? "Instrucțiunea de corectare" : "Mesaj"}
              value={draft} maxLength={2000} disabled={sending || retry} autoSize={{minRows:2,maxRows:3}}
              onChange={event => setDraft(event.target.value)}/></label>)}
          {open && page?.photoUploadEnabled && (!correction || (current && !reuse)) && <ConversationPhotoComposer
            key={composerVersion+"-"+correction} token={token} taskId={task.id} disabled={sending || retry}
            initialFiles={stagedFiles} direct={!correction && !stagedFiles?.length} published={publishedAttachments} onChange={setPhotos} />}
          {stagedFiles?.length && page && !page.photoUploadEnabled
            ? <p role="status">Atașamentele nu sunt disponibile în această conversație.</p> : null}
          {recovery && <div role="status">{recovery.state==="missing" ? (page?.photoUploadEnabled ? "Trimiterea anterioară nu este înregistrată. Poți relua același tip de trimitere cu fotografiile din draft." : "Trimiterea anterioară nu este înregistrată. Încărcările foto sunt oprite.") : recovery.state==="unavailable" ? "Rezultatul trimiterii nu a putut fi verificat." : "Se verifică trimiterea anterioară."}
            <button type="button" onClick={()=>{checkedReceipt.current=undefined;setReceiptCheck(v=>v+1);}}>Verifică rezultatul</button>
            {recovery.state==="missing" && <button type="button" onClick={()=>{clearPhotoReceipt(receiptSlot,recovery.mode+"/"+recovery.key);setRecovery(undefined);}}>Renunță la trimiterea anterioară</button>}</div>}
          {message && <p role="alert">{message}</p>}
          {failedAttachments && !sending && !uncertain && "attachmentIds" in failedAttachments.body &&
            failedAttachments.body.attachmentIds?.every(id => photos.autoIds?.includes(id)) && (
            <Button type="link" onClick={() => void publish(failedAttachments, false)}>Reîncearcă publicarea atașamentelor</Button>
          )}
          {uncertain && !retry && <Button onClick={() => {
            const prior = pending.current;
            if (prior?.mode === "correction") onCorrection(prior.body.expectedTaskUpdatedAt);
            else onNormal();
          }}>Revino la trimiterea neconfirmată</Button>}
          <div className="action-row">
            {(!correction || current || retry) && <Button type="primary" htmlType="submit" loading={sending} disabled={!canSend}>
              {retry ? "Reîncearcă aceeași trimitere" : correction ? "Trimite și redeschide taskul" : "Trimite"}</Button>}
            {correction && current && !retry && <Button type="link" disabled={sending || photos.pending || photos.ids.length>0} onClick={() => setReuse(!reuse)}>
              {reuse ? "Scrie o instrucțiune nouă" : "Folosește un mesaj deja trimis"}</Button>}
            {correction && <Button type="text" disabled={sending || retry} onClick={onNormal}>Conversație normală</Button>}
          </div>
        </form>}
      </div>
    </Modal>
  </section>;
}
