// @vitest-environment jsdom

import type {
  AdminDivisionDto,
  AdminLocationDto,
  AdminUserDto,
  AdminUserManagementScopeDto,
  AdminUserMembershipDto,
  LocationDivisionDto,
  RoleCode,
} from "@barrels/contracts";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminUsersPage } from "./AdminUsersPage";
import { ApiError } from "./api";
import {
  dispatchClick,
  dispatchEventInAct,
  enableReactActEnvironment,
  flushReact,
  type MountedReact,
  mountReact,
  runInAct,
} from "./test/mounted-react";

const mocks = vi.hoisted(() => ({
  activateAdminUserManagementScope: vi.fn(),
  createAdminUserManagementScope: vi.fn(),
  deactivateAdminUserManagementScope: vi.fn(),
  listAdminUserManagementScopes: vi.fn(),
  activateAdminUserMembership: vi.fn(),
  createAdminUserMembership: vi.fn(),
  deactivateAdminUserMembership: vi.fn(),
  listAdminUserMemberships: vi.fn(),
  createAdminUser: vi.fn(),
  updateAdminUser: vi.fn(),
  listAdminUsers: vi.fn(),
  listLocations: vi.fn(),
  listAdminLocations: vi.fn(),
  listAdminDivisions: vi.fn(),
  listAdminLocationDivisions: vi.fn(),
}));

vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  ...mocks,
}));
vi.mock("./auth", () => ({
  useAuth: () => ({
    token: "test.access.token",
    principal: { roles: ["EXECUTIVE_MANAGER"] },
    status: "authenticated",
  }),
}));

const timestamp = "2026-09-01T00:00:00.000Z";
const pub: AdminLocationDto = {
  id: "30000000-0000-4000-8000-000000000001",
  code: "BP",
  name: "Barrels Pub",
  active: true,
  createdAt: timestamp,
  updatedAt: timestamp,
};
const nava: AdminLocationDto = {
  ...pub,
  id: "30000000-0000-4000-8000-000000000002",
  code: "RN",
  name: "Restaurant Nava",
};
const food: AdminDivisionDto = {
  id: "40000000-0000-4000-8000-000000000001",
  code: "FOOD",
  name: "Bucătărie / Food",
  active: true,
  createdAt: timestamp,
  updatedAt: timestamp,
};
const bar: AdminDivisionDto = {
  ...food,
  id: "40000000-0000-4000-8000-000000000002",
  code: "BAR",
  name: "Bar & Beverages",
};
const pair: LocationDivisionDto = {
  id: "50000000-0000-4000-8000-000000000001",
  locationId: pub.id,
  divisionId: food.id,
  active: true,
  createdAt: timestamp,
  updatedAt: timestamp,
};
const user: AdminUserDto = {
  id: "10000000-0000-4000-8000-000000000001",
  displayName: "Manager A",
  employeeCode: "manager.a",
  roles: ["DIVISION_MANAGER"],
  locationIds: [pub.id],
  active: true,
  createdAt: timestamp,
  updatedAt: timestamp,
};
const userB: AdminUserDto = {
  ...user,
  id: "10000000-0000-4000-8000-000000000002",
  displayName: "Manager B",
};
const scope: AdminUserManagementScopeDto = {
  id: "20000000-0000-4000-8000-000000000001",
  userId: user.id,
  locationId: pub.id,
  locationCode: pub.code,
  locationName: pub.name,
  divisionId: food.id,
  divisionCode: food.code,
  divisionName: food.name,
  active: true,
  createdAt: timestamp,
  updatedAt: timestamp,
};
const member: AdminUserMembershipDto = {
  id: "60000000-0000-4000-8000-000000000001",
  userId: user.id,
  locationId: pub.id,
  divisionId: food.id,
  active: true,
  createdAt: timestamp,
  updatedAt: timestamp,
};

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: Error) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function button(container: ParentNode, text: string): HTMLButtonElement {
  const result = [...container.querySelectorAll("button")].find(
    (candidate) => candidate.textContent?.trim() === text,
  );
  if (!result) throw new Error(`Missing button: ${text}`);
  return result;
}

function select(container: ParentNode, text: string): HTMLSelectElement {
  const result = [...container.querySelectorAll("label")]
    .find((label) => label.textContent?.startsWith(text))
    ?.querySelector("select");
  if (!result) throw new Error(`Missing select: ${text}`);
  return result;
}

