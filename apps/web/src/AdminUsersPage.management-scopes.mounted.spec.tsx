// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pwaOperations } from "./pwa-update-safety";
import { dispatchClick, dispatchEventInAct, enableReactActEnvironment, runInAct } from "./test/mounted-react";
import {
  button, choice, clickChoice, fill, httpFixture, json, mountAdminUsers, mutations, settle, submit, tokenA, tokenB, uid,
} from "./test/admin-users-fixture";
vi.mock("./auth", () => ({ useAuth: () => ({
  token: "synthetic.session", status: "authenticated", principal: { userId: "synthetic-admin", roles: ["EXECUTIVE_MANAGER"] },
}) }));

describe("Unified managerial grants and save protection", () => {
  let api: ReturnType<typeof httpFixture>;
  let page: Awaited<ReturnType<typeof mountAdminUsers>>;
  let restore: () => void;
  beforeEach(() => {
    restore = enableReactActEnvironment();
    api = httpFixture();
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
  const patch = `PATCH /admin/users/${uid}`;
  async function showLocation(id: string) {
    const toggle = page.container.querySelector<HTMLButtonElement>(`[data-location="${id}"] button[aria-expanded]`)!;
    if (toggle.getAttribute("aria-expanded") !== "true") await dispatchClick(toggle);
  }

  it("adds the same division in multiple locations and revokes a single responsibility independently", async () => {
    const [a, b, c] = api.catalog.locations;
    const finance = api.catalog.divisions[0]!;
    const state = api.states.get(uid)!;
    state.locationIds = [a!.id, b!.id, c!.id];
    state.roles = ["DIVISION_MANAGER", "DEPARTMENT_MANAGER", "ACCOUNTING"];
    page = await mountAdminUsers(detail);
    await dispatchClick(page.container.querySelector(".admin-role-box summary")!);
    await clickChoice(page.container, "Manager locație");
    expect(mutations(api)).toHaveLength(0);
    await dispatchClick(button(page.container, "Aceeași divizie în mai multe locații"));
    const select = page.container.querySelector<HTMLSelectElement>(".admin-batch-panel select")!;
    select.value = finance.id;
    await dispatchEventInAct(select, new Event("change", { bubbles: true }));
    await dispatchClick(button(page.container, "Adaugă în toate (2)"));
    await showLocation(b!.id);
    await clickChoice(page.container, `Gestionează integral locația ${b!.name}`);
    await submit(page.container);
    expect(mutations(api)[0]?.body).toMatchObject({
      roles: ["DIVISION_MANAGER", "DEPARTMENT_MANAGER", "ACCOUNTING", "LOCATION_MANAGER"],
      locationIds: [a!.id, b!.id, c!.id],
      accessConfiguration: { memberships: [], managementScopes: [
        { locationId: a!.id, divisionId: finance.id }, { locationId: b!.id, divisionId: finance.id },
        { locationId: c!.id, divisionId: finance.id }, { locationId: b!.id, divisionId: null },
      ] },
    });
    await showLocation(a!.id);
    await clickChoice(page.container, `Gestionează ${finance.name} la ${a!.name}`);
    await submit(page.container);
    expect(mutations(api)[1]?.body?.expectedAccessStateToken).toBe(tokenB);
    expect(api.states.get(uid)?.accessConfiguration.managementScopes.filter(row => row.active)).toHaveLength(3);
    expect(api.states.get(uid)?.accessConfiguration.managementScopes.find(row => row.locationId === a!.id)?.active).toBe(false);
    expect(mutations(api)).toHaveLength(2);
  });

  it("blocks removing a location or matching role while an explicit responsibility is still selected", async () => {
    const [a, b] = api.catalog.locations;
    api.states.get(uid)!.locationIds = [a!.id, b!.id];
    page = await mountAdminUsers(detail);
    await clickChoice(page.container, `Acces la ${a!.name}`);
    expect(button(page.container, "Salvează").disabled).toBe(true);
    await submit(page.container);
    await clickChoice(page.container, `Acces la ${a!.name}`);
    await dispatchClick(page.container.querySelector(".admin-role-box summary")!);
    await clickChoice(page.container, "Angajat / Staff");
    await clickChoice(page.container, "Manager divizie");
    expect(button(page.container, "Salvează").disabled).toBe(true);
    await submit(page.container);
    expect(mutations(api)).toHaveLength(0);
  });

  it("confirms a clear-all revocation and sends no mutation if declined", async () => {
    const loc = api.catalog.locations[0]!;
    page = await mountAdminUsers(detail);
    await showLocation(loc.id);
    await clickChoice(page.container, `Gestionează ${api.catalog.divisions[0]!.name} la ${loc.name}`);
    vi.mocked(window.confirm).mockReturnValue(false);
    await submit(page.container);
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("Vei revoca toate responsabilitățile"));
    expect(mutations(api)).toHaveLength(0);
    vi.mocked(window.confirm).mockReturnValue(true);
    await submit(page.container);
    expect(mutations(api)[0]?.body?.accessConfiguration).toEqual({ memberships: [], managementScopes: [] });
  });

  it("keeps the unsaved draft and prohibits overwrite after an access-state conflict", async () => {
    api.overrides.set(patch, () => json({ error: "admin_user_state_stale" }, 409));
    page = await mountAdminUsers(detail);
    await fill(page.container, "admin-user-display-name", "Ciornă editare");
    await submit(page.container);
    expect(button(page.container, "Salvează").disabled).toBe(true);
    expect(pwaOperations.uncertainWrite).toBe(false);
    expect(page.container.querySelector<HTMLInputElement>('input[name="admin-user-display-name"]')?.value).toBe("Ciornă editare");
    expect(mutations(api)[0]?.body?.expectedAccessStateToken).toBe(tokenA);
    await submit(page.container);
    expect(mutations(api)).toHaveLength(1);
    api.states.set(uid, { ...api.states.get(uid)!, accessStateToken: tokenB, displayName: "Schimbare concurentă" });
    await dispatchClick(button(page.container, "Reîncarcă starea salvată"));
    await settle();
    expect(page.container.querySelector("h1")?.textContent).toBe("Schimbare concurentă");
  });

  it("deduplicates in-flight submission and reconciles a committed update by reading it", async () => {
    let finish!: () => void;
    api.overrides.set(patch, request => new Promise((_, reject) => {
      finish = () => {
        api.states.set(uid, { ...api.states.get(uid)!, displayName: String(request.body?.displayName), accessStateToken: tokenB });
        reject(new TypeError("Synthetic response loss"));
      };
    }));
    page = await mountAdminUsers(detail);
    await fill(page.container, "admin-user-display-name", "Configurație confirmabilă");
    await submit(page.container);
    await submit(page.container);
    expect(mutations(api)).toHaveLength(1);
    await runInAct(finish);
    await settle();
    expect(page.container.querySelector('[data-navigation-uncertain="true"]')).not.toBeNull();
    expect(pwaOperations.uncertainWrite).toBe(true);
    await dispatchClick(button(page.container, "Verifică rezultatul"));
    await settle();
    expect(page.container.textContent).toContain("Configurația salvată a fost verificată");
    expect(page.container.textContent).not.toContain("înainte să retrimiți");
    expect(mutations(api)).toHaveLength(1);
    expect(pwaOperations.uncertainWrite).toBe(false);
  });

  it("projects only confirmed backend authority while a different configuration is in draft", async () => {
    const a = api.catalog.locations[0]!;
    const finance = api.catalog.divisions[0]!;
    api.states.get(uid)!.authority = { accessibleLocationIds: [a.id], relationships: [],
      operationalScopes: [{ locationId: a.id, divisionId: finance.id, readsManagedTasks: true,
        seesProblemQueue: false, assignsProblemsDirectly: false }] };
    page = await mountAdminUsers(detail);
    await dispatchClick(page.container.querySelector(".admin-authority-box summary")!);
    const aside = page.container.querySelector(".admin-authority")!;
    expect(aside.textContent).toContain("Citire managerială Task");
    expect(aside.textContent).not.toContain("Atribuire directă");
    await clickChoice(page.container, `Acces la ${api.catalog.locations[1]!.name}`);
    expect(aside.textContent).toContain("Ciornă nesalvată");
    expect(aside.textContent).not.toContain(api.catalog.locations[1]!.name);
    expect(choice(page.container, `Acces la ${api.catalog.locations[1]!.name}`).checked).toBe(true);
  });
});
