// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { createMemoryRouter, Link, MemoryRouter, RouterProvider, useLocation } from "react-router-dom";
import { appNavigationState } from "./app-navigation";
import { openForegroundNotification, PushNavigation } from "./PushNavigation";
import { assertPwaUpdateSafe, pwaOperations } from "./pwa-update-safety";
import { dispatchClick, enableReactActEnvironment, mountReact, runInAct } from "./test/mounted-react";

const id = "a4f355cc-ed7a-4aad-9778-4551b86e4e75";
const conversation = "/communications/" + id;
const task = "/tasks?taskId=" + id;
function Page() {
  const {pathname, search} = useLocation();
  return <><header>Acasă</header><main><div id="notification-navigation-status"/><output>{pathname + search}</output></main></>;
}
const ui = <MemoryRouter><Page/><PushNavigation/></MemoryRouter>;
const clickNotification = (url: string) => runInAct(() => openForegroundNotification(url));

it("leaves a clean task conversation without a prompt from Ant Design's measurement field", async () => {
  function Route() {
    const location = useLocation();
    return <>
      <Link to={task} state={appNavigationState(location)}>Task</Link>
      <textarea aria-hidden="true" name="hiddenTextarea" tabIndex={-1} style={{ visibility: "hidden" }} defaultValue=" " />
      <textarea aria-label="Mesaj" />
      <output>{location.pathname + location.search}</output>
      <PushNavigation protectAppRoutes />
    </>;
  }
  const restore = enableReactActEnvironment();
  const router = createMemoryRouter([{ path: "*", element: <Route /> }]);
  const view = await mountReact(<RouterProvider router={router} />);
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  try {
    const editor = view.container.querySelector<HTMLTextAreaElement>('[aria-label="Mesaj"]')!;
    await runInAct(() => {
      editor.focus();
      editor.value = "Ciornă locală";
      editor.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const link = view.container.querySelector("a")!;
    await dispatchClick(link);
    expect(confirm).toHaveBeenCalledOnce();
    expect(router.state.location.pathname).toBe("/");
    expect(editor.value).toBe("Ciornă locală");

    confirm.mockClear();
    await runInAct(() => {
      editor.value = "";
      editor.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await dispatchClick(link);
    expect(confirm).not.toHaveBeenCalled();
    expect(router.state.location.pathname + router.state.location.search).toBe(task);
  } finally { confirm.mockRestore(); await view.unmount(); restore(); }
});


it("opens the exact conversation during a Home read and preserves a different window's recovery receipt", async () => {
  const restore = enableReactActEnvironment();
  const view = await mountReact(ui);
  const key = "barrels:communication:other-window";
  localStorage.setItem(key, "receipt");
  let settle!: () => void;
  const read = pwaOperations.run("GET", () => new Promise<void>(resolve => { settle = resolve; }));
  try {
    expect(() => assertPwaUpdateSafe(document,true)).toThrow();
    await clickNotification(conversation);
    expect(view.container.querySelector("output")?.textContent).toBe(conversation);
    expect(view.container.querySelector("aside")).toBeNull();
    expect(localStorage.getItem(key)).toBe("receipt");
  } finally { settle(); await read; localStorage.removeItem(key); await view.unmount(); restore(); }
});

it("keeps a local upload protected until its receipt is confirmed, then follows the latest clicked target", async () => {
  const restore = enableReactActEnvironment();
  const view = await mountReact(ui);
  let fail!: (e: Error) => void;
  const key = "test-upload";
  const write = pwaOperations.run("PUT", () => new Promise<void>((_, reject) => { fail = reject; }), key).catch(() => {});
  try {
    await clickNotification(conversation);
    const notice = () => view.container.querySelector("main #notification-navigation-status aside");
    expect(notice()?.textContent).toContain("Se finalizează");
    expect(notice()?.querySelectorAll("button.secondary.compact")).toHaveLength(2);
    expect(view.container.querySelector("output")?.textContent).toBe("/");
    await runInAct(async () => { fail(new TypeError("synthetic")); await write; });
    expect(notice()?.textContent).toContain("neconfirmate");
    await clickNotification(task);
    await runInAct(() => pwaOperations.confirm(key));
    expect(view.container.querySelector("output")?.textContent).toBe(task);
    expect(notice()).toBeNull();
  } finally { pwaOperations.confirm(key); await view.unmount(); restore(); }
});

it("discards a dismissed pending click while keeping the actual draft intact", async () => {
  const restore = enableReactActEnvironment();
  const render = (dirty: boolean) => <MemoryRouter><Page/><PushNavigation/>
    <section data-navigation-draft={dirty}><textarea defaultValue={dirty ? "Ciornă locală" : ""}/></section>
  </MemoryRouter>;
  const view = await mountReact(render(true));
  try {
    await clickNotification(conversation);
    expect(view.container.querySelector("textarea")?.value).toBe("Ciornă locală");
    await dispatchClick(view.container.querySelectorAll("aside button")[1]!);
    await view.rerender(render(false));
    expect(view.container.querySelector("output")?.textContent).toBe("/");
    await clickNotification(task);
    expect(view.container.querySelector("output")?.textContent).toBe(task);
    expect(view.container.querySelector("aside")).toBeNull();
  } finally { await view.unmount(); restore(); }
});
