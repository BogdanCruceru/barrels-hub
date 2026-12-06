// @vitest-environment jsdom
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { pwaOperations } from "../pwa-update-safety";
import { enableReactActEnvironment, mountReact, runInAct } from "../test/mounted-react";
import { managedNavigationBlocker, NavigationLeaveGuard } from "../NavigationLeaveGuard";

it("protects the reply on link and history navigation, including an upload, and allows explicit discard", async () => {
  const restore = enableReactActEnvironment();
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
  const path = "/communications/example";
  const router = createMemoryRouter([{
    path: "*",
    element: <><NavigationLeaveGuard getReason={managedNavigationBlocker} /><section data-navigation-draft="true" /></>,
  }], { initialEntries: ["/communications", path] });
  const view = await mountReact(<RouterProvider router={router} />);
  try {
    await runInAct(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe(path);
    await runInAct(() => router.navigate("/"));
    expect(router.state.location.pathname).toBe(path);
    expect(confirm).toHaveBeenCalledTimes(2);
    let finish!: () => void;
    const upload = pwaOperations.run("PUT", () => new Promise<void>(resolve => { finish = resolve; }));
    try {
      await runInAct(() => router.navigate("/"));
      expect(alert).toHaveBeenCalledTimes(1);
      expect(confirm).toHaveBeenCalledTimes(2);
      expect(router.state.location.pathname).toBe(path);
    } finally { finish(); await upload; }
    confirm.mockReturnValue(true);
    await runInAct(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe("/communications");
  } finally {
    await view.unmount();
    router.dispose();
    vi.restoreAllMocks();
    restore();
  }
});
