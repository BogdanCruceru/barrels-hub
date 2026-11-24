import { Button, Input, Modal } from "antd";
import type { ConversationCorrectionInput, TaskConversationMessageInput, TaskDto, TaskTimelineEntryDto } from "@barrels/contracts";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ApiError, correctTaskInConversation, sendTaskConversationMessage } from "./api";
import { useTaskTimeline } from "./useTaskTimeline";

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
function description(item: TaskTimelineEntryDto) {
  return item.relatedMessageId ? "Task redeschis pe baza unui mesaj anterior." : item.text;
}

function TimelineEntry({item}: {item:TaskTimelineEntryDto}) {
  return <article data-timeline-entry={item.kind + item.id} className={"task-conversation-message" + (item.kind === "MESSAGE" ? "" : " task-operational-entry")}>
    {item.kind !== "MESSAGE" && <strong>{labels[item.kind]}</strong>}
    <div className="task-conversation-meta"><strong>{item.authorName}</strong><time dateTime={item.at}>{timestamp(item.at)}</time></div>
    {description(item) && <p className="task-authored-text">{description(item)}</p>}
    {item.reassignedToName && <p>Executant nou: {item.reassignedToName}</p>}
    {item.followUpTaskId && <Link to={"/tasks?taskId=" + encodeURIComponent(item.followUpTaskId)}>Deschide Taskul suplimentar</Link>}
  </article>;
}