async function choose(control: HTMLSelectElement, value: string): Promise<void> {
  control.value = value;
  await dispatchEventInAct(control, new Event("change", { bubbles: true }));
}

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i += 1) await flushReact();
}

describe("Admin Users — separate management scopes", () => {
  let mounted: MountedReact;
  let restoreAct: () => void;

  beforeEach(() => {
    restoreAct = enableReactActEnvironment();
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.listAdminUsers.mockResolvedValue([user, userB]);
    mocks.listLocations.mockResolvedValue([pub, nava]);
    mocks.listAdminLocations.mockResolvedValue([pub, nava]);
    mocks.listAdminDivisions.mockResolvedValue([food, bar]);
    mocks.listAdminLocationDivisions.mockResolvedValue([pair]);
    mocks.listAdminUserManagementScopes.mockResolvedValue([]);
    mocks.listAdminUserMemberships.mockResolvedValue([member]);
  });

  afterEach(async () => {
    // No scope action may save user access or mutate organizational memberships.
    for (const mock of [
      mocks.createAdminUser,
      mocks.updateAdminUser,
      mocks.createAdminUserMembership,
      mocks.activateAdminUserMembership,
      mocks.deactivateAdminUserMembership,
    ])
      expect(mock).not.toHaveBeenCalled();
    await mounted?.unmount();
    restoreAct();
    vi.restoreAllMocks();
  });

  async function open(target: AdminUserDto = user): Promise<void> {
    if (!mounted || !document.body.contains(mounted.container)) {
      mocks.listAdminUsers.mockResolvedValue([target, userB]);
      mounted = await mountReact(createElement(AdminUsersPage));
      await settle();
    }
    const card = [...mounted.container.querySelectorAll(".admin-user-card")].find(
      (candidate) => candidate.querySelector("h2")?.textContent === target.displayName,
    );
    if (!card) throw new Error("User card missing");
    await dispatchClick(button(card, "Editează accesul"));
    await settle();
  }

  function section(): HTMLElement {
    const element = mounted.container.querySelector(".management-scopes-section");
    if (!(element instanceof HTMLElement)) throw new Error("Management scope section missing");
    return element;
  }

  async function selectSpecific(): Promise<void> {
    await choose(select(section(), "Locație managerială"), pub.id);
    await choose(select(section(), "Divizie managerială"), food.id);
  }

  it("lazy-loads separate sections and never treats a membership as managerial authority", async () => {
    mounted = await mountReact(createElement(AdminUsersPage));
    await settle();
    expect(mocks.listAdminUserManagementScopes).not.toHaveBeenCalled();
    await open();
    expect(mocks.listAdminUserManagementScopes).toHaveBeenCalledWith("test.access.token", user.id);
    expect(mounted.container.textContent).toContain("Roluri");
    expect(mounted.container.textContent).toContain("Locații — acces actual");
    const membershipSection = mounted.container.querySelector(".membership-section");
    expect(membershipSection?.textContent).toContain("Apartenențe organizaționale");
    expect(membershipSection?.textContent).not.toContain("Autoritate managerială");
    expect(section().closest(".membership-section")).toBeNull();
    expect(section().textContent).toContain(
      "Apartenența organizațională nu acordă autoritate managerială",
    );
    expect(section().textContent).toContain("nu schimbă permisiunile operaționale");
    expect(section().textContent).toContain("Nu există autoritate managerială configurată");
    expect(mounted.container.querySelectorAll("form")).toHaveLength(1);
  });

  it("DM creates only a specific Location + Division scope without requiring membership", async () => {
    mocks.listAdminUserMemberships.mockResolvedValue([]);
    mocks.createAdminUserManagementScope.mockResolvedValue(scope);
    mocks.listAdminUserManagementScopes.mockResolvedValueOnce([]).mockResolvedValue([scope]);
    await open();
    expect(section().textContent).not.toContain("Toată locația");
    await selectSpecific();
    expect(button(section(), "Adaugă scope").disabled).toBe(false);
    await dispatchClick(button(section(), "Adaugă scope"));
    await settle();
    expect(mocks.createAdminUserManagementScope).toHaveBeenCalledExactlyOnceWith(
      "test.access.token",
      user.id,
      { locationId: pub.id, divisionId: food.id },
    );
    expect(section().textContent).toContain("FOOD — Bucătărie / Food");
    expect(section().textContent).toContain("a fost salvată");
    expect(mocks.listAdminUserManagementScopes).toHaveBeenCalledTimes(2);
    expect(mocks.listAdminUserMemberships).toHaveBeenCalledTimes(1);
  });

  it("LM creates location-wide with an explicit null division", async () => {
    const wide = { ...scope, divisionId: null, divisionCode: null, divisionName: null };
    mocks.createAdminUserManagementScope.mockResolvedValue(wide);
    mocks.listAdminUserManagementScopes.mockResolvedValueOnce([]).mockResolvedValue([wide]);
    await open({ ...user, roles: ["LOCATION_MANAGER"] });
    expect(section().textContent).not.toContain("Divizie managerială");
    expect(section().textContent).toContain("Toată locația");
    await choose(select(section(), "Locație managerială"), pub.id);
    await dispatchClick(button(section(), "Adaugă scope"));
    await settle();
    expect(mocks.createAdminUserManagementScope).toHaveBeenCalledExactlyOnceWith(
      "test.access.token",
      user.id,
      { locationId: pub.id, divisionId: null },
    );
    expect(section().querySelector(".management-scope-card")?.textContent).toContain(
      "Toată locația",
    );
  });

  it("a dual-role manager explicitly chooses the compatible shape", async () => {
    await open({ ...user, roles: ["DIVISION_MANAGER", "LOCATION_MANAGER"] });
    await selectSpecific();
    await choose(select(section(), "Tip de autoritate"), "location");
    expect(section().textContent).not.toContain("Divizie managerială");
    await choose(select(section(), "Tip de autoritate"), "specific");
    expect(select(section(), "Divizie managerială").value).toBe("");
    expect(button(section(), "Adaugă scope").disabled).toBe(true);
  });

  it.each<RoleCode>(["STAFF", "DEPARTMENT_MANAGER", "EXECUTIVE_MANAGER"])(
    "%s cannot create incompatible scope forms",
    async (role) => {
      await open({ ...user, roles: [role] });
      expect(section().querySelector(".management-scope-create")).toBeNull();
      expect(mocks.createAdminUserManagementScope).not.toHaveBeenCalled();
      expect(section().textContent).toContain(
        role === "EXECUTIVE_MANAGER" ? "nu are nevoie de scope-uri" : "Rol incompatibil",
      );
    },
  );

  it("keeps active and inactive canonical rows visible, including historical parent names", async () => {
    mocks.listAdminUserManagementScopes.mockResolvedValue([
      scope,
      {
        ...scope,
        id: "inactive-wide",
        divisionId: null,
        divisionCode: null,
        divisionName: null,
        active: false,
      },
    ]);
    mocks.listAdminLocations.mockResolvedValue([{ ...pub, active: false }]);
    mocks.listAdminDivisions.mockResolvedValue([{ ...food, active: false }]);
    await open();
    const cards = section().querySelectorAll(".management-scope-card");
    expect(cards).toHaveLength(2);
    expect(cards[0]?.textContent).toContain("BP — Barrels Pub");
    expect(cards[0]?.textContent).toContain("FOOD — Bucătărie / Food");
    expect(cards[0]?.querySelector(".user-status")?.textContent).toBe("Activ");
    expect(cards[1]?.textContent).toContain("Toată locația");
    expect(cards[1]?.querySelector(".user-status")?.textContent).toBe("Inactiv");
    expect(button(cards[1]!, "Reactivează").disabled).toBe(true);
  });

  it("deactivates by ID despite inactive user, location, division, mapping and incompatible role", async () => {
    mocks.listAdminLocations.mockResolvedValue([{ ...pub, active: false }]);
    mocks.listAdminDivisions.mockResolvedValue([{ ...food, active: false }]);
    mocks.listAdminLocationDivisions.mockResolvedValue([{ ...pair, active: false }]);
    mocks.listAdminUserManagementScopes
      .mockResolvedValueOnce([scope])
      .mockResolvedValue([{ ...scope, active: false }]);
    mocks.deactivateAdminUserManagementScope.mockResolvedValue({ ...scope, active: false });
    await open({ ...user, active: false, roles: ["STAFF"] });
    expect(button(section(), "Dezactivează").disabled).toBe(false);
    await dispatchClick(button(section(), "Dezactivează"));
    await settle();
    expect(mocks.deactivateAdminUserManagementScope).toHaveBeenCalledExactlyOnceWith(
      "test.access.token",
      user.id,
      scope.id,
    );
    expect(section().querySelector(".user-status")?.textContent).toBe("Inactiv");
  });

  it("reactivates the same scope ID instead of creating a duplicate", async () => {
    mocks.listAdminUserManagementScopes
      .mockResolvedValueOnce([{ ...scope, active: false }])
      .mockResolvedValue([scope]);
    mocks.activateAdminUserManagementScope.mockResolvedValue(scope);
    await open();
    await selectSpecific();
    expect(button(section(), "Adaugă scope").disabled).toBe(true);
    expect(section().textContent).toContain("Reactivează înregistrarea inactivă");
    await dispatchClick(button(section(), "Reactivează"));
    await settle();
    expect(mocks.activateAdminUserManagementScope).toHaveBeenCalledExactlyOnceWith(
      "test.access.token",
      user.id,
      scope.id,
    );
    expect(mocks.createAdminUserManagementScope).not.toHaveBeenCalled();
    expect(section().querySelectorAll(".management-scope-card")).toHaveLength(1);
    expect(section().querySelector(".user-status")?.textContent).toBe("Activ");
  });

  it("prevents creation of an already active triple", async () => {
    mocks.listAdminUserManagementScopes.mockResolvedValue([scope]);
    await open();
    await selectSpecific();
    expect(section().textContent).toContain("Scope-ul este deja activ");
    expect(button(section(), "Adaugă scope").disabled).toBe(true);
    await dispatchClick(button(section(), "Adaugă scope"));
    expect(mocks.createAdminUserManagementScope).not.toHaveBeenCalled();
  });

  it("only offers active legacy access locations and active exact division mappings", async () => {
    mocks.listAdminDivisions.mockResolvedValue([
      food,
      bar,
      { ...food, id: "inactive-division", active: false },
    ]);
    mocks.listAdminLocationDivisions.mockResolvedValue([
      pair,
      { ...pair, id: "inactive-mapping", divisionId: bar.id, active: false },
      { ...pair, id: "other-mapping", divisionId: bar.id, locationId: nava.id },
      { ...pair, id: "inactive-division-mapping", divisionId: "inactive-division" },
    ]);
    await open();
    expect(
      [...select(section(), "Locație managerială").options].map((option) => option.value),
    ).toEqual(["", pub.id]);
    await choose(select(section(), "Locație managerială"), pub.id);
    expect(
      [...select(section(), "Divizie managerială").options].map((option) => option.value),
    ).toEqual(["", food.id]);
  });

  it("changing location clears the selected division before another create", async () => {
    await open({ ...user, locationIds: [pub.id, nava.id] });
    await selectSpecific();
    await choose(select(section(), "Locație managerială"), nava.id);
    expect(select(section(), "Divizie managerială").value).toBe("");
    expect(button(section(), "Adaugă scope").disabled).toBe(true);
    expect(section().textContent).toContain("Nu există divizii active asociate");
  });

  it.each(["user", "location", "division", "mapping", "legacy access", "role"])(
    "blocks reactivation with invalid %s",
    async (invalid) => {
      mocks.listAdminUserManagementScopes.mockResolvedValue([{ ...scope, active: false }]);
      if (invalid === "location")
        mocks.listAdminLocations.mockResolvedValue([{ ...pub, active: false }]);
      if (invalid === "division")
        mocks.listAdminDivisions.mockResolvedValue([{ ...food, active: false }]);
      if (invalid === "mapping")
        mocks.listAdminLocationDivisions.mockResolvedValue([{ ...pair, active: false }]);
      await open({
        ...user,
        active: invalid !== "user",
        locationIds: invalid === "legacy access" ? [] : user.locationIds,
        roles: invalid === "role" ? ["LOCATION_MANAGER"] : user.roles,
      });
      expect(button(section(), "Reactivează").disabled).toBe(true);
      await dispatchClick(button(section(), "Reactivează"));
      expect(mocks.activateAdminUserManagementScope).not.toHaveBeenCalled();
    },
  );

  it("blocks scope actions until unsaved role/access/status changes are saved", async () => {
    await open({ ...user, roles: ["LOCATION_MANAGER"] });
    const roleLabel = [...mounted.container.querySelectorAll(".roles-grid label")].find(
      (label) => label.textContent === "Division Manager",
    );
    await dispatchClick(roleLabel!.querySelector("input")!);
    expect(section().textContent).toContain("Salvează mai întâi");
    expect(section().textContent).not.toContain("Divizie managerială");
    expect(section().querySelector("fieldset")?.disabled).toBe(true);
    expect(mocks.createAdminUserManagementScope).not.toHaveBeenCalled();
  });

  it("handles loading, failed list and explicit retry without treating failure as empty", async () => {
    const initial = deferred<AdminUserManagementScopeDto[]>();
    mocks.listAdminUserManagementScopes.mockReturnValueOnce(initial.promise).mockResolvedValue([]);
    await open();
    expect(section().textContent).toContain("Se încarcă autoritatea managerială");
    expect(section().textContent).not.toContain("Nu există autoritate managerială configurată");
    await runInAct(() => initial.reject(new Error("offline")));
    await settle();
    expect(section().textContent).toContain("Autoritatea managerială nu a putut fi încărcată");
    expect(section().textContent).not.toContain("Nu există autoritate managerială configurată");
    await dispatchClick(button(section(), "Reîncarcă autoritatea managerială"));
    await settle();
    expect(section().textContent).toContain("Nu există autoritate managerială configurată");
  });

  it("catalog failure preserves canonical scope display and still allows deactivation", async () => {
    mocks.listAdminLocations.mockRejectedValue(new Error("offline"));
    mocks.listAdminUserManagementScopes.mockResolvedValue([scope]);
    await open();
    expect(section().textContent).toContain("Catalogul nu a putut fi încărcat");
    expect(section().textContent).toContain("BP — Barrels Pub");
    expect(button(section(), "Dezactivează").disabled).toBe(false);
    expect(button(section(), "Adaugă scope").disabled).toBe(true);
  });

  it.each(["create", "deactivate", "reactivate"])(
    "disables repeated %s while pending",
    async (action) => {
      const mutation = deferred<AdminUserManagementScopeDto>();
      if (action === "create")
        mocks.createAdminUserManagementScope.mockReturnValue(mutation.promise);
      else {
        mocks.listAdminUserManagementScopes.mockResolvedValue([
          { ...scope, active: action === "deactivate" },
        ]);
        (action === "deactivate"
          ? mocks.deactivateAdminUserManagementScope
          : mocks.activateAdminUserManagementScope
        ).mockReturnValue(mutation.promise);
      }
      await open();
      if (action === "create") await selectSpecific();
      const control = button(
        section(),
        action === "create"
          ? "Adaugă scope"
          : action === "deactivate"
            ? "Dezactivează"
            : "Reactivează",
      );
      await dispatchClick(control);
      await dispatchClick(control);
      expect(control.disabled).toBe(true);
      expect(section().textContent).toContain(
        action === "create" ? "Se creează…" : "Se actualizează…",
      );
      const mock =
        action === "create"
          ? mocks.createAdminUserManagementScope
          : action === "deactivate"
            ? mocks.deactivateAdminUserManagementScope
            : mocks.activateAdminUserManagementScope;
      expect(mock).toHaveBeenCalledTimes(1);
      await runInAct(() => mutation.resolve({ ...scope, active: action !== "deactivate" }));
      await settle();
    },
  );

  it("reloads a concurrent duplicate and exposes reactivation without another create", async () => {
    mocks.createAdminUserManagementScope.mockRejectedValue(
      new ApiError("duplicate", 409, "management_scope_inactive_exists"),
    );
    mocks.listAdminUserManagementScopes
      .mockResolvedValueOnce([])
      .mockResolvedValue([{ ...scope, active: false }]);
    await open();
    await selectSpecific();
    await dispatchClick(button(section(), "Adaugă scope"));
    await settle();
    expect(section().textContent).toContain("există deja, dar este inactivă");
    expect(section().textContent).toContain("Datele au fost reîncărcate");
    expect(button(section(), "Reactivează").disabled).toBe(false);
    expect(mocks.createAdminUserManagementScope).toHaveBeenCalledTimes(1);
    expect(mocks.activateAdminUserManagementScope).not.toHaveBeenCalled();
  });

  it("handles a generic API error and clears pending without a fake success", async () => {
    mocks.createAdminUserManagementScope.mockRejectedValue(new Error("offline"));
    await open();
    await selectSpecific();
    await dispatchClick(button(section(), "Adaugă scope"));
    await settle();
    expect(section().textContent).toContain("nu a putut fi actualizată");
    expect(section().textContent).not.toContain("a fost salvată");
    expect(button(section(), "Adaugă scope").disabled).toBe(false);
  });

  it("keeps the returned DTO when mutation succeeds but refetch fails, with an accurate message", async () => {
    mocks.createAdminUserManagementScope.mockResolvedValue(scope);
    mocks.listAdminUserManagementScopes
      .mockResolvedValueOnce([])
      .mockRejectedValue(new Error("offline"));
    await open();
    await selectSpecific();
    await dispatchClick(button(section(), "Adaugă scope"));
    await settle();
    expect(section().textContent).toContain("FOOD — Bucătărie / Food");
    expect(section().textContent).toContain(
      "Salvarea a reușit, dar datele nu au putut fi reîncărcate",
    );
    expect(section().textContent).not.toContain("nu a putut fi actualizată");
  });

  it("refreshes authoritative role/user state on conflict, without granting draft authority", async () => {
    mocks.createAdminUserManagementScope.mockRejectedValue(
      new ApiError("inactive", 409, "management_scope_user_inactive"),
    );
    await open();
    mocks.listAdminUsers.mockResolvedValue([{ ...user, active: false }, userB]);
    await selectSpecific();
    await dispatchClick(button(section(), "Adaugă scope"));
    await settle();
    expect(section().textContent).toContain("Utilizator inactiv");
    expect(section().querySelector("fieldset")?.disabled).toBe(true);
    expect(section().textContent).toContain("Datele au fost reîncărcate");
  });

  it("failed conflict recovery blocks stale user context until an authoritative retry succeeds", async () => {
    mocks.createAdminUserManagementScope.mockRejectedValue(
      new ApiError("role", 409, "management_scope_role_incompatible"),
    );
    await open();
    mocks.listAdminUsers.mockRejectedValue(new Error("offline"));
    await selectSpecific();
    await dispatchClick(button(section(), "Adaugă scope"));
    await settle();
    expect(section().textContent).toContain("Datele actuale nu au putut fi reîncărcate");
    expect(section().textContent).not.toContain("Datele au fost reîncărcate");
    expect(button(section(), "Adaugă scope").disabled).toBe(true);
    await dispatchClick(button(section(), "Reîncarcă autoritatea managerială"));
    await settle();
    expect(section().textContent).toContain("Configurarea rămâne blocată");
    mocks.listAdminUsers.mockResolvedValue([{ ...user, roles: ["STAFF"] }, userB]);
    await dispatchClick(button(section(), "Reîncarcă autoritatea managerială"));
    await settle();
    expect(section().querySelector(".management-scope-create")).toBeNull();
    expect(section().textContent).toContain("Rol incompatibil");
    expect(mocks.createAdminUserManagementScope).toHaveBeenCalledTimes(1);
  });

  it("an in-flight conflict user refresh for A cannot reset B's editor", async () => {
    const refresh = deferred<AdminUserDto[]>();
    mocks.createAdminUserManagementScope.mockRejectedValue(
      new ApiError("inactive", 409, "management_scope_user_inactive"),
    );
    await open();
    mocks.listAdminUsers.mockReturnValue(refresh.promise);
    await selectSpecific();
    await dispatchClick(button(section(), "Adaugă scope"));
    await settle();
    expect(mocks.listAdminUsers).toHaveBeenCalledTimes(2);
    await open(userB);
    await runInAct(() => refresh.resolve([{ ...user, active: false }]));
    await settle();
    expect(mounted.container.querySelector(".admin-user-form h2")?.textContent).toBe(
      userB.displayName,
    );
    expect(section().textContent).not.toContain("Utilizator inactiv");
    expect(section().querySelector(".error")).toBeNull();
    await selectSpecific();
    expect(button(section(), "Adaugă scope").disabled).toBe(false);
  });

  it("a delayed post-mutation refetch for A cannot replace B's scope list", async () => {
    const refresh = deferred<AdminUserManagementScopeDto[]>();
    mocks.createAdminUserManagementScope.mockResolvedValue(scope);
    mocks.listAdminUserManagementScopes
      .mockResolvedValueOnce([])
      .mockReturnValueOnce(refresh.promise)
      .mockResolvedValue([]);
    await open();
    await selectSpecific();
    await dispatchClick(button(section(), "Adaugă scope"));
    await settle();
    expect(mocks.listAdminUserManagementScopes).toHaveBeenCalledTimes(2);
    await open(userB);
    await runInAct(() => refresh.resolve([scope]));
    await settle();
    expect(section().querySelectorAll(".management-scope-card")).toHaveLength(0);
    expect(section().querySelector(".success")).toBeNull();
    expect(section().getAttribute("aria-busy")).toBe("false");
  });

  it("closes the editor if the target disappeared", async () => {
    mocks.createAdminUserManagementScope.mockRejectedValue(
      new ApiError("missing", 404, "user_not_found"),
    );
    await open();
    mocks.listAdminUsers.mockResolvedValue([userB]);
    await selectSpecific();
    await dispatchClick(button(section(), "Adaugă scope"));
    await settle();
    expect(mounted.container.querySelector(".management-scopes-section")).toBeNull();
    expect(mounted.container.textContent).toContain(
      "Utilizatorul nu mai există. Editorul a fost închis.",
    );
  });

  it("User A → B ignores A's delayed list response", async () => {
    const late = deferred<AdminUserManagementScopeDto[]>();
    mocks.listAdminUserManagementScopes.mockImplementation((_token: string, id: string) =>
      id === user.id ? late.promise : Promise.resolve([]),
    );
    await open();
    await open(userB);
    await runInAct(() => late.resolve([scope]));
    await settle();
    expect(section().querySelectorAll(".management-scope-card")).toHaveLength(0);
    expect(section().textContent).toContain("Nu există autoritate managerială configurată");
    expect(section().getAttribute("aria-busy")).toBe("false");
  });

  it.each(["success", "failure"])(
    "User A → B ignores A's delayed mutation %s and B can still act",
    async (outcome) => {
      const late = deferred<AdminUserManagementScopeDto>();
      mocks.createAdminUserManagementScope
        .mockReturnValueOnce(late.promise)
        .mockResolvedValue({ ...scope, userId: userB.id });
      await open();
      await selectSpecific();
      await dispatchClick(button(section(), "Adaugă scope"));
      await open(userB);
      await runInAct(() =>
        outcome === "success"
          ? late.resolve(scope)
          : late.reject(new ApiError("duplicate", 409, "management_scope_already_active")),
      );
      await settle();
      expect(section().querySelectorAll(".management-scope-card")).toHaveLength(0);
      expect(section().querySelector(".success")).toBeNull();
      expect(section().querySelector(".error")).toBeNull();
      expect(mocks.listAdminUsers).toHaveBeenCalledTimes(1);
      await selectSpecific();
      expect(button(section(), "Adaugă scope").disabled).toBe(false);
      await dispatchClick(button(section(), "Adaugă scope"));
      await settle();
      expect(mocks.createAdminUserManagementScope).toHaveBeenLastCalledWith(
        "test.access.token",
        userB.id,
        { locationId: pub.id, divisionId: food.id },
      );
    },
  );

  it("scope mutations preserve legacy locationIds, roles and existing membership checkbox state", async () => {
    mocks.createAdminUserManagementScope.mockResolvedValue(scope);
    mocks.listAdminUserManagementScopes.mockResolvedValueOnce([]).mockResolvedValue([scope]);
    const before = structuredClone(user);
    await open();
    const membershipCheckbox = mounted.container.querySelector<HTMLInputElement>(
      '.membership-section input[aria-label="Bucătărie / Food la Barrels Pub"]',
    );
    expect(membershipCheckbox?.checked).toBe(true);
    await selectSpecific();
    await dispatchClick(button(section(), "Adaugă scope"));
    await settle();
    expect(membershipCheckbox?.checked).toBe(true);
    expect(user).toEqual(before);
    expect(mocks.listAdminUserMemberships).toHaveBeenCalledTimes(1);
    expect(
      [...section().querySelectorAll("button")].every((control) => control.type === "button"),
    ).toBe(true);
  });
});
