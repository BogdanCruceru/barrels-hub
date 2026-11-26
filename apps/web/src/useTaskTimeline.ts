import { useCallback, useEffect, useRef, useState } from "react";
import type { TaskTimelineDto } from "@barrels/contracts";
import { ApiError, markInformationRead, readTaskTimeline } from "./api";

type Direction = "latest" | "before" | "after";

function mergeTimelinePage(previous: TaskTimelineDto, page: TaskTimelineDto, direction: "before" | "after"): TaskTimelineDto {
  const older = direction === "before";
  const combined = older ? [...page.entries, ...previous.entries] : [...previous.entries, ...page.entries];
  const seen = new Set<string>();
  const entries = combined.filter(item => {
    const key = item.kind + item.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return {
    ...page, entries,
    oldest: older ? page.oldest ?? previous.oldest : previous.oldest,
    newest: older ? previous.newest : page.newest ?? previous.newest,
    hasMore: older ? page.hasMore : previous.hasMore,
  };
}

export function useTaskTimeline(taskId: string, token: string, open: boolean) {
  const [page, setPage] = useState<TaskTimelineDto>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [denied, setDenied] = useState(false);
  const [moreNew, setMoreNew] = useState(false);
  const current = useRef<TaskTimelineDto | undefined>(undefined);
  const active = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const marked = useRef(new Set<string>());
  const load = useCallback(async (direction: Direction = "latest") => {
    if (document.visibilityState === "hidden") return;
    const previous = current.current;
    const cursor = direction === "before" ? previous?.oldest : direction === "after" ? previous?.newest : undefined;
    if (direction === "before" && !cursor) return;
    if (direction !== "latest" && active.current) return;
    active.current?.abort();
    const request = new AbortController();
    active.current = request;
    const version = ++generation.current;
    setBusy(true);
    try {
      const bounds = cursor && open ? { [direction]: cursor } : {};
      let value = await readTaskTimeline(token, taskId, open, bounds, request.signal);
      if (version !== generation.current) return;
      const changedAccess = previous && previous.access !== value.access;
      if (changedAccess && cursor) {
        current.current = undefined;
        setPage(undefined);
        value = await readTaskTimeline(token, taskId, open, {}, request.signal);
        if (version !== generation.current) return;
      }
      const merge = previous && cursor && !changedAccess && open && direction !== "latest";
      const next = merge ? mergeTimelinePage(previous, value, direction) : value;
      current.current = next;
      setPage(next);
      if (direction !== "before" || !merge) {
        setMoreNew(Boolean(merge && direction === "after" && value.hasMore));
      }
      setError("");
      setDenied(false);
      const notices = open && value.access === "conversation"
        ? value.entries.flatMap(item => item.unreadNoticeId && !marked.current.has(item.unreadNoticeId) ? [item.unreadNoticeId] : []) : [];
      if (notices.length) {
        for (const id of notices) marked.current.add(id);
        void markInformationRead(token, notices.map(id => ({kind:"conversation",id}))).then(result => {
          for (const item of result.results) if (item.status !== "read") marked.current.delete(item.id);
          if (result.results.some(item => item.status === "read")) window.dispatchEvent(new CustomEvent("barrels:notifications-changed", {detail:"timeline-read"}));
        }).catch(() => { for (const id of notices) marked.current.delete(id); });
      }
    } catch (failure) {
      if (version !== generation.current) return;
      current.current = undefined;
      setPage(undefined);
      setMoreNew(false);
      const accessDenied = failure instanceof ApiError && [401,403,404].includes(failure.status);
      setDenied(accessDenied);
      setError(accessDenied ? "Nu mai ai acces la acest istoric." : "Istoricul nu a putut fi încărcat.");
    } finally {
      if (version === generation.current) { active.current = null; setBusy(false); }
    }
  }, [taskId, token, open]);

  useEffect(() => {
    current.current = undefined;
    setPage(undefined);
    setMoreNew(false);
    void load();
    const resume = () => {
      if (active.current || document.visibilityState === "hidden") return;
      // A child Task has its own grant. Recheck any displayed link after a focus change.
      void load(open && !current.current?.entries.some(item => item.followUpTaskId) ? "after" : "latest");
    };
    const revalidate = () => { void load("latest"); };
    const informationChanged = (event: Event) => {
      if ((event as CustomEvent).detail === "timeline-read") return;
      if (active.current) revalidate();
      else resume();
    };
    window.addEventListener("focus", resume);
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("barrels:task-access-revalidate", revalidate);
    window.addEventListener("barrels:tasks-changed", revalidate);
    window.addEventListener("barrels:notifications-changed", informationChanged);
    return () => {
      ++generation.current;
      active.current?.abort();
      active.current = null;
      window.removeEventListener("focus", resume);
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("barrels:task-access-revalidate", revalidate);
      window.removeEventListener("barrels:tasks-changed", revalidate);
      window.removeEventListener("barrels:notifications-changed", informationChanged);
    };
  }, [load, open]);
  return {page, busy, error, denied, moreNew, load};
}
