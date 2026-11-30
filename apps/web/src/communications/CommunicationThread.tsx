import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type {
  CommunicationMessage,
  CommunicationSummary,
  DirectoryPerson,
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
        const query =
          first && state && state.lastSeq - state.lastRead > 30
            ? "?before=" + (state.lastRead + 31)
            : previous
              ? "?before=" + head.current
              : tail.current
                ? "?after=" + tail.current
                : "";
        const page = await get<CommunicationMessage[]>("/messages" + query);
        const current = state ?? (page.length ? await get<CommunicationSummary>("") : undefined);
        if (abort.signal.aborted) return;
        if (current) setDetail(current);
        if (page.length) {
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
      } catch (e) {
        if (!abort.signal.aborted) {
          setError(errorText(e));
          if (e instanceof ApiError && [401, 403, 404].includes(e.status)) {
            setDetail(undefined);
            setItems([]);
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
      if (!document.hidden) void sync(true);
    };
    void sync(true);
    const timer = setInterval(() => void sync(), 20000);
    window.addEventListener("online", focus);
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    return () => {
      abort.abort();
      clearInterval(timer);
      window.removeEventListener("online", focus);
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
    };
  }, [token, id]);
  const changed = () => {
    window.dispatchEvent(new Event("barrels:notifications-changed"));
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
  return (
    <section className="page communication-thread">
      <Link to="/communications">Informări</Link>
      {error && (
        <p role="alert">
          {error} <button onClick={() => refresh.current()}>Reîncearcă</button>
        </p>
      )}
      {detail && (
        <>
          <h1>{detail.subject}</h1>
          <details>
            <summary>{detail.participants} participanți · Opțiuni</summary>
            <div className="communication-options">
              <button onClick={() => setPane("members")}>Participanți</button>
              {writes && userId === detail.creator && (
                <button onClick={() => setPane("add")}>Adaugă participanți</button>
              )}
              <button onClick={() => setPane("PHOTO")}>Fotografii și documente</button>
              {writes && (
                <>
                  <button onClick={() => void save({ muted: !detail.muted })}>
                    {detail.muted ? "Reactivează Push" : "Dezactivează Push"}
                  </button>
                  <button onClick={() => void save({ archived: !detail.archived })}>
                    {detail.archived ? "Restaurează" : "Arhivează"}
                  </button>
                </>
              )}
            </div>
          </details>
          {pane && (
            <aside className="communication-panel">
              <button onClick={() => setPane(null)}>Închide</button>
              {pane === "add" ? (
                <CommunicationComposer
                  token={token}
                  id={id}
                  userId={userId}
                  kind="ADDED"
                  onSent={() => {
                    setPane(null);
                    changed();
                  }}
                />
              ) : (
                <>
                  {pane !== "members" && (
                    <div>
                      <button onClick={() => setPane("PHOTO")}>Fotografii</button>
                      <button onClick={() => setPane("PDF")}>Documente</button>
                    </div>
                  )}
                  <Archive key={pane} token={token} id={id} kind={pane} />
                </>
              )}
            </aside>
          )}
          {head.current > 1 && (
            <button
              disabled={busy}
              onClick={() => {
                older.current = true;
                refresh.current();
              }}
            >
              Mesaje anterioare
            </button>
          )}
          <ol className="communication-history">
            {items.map((m) => (
              <li key={m.id}>
                <strong>{m.author}</strong>{" "}
                <time dateTime={m.at}>{new Date(m.at).toLocaleString("ro-RO")}</time>
                {m.kind === "ADDED" ? (
                  <p>A adăugat în conversație {m.added.join(", ")}.</p>
                ) : (
                  m.body && <p>{m.body}</p>
                )}
                {m.media.length > 0 && <CommunicationFiles token={token} id={id} items={m.media} />}
              </li>
            ))}
          </ol>
          {detail.lastSeq > tail.current && (
            <button disabled={busy} onClick={() => refresh.current()}>
              Mesaje mai noi
            </button>
          )}
          {writes && detail.unread > 0 && tail.current > detail.lastRead && (
            <button
              className="secondary"
              onClick={() => void save({ readThrough: items.at(-1)!.seq })}
            >
              Marchează mesajele afișate ca citite
            </button>
          )}
          {writes && (
            <CommunicationComposer
              token={token}
              id={id}
              userId={userId}
              kind="REPLY"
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
}: {
  token: string;
  id: string;
  kind: "members" | "PHOTO" | "PDF";
}) {
  const [page, setPage] = useState(0),
    [people, setPeople] = useState<DirectoryPerson[]>([]),
    [media, setMedia] = useState<MediaItem[]>([]),
    [error, setError] = useState("");
  useEffect(() => {
    const a = new AbortController();
    setError("");
    const suffix = "offset=" + page * 30;
    const req =
      kind === "members"
        ? communicationApi<DirectoryPerson[]>(
            token,
            "/" + id + "/participants?" + suffix,
            undefined,
            undefined,
            a.signal,
          ).then(setPeople)
        : communicationApi<MediaItem[]>(
            token,
            "/" + id + "/media?kind=" + kind + "&" + suffix,
            undefined,
            undefined,
            a.signal,
          ).then(setMedia);
    void req.catch((e) => {
      if (!a.signal.aborted) setError(errorText(e));
    });
    return () => a.abort();
  }, [token, id, kind, page]);
  return (
    <>
      <h2>{kind === "members" ? "Participanți" : kind === "PDF" ? "Documente" : "Fotografii"}</h2>
      {error && <p role="alert">{error}</p>}
      {kind === "members" ? (
        <ul>
          {people.map((p) => (
            <li key={p.id}>{p.name}</li>
          ))}
        </ul>
      ) : (
        <CommunicationFiles token={token} id={id} items={media} />
      )}
      {page > 0 && <button onClick={() => setPage(page - 1)}>Înapoi</button>}
      {(kind === "members" ? people : media).length === 30 && (
        <button onClick={() => setPage(page + 1)}>Mai departe</button>
      )}
    </>
  );
}
