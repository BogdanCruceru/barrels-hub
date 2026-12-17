import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AttentionOverviewDto, AttentionNoticeRef, TaskSummaryDto, ManagerNotificationSummaryDto } from "@barrels/contracts";
import { useOutletContext } from "react-router-dom";
import { getAttentionOverview, markInformationRead } from "./api";
import { watchTaskAccess, type AccessRefreshReason } from "./task-access-refresh";
import { useReadFeedback } from "./read-feedback";

export interface ShellCounters {
  signalCount?: number;
  communicationUnread?:number;
  communicationHiddenUnread?:boolean;
  taskSummary: TaskSummaryDto | null;
  notificationSummary: ManagerNotificationSummaryDto | null;
  singleActiveTaskId: string | null;
  detail?: { token: string; data?: AttentionOverviewDto; error: boolean };
}

export function useShellCounters() {
  return useOutletContext<ShellCounters | null>();
}

export function useTaskAccessData<T>(
  token: string | null | undefined,
  load: (token: string) => Promise<T>,
  accessScope = "",
) {
  const scope = useMemo(() => ({}), [token, load, accessScope]);
  const [state, setState] = useState<{ scope?: object; data?: T; error: boolean }>({ error: false });
  const reader = useRef<{ scope: object; read(): Promise<T>; invalidate(): void } | undefined>(undefined);
  useEffect(() => {
    setState({ scope, error: false });
    if (!token) return;
    const currentToken = token;
    let active = true;
    let revision = 0;
    let queued = false;
    let inFlight: { version: number; promise: Promise<T> } | undefined;

    function start() {
      if (inFlight) return inFlight;
      const version = revision;
      const promise = Promise.resolve().then(() => {
        if (!active) throw new Error("Contextul de acces s-a schimbat.");
        return load(currentToken);
      }).then(data => {
        if (active && version === revision) setState({ scope, data, error: false });
        return data;
      }, error => {
        if (active && version === revision) setState({ scope, error: true });
        throw error;
      }).finally(() => {
        inFlight = undefined;
        if (active && queued) {
          queued = false;
          refresh("poll");
        }
      });
      return inFlight = { version, promise };
    }

    function refresh(reason: AccessRefreshReason) {
      if (!active || (reason === "poll" && document.visibilityState === "hidden")) return;
      if (reason !== "poll") revision++;
      if (reason === "access") setState({ scope, error: false });
      if (inFlight) { queued = true; return; }
      void start().promise.catch(() => {});
    }

    reader.current = {
      scope,
      async read() {
        const flight = start();
        try {
          const data = await flight.promise;
          if (active && flight.version === revision) return data;
        } catch (error) {
          if (active && flight.version === revision) throw error;
        }
        throw new Error("Accesul se reverifică. Încearcă din nou.");
      },
      invalidate() {
        refresh("access");
        setState({ scope, error: true });
      },
    };
    refresh("poll");
    const stop = watchTaskAccess(refresh);
    const changed = () => refresh("change");
    window.addEventListener("barrels:notifications-changed", changed);
    return () => {
      active = false;
      reader.current = undefined;
      stop();
      window.removeEventListener("barrels:notifications-changed", changed);
    };
  }, [token, load, scope]);
  return {
    ...(state.scope === scope ? state : { error: false, data: undefined }),
    // An explicit action gets an authoritative read, sharing only this scope's current flight.
    read: () => reader.current?.scope === scope
      ? reader.current.read() : Promise.reject(new Error("Accesul se reverifică. Încearcă din nou.")),
    invalidate: () => { if (reader.current?.scope === scope) reader.current.invalidate(); },
  };
}

export function useAttentionOverview(token?: string | null, includeConversation = false, accessScope = "") {
  const load = useCallback((token: string) => getAttentionOverview(token, includeConversation), [includeConversation]);
  const shell = useShellCounters();
  const shared = token && includeConversation && shell?.detail?.token === token ? shell.detail : undefined;
  const own = useTaskAccessData<AttentionOverviewDto>(shared ? undefined : token, load, accessScope);
  return shared || own;
}
export function unreadItemLabel(count: number) {
  return count + (count === 1 ? " necitită" : " necitite");
}

export function InformationReadButton({
  token,
  item,
  onDone,
}: {
  token: string;
  item: AttentionNoticeRef;
  onDone?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useReadFeedback();
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  async function read() {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await markInformationRead(token, [item]);
      if (active.current)
        setMessage(
          result.results[0]?.status === "read"
            ? { text: "Marcată ca citită.", confirmed: true }
            : { text: "Starea s-a schimbat. Reîncarcă informările.", confirmed: false },
        );
      onDone?.();
      window.dispatchEvent(new Event("barrels:notifications-changed"));
    } catch {
      if (active.current) setMessage({ text: "Citirea nu a fost confirmată. Reîncearcă.", confirmed: false });
    } finally {
      if (active.current) setBusy(false);
    }
  }
  return (
    <span className="information-read-control">
      <button
        type="button"
        className="secondary compact"
        disabled={busy}
        onClick={() => void read()}
      >
        Marchează ca citită
      </button>
      {message ? <span role="status">{message}</span> : null}
    </span>
  );
}
export function InformationReadControls({
  token,
  overview,
}: {
  token: string;
  overview?: AttentionOverviewDto;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useReadFeedback();
  const running = useRef(false);
  const markAll = useCallback(async () => {
    if (running.current || !overview) return;
    running.current = true;
    setBusy(true);
    setMessage(null);
    // Freeze the explicit selection: later arrivals can never enter this operation.
    const selected = overview.entries
      .filter((e) => !e.action && !e.read)
      .map(({ kind, id }) => ({ kind, id }));
    let read = 0,
      failed = 0;
    for (let i = 0; i < selected.length; i += 100) {
      try {
        const result = await markInformationRead(token, selected.slice(i, i + 100));
        read += result.results.filter((r) => r.status === "read").length;
        failed += result.results.filter((r) => r.status !== "read").length;
      } catch {
        failed += selected.slice(i, i + 100).length;
      }
    }
    const success = read === 1 ? "1 informare marcată ca citită." : read + " informări marcate ca citite.";
    const unconfirmed = failed === 1 ? "1 informare neconfirmată." : failed + " informări neconfirmate.";
    setMessage({
      text: failed ? success + " " + unconfirmed + " Reîncarcă lista înainte de a reîncerca." : success,
      confirmed: failed === 0 && read > 0,
    });
    setBusy(false);
    running.current = false;
    window.dispatchEvent(new Event("barrels:notifications-changed"));
  }, [overview, token]);
  return (
    <>
      {busy || Boolean(overview?.unreadInformationCount) ? <button
        type="button"
        className="secondary"
        disabled={busy || !overview?.unreadInformationCount}
        onClick={() => void markAll()}
      >
        Marchează toate informările ca citite
      </button> : null}
      {message ? <p role="status">{message}</p> : null}
    </>
  );
}
