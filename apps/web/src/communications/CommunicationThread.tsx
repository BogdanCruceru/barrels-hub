import { pwaOperations } from "../pwa-update-safety";
import { Modal, Dropdown, Segmented } from "antd";
import { messageDay, messageTime } from "./presentation";
import { useVisibleRead } from "./useVisibleRead";
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Link } from "react-router-dom";
import type {
  CommunicationMessage,
  CommunicationSummary,
  DirectoryPerson,
  ParticipantReadPage,
  MediaItem,
} from "@barrels/contracts";
import { ApiError, communicationApi } from "../api";
import { CommunicationComposer } from "./CommunicationComposer";
import { CommunicationFiles } from "./CommunicationFiles";

type Pane = "members" | "add" | "PHOTO" | "PDF";
const errorText = (e: unknown) => (e instanceof Error ? e.message : "Cererea a eșuat.");
export function CommunicationThread({
  token,
  id,
  userId,
  writes,
}: {
  token: string;
  id: string;
  userId: string;
  writes: boolean;
}) {
  const [detail, setDetail] = useState<CommunicationSummary>(),
    [items, setItems] = useState<CommunicationMessage[]>([]);
  const [pane, setPane] = useState<Pane | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const list = useRef<HTMLOListElement>(null),
    follow = useRef(true);
  const position = useRef<{ first: number; last: number; height: number } | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [attachmentsOpen, setAttachmentsOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [freshIds, setFreshIds] = useState<string[]>([]);
  const refreshMembers = useRef<(() => void) | null>(null);
  const alive = useRef(true);
  const hasDetail = Boolean(detail);
  useLayoutEffect(() => {
    const history = list.current;
    if (!history || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (follow.current) history.scrollTop = history.scrollHeight;
    });
    observer.observe(history);
    return () => observer.disconnect();
  }, [hasDetail]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || !items.length || !detail) return;
    const first = items[0]!.seq,
      last = items.at(-1)!.seq,
      old = position.current;
    if (!old) el.scrollTop = el.scrollHeight;
    else if (first < old.first) el.scrollTop += el.scrollHeight - old.height;
    else if (last > old.last && follow.current) el.scrollTop = el.scrollHeight;
    position.current = { first, last, height: el.scrollHeight };
  }, [items, detail]);
  const wakeRead = useVisibleRead(
    list,
    detail?.lastRead ?? 0,
    items,
    !!detail && writes && !pane && !optionsOpen && !attachmentsOpen,
    async (through) => {
      const receipt = "communication-read:" + userId + ":" + id;
      // An interrupted monotonic read acknowledgement is safe to repeat after reload.
      // Only this receipt is cleared. A pending draft or publish keeps its own fence.
      try {
        await communicationApi(token, "/" + id + "/preferences", { readThrough: through }, receipt);
      } finally {
        pwaOperations.confirm(receipt);
      }
      if (alive.current) {
        setDetail((old) => old && { ...old, lastRead: Math.max(old.lastRead, through) });
        const visibleIncoming = items.findLast(m => m.seq <= through && m.authorId !== userId);
        window.dispatchEvent(new CustomEvent("barrels:communications-changed", {
          detail: { visibleMessageId: visibleIncoming?.id },
        }));
      }
    },
  );
  const tail = useRef(0),
    head = useRef(0),
    older = useRef(false),
    refresh = useRef<() => void>(() => {});
  useEffect(() => {
    const abort = new AbortController();
    let running = false,
      pending = false,
      first = true;
    const get = <T,>(path: string) =>
      communicationApi<T>(token, "/" + id + path, undefined, undefined, abort.signal);
    const sync = async (manual = false) => {
      if (abort.signal.aborted || document.hidden) return;
      if (running) {
        if (manual) pending = true;
        return;
      }
      running = true;
      setBusy(true);
      try {
        const previous = older.current;
        older.current = false;
        const state = first || manual ? await get<CommunicationSummary>("") : undefined;
        const query = previous ? "?before=" + head.current : tail.current ? "?after=" + tail.current : "";
        const page = await get<CommunicationMessage[]>("/messages" + query);
        const current = state ?? (page.length ? await get<CommunicationSummary>("") : undefined);
        if (abort.signal.aborted) return;
        if (current) setDetail(current);
        if (page.length) {
          if (!first && !previous)
            setFreshIds(
              page
                .filter((m) => m.authorId && m.authorId !== userId && m.seq > tail.current)
                .map((m) => m.id),
            );
          setItems((old) =>
            [...new Map([...old, ...page].map((m) => [m.seq, m])).values()].sort(
              (a, b) => a.seq - b.seq,
            ),
          );
          head.current = Math.min(head.current || Infinity, page[0]!.seq);
          tail.current = Math.max(tail.current, page.at(-1)!.seq);
        }
        setError("");
        first = false;
        wakeRead.current();
      } catch (e) {
        if (!abort.signal.aborted) {
          setError(errorText(e));
          if (e instanceof ApiError && [401, 403, 404].includes(e.status)) {
            setError("Conversația nu este disponibilă sau nu mai ai acces la ea.");
            setDetail(undefined);
            setItems([]);
            setPane(null);
          }
        }
      } finally {
        running = false;
        if (!abort.signal.aborted) {
          setBusy(false);
          if (pending) {
            pending = false;
            void sync(true);
          }
        }
      }
    };
    refresh.current = () => void sync(true);
    const focus = () => {
      if (!document.hidden) {
        if (refreshMembers.current) refreshMembers.current();
        else void sync(true);
      }
    };
    void sync(true);
    const timer = setInterval(() => {
      if (document.hidden) return;
      if (refreshMembers.current) refreshMembers.current();
      else void sync();
    }, 20000);
    window.addEventListener("barrels:communications-changed", focusMembers);
    function focusMembers() {
      if (!document.hidden) refreshMembers.current?.();
    }
    window.addEventListener("online", focus);
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    return () => {
      abort.abort();
      clearInterval(timer);
      window.removeEventListener("barrels:communications-changed", focusMembers);
      window.removeEventListener("online", focus);
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
    };
  }, [token, id, userId, wakeRead]);
  const changed = () => {
    window.dispatchEvent(new Event("barrels:communications-changed"));
    refresh.current();
  };
  const save = async (update: Record<string, number | boolean>) => {
    try {
      await communicationApi(
        token,
        "/" + id + "/preferences",
        update,
        "communication-pref:" + id + ":" + JSON.stringify(update),
      );
      changed();
    } catch (e) {
      setError(errorText(e));
    }
  };
  const words = detail?.subject.trim().split(/\s+/) ?? [];
  const shortSubject = words.length > 7 ? words.slice(0, 7).join(" ") + "…" : detail?.subject;
  const wideTitle = (detail?.subject.length ?? 0) > 32;
  return (
    <section className="page communication-thread">
      {!detail && <Link to="/communications">Informări</Link>}
      {error && (
        <p role="alert">
          {error} <button onClick={() => refresh.current()}>Reîncearcă</button>
        </p>
      )}
      {detail && (
        <>
          <div className={"communication-thread-bar" + (wideTitle ? " wide-title" : "")}>
            <Link to="/communications" className="communication-back" aria-label="Înapoi la Informări">
              <span aria-hidden="true">←</span><span className="back-label"> Informări</span>
            </Link>
            <div className="communication-thread-title">
              <h1 aria-label={detail.subject} title={detail.subject}>
                <span className="full-subject">{detail.subject}</span>
                <span className="mobile-subject">{shortSubject}</span>
              </h1>
              <span>{detail.participants} participanți</span>
            </div>
            <Dropdown
              trigger={["click"]}
              open={optionsOpen}
              onOpenChange={setOptionsOpen}
              menu={{
                items: [
                  { key: "members", label: "Participanți" },
                  ...(writes && userId === detail.creator
                    ? [{ key: "add", label: "Adaugă participanți" }]
                    : []),
                  { key: "PHOTO", label: "Fotografii și documente" },
                  ...(writes
                    ? [
                        {
                          key: "mute",
                          label: detail.muted
                            ? "Activează notificările"
                            : "Dezactivează notificările",
                        },
                        {
                          key: "archive",
                          label: detail.archived ? "Readu în lista principală" : "Arhivează",
                        },
                      ]
                    : []),
                ],
                onClick: ({ key }) => {
                  setOptionsOpen(false);
                  if (key === "mute") void save({ muted: !detail.muted });
                  else if (key === "archive") void save({ archived: !detail.archived });
                  else setPane(key as Pane);
                },
              }}
            >
              <button
                type="button"
                className="secondary compact communication-options-trigger"
                aria-label="Opțiuni"
                aria-expanded={optionsOpen}
                aria-haspopup="menu"
              >
                <span aria-hidden="true" className="communication-options-dots">
                  ⋮
                </span>
                Opțiuni
              </button>
            </Dropdown>
          </div>
          <Modal
            open={!!pane}
            destroyOnHidden
            onCancel={() => {
              if (!adding) setPane(null);
            }}
            footer={null}
            keyboard={!adding}
            mask={{ closable: pane !== "add" }}
            className="communication-modal"
            title={
              pane === "members"
                ? "Participanți"
                : pane === "add"
                  ? "Adaugă participanți"
                  : "Fotografii și documente"
            }
            closable={{ "aria-label": "Închide", disabled: adding }}
            width={580}
          >
            {pane === "add" ? (
              <CommunicationComposer
                token={token}
                id={id}
                userId={userId}
                kind="ADDED"
                onSendingChange={setAdding}
                onSent={() => {
                  setPane(null);
                  changed();
                }}
              />
            ) : (
              pane && (
                <>
                  {pane !== "members" && (
                    <Segmented
                      aria-label="Categorie fișiere"
                      value={pane}
                      onChange={(value) => setPane(value as Pane)}
                      options={[
                        {
                          value: "PHOTO",
                          label:
                            "Fotografii" +
                            (detail.photoCount === undefined ? "" : " (" + detail.photoCount + ")"),
                        },
                        {
                          value: "PDF",
                          label:
                            "Documente" +
                            (detail.pdfCount === undefined ? "" : " (" + detail.pdfCount + ")"),
                        },
                      ]}
                    />
                  )}
                  <Archive
                    key={pane}
                    token={token}
                    id={id}
                    kind={pane}
                    creatorId={userId === detail.creator ? userId : undefined}
                    refreshMembers={refreshMembers}
                    onAccessLost={refresh.current}
                  />
                </>
              )
            )}
          </Modal>
          <ol
            className="communication-history"
            ref={list}
            aria-label="Mesaje"
            tabIndex={0}
            onScroll={(e) => {
              const el = e.currentTarget;
              follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 42;
            }}
          >
            {head.current > 1 && (
              <li>
                <button className="secondary compact" disabled={busy} onClick={() => {
                  older.current = true;
                  refresh.current();
                }}>
                  Mesaje anterioare
                </button>
              </li>
            )}
            {items.map((m, index) => (
              <Fragment key={m.id}>
                {(index === 0 || messageDay(items[index - 1]!.at) !== messageDay(m.at)) && (
                  <li className="communication-day">{messageDay(m.at)}</li>
                )}
                <li
                  data-message-seq={m.seq}
                  className={[
                    "communication-bubble",
                    m.kind === "ADDED" ? "system" : m.authorId === userId ? "outgoing" : "incoming",
                    freshIds.includes(m.id) && "fresh",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                >
                  {m.kind === "ADDED" ? (
                    <>
                      <span>
                        {m.author} a adăugat {m.added.join(", ")} în conversație.
                      </span>{" "}
                      <time dateTime={m.at}>{messageTime(m.at)}</time>
                    </>
                  ) : (
                    <>
                      <header>
                        <strong>{m.author}</strong> <time dateTime={m.at}>{messageTime(m.at)}</time>
                      </header>
                      {m.body && <p>{m.body}</p>}
                      {m.media.length > 0 && (
                        <CommunicationFiles token={token} id={id} items={m.media} />
                      )}
                    </>
                  )}
                </li>
              </Fragment>
            ))}
          </ol>
          {detail.lastSeq > tail.current && (
            <button className="secondary compact" disabled={busy} onClick={() => refresh.current()}>
              Mesaje mai noi
            </button>
          )}
          {writes && (
            <CommunicationComposer
              token={token}
              id={id}
              userId={userId}
              kind="REPLY"
              onAttachmentMenuChange={setAttachmentsOpen}
              onSent={changed}
            />
          )}
        </>
      )}
    </section>
  );
}
function Archive({
  token,
  id,
  kind,
  creatorId,
  refreshMembers,
  onAccessLost,
}: {
  token: string;
  id: string;
  creatorId?: string;
  refreshMembers: RefObject<(() => void) | null>;
  onAccessLost: () => void;
  kind: "members" | "PHOTO" | "PDF";
}) {
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0),
    [participants, setParticipants] = useState<DirectoryPerson[] | ParticipantReadPage>([]),
    [media, setMedia] = useState<MediaItem[]>([]),
    [error, setError] = useState("");
  useEffect(() => {
    const a = new AbortController();
    setLoading(true);
    setParticipants([]);
    setMedia([]);
    setError("");
    const suffix = "offset=" + page * 30;
    let pending = false;
    const load = async () => {
      if (pending) return;
      pending = true;
      try {
        if (kind === "members") {
          const result = await communicationApi<DirectoryPerson[] | ParticipantReadPage>(
            token,
            "/" + id + "/participants?" + suffix + (creatorId ? "&readStatus=1" : ""),
            undefined,
            undefined,
            a.signal,
          );
          if (!a.signal.aborted) setParticipants(result);
        } else {
          const result = await communicationApi<MediaItem[]>(
            token,
            "/" + id + "/media?kind=" + kind + "&" + suffix,
            undefined,
            undefined,
            a.signal,
          );
          if (!a.signal.aborted) setMedia(result);
        }
        if (!a.signal.aborted) setError("");
      } catch (e) {
        if (!a.signal.aborted) {
          setError(errorText(e));
          setParticipants([]);
          setMedia([]);
          if (e instanceof ApiError && [401, 403, 404].includes(e.status)) onAccessLost();
        }
      } finally {
        pending = false;
        if (!a.signal.aborted) setLoading(false);
      }
    };
    if (kind === "members" && creatorId) refreshMembers.current = load;
    void load();
    return () => { a.abort(); refreshMembers.current = null; };
  }, [token, id, kind, page, creatorId, refreshMembers, onAccessLost]);
  const statuses = creatorId && !Array.isArray(participants) ? participants : undefined;
  const people: (DirectoryPerson & { hasUnread?: boolean })[] = Array.isArray(participants)
    ? participants
    : participants.people;
  return (
    <>
      {loading && <p role="status">Se încarcă…</p>}
      {!loading && !error && !(kind === "members" ? people : media).length && (
        <p className="muted">
          {kind === "members"
            ? "Niciun participant pe această pagină."
            : "Niciun fișier în această categorie."}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {kind === "members" ? (
        <>
          {statuses && (
            <div className="communication-read-summary">
              <strong>
                Destinatari la zi · {statuses.upToDate} din {statuses.recipients}
              </strong>
              <p>
                La zi înseamnă că nu sunt mesaje necitite de la ceilalți. Pentru participanții
                adăugați ulterior, se iau în calcul mesajele de la adăugare.
              </p>
            </div>
          )}
          <ul className="communication-member-list">
            {people.map((p) => (
              <li key={p.id}>
                <span>
                  {p.name}
                  {statuses && p.id === creatorId && <small> · Creator</small>}
                </span>
                {statuses && (
                  <span className="communication-member-status">
                    {p.hasUnread ? "Mesaje necitite" : "La zi"}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <CommunicationFiles token={token} id={id} items={media} />
      )}
      {page > 0 && (
        <button className="secondary compact" onClick={() => setPage(page - 1)}>
          Înapoi
        </button>
      )}
      {(kind === "members" ? people : media).length === 30 && (
        <button className="secondary compact" onClick={() => setPage(page + 1)}>
          Mai departe
        </button>
      )}
    </>
  );
}
