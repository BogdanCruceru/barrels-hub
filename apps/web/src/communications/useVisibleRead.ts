import { useEffect, useRef, type RefObject } from "react";

export function contiguousRead(cursor: number, seen: ReadonlySet<number>): number {
  while (seen.has(cursor + 1)) cursor++;
  return cursor;
}

// A tall message must be read from its beginning to its end. Jumping straight to its
// bottom cannot advance its cursor. Short messages require most of the bubble in view.
export function visibleMessage(
  height: number,
  start: number,
  end: number,
  viewport: number,
  covered: number,
) {
  if (height <= viewport) return { seen: end - start >= height * 0.65, covered: 0 };
  const next = start <= covered + 2 ? Math.max(covered, end) : covered;
  return { seen: next >= height - 2, covered: next };
}

export function useVisibleRead(
  list: RefObject<HTMLOListElement | null>,
  cursor: number,
  revision: unknown,
  enabled: boolean,
  persist: (seq: number) => Promise<void>,
) {
  const state = useRef({
    confirmed: 0,
    pending: false,
    seen: new Set<number>(),
    coverage: new Map<number, number>(),
  });
  const save = useRef(persist),
    wake = useRef<() => void>(() => {});
  useEffect(() => {
    save.current = persist;
  }, [persist]);
  useEffect(() => {
    const root = list.current,
      progress = state.current;
    progress.confirmed = Math.max(cursor, progress.confirmed);
    for (const n of progress.seen) if (n <= progress.confirmed) progress.seen.delete(n);
    if (!root || !enabled) return;
    let active = true,
      timer: ReturnType<typeof setTimeout> | undefined;
    function schedule() {
      clearTimeout(timer);
      timer = setTimeout(inspect, 180);
    }
    async function inspect() {
      if (!active || !root || document.hidden || !document.hasFocus() || progress.pending) return;
      const box = root.getBoundingClientRect();
      const top = Math.max(0, box.top),
        bottom = Math.min(innerHeight, box.bottom);
      if (bottom <= top) return;
      for (const row of root.querySelectorAll<HTMLElement>("[data-message-seq]")) {
        const seq = Number(row.dataset.messageSeq);
        if (seq <= progress.confirmed || progress.seen.has(seq)) continue;
        const rect = row.getBoundingClientRect();
        const a = Math.max(top, rect.top),
          b = Math.min(bottom, rect.bottom);
        if (b <= a || !rect.height) continue;
        const hit = document.elementFromPoint((rect.left + rect.right) / 2, (a + b) / 2);
        if (!hit || !row.contains(hit)) continue;
        const observed = visibleMessage(
          rect.height,
          a - rect.top,
          b - rect.top,
          bottom - top,
          progress.coverage.get(seq) ?? 0,
        );
        if (observed.seen) {
          progress.seen.add(seq);
          progress.coverage.delete(seq);
        } else if (observed.covered) progress.coverage.set(seq, observed.covered);
      }
      const through = contiguousRead(progress.confirmed, progress.seen);
      if (through <= progress.confirmed || document.hidden) return;
      progress.pending = true;
      let succeeded = false;
      try {
        await save.current(through);
        progress.confirmed = Math.max(progress.confirmed, through);
        succeeded = true;
      } catch {
        /* Keep observations and retry on the next real visibility or refresh event. */
      } finally {
        progress.pending = false;
        if (succeeded) wake.current();
      }
    }
    wake.current = schedule;
    const observer =
      typeof IntersectionObserver === "undefined"
        ? undefined
        : new IntersectionObserver(schedule, { threshold: [0, 0.65, 1] });
    for (const row of root.querySelectorAll("[data-message-seq]")) observer?.observe(row);
    root.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    window.addEventListener("focus", schedule);
    document.addEventListener("visibilitychange", schedule);
    schedule();
    return () => {
      active = false;
      wake.current = () => {};
      clearTimeout(timer);
      observer?.disconnect();
      root.removeEventListener("scroll", schedule);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("focus", schedule);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [list, cursor, revision, enabled]);
  return wake;
}
