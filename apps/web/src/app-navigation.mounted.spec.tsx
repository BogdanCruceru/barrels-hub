// @vitest-environment jsdom
import { createMemoryRouter, Link, RouterProvider, useLocation, useSearchParams } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AppBackNavigation, appNavigationState, BackButton, backDestination } from "./app-navigation";
import { managedNavigationBlocker, NavigationLeaveGuard } from "./NavigationLeaveGuard";
import { pwaOperations } from "./pwa-update-safety";
import { dispatchClick, enableReactActEnvironment, mountReact, runInAct } from "./test/mounted-react";

const path = (url: string) => {
  const { pathname, search, hash } = new URL(url, "http://localhost");
  return { pathname, search, hash };
};

describe("authenticated back navigation", () => {
  it.each([
    ["/requests?requestId=task", "/requests"],
    ["/tasks?taskId=t&conversation=1&correctionVersion=one&sort=deadline", "/tasks?taskId=t&sort=deadline"],
    ["/tasks?taskId=t&q=atelier&sort=deadline", "/tasks?q=atelier&sort=deadline"],
    ["/inbox?taskId=t&read=ALL", "/inbox?read=ALL"],
    ["/communications/t?archived=1", "/communications?archived=1"],
    ["/communications/t", "/communications"],
    ["/communications/new", "/communications"],
    ["/communications?archived=1&offset=30", "/communications"],
    ["/communications", "/"],
    ["/suggestions", "/"],
    ["/new?kind=SUGGESTION", "/"],
    ["/new?kind=APPROVAL_REQUEST", "/"],
    ["/admin/users", "/"],
    ["/admin/organization?tab=divisions", "/admin/organization"],
    ["/admin/reports?tab=requests", "/admin/reports"],
    ["/workload", "/"],
  ])("returns internally from a direct entry %s", (source, expected) => {
    expect(backDestination(path(source), path("/login"))).toBe(expected);
  });

  it.each([
    ["/tasks?taskId=t", "/inbox?read=ALL"],
    ["/tasks?taskId=t", "/tasks?sort=deadline&q=atelier"],
    ["/tasks?taskId=t", "/workload"],
    ["/tasks?taskId=t&conversation=1", "/tasks?taskId=t"],
    ["/requests?requestId=r", "/requests"],
    ["/communications/t?archived=1", "/communications?archived=1&offset=30"],
    ["/communications/new", "/communications"],
    ["/communications", "/"],
    ["/communications", "/inbox"],
    ["/new?kind=SUGGESTION", "/"],
  ])("uses the observed predecessor from %s to %s", (source, previous) => {
    expect(backDestination(path(source), path(previous))).toBe(-1);
  });

  it("uses a known browser entry after replace and an internal fallback for a notification", async () => {
    function View() {
      const current = useLocation();
      const [, setSearch] = useSearchParams();
      return <AppBackNavigation>
        <Link to="/tasks?taskId=test">Task</Link>
        <Link to="/tasks?taskId=push" state={{ notificationNavigation: true }}>Notificare</Link>
        <button onClick={() => setSearch({ taskId: "child" }, { replace: true })}>Înlocuiește</button>
        {current.pathname !== "/" && <BackButton />}
      </AppBackNavigation>;
    }
    const restore = enableReactActEnvironment();
    const router = createMemoryRouter([{ path: "*", Component: View }], {
      initialEntries: ["/login", "/inbox?read=ALL"],
    });
    const mounted = await mountReact(<RouterProvider router={router} />);
    const clickBack = () => dispatchClick(mounted.container.querySelector('button[aria-label="Înapoi"]')!);
    try {
      await dispatchClick(mounted.container.querySelector("a")!);
      await dispatchClick(mounted.container.querySelector("button")!);
      await clickBack();
      expect(router.state.location.pathname + router.state.location.search).toBe("/inbox?read=ALL");
      await dispatchClick(mounted.container.querySelectorAll("a")[1]!);
      await clickBack();
      expect(router.state.location.pathname + router.state.location.search).toBe("/tasks");
      await clickBack();
      expect(router.state.location.pathname).toBe("/");
      expect(mounted.container.querySelector('button[aria-label="Înapoi"]')).toBeNull();
    } finally {
      await mounted.unmount();
      router.dispose();
      restore();
    }
  });

  it("protects manual same-path Back, branding and tabs, plus pending and uncertain work", async () => {
    function View() {
      const location = useLocation();
      const state = appNavigationState(location);
      return <AppBackNavigation>
        <NavigationLeaveGuard getReason={managedNavigationBlocker} />
        {location.search && <section data-navigation-draft="true" />}
        <BackButton />
        <Link to="/" state={state}>Acasă</Link>
        <Link to="/inbox" state={state}>Inbox</Link>
      </AppBackNavigation>;
    }
    const restore = enableReactActEnvironment();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    const router = createMemoryRouter([{ path: "*", Component: View }], {
      initialEntries: ["/tasks?taskId=test"],
    });
    const mounted = await mountReact(<RouterProvider router={router} />);
    const click = (selector: string) => dispatchClick(mounted.container.querySelector(selector)!);
    let resolve!: () => void;
    try {
      await click('button[aria-label="Înapoi"]');
      await click('a[href="/"]');
      await click('a[href="/inbox"]');
      expect(confirm).toHaveBeenCalledTimes(3);
      expect(router.state.location.search).toBe("?taskId=test");
      const draftUnload = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(draftUnload);
      expect(draftUnload.defaultPrevented).toBe(true);
      const upload = pwaOperations.run("PUT", () => new Promise<void>(done => { resolve = done; }));
      try { await click('a[href="/"]'); } finally { resolve(); await upload; }
      expect(alert).toHaveBeenCalledTimes(1);
      await expect(pwaOperations.run("POST", () => Promise.reject(new TypeError("disconnected")), "follow-up/test")).rejects.toThrow();
      await click('a[href="/inbox"]');
      expect(alert).toHaveBeenCalledTimes(2);
      pwaOperations.confirm("follow-up/test");
      confirm.mockReturnValue(true);
      await runInAct(() => router.navigate("/tasks", { state: appNavigationState(router.state.location) }));
      expect(router.state.location.search).toBe("");
      pwaOperations.held = true;
      const coordinatedReload = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(coordinatedReload);
      expect(coordinatedReload.defaultPrevented).toBe(false);
    } finally {
      pwaOperations.held = false;
      pwaOperations.confirm("follow-up/test");
      await mounted.unmount();
      router.dispose();
      vi.restoreAllMocks();
      restore();
    }
  });
});
