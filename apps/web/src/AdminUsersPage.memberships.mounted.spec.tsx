// @vitest-environment jsdom
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminUsersPage } from "./AdminUsersPage";
import { accessTypes, type AccessType } from "./admin-user-access-model";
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
  submit,
  type AdminHttpFixture,
} from "./test/admin-users-fixture";
vi.mock("./auth", () => ({
  useAuth: () => ({
    token: "synthetic.session",
    status: "authenticated",
    principal: { roles: ["EXECUTIVE_MANAGER"] },
  }),
}));

describe("Admin Users single-save creation and work access", () => {
  let api: AdminHttpFixture;
  let page: MountedReact;
  let restore: () => void;
  beforeEach(() => {
    restore = enableReactActEnvironment();
    api = httpFixture();
    api.users = [];
    vi.stubGlobal("fetch", vi.fn(api.fetch));
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });
  afterEach(async () => {
    await page?.unmount();
    restore();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  async function createForm() {
    page = await mountReact(createElement(MemoryRouter, null, createElement(AdminUsersPage)));
    await settle();
    await dispatchClick(button(page.container, "Adaugă utilizator"));
    await settle();
    await fill(page.container, "admin-user-display-name", "Utilizator Nou");
    await fill(page.container, "admin-user-employee-code", "USER.NEW");
    await fill(page.container, "admin-user-new-secret", "4826");
  }
  async function locations(count: number) {
    for (const location of api.catalog.locations.slice(0, count))
      await clickChoice(page.container, `Locație: ${location.name}`);
  }
  async function configure(type: AccessType, count = 1, assign = false) {
    await clickChoice(page.container, accessTypes[type]);
    await locations(count);
    if (type === "STAFF" || type === "DIVISION_MANAGER")
      await clickChoice(page.container, api.catalog.divisions[0]!.name);
    if (assign) await clickChoice(page.container, "Poate primi taskuri în divizia administrată");
  }
  it.each([
    { type: "STAFF", count: 1, assign: false },
    { type: "STAFF", count: 3, assign: false },
    { type: "DIVISION_MANAGER", count: 1, assign: false },
    { type: "DIVISION_MANAGER", count: 3, assign: false },
    { type: "DIVISION_MANAGER", count: 1, assign: true },
    { type: "DIVISION_MANAGER", count: 3, assign: true },
    { type: "LOCATION_MANAGER", count: 3, assign: false },
    { type: "EXECUTIVE_MANAGER", count: 3, assign: false },
  ] as const)(
    "creates $type at $count locations; assignment=$assign through exactly one aggregate POST",
    async ({ type, count, assign }) => {
      await createForm();
      await configure(type, count, assign);
      expect(page.container.textContent).not.toContain("Rezumat înainte de salvare");
      expect(page.container.querySelector('[aria-label="Rezumat acces"]')).toBeNull();
      expect(page.container.querySelectorAll(".admin-access-pair")).toHaveLength(0);
      expect(
        [...page.container.querySelectorAll("legend")].map((row) => row.textContent),
      ).not.toContain("Autoritate managerială");
      expect(page.container.querySelector('input[aria-label^="Autoritate:"]')).toBeNull();
      expect(page.container.textContent).not.toContain("Toată locația");
      if (type === "LOCATION_MANAGER" || type === "DIVISION_MANAGER")
        expect(page.container.textContent).toContain("Locații administrate");
      if (type === "LOCATION_MANAGER")
        expect(page.container.textContent).not.toContain("Divizia administrată");
      if (type === "DIVISION_MANAGER")
        expect(page.container.textContent).toContain("Divizia administrată");
      expect(mutations(api)).toHaveLength(0);
      await submit(page.container);
      const writes = mutations(api);
      expect(writes).toHaveLength(1);
      const pairs = api.catalog.locations
        .slice(0, count)
        .map((row) => ({ locationId: row.id, divisionId: api.catalog.divisions[0]!.id }));
      expect(writes[0]).toMatchObject({
        method: "POST",
        path: "/admin/users",
        body: {
          displayName: "Utilizator Nou",
          employeeCode: "user.new",
          secret: "4826",
          roles: [type],
          locationIds: pairs.map((pair) => pair.locationId),
          accessConfiguration: {
            memberships: type === "STAFF" || assign ? pairs : [],
            managementScopes:
              type === "DIVISION_MANAGER"
                ? pairs
                : type === "LOCATION_MANAGER"
                  ? pairs.map((pair) => ({ ...pair, divisionId: null }))
                  : [],
          },
        },
      });
      expect(writes[0]!.headers.get("Authorization")).toBe("Bearer synthetic.session");
      expect(page.container.querySelector("form")).toBeNull();
      expect(page.container.textContent).toContain(
        "Utilizatorul a fost creat cu accesul configurat.",
      );
    },
  );
  it("functional ACCOUNTING neither selects FINANCE nor generates authority/work access", async () => {
    await createForm();
    await locations(1);
    await clickChoice(page.container, "Contabilitate");
    await submit(page.container);
    expect(mutations(api)[0]!.body).toMatchObject({
      roles: ["STAFF", "ACCOUNTING"],
      accessConfiguration: { memberships: [], managementScopes: [] },
    });
  });
  it("FINANCE manager does not receive ACCOUNTING and task eligibility defaults off", async () => {
    await createForm();
    await configure("DIVISION_MANAGER");
    expect(choice(page.container, "Poate primi taskuri în divizia administrată").checked).toBe(
      false,
    );
    expect(choice(page.container, "Contabilitate").checked).toBe(false);
    expect(page.container.querySelector('[aria-label="Rezumat acces"]')).toBeNull();
    await submit(page.container);
    expect(mutations(api)[0]!.body!.roles).toEqual(["DIVISION_MANAGER"]);
  });
  it("uses non-pilot admin catalog locations and excludes inactive new locations", async () => {
    await createForm();
    expect(choice(page.container, "Locație: Locație nouă din catalog").disabled).toBe(false);
    expect(
      page.container.querySelector('input[aria-label="Locație: Locație veche (inactivă)"]'),
    ).toBeNull();
    expect(api.requests.some((request) => request.path === "/locations")).toBe(false);
    expect(api.requests.some((request) => request.path === "/admin/location-divisions")).toBe(true);
  });
  it.each(["STAFF", "DIVISION_MANAGER"] as const)(
    "blocks invalid multi-location %s combinations instead of dropping pairs",
    async (type) => {
      api.catalog.mappings = api.catalog.mappings.filter(
        (row) =>
          !(
            row.locationId === api.catalog.locations[1]!.id &&
            row.divisionId === api.catalog.divisions[0]!.id
          ),
      );
      await createForm();
      await configure(type);
      await clickChoice(page.container, `Locație: ${api.catalog.locations[1]!.name}`);
      expect(button(page.container, "Creează utilizatorul").disabled).toBe(true);
      await submit(page.container);
      expect(mutations(api)).toHaveLength(0);
      expect(page.container.textContent).toContain("asocierea nu mai există");
    },
  );
  it("stages advanced work and managerial choices without requests; Cancel discards only draft", async () => {
    await createForm();
    await locations(1);
    await dispatchClick(button(page.container, "Setări avansate de acces"));
    await clickChoice(page.container, "Manager divizie");
    const before = api.requests.length;
    await clickChoice(
      page.container,
      "Taskuri: Locație nouă din catalog — Contabilitate / Financiar",
    );
    await clickChoice(
      page.container,
      "Autoritate: Locație nouă din catalog — Contabilitate / Financiar",
    );
    expect(api.requests).toHaveLength(before);
    await dispatchClick(button(page.container, "Anulează"));
    expect(window.confirm).toHaveBeenCalled();
    expect(api.requests).toHaveLength(before);
    expect(mutations(api)).toHaveLength(0);
    expect(page.container.querySelector("form")).toBeNull();
  });
  it("retains draft when discard confirmation is declined", async () => {
    await createForm();
    vi.mocked(window.confirm).mockReturnValue(false);
    await dispatchClick(button(page.container, "Anulează"));
    expect(page.container.querySelector("form")).not.toBeNull();
    expect(mutations(api)).toHaveLength(0);
  });
  it("preserves the complete draft after a definite final-save error", async () => {
    api.overrides.set("POST /admin/users", () =>
      json({ error: "validation_failed", message: "Username ocupat" }, 400),
    );
    await createForm();
    await configure("DIVISION_MANAGER", 3, true);
    await submit(page.container);
    expect(page.container.textContent).toContain("Username ocupat");
    expect(choice(page.container, "Poate primi taskuri în divizia administrată").checked).toBe(
      true,
    );
    expect(
      page.container.querySelector<HTMLInputElement>('[name="admin-user-display-name"]')!.value,
    ).toBe("Utilizator Nou");
    expect(mutations(api)).toHaveLength(1);
  });
  it("reconciles lost create response and blocks blind resubmission when username exists", async () => {
    api.overrides.set("POST /admin/users", (request) => {
      api.users = [
        { ...api.states.values().next().value!, employeeCode: String(request.body!.employeeCode) },
      ];
      throw new TypeError("Lost response");
    });
    await createForm();
    await configure("STAFF");
    await submit(page.container);
    expect(page.container.textContent).toContain("Utilizatorul apare deja în sistem");
    expect(button(page.container, "Creează utilizatorul").disabled).toBe(true);
    expect(button(page.container, "Verifică utilizatorul existent")).toBeTruthy();
    await submit(page.container);
    expect(mutations(api)).toHaveLength(1);
  });
  it("blocks uncertain create while reconciliation list is unavailable", async () => {
    await createForm();
    await configure("STAFF");
    api.overrides.set("POST /admin/users", () => {
      throw new TypeError("Lost response");
    });
    api.overrides.set("GET /admin/users", () => json({ message: "Unavailable" }, 503));
    await submit(page.container);
    expect(button(page.container, "Creează utilizatorul").disabled).toBe(true);
    expect(page.container.textContent).toContain("Nu retrimite formularul");
    expect(mutations(api)).toHaveLength(1);
  });
  it("does not auto-retry an uncertain create even when reconciliation finds no user", async () => {
    api.overrides.set("POST /admin/users", () => {
      throw new TypeError("Lost response");
    });
    await createForm();
    await configure("STAFF");
    await submit(page.container);
    expect(page.container.textContent).toContain("utilizatorul nu apare încă");
    expect(mutations(api)).toHaveLength(1);
  });
  it("requires a PIN for create, masks it, and supports Show/Hide", async () => {
    await createForm();
    const input = page.container.querySelector<HTMLInputElement>('[name="admin-user-new-secret"]')!;
    expect(input.required).toBe(true);
    expect(input.type).toBe("password");
    await dispatchClick(button(page.container, "Afișează"));
    expect(input.type).toBe("text");
    await dispatchClick(button(page.container, "Ascunde"));
    expect(input.type).toBe("password");
    await fill(page.container, "admin-user-new-secret", "");
    await locations(1);
    await submit(page.container);
    expect(mutations(api)).toHaveLength(0);
  });
  it.each(["/admin/locations", "/admin/divisions", "/admin/location-divisions"])(
    "failed %s catalog blocks create instead of assuming empty",
    async (path) => {
      api.overrides.set(`GET ${path}`, () => json({ message: "Unavailable" }, 503));
      await createForm();
      expect(button(page.container, "Creează utilizatorul").disabled).toBe(true);
      await submit(page.container);
      expect(mutations(api)).toHaveLength(0);
    },
  );
  it("guards double submission while the one aggregate POST is pending", async () => {
    let release!: (value: Response) => void;
    api.overrides.set(
      "POST /admin/users",
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    await createForm();
    await configure("STAFF");
    await submit(page.container);
    await submit(page.container);
    expect(mutations(api)).toHaveLength(1);
    release(json(api.states.values().next().value));
    await settle();
  });
  it("renders stacked operable fields and an accessible final save at phone width", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    await createForm();
    await configure("DIVISION_MANAGER", 3);
    expect(page.container.querySelectorAll("form table")).toHaveLength(0);
    expect(
      page.container.querySelectorAll(".admin-editor-fields > fieldset").length,
    ).toBeGreaterThan(3);
    expect(
      button(page.container, "Creează utilizatorul").closest(".admin-save-bar"),
    ).not.toBeNull();
    expect(page.container.querySelectorAll('input[aria-label^="Locație:"]:checked')).toHaveLength(
      3,
    );
    expect(button(page.container, "Creează utilizatorul").disabled).toBe(false);
    await submit(page.container);
    expect(mutations(api)).toHaveLength(1);
  });
});
