// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dispatchClick, dispatchEventInAct, enableReactActEnvironment, runInAct } from "./test/mounted-react";
import {
  button, choice, clickChoice, fill, httpFixture, json, mountAdminUsers, mutations, settle, snapshotFixture, submit, tokenA, uid,
} from "./test/admin-users-fixture";

const principal = { userId: "10000000-0000-4000-8000-000000000099", roles: ["EXECUTIVE_MANAGER"] };
let auth = { token: "synthetic.session", status: "authenticated", principal };
vi.mock("./auth", () => ({ useAuth: () => auth }));

describe("Administrative user list, account and membership editor", () => {
  let api: ReturnType<typeof httpFixture>;
  let page: Awaited<ReturnType<typeof mountAdminUsers>>;
  let restore: () => void;
  beforeEach(() => {
    restore = enableReactActEnvironment();
    api = httpFixture();
    auth = { token: "synthetic.session", status: "authenticated", principal };
    vi.stubGlobal("fetch", vi.fn(api.fetch));
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });
  afterEach(async () => {
    await page?.unmount();
    restore();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  const detail = `/admin/users?user=${uid}`;
  async function go(path: string) { await runInAct(async () => { await page.router.navigate(path); }); await settle(); }
  async function enter(selector: string, value: string) {
    const target = page.container.querySelector<HTMLInputElement>(selector)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(target, value);
    await dispatchEventInAct(target, new Event("input", { bubbles: true }));
  }
  async function inputAccount(name: string, login: string) {
    await fill(page.container, "admin-user-display-name", name);
    await fill(page.container, "admin-user-employee-code", login);
    await fill(page.container, "admin-user-new-secret", "4826");
  }

  it("searches by name or username and filters inactive accounts without showing contact or credentials", async () => {
    api.users.push({ ...api.users[0]!, id: "inactive", displayName: "Daria Neacșu", employeeCode: "daria.s",
      email: "fixture@example.test", active: false, roles: ["STAFF", "ACCOUNTING"] });
    page = await mountAdminUsers();
    const status = page.container.querySelector<HTMLSelectElement>('select[aria-label="Starea contului"]')!;
    const rows = () => [...page.container.querySelectorAll("[data-user-id]")];
    expect(rows()).toHaveLength(2);
    expect(page.container.textContent).not.toContain("fixture@example.test");
    await enter('input[type="search"]', "Neacsu");
    expect(rows().map(row => row.getAttribute("data-user-id"))).toEqual(["inactive"]);
    await enter('input[type="search"]', "daria.s");
    expect(rows()).toHaveLength(1);
    status.value = "active";
    await dispatchEventInAct(status, new Event("change", { bubbles: true }));
    expect(rows()).toHaveLength(0);
    status.value = "inactive";
    await dispatchEventInAct(status, new Event("change", { bubbles: true }));
    expect(rows()[0]?.textContent).toContain("Angajat / Staff · Contabilitate");
  });

  it("creates two distinct accounts and then edits the first without inheriting account, PIN or team selection", async () => {
    const [a, b] = api.catalog.locations;
    const finance = api.catalog.divisions[0]!;
    page = await mountAdminUsers("/admin/users?user=new");
    await inputAccount("Angajat Unu", "UNU.ADMIN");
    const pin = page.container.querySelector<HTMLInputElement>('[name="admin-user-new-secret"]')!;
    expect(pin.type).toBe("password");
    await dispatchClick(button(page.container, "Afișează"));
    expect(pin.type).toBe("text");
    await clickChoice(page.container, `Acces la ${a!.name}`);
    await clickChoice(page.container, `Primește lucrări în ${finance.name} la ${a!.name}`);
    await submit(page.container);
    const first = page.router.state.location.search.slice(6);
    expect(first).not.toBe("new");
    expect(page.container.querySelector('[name="admin-user-new-secret"]')).toBeNull();

    await go("/admin/users?user=new");
    expect(page.container.querySelector<HTMLInputElement>('[name="admin-user-display-name"]')!.value).toBe("");
    expect(choice(page.container, `Acces la ${a!.name}`).checked).toBe(false);
    await inputAccount("Angajat Doi", "doi.admin");
    await clickChoice(page.container, `Acces la ${b!.name}`);
    await submit(page.container);
    const second = page.router.state.location.search.slice(6);
    expect(second).not.toBe(first);
    await go(`/admin/users?user=${first}`);
    await fill(page.container, "admin-user-display-name", "Angajat Unu Editat");
    await submit(page.container);
    expect(api.states.get(first)).toMatchObject({ employeeCode: "unu.admin", displayName: "Angajat Unu Editat" });
    expect(api.states.get(second)?.accessConfiguration.memberships).toEqual([]);
    expect(mutations(api).map(row => row.method)).toEqual(["POST", "POST", "PATCH"]);
    expect(mutations(api)[0]!.body?.accessConfiguration).toEqual({
      memberships: [{ locationId: a!.id, divisionId: finance.id }], managementScopes: [],
    });
    expect(mutations(api)[2]!.body).not.toHaveProperty("secret");
    expect(api.requests.filter(row => row.path === "/admin/location-divisions")).toHaveLength(1);
  });

  it("waits for the coherent snapshot and preserves inactive history, then reactivates one membership explicitly", async () => {
    const state = snapshotFixture(api.catalog, ["STAFF"], {
      memberships: [{ locationId: api.catalog.locations[0]!.id, divisionId: api.catalog.divisions[0]!.id }],
      managementScopes: [],
    });
    state.accessConfiguration.memberships[0]!.active = false;
    api.states.set(uid, { ...state, displayName: "Snapshot Curent" });
    let deliver!: (value: Response) => void;
    api.overrides.set(`GET /admin/users/${uid}/access-state`, () => new Promise(resolve => { deliver = resolve; }));
    page = await mountAdminUsers(detail);
    expect(button(page.container, "Salvează").disabled).toBe(true);
    expect(page.container.querySelector("h1")!.textContent).not.toContain(api.users[0]!.displayName);
    await runInAct(() => deliver(json(api.states.get(uid))));
    await settle();
    expect(page.container.querySelector("h1")?.textContent).toBe("Snapshot Curent");
    expect(page.container.textContent).toContain("Relații inactive (1)");
    await submit(page.container);
    expect(mutations(api)[0]?.body).toMatchObject({
      expectedAccessStateToken: tokenA, accessConfiguration: { memberships: [], managementScopes: [] },
    });
    await dispatchClick(page.container.querySelector(".admin-history summary")!);
    await dispatchClick(button(page.container, "Reactivează"));
    await submit(page.container);
    expect(api.states.get(uid)?.accessConfiguration.memberships[0]?.active).toBe(true);
    expect(mutations(api).every(row => row.path === `/admin/users/${uid}`)).toBe(true);
  });

  it("keeps a different account disabled after an incomplete snapshot", async () => {
    api.overrides.set(`GET /admin/users/${uid}/access-state`, () => json({ ...api.states.get(uid), accessStateToken: undefined }));
    page = await mountAdminUsers(detail);
    expect(page.container.textContent).toContain("Starea completă a accesului nu a fost primită");
    await submit(page.container);
    expect(mutations(api)).toHaveLength(0);
  });

  it("ignores an earlier detail response after switching accounts", async () => {
    const other = "10000000-0000-4000-8000-000000000002";
    api.states.set(other, { ...api.states.get(uid)!, id: other, displayName: "Alt Cont" });
    let deliver!: (value: Response) => void;
    api.overrides.set(`GET /admin/users/${uid}/access-state`, () => new Promise(resolve => { deliver = resolve; }));
    page = await mountAdminUsers(detail);
    await go(`/admin/users?user=${other}`);
    await runInAct(() => deliver(json(api.states.get(uid))));
    await settle();
    expect(page.container.querySelector("h1")?.textContent).toBe("Alt Cont");
  });

  it("keeps the editor draft when the administrator cancels contextual navigation", async () => {
    page = await mountAdminUsers(detail);
    await fill(page.container, "admin-user-display-name", "Ciornă locală");
    vi.mocked(window.confirm).mockReturnValue(false);
    await dispatchClick(page.container.querySelector('nav[aria-label="Context"] a[href="/admin/users"]')!);
    expect(window.confirm).toHaveBeenCalledOnce();
    expect(page.router.state.location.search).toContain(uid);
    expect(page.container.querySelector<HTMLInputElement>('[name="admin-user-display-name"]')?.value).toBe("Ciornă locală");
  });
});
