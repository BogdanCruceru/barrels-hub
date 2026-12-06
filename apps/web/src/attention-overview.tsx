import { useCallback, useEffect, useRef, useState } from "react";
import type { AttentionOverviewDto, AttentionNoticeRef, TaskSummaryDto, ManagerNotificationSummaryDto } from "@barrels/contracts";
import { useOutletContext } from "react-router-dom";
import { getAttentionOverview, markInformationRead } from "./api";
import { watchTaskAccess } from "./task-access-refresh";
import { useReadFeedback } from "./read-feedback";

export interface ShellCounters {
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
) {
  const [state, setState] = useState<{
    token?: string | null;
    data?: T;
    error: boolean;
  }>({ error: false });
  const invalidateCurrent = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    let active = true;
    let running = false;
    let pending = false;
    let revision = 0;
    setState({ token, error: false });
    if (!token) return;
    const refresh = async () => {
      if (!active) return;
      if (running) {
        pending = true;
        return;
      }
      running = true;
      const version = revision;
      try {
        const data = await load(token);
        if (active && version === revision) setState({ token, data, error: false });
      } catch {
        if (active && version === revision) setState({ token, error: true });
      } finally {
        running = false;
        if (pending && active) {
          pending = false;
          void refresh();
        }
      }
    };
    invalidateCurrent.current = () => {
      ++revision;
      setState({ token, error: true });
      void refresh();
    };
    void refresh();
    const stop = watchTaskAccess(() => void refresh());
    const changed = () => void refresh();
    window.addEventListener("barrels:notifications-changed", changed);
    return () => {
      active = false;
      invalidateCurrent.current = undefined;
      stop();
      window.removeEventListener("barrels:notifications-changed", changed);
    };
  }, [token, load]);
  return {
    ...(state.token === token ? state : { token, error: false, data: undefined }),
    invalidate: () => invalidateCurrent.current?.(),
  };
}

export function useAttentionOverview(token?: string | null, includeConversation = false) {
  const load = useCallback((token: string) => getAttentionOverview(token, includeConversation), [includeConversation]);
  const shell = useShellCounters();
  const shared = token && includeConversation && shell?.detail?.token === token ? shell.detail : undefined;
  const own = useTaskAccessData<AttentionOverviewDto>(shared ? undefined : token, load);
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
