// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { watchTaskAccess } from "./task-access-refresh";

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
describe("Task visibility revalidation signals", () => {
  it("revalidates on hints/focus/visible/timer and cleans up every subscription", () => {
    vi.useFakeTimers();
    const refresh = vi.fn();
    const stop = watchTaskAccess(refresh);
    window.dispatchEvent(new Event("barrels:task-access-revalidate"));
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("barrels:tasks-changed"));
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(15_000);
    expect(refresh).toHaveBeenCalledTimes(5);
    stop();
    window.dispatchEvent(new Event("barrels:task-access-revalidate"));
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("barrels:tasks-changed"));
    document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(30_000);
    expect(refresh).toHaveBeenCalledTimes(5);
  });
  it("does not react to obsolete denial events or optional local-write signals", () => {
    const refresh = vi.fn();
    const stop = watchTaskAccess(refresh, false);
    window.dispatchEvent(new Event("barrels:task-access-denied"));
    window.dispatchEvent(new Event("barrels:tasks-changed"));
    expect(refresh).not.toHaveBeenCalled();
    window.dispatchEvent(new Event("barrels:task-access-revalidate"));
    expect(refresh).toHaveBeenCalledTimes(1);
    stop();
  });
});
