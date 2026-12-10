// @vitest-environment jsdom
import type { AuthPrincipal } from "@barrels/contracts";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminUsersPage } from "./AdminUsersPage";
import { AdminCatalogProvider } from "./AdminWorkspace";
import { CreateRequestPage } from "./CreateRequestPage";
import { button, catalogFixture, httpFixture, json, mutations, settle, submit, uid } from "./test/admin-users-fixture";
import { dispatchClick, dispatchEventInAct, enableReactActEnvironment, mountReact, type MountedReact, runInAct } from "./test/mounted-react";

const session = vi.hoisted(() => ({ token: "synthetic-original" as string | null, principal: null as AuthPrincipal | null }));
vi.mock("./auth", () => ({ useAuth: () => ({ ...session, status: session.principal ? "authenticated" : "unauthenticated" }) }));
vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  getReleaseCompatibility: () => "ready",
}));

describe("clean-start current request and draft preservation", () => {
  let api: ReturnType<typeof httpFixture>;
  let page: MountedReact;
  let restore: () => void;
  let Component: typeof AdminUsersPage | typeof CreateRequestPage;
  const options = catalogFixture().locations.slice(0, 2);
  const first = options[0]!;
  const second = options[1]!;
  beforeEach(() => {
    restore = enableReactActEnvironment();
    api = httpFixture();
    session.token = "synthetic-original";
    session.principal = { userId: uid, displayName: "Synthetic Admin", roles: ["EXECUTIVE_MANAGER"], locationIds: options.map((row) => row.id) };
    api.overrides.set("GET /locations", () => json(options));
    api.overrides.set("GET /requests/management-locations", () => json([]));
    for (const row of options) api.overrides.set(`GET /requests/assignees?locationId=${row.id}`, () => json([]));
    vi.stubGlobal("fetch", vi.fn(api.fetch));
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });
  afterEach(async () => {
    await page?.unmount();
    restore();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  const node = () => {
    const page = createElement(Component);
    return createElement(MemoryRouter, { initialEntries: ["/admin/users"] },
      Component === AdminUsersPage ? createElement(AdminCatalogProvider, { children: page }) : page);
  };
  async function mount(component: typeof Component) {
    Component = component;
    page = await mountReact(node());
    await settle();
  }
  async function rerender() { await page.rerender(node()); await settle(); }
  const guidance = (title: string) => page.container.querySelector(`.setup-guidance[aria-label="${title}"]`);
  async function edit(index = 0) {
    const listLink = page.container.querySelector(".admin-breadcrumb a[href='/admin/users']");
    if (listLink) { await dispatchClick(listLink); await settle(); }
    const users = page.container.querySelectorAll("a[data-user-id]");
    await dispatchClick(users[index]!);
    await settle();
  }
  async function addUser() {
    await dispatchClick(page.container.querySelector("a[href='/admin/users?user=new']")!);
    await settle();
  }

  const name = () => page.container.querySelector<HTMLInputElement>('[name="admin-user-display-name"]')!.value;
  function locationSelect(): HTMLSelectElement {
    const label = [...page.container.querySelectorAll("label")].find((row) => row.textContent?.trim().startsWith("Locația"));
    const select = label?.querySelector("select");
    if (!select) throw new Error("Location selector missing");
    return select;
  }
  async function selectSecond() {
    const select = locationSelect(); select.value = second.id;
    await dispatchEventInAct(select, new Event("change", { bubbles: true })); await settle();
  }
  const submitButton = () => page.container.querySelector<HTMLButtonElement>('button[type="submit"]')!;

  it("R2: a failed current re-read hides earlier empty prerequisite guidance", async () => {
    api.catalog.locations = [];
    await mount(AdminUsersPage);
    expect(guidance("Configurează mai întâi o locație")).not.toBeNull();
    await addUser();
    let release!: (response: Response) => void;
    api.overrides.set("GET /admin/locations", () => new Promise(resolve => { release = resolve; }));
    session.token = "synthetic-rotated";
    await rerender();
    expect(guidance("Configurează mai întâi o locație")).toBeNull();
    expect(submitButton().disabled).toBe(true);
    await runInAct(() => release(json({ message: "Synthetic unavailable" }, 503)));
    await settle();
    expect(guidance("Configurează mai întâi o locație")).toBeNull();
    expect(page.container.textContent).toContain("Catalogul nu a putut fi încărcat");
    expect(submitButton().disabled).toBe(true);
    await submit(page.container);
    expect(mutations(api)).toHaveLength(0);
  });

  it.each(["token", "principal"])("R2: old editor response cannot overwrite a newer %s context", async change => {
    await mount(AdminUsersPage);
    await edit();
    const oldState = { ...api.states.get(uid)!, displayName: "Obsolete editor" };
    let releaseCatalog!: (response: Response) => void;
    let releaseState!: (response: Response) => void;
    api.overrides.set("GET /admin/locations", () => new Promise(resolve => { releaseCatalog = resolve; }));
    api.overrides.set('GET /admin/users/' + uid + '/access-state', () => new Promise(resolve => { releaseState = resolve; }));
    session.token = "synthetic-pending";
    await rerender();
    expect(submitButton().disabled).toBe(true);
    api.overrides.delete("GET /admin/locations");
    api.overrides.delete('GET /admin/users/' + uid + '/access-state');
    api.states.set(uid, { ...oldState, displayName: "Current verified editor" });
    if (change === "token") session.token = "synthetic-rotated";
    else session.principal = { ...session.principal!, userId: "other-synthetic-principal" };
    await rerender();
    expect(name()).toBe("Current verified editor");
    await runInAct(() => { releaseCatalog(json([])); releaseState(json(oldState)); });
    await settle();
    expect(name()).toBe("Current verified editor");
    expect(guidance("Configurează mai întâi o locație")).toBeNull();
    expect(page.container.textContent).toContain(first.name);
  });

  it("R2: a delayed selected-user response cannot overwrite a newer selection", async () => {
    const other = { ...api.states.get(uid)!, id: "10000000-0000-4000-8000-000000000002", displayName: "Current selected user" };
    api.users.push(other); api.states.set(other.id, other);
    let release!: (response: Response) => void;
    api.overrides.set('GET /admin/users/' + uid + '/access-state', () => new Promise(resolve => { release = resolve; }));
    await mount(AdminUsersPage);
    await edit();
    await edit(1);
    await runInAct(() => release(json(api.states.get(uid)!)));
    await settle();
    expect(name()).toBe(other.displayName);
    expect(guidance("Configurează mai întâi o locație")).toBeNull();
  });

  it("R2: only the latest successful empty retry establishes the prerequisite", async () => {
    api.overrides.set("GET /admin/locations", () => json({}, 503));
    await mount(AdminUsersPage);
    expect(guidance("Configurează mai întâi o locație")).toBeNull();
    await addUser();
    let releasePrevious!: (response: Response) => void;
    api.overrides.set("GET /admin/locations", () => new Promise(resolve => { releasePrevious = resolve; }));
    await dispatchClick(button(page.container, "Reîncarcă organizarea"));
    await settle();
    expect(submitButton().disabled).toBe(true);
    api.catalog.locations = [];
    api.overrides.delete("GET /admin/locations");
    session.token = "synthetic-rotated";
    await rerender();
    await dispatchClick(page.container.querySelector(".admin-breadcrumb a[href='/admin/users']")!);
    await settle();
    expect(guidance("Configurează mai întâi o locație")).not.toBeNull();
    await runInAct(() => releasePrevious(json(options)));
    await settle();
    expect(guidance("Configurează mai întâi o locație")).not.toBeNull();
  });

  it.each([true, false])("R3: same-user failed revalidation retains draft; retry still authorized=%s", async (stillAuthorized) => {
    await mount(CreateRequestPage); await selectSecond();
    let release!: (response: Response) => void;
    api.overrides.set("GET /locations", () => new Promise((resolve) => { release = resolve; }));
    session.token = "synthetic-rotated"; await rerender();
    expect(locationSelect().value).toBe(second.id);
    expect(locationSelect().disabled).toBe(true);
    expect(submitButton().disabled).toBe(true);
    await submit(page.container);
    expect(mutations(api)).toHaveLength(0);
    await runInAct(() => release(json({ message: "Synthetic revalidation unavailable" }, 503))); await settle();
    expect(locationSelect().value).toBe(second.id);
    expect(locationSelect().disabled).toBe(true);
    expect(submitButton().disabled).toBe(true);
    expect(page.container.textContent).toContain("Synthetic revalidation unavailable");
    expect(guidance("Nu ai acces la o locație pentru această cerere")).toBeNull();
    await submit(page.container); expect(mutations(api)).toHaveLength(0);
    api.overrides.set("GET /locations", () => json(stillAuthorized ? options : [first]));
    await dispatchClick(button(page.container, "Reîncarcă locațiile")); await settle();
    expect(locationSelect().value).toBe(stillAuthorized ? second.id : "");
    expect(submitButton().disabled).toBe(!stillAuthorized);
    if (!stillAuthorized) {
      expect(page.container.textContent).toContain("Accesul la locația selectată s-a schimbat");
      await submit(page.container); expect(mutations(api)).toHaveLength(0);
    }
  });

  it.each([false, true])("R3: another principal never inherits the draft, logout first=%s", async (logout) => {
    await mount(CreateRequestPage); await selectSecond();
    api.overrides.set("GET /locations", () => json({}, 503));
    session.token = "synthetic-rotated"; await rerender();
    if (logout) { session.token = null; session.principal = null; await rerender(); }
    session.token = "synthetic-new-session";
    session.principal = { userId: "other-principal", displayName: "Another user", roles: ["STAFF"], locationIds: options.map((row) => row.id) };
    api.overrides.set("GET /locations", () => json(options)); await rerender();
    expect(locationSelect().value).toBe(first.id);
    expect(locationSelect().value).not.toBe(second.id);
  });

  it("R3: current successful empty options replace the draft form with compact guidance", async () => {
    await mount(CreateRequestPage); await selectSecond();
    api.overrides.set("GET /locations", () => json([]));
    session.token = "synthetic-rotated"; await rerender();
    expect(guidance("Nu ai acces la o locație pentru această cerere")).not.toBeNull();
    expect(page.container.querySelector("form")).toBeNull();
    expect(page.container.querySelector('input[type="file"]')).toBeNull();
  });

  it("R3: superseded empty options cannot replace a newer authorized selection", async () => {
    await mount(CreateRequestPage); await selectSecond();
    let release!: (response: Response) => void;
    api.overrides.set("GET /locations", () => new Promise((resolve) => { release = resolve; }));
    session.token = "synthetic-intermediate"; await rerender();
    api.overrides.set("GET /locations", () => json(options));
    session.token = "synthetic-current"; await rerender();
    await runInAct(() => release(json([]))); await settle();
    expect(locationSelect().value).toBe(second.id);
    expect(submitButton().disabled).toBe(false);
    expect(guidance("Nu ai acces la o locație pentru această cerere")).toBeNull();
  });
});
