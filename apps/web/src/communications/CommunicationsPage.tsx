import { useEffect, useState, useSyncExternalStore } from "react";
import "./communications.css";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import type { CommunicationSummary } from "@barrels/contracts";
import {
  canWriteCommunications,
  communicationApi,
  recoveryInstance,
  subscribeReleaseCompatibility,
  supportsCommunications,
} from "../api";
import { useAuth } from "../auth";
import { BackButton, useAppBack } from "../app-navigation";
import { pwaOperations } from "../pwa-update-safety";
import { CommunicationComposer } from "./CommunicationComposer";
import { CommunicationThread } from "./CommunicationThread";
import { CommunicationReadControls } from "./CommunicationReadControls";

import { useShellCounters } from "../attention-overview";
import { messageDay, messageTime, unreadConversations } from "./presentation";

export function SuggestionsPage() {
  const unread = useShellCounters()?.communicationUnread ?? 0;
  const available = useSyncExternalStore(subscribeReleaseCompatibility, supportsCommunications);
  return (
    <section className="page">
      <div className="page-title"><BackButton /><h1>Sugestii și informări</h1></div>
      <div className="action-grid">
        <Link className="action-card suggestion" to="/new?kind=SUGGESTION">
          <strong>Sugestie</strong>
          <small>Propune o idee pentru echipă sau locație</small>
        </Link>
        {available ? (
          <Link className="action-card communication-entry" to="/communications">
            <strong>Informări</strong>
            <small>Conversații cu colegii</small>
            {unread > 0 && (
              <b className="communication-entry-count">{unreadConversations(unread)}</b>
            )}
          </Link>
        ) : (
          <p>Informările sunt indisponibile pe versiunea curentă a API-ului.</p>
        )}
      </div>
    </section>
  );
}
export function CommunicationsPage({ create = false }: { create?: boolean }) {
  const auth = useAuth(),
    available = useSyncExternalStore(subscribeReleaseCompatibility, supportsCommunications);
  const writes = useSyncExternalStore(subscribeReleaseCompatibility, canWriteCommunications);
  const { id } = useParams(),
    navigate = useNavigate();
  const [draft] = useState(() => crypto.randomUUID());
  if (!auth.token || !auth.principal) return null;
  if (!available)
    return (
      <section className="page">
        <div className="page-title"><BackButton /><h1>{create ? "Informare nouă" : "Informări"}</h1></div>
        <p>Informările sunt indisponibile momentan.</p>
      </section>
    );
  const props = { token: auth.token, userId: auth.principal.userId, writes };
  if (create)
    return (
      <section className="page">
        <div className="page-title"><BackButton /><h1>Informare nouă</h1></div>
        {writes ? (
          <CommunicationComposer
            {...props}
            id={draft}
            kind="FIRST"
            onSent={() => {
              window.dispatchEvent(new Event("barrels:communications-changed"));
              navigate("/communications/" + draft, { replace: true });
            }}
          />
        ) : (
          <p>Disponibil pentru citire.</p>
        )}
      </section>
    );
  if (id) return <CommunicationThread key={props.userId + id} {...props} id={id} />;
  return <CommunicationList key={props.userId} {...props} />;
}
function CommunicationList({
  token,
  userId,
  writes,
}: {
  token: string;
  userId: string;
  writes: boolean;
}) {
  const [search, setSearch] = useSearchParams();
  const back = useAppBack();
  const archived = search.get("archived") === "1";
  const pageOffset = Number(search.get("offset"));
  const offset = Number.isSafeInteger(pageOffset) && pageOffset > 0 ? pageOffset : 0;
  const [items, setItems] = useState<CommunicationSummary[]>([]);
  function setOffset(value: number) {
    const next = new URLSearchParams(search);
    if (value) next.set("offset", String(value));
    else next.delete("offset");
    setSearch(next, { replace: true });
  }
  const [error, setError] = useState(""),
    [refresh, reload] = useState(0),
    [loading, setLoading] = useState(true),
    [receiptStatus, setStatus] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    setItems([]);
    setError("");
    setLoading(true);
    void communicationApi<CommunicationSummary[]>(
      token,
      "?archived=" + archived + "&offset=" + offset,
      undefined,
      undefined,
      abort.signal,
    )
      .then((rows) => {
        if (!abort.signal.aborted) setItems(rows);
      })
      .catch(() => {
        if (!abort.signal.aborted) setError("Lista nu a putut fi încărcată.");
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false);
      });
    return () => abort.abort();
  }, [token, archived, offset, refresh]);
  useEffect(() => {
    const update = () => {
      if (!document.hidden) reload((v) => v + 1);
    };
    window.addEventListener("focus", update);
    window.addEventListener("online", update);
    window.addEventListener("barrels:communications-changed", update);
    return () => {
      window.removeEventListener("focus", update);
      window.removeEventListener("online", update);
      window.removeEventListener("barrels:communications-changed", update);
    };
  }, []);
  const prefix = "barrels:communication:" + recoveryInstance() + ":" + userId + ":";
  const resolve = async (key: string) => {
    try {
      const [id, op] = key.slice(prefix.length).split(":");
      const result = await communicationApi<{ committed: boolean }>(
        token,
        "/" + id + "/receipts/" + op,
      );
      setStatus(
        result.committed
          ? "Trimiterea a fost confirmată."
          : "Mesajul nu apare în conversație. Verifică istoricul înainte de a reface trimiterea.",
      );
      localStorage.removeItem(key);
      pwaOperations.confirm(key);
      reload((v) => v + 1);
    } catch {
      setStatus("Verificarea trimiterii este indisponibilă.");
    }
  };
  return (
    <section className="page">
      <div className="page-title"><BackButton /><h1>Informări</h1></div>
      <div className="communication-actions">
        {writes && (
          <Link className="primary" to="/communications/new">
            Informare nouă
          </Link>
        )}
        <button
          className="secondary"
          onClick={() => { if (archived) back(); else setSearch({ archived: "1" }); }}
        >
          {archived ? "Lista principală" : "Arhivate"}
        </button>
        <CommunicationReadControls token={token} />
      </div>
      {Object.keys(localStorage)
        .filter((k) => k.startsWith(prefix))
        .map((key) => (
          <button key={key} onClick={() => void resolve(key)}>
            Verifică rezultatul trimiterii
          </button>
        ))}
      {receiptStatus && <p role="status">{receiptStatus}</p>}
      {error && <p role="alert">{error}</p>}
      {loading ? (
        <p>Se încarcă…</p>
      ) : (
        !error &&
        !items.length && (
          <p>{archived ? "Nicio informare arhivată." : "Nicio informare în această listă."}</p>
        )
      )}
      {items.map((item) => (
        <Link className="communication-row" key={item.id} to={"/communications/" + item.id + (archived ? "?archived=1" : "")}>
          <span className="communication-row-title">
            <strong>{item.subject}</strong>
            {item.unread > 0 && (
              <b className="communication-unread">
                {item.unread === 1 ? "1 necitit" : item.unread + " necitite"}
              </b>
            )}
          </span>
          <span className="communication-excerpt">{item.excerpt}</span>
          <small>
            {item.participants} participanți ·{" "}
            <time dateTime={item.at}>
              {messageDay(item.at)}, {messageTime(item.at)}
            </time>
            {item.muted && " · Notificări oprite"}
          </small>
        </Link>
      ))}
      {offset > 0 && <button onClick={() => setOffset(Math.max(0, offset - 30))}>Pagina anterioară</button>}
      {items.length === 30 && <button onClick={() => setOffset(offset + 30)}>Mai departe</button>}
    </section>
  );
}