export function TaskTimeline({ task, token, open, correction, expectedVersion, onOpen, onClose, onNormal, onCorrection, onUpdated }: {
  task: TaskDto; token: string; open: boolean; correction: boolean; expectedVersion: string | null;
  onOpen(): void; onClose(): void; onNormal(): void; onCorrection(version: string): void; onUpdated(task: TaskDto): void;
}): React.JSX.Element {
  const {page, busy, error, denied, moreNew, load} = useTaskTimeline(task.id, token, open);
  const [draft, setDraft] = useState("");
  const [reuse, setReuse] = useState(false);
  const [selected, setSelected] = useState("");
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [height, setHeight] = useState<number>();
  const pending = useRef<{mode: "chat"; body: TaskConversationMessageInput} | {mode:"correction"; body:ConversationCorrectionInput} | null>(null);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  const isOpen = useRef(open);
  isOpen.current = open;
  const log = useRef<HTMLDivElement>(null);
  const anchor = useRef<{element: HTMLElement; offset: number} | null>(null);
  const stick = useRef(true);
  const chat = page?.access === "conversation";
  const heading = chat ? "Conversație" : "Istoric";
  const current = page?.canRequestCorrection && task.status === "RESOLVED" && !task.managerDecision && !!task.resolvedAt &&
    !!expectedVersion && Date.parse(expectedVersion) === Date.parse(task.updatedAt);
  const eligible = (page?.entries ?? []).filter(item => item.kind === "MESSAGE" && item.ownMessage &&
    afterResolution(item.at, task.resolvedAt) && item.text.trim() && item.text.length <= 2000);
  const selectedMessage = eligible.find(item => item.id === selected);
  const last = page?.entries.at(-1);
  const retry = uncertain && (pending.current?.mode === (correction ? "correction" : "chat"));
  const canSend = chat && !error && !inFlight.current && (retry || (!pending.current && (correction
    ? current && (reuse ? !!selectedMessage : !!draft.trim()) : !!draft.trim())));

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (page?.access === "history" || denied) {
      pending.current = null; setUncertain(false); setDraft(""); setSelected(""); setReuse(false); setMessage("");
    }
  }, [page?.access, denied]);
  useEffect(() => {
    if (!pending.current) { setDraft(""); setSelected(""); setReuse(false); setMessage(""); }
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
    const command = pending.current ?? (correction ? {mode:"correction" as const, body: {
      idempotencyKey:crypto.randomUUID(), assigneeId:task.assigneeId, resolvedAt:task.resolvedAt!, expectedTaskUpdatedAt:expectedVersion!,
      instruction: reuse ? {mode:"reuse" as const, messageId:selectedMessage!.id} : {mode:"new" as const, text:draft.trim()},
    }} : {mode:"chat" as const, body:{clientMessageId:crypto.randomUUID(),text:draft.trim()}});
    pending.current = command;
    inFlight.current = true;
    setSending(true);
    setMessage("");
    try {
      let updated: TaskDto | undefined;
      if (command.mode === "correction") updated = await correctTaskInConversation(token, task.id, command.body);
      else await sendTaskConversationMessage(token, task.id, command.body);
      if (mounted.current && pending.current === command) {
        pending.current = null; setUncertain(false); setDraft(""); setSelected(""); setReuse(false);
        stick.current = true;
        if (updated) {
          onUpdated(updated);
          if (isOpen.current) onNormal();
        }

      }
      window.dispatchEvent(new CustomEvent("barrels:notifications-changed",{detail:updated ? "timeline-read" : undefined}));
      if (updated) window.dispatchEvent(new Event("barrels:tasks-changed"));
    } catch (failure) {
      if (!mounted.current || pending.current !== command) return;
      if (failure instanceof ApiError && failure.status >= 400 && failure.status < 500 && ![408,429].includes(failure.status)) {
        pending.current = null; setUncertain(false);
        setMessage(failure.status === 409 ? "Rezolvarea sau mesajul s-a schimbat. Verifică starea actuală a Taskului."
          : "Operațiunea a fost refuzată. Verifică accesul și instrucțiunea.");
        void load("latest");
        if (failure.status === 409) window.dispatchEvent(new Event("barrels:tasks-changed"));
      } else {
        setUncertain(true);
        setMessage("Rezultatul nu este confirmat. Reîncearcă aceeași trimitere.");
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setSending(false);
    }
  }

  const style = height ? {"--task-chat-viewport":height + "px"} as CSSProperties : undefined;
  return <section className="task-conversation" aria-label={heading}>
    {page ? <button className="task-conversation-preview" type="button" aria-haspopup="dialog" onClick={onOpen}>
      <span className="task-conversation-heading"><strong>{heading}</strong>
        {!!page.unreadCount && <span className="task-conversation-unread">{page.unreadCount} necitite</span>}</span>
      {last ? <><span className="task-conversation-meta">{last.kind !== "MESSAGE" && labels[last.kind] + " · "}{last.authorName} · {timestamp(last.at)}</span>
        <span className="task-conversation-excerpt">{description(last)}</span></> : <span className="task-conversation-meta">Nicio înregistrare</span>}
    </button> : !open && error ? <p role="status">{error} <Button type="link" onClick={() => void load()}>Reîncearcă</Button></p> : null}
    <Modal centered open={open} onCancel={onClose} footer={null} width={640} style={style} className="task-conversation-modal"
      wrapClassName="task-conversation-overlay" closable={{"aria-label":"Închide fereastra"}}
      afterOpenChange={visible => { if (visible && stick.current && log.current) log.current.scrollTop = log.current.scrollHeight; }}
      title={correction && chat ? "Solicită corectare" : heading}>
      <div className="task-conversation-body">
        <div ref={log} className="task-conversation-log task-timeline-log" aria-label="Cronologia Taskului" tabIndex={0}
          onScroll={() => { const box = log.current; if (box && !anchor.current) stick.current = box.scrollHeight - box.scrollTop - box.clientHeight < 32; }}>
          {page?.hasMore && <Button type="text" disabled={busy} onClick={older}>Înregistrări mai vechi</Button>}
          {!page && !error && <p role="status">Se încarcă istoricul…</p>}
          {page && !page.entries.length && <p className="muted">Nicio înregistrare</p>}
          {page?.entries.map(item => <TimelineEntry key={item.kind + item.id} item={item} />)}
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
            <Input.TextArea value={draft} maxLength={2000} disabled={sending || retry} autoSize={{minRows:2,maxRows:3}}
              onChange={event => setDraft(event.target.value)}/></label>)}
          {message && <p role="alert">{message}</p>}
          {uncertain && !retry && <Button onClick={() => {
            const prior = pending.current;
            if (prior?.mode === "correction") onCorrection(prior.body.expectedTaskUpdatedAt);
            else onNormal();
          }}>Revino la trimiterea neconfirmată</Button>}
          <div className="action-row">
            {(!correction || current || retry) && <Button type="primary" htmlType="submit" loading={sending} disabled={!canSend}>
              {retry ? "Reîncearcă aceeași trimitere" : correction ? "Trimite și redeschide taskul" : "Trimite"}</Button>}
            {correction && current && !retry && <Button type="link" disabled={sending} onClick={() => setReuse(!reuse)}>
              {reuse ? "Scrie o instrucțiune nouă" : "Folosește un mesaj deja trimis"}</Button>}
            {correction && <Button type="text" disabled={sending || retry} onClick={onNormal}>Conversație normală</Button>}
          </div>
        </form>}
      </div>
    </Modal>
  </section>;
}
