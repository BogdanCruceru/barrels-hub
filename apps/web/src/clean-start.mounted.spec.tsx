// @vitest-environment jsdom
import type { AuthPrincipal } from "@barrels/contracts";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { checkReleaseCompatibility } from "./api";
import { AuthProvider } from "./auth";
import { saveStoredAuthSession } from "./auth-session";
import { button, catalogFixture, clickChoice, fill, httpFixture, json, mutations, settle, snapshotFixture, submit, uid } from "./test/admin-users-fixture";
import { dispatchClick, enableReactActEnvironment, mountReact, type MountedReact, runInAct } from "./test/mounted-react";

vi.mock("./pwa", () => ({ InstallAppButton: () => null }));
vi.mock("./PushNotificationsCard", () => ({ PushNotificationsCard: () => null }));

describe("Commercial clean-start production routes", () => {
  let api: ReturnType<typeof httpFixture>;
  let principal: AuthPrincipal;
  let page: MountedReact;
  let restore: () => void;
  beforeEach(() => {
    restore = enableReactActEnvironment();
    api = httpFixture();
    const admin = { ...snapshotFixture(api.catalog, ["EXECUTIVE_MANAGER"], { memberships: [], managementScopes: [] }), locationIds: [] };
    api.users = [admin];
    api.states.set(uid, admin);
    api.catalog.locations = [];
    api.catalog.divisions = [];
    api.catalog.mappings = [];
    principal = { userId: uid, displayName: admin.displayName, roles: admin.roles, locationIds: [] };
    api.overrides.set("GET /me", () => json({ ...principal, locationIds: api.states.get(uid)!.locationIds }));
    api.overrides.set("POST /auth/refresh", () => json({ accessToken: "synthetic-refreshed" }));
    api.overrides.set("POST /auth/login", () => json({ accessToken: "synthetic-login", principal }));
    for (const path of ["/requests", "/requests/tasks", "/requests/inbox", "/requests/notifications", "/requests/management-locations", "/admin/reports/tasks/assignees"]) {
      api.overrides.set(`GET ${path}`, () => json([]));
    }
    api.overrides.set("GET /requests/task-summary", () => json({ active: 0, unread: 0, overdue: 0, blocked: 0, assigned: 0, inProgress: 0 }));
    api.overrides.set("GET /requests/notification-summary", () => json({ unread: 0, adminClosed: 0, blocked: 0, resumed: 0, resolved: 0 }));
    api.overrides.set("GET /requests/task-filter-options", () => json({ locations: [], divisions: [] }));
    api.overrides.set("GET /locations", () => json(api.catalog.locations.filter((location) => location.active && api.states.get(uid)!.locationIds.includes(location.id))));
    vi.stubGlobal("fetch", vi.fn(api.fetch));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    localStorage.clear();
  });
  afterEach(async () => {
    await page?.unmount();
    localStorage.clear();
    restore();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  async function mount(path = "/", mode: "legacy" | "renewable" = "legacy", loggedIn = true) {
    if (loggedIn && mode === "legacy") saveStoredAuthSession(localStorage, { token: "synthetic-session", principal });
    page = await mountReact(createElement(MemoryRouter, { initialEntries: [path] }, createElement(AuthProvider, { mode }, createElement(App))));
    await settle();
    return page.container;
  }
  async function link(path: string) {
    const target = page.container.querySelector<HTMLAnchorElement>(`a[href="${path}"]`);
    expect(target).not.toBeNull();
    await dispatchClick(target!);
    await settle();
  }
  const guidance = (title: string) => page.container.querySelector(`.setup-guidance[aria-label="${title}"]`);
  function populateCatalog() { Object.assign(api.catalog, catalogFixture()); }
  async function ownLocationSave() {
    await link(`/admin/users?user=${uid}`);
    await clickChoice(page.container, `Acces la ${api.catalog.locations[0]!.name}`);
    await submit(page.container);
  }

  it("logs in at zero scope, stays on Home and exposes the existing organization route", async () => {
    const container = await mount("/login", "legacy", false);
    const inputs = container.querySelectorAll("input");
    await runInAct(() => {
      for (const [index, value] of ["synthetic.admin", "2468"].entries()) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(inputs[index], value);
        inputs[index]!.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    await submit(container);
    expect(guidance("Configurează organizația")).not.toBeNull();
    expect(container.textContent).toContain("Locațiile tale: 0");
    await link("/admin/organization");
    expect(guidance("Nu există încă locații")).not.toBeNull();
  });

  it.each([true, false])("any persisted Location hides the Home card, active=%s", async (active) => {
    api.catalog.locations = [{ ...catalogFixture().locations[0]!, active }];
    await mount();
    expect(guidance("Configurează organizația")).toBeNull();
    expect(page.container.querySelectorAll('.home-quick-actions .action-card')).toHaveLength(4);
    expect(page.container.textContent).toContain("Locațiile tale: 0");
  });
  it("failed and delayed catalog reads are unknown; retry can establish empty", async () => {
    let resolve!: (response: Response) => void;
    api.overrides.set("GET /admin/locations", () => new Promise<Response>((done) => { resolve = done; }));
    await mount();
    expect(guidance("Configurează organizația")).toBeNull();
    await runInAct(() => resolve(json({ message: "Synthetic unavailable" }, 503)));
    await settle();
    expect(guidance("Configurează organizația")).toBeNull();
    api.overrides.delete("GET /admin/locations");
    await dispatchClick(button(page.container, "Încearcă din nou"));
    await settle();
    expect(guidance("Configurează organizația")).not.toBeNull();
  });
  it("a departed Home's delayed empty response cannot replace the reloaded populated state", async () => {
    let resolve!: (response: Response) => void;
    api.overrides.set("GET /admin/locations", () => new Promise<Response>((done) => { resolve = done; }));
    await mount();
    const oldResolve = resolve;
    await link("/requests");
    populateCatalog();
    api.overrides.delete("GET /admin/locations");
    await link("/");
    await runInAct(() => oldResolve(json([])));
    await settle();
    expect(guidance("Configurează organizația")).toBeNull();
  });
  it.each(["/", "/admin/organization", "/admin/users", "/admin/reports"])("Staff never receives Administration or the setup card at %s", async (path) => {
    principal.roles = ["STAFF"];
    await mount(path);
    expect(guidance("Configurează organizația")).toBeNull();
    expect(page.container.textContent).toContain("Ce ai nevoie să faci?");
    expect(api.requests.some((request) => request.path.startsWith("/admin/"))).toBe(false);
  });
  it("shows user Location prerequisites without pretending the bootstrap account is absent", async () => {
    await mount("/admin/users");
    expect(guidance("Configurează mai întâi o locație")).not.toBeNull();
    expect(page.container.textContent).toContain("1 conturi active din 1");
    await link("/admin/users?user=new");
    expect(button(page.container, "Creează utilizatorul").disabled).toBe(true);
    await submit(page.container);
    expect(mutations(api)).toHaveLength(0);
  });
  it.each(["divisions", "mappings"] as const)("missing %s explains choices but does not invent a Membership save requirement", async (missing) => {
    populateCatalog();
    api.catalog[missing] = [];
    await mount("/admin/users");
    await link("/admin/users?user=new");
    await clickChoice(page.container, `Acces la ${api.catalog.locations[0]!.name}`);
    expect(guidance("Configurează diviziile și asocierile")).not.toBeNull();
    expect(button(page.container, "Creează utilizatorul").disabled).toBe(false);
    expect(page.container.textContent).toContain("Alege unde poate primi taskuri");
    expect(page.container.textContent).toContain("Autoritatea managerială este separată de atribuirea taskurilor.");
    expect(mutations(api)).toHaveLength(0);
  });
  it("failed user catalog cannot masquerade as an empty organization", async () => {
    api.overrides.set("GET /admin/locations", () => json({}, 503));
    await mount("/admin/users");
    expect(guidance("Configurează mai întâi o locație")).toBeNull();
    await link("/admin/users?user=new");
    expect(button(page.container, "Creează utilizatorul").disabled).toBe(true);
    expect(page.container.textContent).toContain("Salvarea este blocată");
  });

  it.each(["legacy", "renewable"] as const)("%s own-access reload is explicit, verified, retryable and reflected by Home/Reports", async (mode) => {
    populateCatalog();
    await mount("/admin/users", mode);
    await ownLocationSave();
    expect(button(page.container, "Reîncarcă accesul")).toBeTruthy();
    expect(api.requests.filter((request) => request.path === "/me")).toHaveLength(1);
    api.overrides.set("GET /me", () => json({ message: "Synthetic unavailable" }, 503));
    await dispatchClick(button(page.container, "Reîncarcă accesul"));
    await settle();
    expect(page.container.textContent).toContain("Salvarea este confirmată");
    expect(api.states.get(uid)!.locationIds).toEqual([api.catalog.locations[0]!.id]);
    expect(mutations(api).filter((request) => request.method === "PATCH")).toHaveLength(1);
    let resolve!: (response: Response) => void;
    api.overrides.set("GET /me", () => new Promise<Response>((done) => { resolve = done; }));
    await dispatchClick(button(page.container, "Reîncarcă accesul"));
    expect(button(page.container, "Se verifică accesul…").disabled).toBe(true);
    await runInAct(() => resolve(json({ ...principal, locationIds: api.states.get(uid)!.locationIds })));
    await settle();
    expect(guidance("Accesul a fost salvat")).toBeNull();
    await link("/");
    expect(page.container.textContent).toContain("Locațiile tale: 1");
    await link("/admin/reports");
    expect(page.container.textContent).not.toContain("Nu există locații disponibile în aria ta de acces.");
    expect(page.container.textContent).toContain(api.catalog.locations[0]!.name);
  });
  it("saving another user's Location access never offers self reload", async () => {
    populateCatalog();
    principal.userId = "10000000-0000-4000-8000-000000000099";
    await mount("/admin/users");
    await ownLocationSave();
    expect(guidance("Accesul a fost salvat")).toBeNull();
    expect(api.requests.filter((request) => request.path === "/me")).toHaveLength(1);
  });
  it("expired access reload uses existing login flow without replaying the save", async () => {
    populateCatalog();
    await mount("/admin/users");
    await ownLocationSave();
    api.overrides.set("GET /me", () => json({ error: "auth_invalid" }, 401));
    await dispatchClick(button(page.container, "Reîncarcă accesul"));
    await settle();
    expect(page.container.textContent).toContain("Intră în aplicație");
    expect(api.states.get(uid)!.locationIds).toHaveLength(1);
    expect(mutations(api).filter((request) => request.method === "PATCH")).toHaveLength(1);
  });
  it.each(["STAFF", "EXECUTIVE_MANAGER"] as const)("confirmed zero-scope creation for %s contains no form/photo controls", async (role) => {
    principal.roles = [role];
    await mount("/new");
    expect(guidance("Nu ai acces la o locație pentru această cerere")).not.toBeNull();
    expect(page.container.querySelector("form")).toBeNull();
    expect(page.container.querySelector('input[type="file"]')).toBeNull();
    expect(page.container.querySelector('a[href="/admin/users"]') !== null).toBe(role === "EXECUTIVE_MANAGER");
    if (role === "STAFF") expect(page.container.textContent).toContain("Solicită unui administrator acces la locația potrivită.");
    expect(mutations(api)).toHaveLength(0);
  });
  it("failed Location options keep an error, then retry restores the existing populated form", async () => {
    populateCatalog();
    api.states.get(uid)!.locationIds = [api.catalog.locations[0]!.id];
    api.overrides.set("GET /health/ready", () => json({ status: "ready", protocols: {
      reassignment: "reassign-v19-uuid-v1", reconciliation: "reassignment-terminal-v1",
      problemAssignment: "scoped-report-assignment-v1",
    } }));
    api.overrides.set("GET /requests/problem-assignment/options", () => json({ mode: "NO_ELIGIBLE_ASSIGNEES", divisions: [] }));
    await checkReleaseCompatibility();
    api.overrides.set("GET /locations", () => json({ message: "Synthetic unavailable" }, 503));
    await mount("/new");
    expect(guidance("Nu ai acces la o locație pentru această cerere")).toBeNull();
    expect(page.container.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
    api.overrides.set("GET /locations", () => json([api.catalog.locations[0]]));
    api.overrides.set(`GET /requests/assignees?locationId=${api.catalog.locations[0]!.id}`, () => json([]));
    await dispatchClick(button(page.container, "Reîncarcă locațiile"));
    await settle();
    expect(page.container.querySelector("form")).not.toBeNull();
    expect(page.container.querySelector('input[type="file"]')).not.toBeNull();
    expect(page.container.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(false);
  });
  it("mobile Administration menu still exposes existing routes beside compact guidance", async () => {
    await mount();
    await dispatchClick(button(page.container, "Administrativ"));
    expect(page.container.querySelector('[role="menu"] a[href="/admin/locations"]')).not.toBeNull();
    expect(guidance("Configurează organizația")!.querySelector("a.primary")).not.toBeNull();
  });
});
