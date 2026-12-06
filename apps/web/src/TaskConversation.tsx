import { Button, Input, Modal } from "antd";
import { BackButton } from "./app-navigation";
import type { TaskConversationDto, TaskConversationMessageDto, TaskConversationMessageInput } from "@barrels/contracts";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import { ApiError, getTaskConversation, markInformationRead, sendTaskConversationMessage } from "./api";
import { watchTaskAccess } from "./task-access-refresh";

type Summary = { last?: TaskConversationMessageDto; unreadCount: number };

function accessDenied(error: unknown): boolean {
  return error instanceof ApiError && [401, 403, 404].includes(error.status);
}

function messageTime(sentAt: string): string {
  return new Date(sentAt).toLocaleString("ro-RO", { dateStyle: "short", timeStyle: "short" });
}

export function TaskConversation({ taskId, token, open, onOpen, onClose }: {
  taskId: string;
  token: string;
  open: boolean;
  onOpen(): void;
  onClose(): void;
}): React.JSX.Element | null {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [history, setHistory] = useState<TaskConversationDto | null>(null);
  const [before, setBefore] = useState<string>();
  const cursor = open ? before : undefined;
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [retry, setRetry] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [viewport, setViewport] = useState<number>();
  const attempt = useRef<TaskConversationMessageInput | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const refresh = useRef<() => void>(() => {});

  useEffect(() => {
    if (!open) {
      stickToBottom.current = true;
      setBefore(undefined);
      setHistory(null);
    }
  }, [open]);

  useEffect(() => {
    const controller = new AbortController();
    let running = false;
    let queued = false;
    const load = async () => {
      if (controller.signal.aborted || document.visibilityState === "hidden") return;
      if (running) { queued = true; return; }
      running = true;
      try {
        const value = await getTaskConversation(token, taskId, open, cursor, controller.signal);
        if (controller.signal.aborted) return;
        setLoadError(false);
        setSummary(previous => ({
          last: cursor ? previous?.last : value.messages.at(-1),
          unreadCount: value.unreadCount,
        }));
        if (open) setHistory(value);
      } catch (failure) {
        if (controller.signal.aborted) return;
        if (accessDenied(failure)) {
          setSummary(null);
          setHistory(null);
          setDraft("");
          setError("");
          setLoadError(false);
          setRetry(false);
          attempt.current = null;
        } else {
          setLoadError(true);
        }
      } finally {
        running = false;
        if (queued && !controller.signal.aborted) { queued = false; void load(); }
      }
    };
    refresh.current = () => void load();
    void load();
    const stop = watchTaskAccess(refresh.current);
    window.addEventListener("online", refresh.current);
    const online = refresh.current;
    return () => {
      controller.abort();
      stop();
      window.removeEventListener("online", online);
    };
  }, [taskId, token, open, cursor]);

  useEffect(() => {
    if (!open || !history) return;
    const items = history.messages.flatMap(message => message.unreadNoticeId
      ? [{ kind: "conversation" as const, id: message.unreadNoticeId }] : []);
    if (!items.length) return;
    let current = true;
    void markInformationRead(token, items).then(result => {
      if (!current) return;
      const marked = result.results.filter(item => item.status === "read").length;
      if (marked) {
        setSummary(previous => previous && {
          ...previous,
          unreadCount: Math.max(0, history.unreadCount - marked),
        });
        window.dispatchEvent(new Event("barrels:notifications-changed"));
      }
      if (result.results.some(item => item.status === "skipped")) refresh.current();
    }).catch(() => { /* A later Inbox/chat refresh can retry the same selection. */ });
    return () => { current = false; };
  }, [history, open, token]);

  useEffect(() => {
    const visible = window.visualViewport;
    if (!open || !visible) return;
    const update = () => setViewport(visible.height);
    update();
    visible.addEventListener("resize", update);
    return () => visible.removeEventListener("resize", update);
  }, [open]);

  useLayoutEffect(() => {
    if (open && scroll.current && stickToBottom.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [open, history, viewport]);

  function changePage(cursor?: string): void {
    stickToBottom.current = cursor === undefined;
    if (scroll.current) scroll.current.scrollTop = 0;
    setHistory(null);
    setBefore(cursor);
  }

  async function send(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (sending || !history || loadError || !draft.trim()) return;
    const command = attempt.current ?? { clientMessageId: crypto.randomUUID(), text: draft.trim() };
    attempt.current = command;
    setSending(true);
    setError("");
    try {
      await sendTaskConversationMessage(token, taskId, command);
      if (attempt.current !== command) return;
      attempt.current = null;
      setDraft("");
      setRetry(false);
      stickToBottom.current = true;
      if (before) changePage();
      else refresh.current();
      window.dispatchEvent(new Event("barrels:notifications-changed"));
    } catch (failure) {
      if (attempt.current !== command) return;
      if (accessDenied(failure)) {
        attempt.current = null;
        setSummary(null);
        setHistory(null);
        setDraft("");
        setRetry(false);
      } else if (failure instanceof ApiError && [400, 409].includes(failure.status)) {
        attempt.current = null;
        setRetry(false);
        setError("Mesajul nu a fost acceptat. Verifică textul și încearcă din nou.");
        refresh.current();
      } else {
        setRetry(true);
        setError("Trimiterea nu este confirmată. Poți reîncerca același mesaj.");
      }
    } finally {
      setSending(false);
    }
  }

  if (!summary) return null;
  const viewportStyle = viewport ? { "--task-chat-viewport": `${viewport}px` } as CSSProperties : undefined;
  return (
    <section className="task-conversation" aria-label="Conversație" data-pwa-draft={Boolean(draft || sending || retry)}
      data-navigation-pending={sending} data-navigation-uncertain={Boolean(retry)}>
      <button className="task-conversation-preview" type="button" aria-haspopup="dialog" onClick={onOpen}>
        <span className="task-conversation-heading">
          <strong>Conversație</strong>
          {summary.unreadCount > 0 ? <span className="task-conversation-unread">{summary.unreadCount} necitite</span> : null}
        </span>
        {summary.last ? (
          <>
            <span className="task-conversation-meta">{summary.last.authorName} · {messageTime(summary.last.sentAt)}</span>
            <span className="task-conversation-excerpt">{summary.last.text}</span>
          </>
        ) : <span className="task-conversation-meta">Niciun mesaj</span>}
      </button>
      <Modal
        centered
        className="task-conversation-modal"
        closable={{ "aria-label": "Închide conversația" }}
        footer={null}
        onCancel={onClose}
        afterOpenChange={visible => {
          if (visible && scroll.current && stickToBottom.current) scroll.current.scrollTop = scroll.current.scrollHeight;
        }}
        open={open}
        style={viewportStyle}
        title={<div className="page-title"><BackButton />Conversație</div>}
        width={640}
        wrapClassName="task-conversation-overlay"
      >
        <div className="task-conversation-body">
          <div
            aria-label="Istoricul conversației"
            className="task-conversation-log"
            onScroll={() => {
              const box = scroll.current;
              stickToBottom.current = !!box && box.scrollHeight - box.scrollTop - box.clientHeight < 32;
            }}
            ref={scroll}
            tabIndex={0}
          >
            {before ? <Button type="text" onClick={() => changePage()}>Mesaje recente</Button> : null}
            {history?.nextBefore ? (
              <Button type="text" onClick={() => changePage(history.nextBefore!)}>Mesaje mai vechi</Button>
            ) : null}
            {!history && !loadError ? <p role="status">Se încarcă mesajele…</p> : null}
            {history?.messages.length === 0 ? <p className="muted">Niciun mesaj</p> : null}
            {history?.messages.map(message => (
              <article className="task-conversation-message" key={message.id}>
                <div className="task-conversation-meta">
                  <strong>{message.authorName}</strong>
                  <time dateTime={message.sentAt}>{messageTime(message.sentAt)}</time>
                </div>
                <p className="task-authored-text">{message.text}</p>
              </article>
            ))}
          </div>
          <form className="task-conversation-composer" onSubmit={event => void send(event)}>
            {loadError ? <p role="alert">Conversația nu a putut fi actualizată. <Button type="link" onClick={() => refresh.current()}>Reîncearcă</Button></p> : null}
            {error ? <p role="alert">{error}</p> : null}
            <label>
              Mesaj
              <Input.TextArea
                disabled={!history || loadError || sending || retry}
                maxLength={2000}
                onChange={event => { setDraft(event.target.value); setError(""); }}
                autoSize={{ minRows: 2, maxRows: 3 }}
                value={draft}
              />
            </label>
            <Button disabled={!history || loadError || !draft.trim()} htmlType="submit" loading={sending} type="primary">
              {retry ? "Reîncearcă trimiterea" : "Trimite"}
            </Button>
          </form>
        </div>
      </Modal>
    </section>
  );
}
