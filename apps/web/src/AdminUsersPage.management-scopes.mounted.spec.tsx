// @vitest-environment jsdom
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminUsersPage } from "./AdminUsersPage";
import { activeAccess } from "./admin-user-access-model";
import {
  type MountedReact,
  dispatchClick,
  enableReactActEnvironment,
  mountReact,
} from "./test/mounted-react";
import {
  button,
  choice,
  clickChoice,
  fill,
  httpFixture,
  json,
  mutations,
  settle,
  snapshotFixture,
  submit,
  tokenA,
  tokenB,
  uid,
  type AdminHttpFixture,
} from "./test/admin-users-fixture";
vi.mock("./auth", () => ({
  useAuth: () => ({
    token: "synthetic.session",
    status: "authenticated",
    principal: { roles: ["EXECUTIVE_MANAGER"] },
  }),
}));

describe("Admin Users coherent aggregate edits and historical authority", () => {
  let api: AdminHttpFixture;
  let page: MountedReact;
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
  async function open() {
    page = await mountReact(createElement(MemoryRouter, null, createElement(AdminUsersPage)));
    await settle();
    await dispatchClick(button(page.container, "Editează accesul"));
    await settle();
  }
  const state = () => api.states.get(uid)!;
  it("automatically opens a representable configuration in simple mode with no switch-back button", async () => {
    const expected = activeAccess(state());
    await open();
    expect(choice(page.container, "Manager divizie").checked).toBe(true);
    expect(page.container.querySelector('input[aria-label^="Autoritate:"]')).toBeNull();
    expect(page.container.textContent).not.toContain("Rezumat înainte de salvare");
    await dispatchClick(button(page.container, "Setări avansate de acces"));
    expect(page.container.textContent).not.toContain("Folosește formularul simplu");
    expect(choice(page.container, "Manager divizie").checked).toBe(true);
    expect(page.container.querySelector('input[aria-label^="Autoritate:"]')).not.toBeNull();
    expect(mutations(api)).toHaveLength(0);
    await submit(page.container);
    expect(mutations(api)).toHaveLength(1);
    expect(mutations(api)[0]!.body!.accessConfiguration).toEqual(expected);
  });
  it.each([
    "LOCATION_MANAGER",
    "DIVISION_MANAGER",
    "STAFF",
    "EXECUTIVE_MANAGER",
    "DEPARTMENT_MANAGER",
  ] as const)("Advanced offers only relevant new authority for %s", async (role) => {
    api.states.set(
      uid,
      snapshotFixture(api.catalog, [role], {
        memberships: [],
        managementScopes: [],
      }),
    );
    await open();
    const advanced = [...page.container.querySelectorAll("button")].find(
      (row) => row.textContent?.trim() === "Setări avansate de acces",
    );
    if (advanced) await dispatchClick(advanced);
    const authority = [
      ...page.container.querySelectorAll<HTMLInputElement>('input[aria-label^="Autoritate:"]'),
    ];
    expect(authority).toHaveLength(
      role === "LOCATION_MANAGER" ? 1 : role === "DIVISION_MANAGER" ? 2 : 0,
    );
    expect(authority.every((row) => !row.disabled)).toBe(true);
    if (role === "LOCATION_MANAGER") {
      expect(authority[0]!.getAttribute("aria-label")).toContain("Toată locația");
      expect(
        page.container.querySelector(
          '.admin-access-pairs input[aria-label^="Autoritate:"][aria-label$="Bucătărie"]',
        ),
      ).toBeNull();
    } else {
      expect(
        authority.every((row) => !row.getAttribute("aria-label")!.includes("Toată locația")),
      ).toBe(true);
    }
    if (!authority.length)
      expect(
        [...page.container.querySelectorAll("legend")].map((row) => row.textContent),
      ).not.toContain("Autoritate managerială");
    expect(mutations(api)).toHaveLength(0);
  });
  it("keeps persisted incompatible inactive history visible without offering new wide authority", async () => {
    const source = state();
    source.roles.push("DEPARTMENT_MANAGER");
    source.accessConfiguration.managementScopes.push({
      ...source.accessConfiguration.managementScopes[0]!,
      id: "inactive-wide-history",
      divisionId: null,
      active: false,
    });
    const expected = activeAccess(source);
    await open();
    const history = choice(page.container, "Autoritate: Locație nouă din catalog — Toată locația");
    expect(history.checked).toBe(false);
    expect(history.disabled).toBe(true);
    expect(history.closest("label")?.textContent).toContain("Configurație existentă");
    expect(history.closest("label")?.textContent).toContain("Istoric inactiv");
    await clickChoice(page.container, "Locație: Restaurant Nava");
    expect(
      page.container.querySelector(
        'input[aria-label="Autoritate: Restaurant Nava — Toată locația"]',
      ),
    ).toBeNull();
    expect(history.isConnected).toBe(true);
    expect(mutations(api)).toHaveLength(0);
    await fill(page.container, "admin-user-display-name", "Profil cu istoric");
    await submit(page.container);
    expect(mutations(api)).toHaveLength(1);
    expect(mutations(api)[0]!.body!.accessConfiguration).toEqual(expected);
  });
  it("keeps stored and local authority visible when a role is removed and restored", async () => {
    await open();
    await dispatchClick(button(page.container, "Setări avansate de acces"));
    await clickChoice(page.container, "Autoritate: Locație nouă din catalog — Bucătărie");
    await clickChoice(page.container, "Manager divizie");
    for (const division of ["Contabilitate / Financiar", "Bucătărie"])
      expect(
        choice(page.container, `Autoritate: Locație nouă din catalog — ${division}`).checked,
      ).toBe(true);
    expect(button(page.container, "Salvează modificările").disabled).toBe(true);
    await submit(page.container);
    expect(mutations(api)).toHaveLength(0);
    await clickChoice(page.container, "Manager divizie");
    await submit(page.container);
    expect(mutations(api)).toHaveLength(1);
    expect(mutations(api)[0]!.body!.accessConfiguration).toEqual({
      memberships: [],
      managementScopes: api.catalog.divisions.slice(0, 2).map((division) => ({
        locationId: api.catalog.locations[0]!.id,
        divisionId: division.id,
      })),
    });
  });
  it("loads all fields from one coherent snapshot, not the list or relationship GETs", async () => {
    api.users = [{ ...state(), displayName: "Stale list name", roles: ["STAFF"] }];
    await open();
    expect(
      page.container.querySelector<HTMLInputElement>('[name="admin-user-display-name"]')!.value,
    ).toBe("Utilizator Test");
    expect(choice(page.container, "Manager divizie").checked).toBe(true);
    expect(choice(page.container, "Contabilitate / Financiar").checked).toBe(true);
    expect(choice(page.container, "Poate primi taskuri în divizia administrată").checked).toBe(
      false,
    );
    expect(api.requests.filter((request) => request.path.endsWith("/access-state"))).toHaveLength(
      1,
    );
    expect(api.requests.some((request) => /memberships|management-scopes/.test(request.path))).toBe(
      false,
    );
  });
  it("uses the snapshot token in exactly one PATCH and retains blank-PIN semantics", async () => {
    await open();
    await fill(page.container, "admin-user-display-name", "Nume actualizat");
    expect(mutations(api)).toHaveLength(0);
    await submit(page.container);
    expect(mutations(api)).toHaveLength(1);
    expect(mutations(api)[0]).toMatchObject({
      path: `/admin/users/${uid}`,
      method: "PATCH",
      body: {
        expectedAccessStateToken: tokenA,
        displayName: "Nume actualizat",
        accessConfiguration: activeAccess(snapshotFixture(api.catalog)),
      },
    });
    expect(mutations(api)[0]!.body).not.toHaveProperty("secret");
    expect(page.container.textContent).toContain("Accesul utilizatorului a fost actualizat.");
    await dispatchClick(button(page.container, "Editează accesul"));
    await settle();
    await fill(page.container, "admin-user-display-name", "Al doilea nume");
    await submit(page.container);
    expect(mutations(api)[1]!.body!.expectedAccessStateToken).toBe(tokenB);
  });
  it("keeps authoritative mutation data when subsequent list refresh fails", async () => {
    await open();
    api.overrides.set("GET /admin/users", () => json({ message: "List unavailable" }, 503));
    await fill(page.container, "admin-user-display-name", "Nume salvat");
    await submit(page.container);
    expect(page.container.textContent).toContain("Nume salvat");
    expect(page.container.textContent).toContain("datele salvate sunt păstrate");
    expect(mutations(api)).toHaveLength(1);
  });
  it("stale 409 preserves draft, blocks retry, and requires warned explicit reload", async () => {
    await open();
    await fill(page.container, "admin-user-display-name", "Draft păstrat");
    api.overrides.set(`PATCH /admin/users/${uid}`, () =>
      json({ error: "admin_user_state_stale", message: "Stale" }, 409),
    );
    await submit(page.container);
    expect(page.container.textContent).toContain(
      "Accesul acestui utilizator a fost modificat între timp",
    );
    expect(
      page.container.querySelector<HTMLInputElement>('[name="admin-user-display-name"]')!.value,
    ).toBe("Draft păstrat");
    expect(button(page.container, "Salvează modificările").disabled).toBe(true);
    await submit(page.container);
    expect(mutations(api)).toHaveLength(1);
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    await dispatchClick(button(page.container, "Reîncarcă datele"));
    await settle();
    expect(api.requests.filter((request) => request.path.endsWith("/access-state"))).toHaveLength(
      1,
    );
    api.states.set(uid, { ...state(), displayName: "Nume mai nou", accessStateToken: tokenB });
    await dispatchClick(button(page.container, "Reîncarcă datele"));
    await settle();
    expect(window.confirm).toHaveBeenCalledWith(
      expect.stringContaining("elimina modificările nesalvate"),
    );
    expect(
      page.container.querySelector<HTMLInputElement>('[name="admin-user-display-name"]')!.value,
    ).toBe("Nume mai nou");
    api.overrides.delete(`PATCH /admin/users/${uid}`);
    await submit(page.container);
    expect(mutations(api)[1]!.body!.expectedAccessStateToken).toBe(tokenB);
  });
  it.each(["snapshot", "locations", "divisions", "mappings"])(
    "failed %s load never becomes empty access",
    async (source) => {
      const path =
        source === "snapshot"
          ? `/admin/users/${uid}/access-state`
          : source === "locations"
            ? "/admin/locations"
            : source === "divisions"
              ? "/admin/divisions"
              : "/admin/location-divisions";
      api.overrides.set(`GET ${path}`, () => json({ message: "Unavailable" }, 503));
      await open();
      expect(button(page.container, "Salvează modificările").disabled).toBe(true);
      await submit(page.container);
      expect(mutations(api)).toHaveLength(0);
      expect(page.container.textContent).toContain("Salvarea este blocată");
    },
  );
  it("unloaded snapshot keeps Save disabled until complete response arrives", async () => {
    let release!: (value: Response) => void;
    api.overrides.set(
      `GET /admin/users/${uid}/access-state`,
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    await open();
    expect(button(page.container, "Salvează modificările").disabled).toBe(true);
    await submit(page.container);
    expect(mutations(api)).toHaveLength(0);
    release(json(state()));
    await settle();
    expect(button(page.container, "Salvează modificările").disabled).toBe(false);
  });
  it("rejects malformed snapshot missing its authoritative token", async () => {
    api.overrides.set(`GET /admin/users/${uid}/access-state`, () =>
      json({ ...state(), accessStateToken: undefined }),
    );
    await open();
    expect(button(page.container, "Salvează modificările").disabled).toBe(true);
    await submit(page.container);
    expect(mutations(api)).toHaveLength(0);
  });
  it.each(["mixed managers", "different divisions", "unrelated work", "department", "external"])(
    "opens %s losslessly in Advanced mode",
    async (kind) => {
      const source = state();
      const extra = {
        ...source.accessConfiguration.managementScopes[0]!,
        id: "extra",
        divisionId: api.catalog.divisions[1]!.id,
      };
      if (kind === "mixed managers") {
        source.roles.push("LOCATION_MANAGER");
        source.accessConfiguration.managementScopes.push({ ...extra, divisionId: null });
      }
      if (kind === "different divisions") source.accessConfiguration.managementScopes.push(extra);
      if (kind === "unrelated work")
        source.accessConfiguration.memberships.push({
          ...extra,
          divisionId: api.catalog.divisions[1]!.id,
        });
      if (kind === "department" || kind === "external") {
        source.roles = [kind === "department" ? "DEPARTMENT_MANAGER" : "EXTERNAL_PARTNER"];
        source.accessConfiguration.managementScopes = [];
      }
      const expected = activeAccess(source);
      await open();
      expect(page.container.textContent).toContain(
        "Acest utilizator are o configurație de acces personalizată",
      );
      expect(
        [...page.container.querySelectorAll("button")].some(
          (row) => row.textContent?.trim() === "Folosește formularul simplu",
        ),
      ).toBe(false);
      expect(page.container.textContent).toContain("se editează în Setări avansate.");
      expect(page.container.textContent).not.toContain("Rezumat înainte de salvare");
      await fill(page.container, "admin-user-display-name", "Doar profil");
      await submit(page.container);
      expect(mutations(api)[0]!.body).toMatchObject({
        roles: source.roles,
        accessConfiguration: expected,
      });
    },
  );
  it.each(["location", "division", "mapping", "user"])(
    "preserves active history under inactive %s with no implicit reactivation",
    async (parent) => {
      const source = state();
      source.accessConfiguration.memberships = [
        {
          ...source.accessConfiguration.managementScopes[0]!,
          divisionId: api.catalog.divisions[0]!.id,
          id: "history-work",
        },
      ];
      if (parent === "location") api.catalog.locations[0]!.active = false;
      if (parent === "division") api.catalog.divisions[0]!.active = false;
      if (parent === "mapping") api.catalog.mappings[0]!.active = false;
      if (parent === "user") source.active = false;
      const expected = activeAccess(source);
      await open();
      expect(page.container.textContent).toContain("Acces istoric activ");
      if (parent === "location")
        expect(page.container.textContent).toContain("Locație nouă din catalog (inactivă)");
      await fill(page.container, "admin-user-display-name", "Profil istoric");
      await submit(page.container);
      expect(mutations(api)[0]!.body).toMatchObject({
        active: source.active,
        accessConfiguration: expected,
      });
      expect(mutations(api)).toHaveLength(1);
    },
  );
  it("inactive relationship history is visible but never automatically reactivated", async () => {
    const source = state();
    source.accessConfiguration.memberships = [
      {
        ...source.accessConfiguration.managementScopes[0]!,
        divisionId: api.catalog.divisions[0]!.id,
        id: "inactive-work",
        active: false,
      },
    ];
    await open();
    expect(page.container.textContent).toContain("Istoric inactiv — fără reactivare automată");
    await fill(page.container, "admin-user-display-name", "Profil fără reactivare");
    await submit(page.container);
    expect(mutations(api)[0]!.body!.accessConfiguration).toMatchObject({ memberships: [] });
  });
  it("advanced explicit reactivation is staged and never calls a lifecycle endpoint", async () => {
    const source = state();
    source.roles.push("DEPARTMENT_MANAGER");
    source.accessConfiguration.memberships = [
      {
        ...source.accessConfiguration.managementScopes[0]!,
        divisionId: api.catalog.divisions[0]!.id,
        id: "inactive-work",
        active: false,
      },
    ];
    await open();
    const before = api.requests.length;
    await clickChoice(
      page.container,
      "Taskuri: Locație nouă din catalog — Contabilitate / Financiar",
    );
    expect(api.requests).toHaveLength(before);
    expect(page.container.textContent).toContain("Reactivare la salvare");
    await submit(page.container);
    expect(mutations(api)).toHaveLength(1);
    expect(mutations(api)[0]!.body!.accessConfiguration).toMatchObject({
      memberships: [
        { locationId: source.locationIds[0], divisionId: api.catalog.divisions[0]!.id },
      ],
    });
  });
  it.each(["memberships", "managementScopes", "both"])(
    "clear-all %s requires confirmation and sends deliberate empty selections",
    async (which) => {
      const source = state();
      source.active = false;
      source.accessConfiguration.memberships = [
        {
          ...source.accessConfiguration.managementScopes[0]!,
          divisionId: api.catalog.divisions[0]!.id,
          id: "work",
        },
      ];
      if (which === "memberships") source.accessConfiguration.managementScopes = [];
      if (which === "managementScopes") source.accessConfiguration.memberships = [];
      api.catalog.locations[0]!.active = false;
      await open();
      if (which !== "managementScopes")
        await clickChoice(
          page.container,
          "Taskuri: Locație nouă din catalog (inactivă) — Contabilitate / Financiar",
        );
      if (which !== "memberships")
        await clickChoice(
          page.container,
          "Autoritate: Locație nouă din catalog (inactivă) — Contabilitate / Financiar",
        );
      expect(mutations(api)).toHaveLength(0);
      vi.mocked(window.confirm).mockReturnValueOnce(false);
      await submit(page.container);
      expect(mutations(api)).toHaveLength(0);
      await submit(page.container);
      expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("Vei elimina"));
      expect(mutations(api)[0]!.body!.accessConfiguration).toEqual({
        memberships: [],
        managementScopes: [],
      });
    },
  );
  it("does not ask for clear-all confirmation if nothing was active initially", async () => {
    api.states.set(
      uid,
      snapshotFixture(api.catalog, ["EXECUTIVE_MANAGER"], {
        memberships: [],
        managementScopes: [],
      }),
    );
    await open();
    await submit(page.container);
    expect(window.confirm).not.toHaveBeenCalled();
    expect(mutations(api)).toHaveLength(1);
  });
  it("active to inactive profile edit preserves the unchanged desired relationships", async () => {
    await open();
    await clickChoice(page.container, "Cont activ");
    await submit(page.container);
    expect(mutations(api)[0]!.body).toMatchObject({
      active: false,
      accessConfiguration: activeAccess(snapshotFixture(api.catalog)),
    });
  });
  it("cannot add new relationships to an inactive user but can remove historical access", async () => {
    state().active = false;
    await open();
    expect(choice(page.container, "Taskuri: Locație nouă din catalog — Bucătărie").disabled).toBe(
      true,
    );
    expect(
      choice(page.container, "Autoritate: Locație nouă din catalog — Contabilitate / Financiar")
        .disabled,
    ).toBe(false);
  });
  it("blocks final location/role inconsistencies without silently removing relationships", async () => {
    await open();
    await dispatchClick(button(page.container, "Setări avansate de acces"));
    await clickChoice(page.container, "Manager divizie");
    expect(button(page.container, "Salvează modificările").disabled).toBe(true);
    await clickChoice(page.container, "Manager divizie");
    await clickChoice(page.container, "Locație: Locație nouă din catalog");
    expect(button(page.container, "Salvează modificările").disabled).toBe(true);
    expect(
      choice(page.container, "Autoritate: Locație nouă din catalog — Contabilitate / Financiar")
        .checked,
    ).toBe(true);
    await submit(page.container);
    expect(mutations(api)).toHaveLength(0);
  });
  it("ignores an old editor response after switching users", async () => {
    let release!: (value: Response) => void;
    const other = {
      ...state(),
      id: "10000000-0000-4000-8000-000000000002",
      displayName: "Alt utilizator",
    };
    api.users.push(other);
    api.states.set(other.id, other);
    api.overrides.set(
      `GET /admin/users/${uid}/access-state`,
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    await open();
    const editButtons = [...page.container.querySelectorAll("button")].filter(
      (row) => row.textContent === "Editează accesul",
    );
    await dispatchClick(editButtons[1]!);
    await settle();
    release(json(state()));
    await settle();
    expect(
      page.container.querySelector<HTMLInputElement>('[name="admin-user-display-name"]')!.value,
    ).toBe("Alt utilizator");
  });
  it("failed edit retains all local authority/work changes and never writes subresources", async () => {
    await open();
    await clickChoice(page.container, "Poate primi taskuri în divizia administrată");
    api.overrides.set(`PATCH /admin/users/${uid}`, () =>
      json({ message: "Validare respinsă", error: "membership_parent_inactive" }, 409),
    );
    await submit(page.container);
    expect(choice(page.container, "Poate primi taskuri în divizia administrată").checked).toBe(
      true,
    );
    expect(mutations(api)).toHaveLength(1);
    expect(api.requests.some((request) => /memberships|management-scopes/.test(request.path))).toBe(
      false,
    );
  });
});
