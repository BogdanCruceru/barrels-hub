// @vitest-environment jsdom
import { createContext, useContext } from "react";
import { createMemoryRouter, Navigate, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminOrganizationPage } from "./AdminOrganizationPage";
import { AdminWorkspace } from "./AdminWorkspace";
import { managedNavigationBlocker, NavigationLeaveGuard } from "./NavigationLeaveGuard";
import { pwaOperations } from "./pwa-update-safety";
import { dispatchClick, dispatchEventInAct, enableReactActEnvironment, mountReact, runInAct, type MountedReact } from "./test/mounted-react";
import { button, httpFixture, json, mutations, settle, submit } from "./test/admin-users-fixture";

const principal = { userId: "synthetic-executive", roles: ["EXECUTIVE_MANAGER"] };
let auth = { token: "synthetic-one", status: "authenticated", principal };
const Session = createContext(auth);
vi.mock("./auth", () => ({ useAuth: () => useContext(Session) }));

describe("Administrative Locations and Divisions", () => {
  let api: ReturnType<typeof httpFixture>;
  let router: ReturnType<typeof createMemoryRouter>;
  let page: MountedReact;
  let restore: () => void;
  beforeEach(() => {
    restore = enableReactActEnvironment();
    auth = { token: "synthetic-one", status: "authenticated", principal };
    api = httpFixture();
    api.overrides.set("GET /admin/users/organization-people", () => json([]));
    vi.stubGlobal("fetch", vi.fn(api.fetch));
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });
  afterEach(async () => {
    await page?.unmount();
    restore();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  async function mount(initial: string) {
    router = createMemoryRouter([{ path: "/admin", element: <>
      <NavigationLeaveGuard getReason={managedNavigationBlocker} /><AdminWorkspace />
    </>, children: [
      { path: "locations", element: <AdminOrganizationPage group="locations" /> },
      { path: "divisions", element: <AdminOrganizationPage group="divisions" /> },
      { path: "users", element: <Navigate to="/admin/locations" replace /> },
    ] }], { initialEntries: [initial] });
    page = await mountReact(<Session.Provider value={auth}><RouterProvider router={router} /></Session.Provider>);
    await settle();
  }
  async function go(path: string) {
    await runInAct(async () => { await router.navigate(path); });
    await settle();
  }
  async function enter(label: string, value: string) {
    const input = page.container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    await dispatchEventInAct(input, new Event("input", { bubbles: true }));
  }
  async function click(label: string) { await dispatchClick(button(page.container, label)); await settle(); }
  const catalogPaths = ["/admin/locations", "/admin/divisions", "/admin/location-divisions"];
  const catalogGets = () => api.requests.filter(row => row.method === "GET" && catalogPaths.includes(row.path));
  const locPath = (id: string) => `/admin/locations?item=${id}`;
  const divPath = (id: string) => `/admin/divisions?item=${id}`;

  it("uses a single catalog for both categories and renders the same association after create, deactivate, and reactivate", async () => {
    const loc = api.catalog.locations[0]!;
    const div = api.catalog.divisions[1]!;
    const row = api.catalog.mappings.find(item => item.locationId === loc.id && item.divisionId === div.id)!;
    api.catalog.mappings = api.catalog.mappings.filter(item => item.id !== row.id);
    api.overrides.set("POST /admin/location-divisions", ({ body }) => {
      expect(body).toEqual({ locationId: loc.id, divisionId: div.id });
      api.catalog.mappings.push(row);
      return json(row, 201);
    });
    for (const [action, active] of [["deactivate", false], ["activate", true]] as const) {
      api.overrides.set(`POST /admin/location-divisions/${row.id}/${action}`, () => {
        row.active = active;
        return json(row);
      });
    }
    await mount(locPath(loc.id));
    expect(page.container.textContent).toContain("Disponibilă pentru asociere");
    await click("Asociază");
    expect(page.container.querySelector(`[data-association-id="${div.id}"]`)).not.toBeNull();
    await dispatchClick(page.container.querySelector(`a[href="${divPath(div.id)}"]`)!);
    await settle();
    expect(page.container.querySelector(`[data-association-id="${loc.id}"]`)).not.toBeNull();
    const association = () => page.container.querySelector(`[data-association-id="${loc.id}"]`)!;
    await dispatchClick(association().querySelector("button")!);
    await settle();
    expect(window.confirm).toHaveBeenCalledOnce();
    expect(association().textContent).toContain("Asociere inactivă");
    await dispatchClick(association().querySelector("button")!);
    await settle();
    await go(locPath(loc.id));
    expect(page.container.querySelector(`[data-association-id="${div.id}"]`)?.textContent).toContain("Activă");
    expect(catalogGets()).toHaveLength(3);
    expect(mutations(api).map(row => row.path)).toEqual([
      "/admin/location-divisions", `/admin/location-divisions/${row.id}/deactivate`, `/admin/location-divisions/${row.id}/activate`,
    ]);
  });

  it.each(["locations", "divisions"] as const)("creates and edits %s through dedicated details", async group => {
    const created = { ...api.catalog[group][0]!, id: "created-catalog-id", code: "NEW.CODE", name: "Element nou" };
    const label = group === "locations" ? "locație" : "divizie";
    api.overrides.set(`POST /admin/${group}`, ({ body }) => {
      expect(body).toEqual({ name: created.name, code: created.code });
      api.catalog[group].push(created);
      return json(created, 201);
    });
    api.overrides.set(`PATCH /admin/${group}/${created.id}`, ({ body }) => {
      expect(body).toEqual({ name: "Element redenumit" });
      created.name = String(body?.name);
      return json(created);
    });
    await mount(`/admin/${group}?item=new`);
    await enter(`Nume ${label}`, created.name);
    await enter(`Cod ${label}`, "new.code");
    await submit(page.container);
    expect(router.state.location.search).toContain(created.id);
    await click("Editează");
    expect(page.container.querySelector<HTMLInputElement>(`input[aria-label="Cod ${label}"]`)?.readOnly).toBe(true);
    await enter(`Nume ${label}`, "Element redenumit");
    await submit(page.container);
    expect(page.container.querySelector("h1")?.textContent).toBe("Element redenumit");
  });

  it("keeps a failed create draft and reports a stable conflict", async () => {
    api.overrides.set("POST /admin/locations", () => json({ error: "location_code_conflict" }, 409));
    await mount(locPath("new"));
    await enter("Nume locație", "Ciornă locală");
    await enter("Cod locație", "CONFLICT");
    await submit(page.container);
    expect(router.state.location.search).toBe("?item=new");
    expect(page.container.querySelector<HTMLInputElement>('input[aria-label="Nume locație"]')?.value).toBe("Ciornă locală");
    expect(page.container.querySelector('[role="alert"]')?.textContent).toContain("Există deja o locație cu acest cod");
  });

  it("updates from a current lifecycle conflict without confirming the rejected mutation", async () => {
    const location = api.catalog.locations[0]!;
    api.overrides.set(`POST /admin/locations/${location.id}/deactivate`, () => {
      location.active = false;
      return json({ error: "catalog_state_conflict" }, 409);
    });
    await mount(locPath(location.id));
    await click("Dezactivează");
    expect(page.container.querySelector('[role="alert"]')?.textContent).toContain("s-a schimbat între timp");
    expect(button(page.container, "Reactivează")).toBeTruthy();
    expect(catalogGets()).toHaveLength(6);
    expect(page.container.querySelector(".success")).toBeNull();
  });

  it("reconciles an uncertain association without a second write after token rotation", async () => {
    const loc = api.catalog.locations[0]!;
    const div = api.catalog.divisions[0]!;
    const row = api.catalog.mappings.find(item => item.locationId === loc.id && item.divisionId === div.id)!;
    api.catalog.mappings = api.catalog.mappings.filter(item => item.id !== row.id);
    api.overrides.set("POST /admin/location-divisions", () => {
      api.catalog.mappings.push(row);
      return Promise.reject(new TypeError("Synthetic response loss"));
    });
    await mount(locPath(loc.id));
    await click("Asociază");
    expect(page.container.querySelector('[data-navigation-uncertain="true"]')).not.toBeNull();
    expect(pwaOperations.uncertainWrite).toBe(true);
    auth = { ...auth, token: "synthetic-two" };
    await page.rerender(<Session.Provider value={auth}><RouterProvider router={router} /></Session.Provider>);
    await settle();
    await click("Verifică rezultatul");
    expect(page.container.textContent).toContain("Starea salvată a fost verificată");
    expect(page.container.querySelector(`[data-association-id="${div.id}"]`)).not.toBeNull();
    expect(mutations(api)).toHaveLength(1);
    expect(pwaOperations.uncertainWrite).toBe(false);
  });

  it("discards a late catalog result from an earlier session and keeps current failures actionable", async () => {
    let finish!: (response: Response) => void;
    api.overrides.set("GET /admin/locations", () => new Promise(resolve => { finish = resolve; }));
    await mount("/admin/locations");
    api.overrides.set("GET /admin/locations", () => json({}, 503));
    auth = { ...auth, token: "synthetic-two" };
    await page.rerender(<Session.Provider value={auth}><RouterProvider router={router} /></Session.Provider>);
    await settle();
    await runInAct(() => finish(json([])));
    expect(page.container.querySelector('[role="alert"]')?.textContent).toContain("Catalogul nu a putut fi încărcat");
    expect(page.container.textContent).not.toContain("Nu există încă locații");
    api.overrides.delete("GET /admin/locations");
    await click("Reîncarcă organizarea");
    expect(page.container.querySelectorAll("[data-entity-id]")).toHaveLength(api.catalog.locations.length);
  });
});
