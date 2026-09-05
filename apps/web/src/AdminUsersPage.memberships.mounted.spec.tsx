// @vitest-environment jsdom

import type {
  AdminDivisionDto,
  AdminLocationDto,
  AdminUserDto,
  AdminUserMembershipDto,
  LocationDivisionDto,
} from "@barrels/contracts";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AdminUsersPage,
  buildMembershipLocationGroups,
  buildMembershipReconciliation,
  membershipErrorMessage,
  membershipSectionCopy,
} from "./AdminUsersPage";
import { ApiError } from "./api";
import {
  dispatchClick,
  dispatchEventInAct,
  enableReactActEnvironment,
  flushReact,
  type MountedReact,
  mountReact,
} from "./test/mounted-react";

const mocks = vi.hoisted(() => ({
  activateAdminUserMembership: vi.fn(),
  createAdminUser: vi.fn(),
  createAdminUserMembership: vi.fn(),
  deactivateAdminUserMembership: vi.fn(),
  listAdminDivisions: vi.fn(),
  listAdminLocationDivisions: vi.fn(),
  listAdminLocations: vi.fn(),
  listAdminUserMemberships: vi.fn(),
  listAdminUserManagementScopes: vi.fn(),
  listAdminUsers: vi.fn(),
  listLocations: vi.fn(),
  updateAdminUser: vi.fn(),
}));

vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  ...mocks,
}));

vi.mock("./auth", () => ({
  useAuth: () => ({
    principal: {
      displayName: "Executive Test",
      locationIds: [],
      roles: ["EXECUTIVE_MANAGER"],
      userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
    },
    status: "authenticated",
    token: "header.current.signature",
  }),
}));

const userId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4104";
const barrelsPub: AdminLocationDto = {
  active: true,
  code: "BP",
  createdAt: "2026-09-01T00:00:00.000Z",
  id: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01",
  name: "Barrels Pub",
  updatedAt: "2026-09-01T00:00:00.000Z",
};
const cornerPub: AdminLocationDto = {
  active: false,
  code: "CP",
  createdAt: "2026-09-01T00:00:00.000Z",
  id: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a03",
  name: "Corner Pub",
  updatedAt: "2026-09-01T00:00:00.000Z",
};
const food: AdminDivisionDto = {
  active: true,
  code: "FOOD",
  createdAt: "2026-09-01T00:00:00.000Z",
  id: "20000000-0000-4000-8000-000000000001",
  name: "Bucătărie / Food",
  updatedAt: "2026-09-01T00:00:00.000Z",
};
const beverages: AdminDivisionDto = {
  active: true,
  code: "BAR_BEVERAGES",
  createdAt: "2026-09-01T00:00:00.000Z",
  id: "20000000-0000-4000-8000-000000000002",
  name: "Bar & Beverages",
  updatedAt: "2026-09-01T00:00:00.000Z",
};
const inactiveDivision: AdminDivisionDto = {
  active: false,
  code: "OLD",
  createdAt: "2026-09-01T00:00:00.000Z",
  id: "20000000-0000-4000-8000-000000000003",
  name: "Divizie inactivă",
  updatedAt: "2026-09-01T00:00:00.000Z",
};
const dining: AdminDivisionDto = {
  active: true,
  code: "DINING",
  createdAt: "2026-09-01T00:00:00.000Z",
  id: "20000000-0000-4000-8000-000000000004",
  name: "Sala de mese",
  updatedAt: "2026-09-01T00:00:00.000Z",
};
const activeUser: AdminUserDto = {
  active: true,
  createdAt: "2026-09-01T00:00:00.000Z",
  displayName: "Manager Operațional",
  employeeCode: "manager.operational",
  id: userId,
  locationIds: [barrelsPub.id],
  roles: ["LOCATION_MANAGER"],
  updatedAt: "2026-09-01T00:00:00.000Z",
};

function mapping(
  id: string,
  location: AdminLocationDto,
  division: AdminDivisionDto,
  active = true,
): LocationDivisionDto {
  return {
    active,
    createdAt: "2026-09-01T00:00:00.000Z",
    divisionId: division.id,
    id,
    locationId: location.id,
    updatedAt: "2026-09-01T00:00:00.000Z",
  };
}

function membership(
  id: string,
  division: AdminDivisionDto,
  location: AdminLocationDto,
  active: boolean,
  membershipUserId = userId,
): AdminUserMembershipDto {
  return {
    active,
    createdAt: "2026-09-01T00:00:00.000Z",
    divisionId: division.id,
    id,
    locationId: location.id,
    updatedAt: "2026-09-01T00:00:00.000Z",
    userId: membershipUserId,
  };
}

const foodMapping = mapping("40000000-0000-4000-8000-000000000001", barrelsPub, food);
const beveragesMapping = mapping("40000000-0000-4000-8000-000000000002", barrelsPub, beverages);
const activeFoodMembership = membership(
  "50000000-0000-4000-8000-000000000001",
  food,
  barrelsPub,
  true,
);
const inactiveFoodMembership = { ...activeFoodMembership, active: false };

function button(container: HTMLElement, label: string): HTMLButtonElement {
  const result = Array.from(container.querySelectorAll("button")).find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  if (!(result instanceof HTMLButtonElement)) throw new Error(`Button ${label} is missing.`);
  return result;
}

function userCard(container: HTMLElement, displayName: string): HTMLElement {
  const heading = Array.from(container.querySelectorAll(".admin-user-card > .user-card-heading h2"))
    .find((candidate) => candidate.textContent === displayName);
  const result = heading?.closest("article");
  if (!(result instanceof HTMLElement)) throw new Error(`User card ${displayName} is missing.`);
  return result;
}

function checkbox(container: HTMLElement, label: string): HTMLInputElement {
  const result = Array.from(container.querySelectorAll("input")).find(
    (candidate) => candidate.getAttribute("aria-label") === label,
  );
  if (!(result instanceof HTMLInputElement)) throw new Error(`Checkbox ${label} is missing.`);
  return result;
}

function checkboxInTextLabel(container: HTMLElement, text: string): HTMLInputElement {
  const label = Array.from(container.querySelectorAll("label")).find((candidate) =>
    candidate.textContent?.includes(text),
  );
  const result = label?.querySelector("input[type=checkbox]");
  if (!(result instanceof HTMLInputElement)) throw new Error(`Checkbox ${text} is missing.`);
  return result;
}

async function setInputValue(control: HTMLInputElement, value: string): Promise<void> {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(control, value);
  await dispatchEventInAct(control, new Event("input", { bubbles: true }));
}

async function settle(cycles = 6): Promise<void> {
  for (let index = 0; index < cycles; index += 1) await flushReact();
}

describe("AdminUsersPage memberships", () => {
  let mounted: MountedReact | undefined;
  let restoreActEnvironment: (() => void) | undefined;

  beforeEach(() => {
    restoreActEnvironment = enableReactActEnvironment();
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.listAdminUsers.mockResolvedValue([activeUser]);
    mocks.listLocations.mockResolvedValue([
      { code: barrelsPub.code, id: barrelsPub.id, name: barrelsPub.name },
    ]);
    mocks.listAdminLocations.mockResolvedValue([barrelsPub]);
    mocks.listAdminDivisions.mockResolvedValue([food, beverages]);
    mocks.listAdminLocationDivisions.mockResolvedValue([foodMapping, beveragesMapping]);
    mocks.listAdminUserMemberships.mockResolvedValue([]);
    mocks.listAdminUserManagementScopes.mockResolvedValue([]);
  });

  afterEach(async () => {
    await mounted?.unmount();
    mounted = undefined;
    restoreActEnvironment?.();
    vi.restoreAllMocks();
  });

  async function mountPage(user = activeUser): Promise<MountedReact> {
    mocks.listAdminUsers.mockResolvedValue([user]);
    mounted = await mountReact(createElement(AdminUsersPage));
    await settle();
    return mounted;
  }

  async function openEditor(page: MountedReact): Promise<void> {
    await dispatchClick(button(page.container, "Editează accesul"));
    await settle();
  }

  it("lazy-loads the persistent catalog and clearly separates roles, access, and memberships", async () => {
    mocks.listAdminUserMemberships.mockResolvedValue([activeFoodMembership]);
    const page = await mountPage();

    expect(mocks.listAdminUserMemberships).not.toHaveBeenCalled();
    expect(mocks.listAdminLocations).not.toHaveBeenCalled();
    await openEditor(page);

    expect(mocks.listAdminUserMemberships).toHaveBeenCalledWith("header.current.signature", userId);
    // Memberships and management scopes independently load their read-only catalogs.
    expect(mocks.listAdminLocations).toHaveBeenCalledTimes(2);
    expect(page.container.textContent).toContain("Roluri");
    expect(page.container.textContent).toContain("Locații — acces actual");
    expect(page.container.textContent).toContain("Apartenențe organizaționale");
    expect(page.container.textContent).toContain(membershipSectionCopy.rolesHelp);
    expect(page.container.textContent).toContain(membershipSectionCopy.currentLocationsHelp);
    expect(page.container.textContent).toContain(membershipSectionCopy.helper);
    expect(page.container.textContent?.split(membershipSectionCopy.helper)).toHaveLength(2);
    expect(page.container.textContent).toContain("Barrels Pub");
    expect(page.container.textContent).toContain("Bucătărie / Food");
    expect(page.container.textContent).toContain("Bar & Beverages");
    expect(page.container.textContent).toContain("Acces actual: 1 locație");
    expect(page.container.textContent).toContain("Apartenențe configurate: 1 locație");
    expect(page.container.textContent).not.toContain(
      "Configurarea organizațională nu corespunde încă",
    );
  });

  it("creates a missing membership and refetches backend state", async () => {
    mocks.listAdminUserMemberships
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([activeFoodMembership]);
    mocks.createAdminUserMembership.mockResolvedValue(activeFoodMembership);
    const page = await mountPage();
    await openEditor(page);

    await dispatchClick(checkbox(page.container, "Bucătărie / Food la Barrels Pub"));
    await settle();

    expect(mocks.createAdminUserMembership).toHaveBeenCalledWith(
      "header.current.signature",
      userId,
      { divisionId: food.id, locationId: barrelsPub.id },
    );
    expect(mocks.listAdminUserMemberships).toHaveBeenCalledTimes(2);
    expect(checkbox(page.container, "Bucătărie / Food la Barrels Pub").checked).toBe(true);
  });

  it("deactivates an active membership by ID and refetches backend state", async () => {
    mocks.listAdminUserMemberships
      .mockResolvedValueOnce([activeFoodMembership])
      .mockResolvedValueOnce([inactiveFoodMembership]);
    mocks.deactivateAdminUserMembership.mockResolvedValue(inactiveFoodMembership);
    const page = await mountPage();
    await openEditor(page);

    await dispatchClick(checkbox(page.container, "Bucătărie / Food la Barrels Pub"));
    await settle();

    expect(mocks.deactivateAdminUserMembership).toHaveBeenCalledWith(
      "header.current.signature",
      userId,
      activeFoodMembership.id,
    );
    expect(checkbox(page.container, "Bucătărie / Food la Barrels Pub").checked).toBe(false);
  });

  it("reactivates the same inactive membership ID instead of creating another row", async () => {
    mocks.listAdminUserMemberships
      .mockResolvedValueOnce([inactiveFoodMembership])
      .mockResolvedValueOnce([activeFoodMembership]);
    mocks.activateAdminUserMembership.mockResolvedValue(activeFoodMembership);
    const page = await mountPage();
    await openEditor(page);

    await dispatchClick(checkbox(page.container, "Bucătărie / Food la Barrels Pub"));
    await settle();

    expect(mocks.activateAdminUserMembership).toHaveBeenCalledWith(
      "header.current.signature",
      userId,
      activeFoodMembership.id,
    );
    expect(mocks.createAdminUserMembership).not.toHaveBeenCalled();
  });

  it("blocks create/reactivate for an inactive user but still permits deactivation", async () => {
    const inactiveBeveragesMembership = membership(
      "50000000-0000-4000-8000-000000000002",
      beverages,
      barrelsPub,
      false,
    );
    const inactiveUser = { ...activeUser, active: false };
    mocks.listAdminDivisions.mockResolvedValue([food, beverages, dining]);
    mocks.listAdminLocationDivisions.mockResolvedValue([
      foodMapping,
      beveragesMapping,
      mapping("40000000-0000-4000-8000-000000000006", barrelsPub, dining),
    ]);
    mocks.listAdminUserMemberships
      .mockResolvedValueOnce([activeFoodMembership, inactiveBeveragesMembership])
      .mockResolvedValueOnce([inactiveFoodMembership, inactiveBeveragesMembership]);
    mocks.deactivateAdminUserMembership.mockResolvedValue(inactiveFoodMembership);
    const page = await mountPage(inactiveUser);
    await openEditor(page);

    const activeControl = checkbox(page.container, "Bucătărie / Food la Barrels Pub");
    const inactiveControl = checkbox(page.container, "Bar & Beverages la Barrels Pub");
    const missingControl = checkbox(page.container, "Sala de mese la Barrels Pub");
    expect(activeControl.disabled).toBe(false);
    expect(inactiveControl.disabled).toBe(true);
    expect(missingControl.disabled).toBe(true);
    expect(page.container.textContent).toContain("Utilizatorul este inactiv.");
    expect(page.container.textContent).toContain("Indisponibil momentan — Utilizator inactiv");

    await dispatchClick(activeControl);
    await settle();
    expect(mocks.deactivateAdminUserMembership).toHaveBeenCalledWith(
      "header.current.signature",
      userId,
      activeFoodMembership.id,
    );
  });

  it("keeps historic memberships visible and deactivatable for inactive parents or mapping", async () => {
    const inactiveLocationMembership = membership(
      "50000000-0000-4000-8000-000000000003",
      food,
      cornerPub,
      true,
    );
    const inactiveDivisionMembership = membership(
      "50000000-0000-4000-8000-000000000004",
      inactiveDivision,
      barrelsPub,
      true,
    );
    const inactiveMappingMembership = membership(
      "50000000-0000-4000-8000-000000000005",
      beverages,
      barrelsPub,
      true,
    );
    const inactiveMappingStoredMembership = membership(
      "50000000-0000-4000-8000-000000000006",
      food,
      barrelsPub,
      false,
    );
    const mappings = [
      mapping("40000000-0000-4000-8000-000000000003", cornerPub, food),
      mapping("40000000-0000-4000-8000-000000000007", cornerPub, beverages),
      mapping("40000000-0000-4000-8000-000000000004", barrelsPub, inactiveDivision),
      mapping("40000000-0000-4000-8000-000000000005", barrelsPub, beverages, false),
      mapping("40000000-0000-4000-8000-000000000008", barrelsPub, food, false),
    ];
    const historicMemberships = [
      inactiveLocationMembership,
      inactiveDivisionMembership,
      inactiveMappingMembership,
      inactiveMappingStoredMembership,
    ];
    mocks.listAdminLocations.mockResolvedValue([barrelsPub, cornerPub]);
    mocks.listAdminDivisions.mockResolvedValue([food, beverages, inactiveDivision]);
    mocks.listAdminLocationDivisions.mockResolvedValue(mappings);
    mocks.listAdminUserMemberships.mockResolvedValue(historicMemberships);
    const page = await mountPage();
    await openEditor(page);

    const locationControl = checkbox(page.container, "Bucătărie / Food la Corner Pub");
    const divisionControl = checkbox(page.container, "Divizie inactivă la Barrels Pub");
    const mappingControl = checkbox(page.container, "Bar & Beverages la Barrels Pub");
    const inactiveMappingControl = checkbox(page.container, "Bucătărie / Food la Barrels Pub");
    const unavailableCreateControl = checkbox(page.container, "Bar & Beverages la Corner Pub");
    expect(locationControl.checked).toBe(true);
    expect(divisionControl.checked).toBe(true);
    expect(mappingControl.checked).toBe(true);
    expect(inactiveMappingControl.checked).toBe(false);
    expect(locationControl.disabled).toBe(false);
    expect(divisionControl.disabled).toBe(false);
    expect(mappingControl.disabled).toBe(false);
    expect(inactiveMappingControl.disabled).toBe(true);
    expect(unavailableCreateControl.disabled).toBe(true);
    expect(page.container.textContent).toContain("Locație inactivă");
    expect(page.container.textContent).toContain("Divizie inactivă");
    expect(page.container.textContent).toContain("Relație locație–divizie inactivă");

    const groups = buildMembershipLocationGroups(
      activeUser,
      historicMemberships,
      [barrelsPub, cornerPub],
      [food, beverages, inactiveDivision],
      mappings,
    );
    expect(groups.flatMap((group) => group.divisions)).toHaveLength(5);
    expect(groups.flatMap((group) => group.divisions).every((option) => !option.available)).toBe(
      true,
    );
  });

  it("reports access reconciliation without synchronizing either data source", async () => {
    const page = await mountPage();
    await openEditor(page);

    expect(buildMembershipReconciliation(activeUser, [])).toEqual({
      accessLocationCount: 1,
      configuredLocationCount: 0,
      matches: false,
    });
    expect(page.container.textContent).toContain("Acces actual: 1 locație");
    expect(page.container.textContent).toContain("Apartenențe configurate: 0 locații");
    expect(page.container.textContent).toContain(
      "Configurarea organizațională nu corespunde încă locațiilor folosite pentru acces.",
    );
    expect(mocks.updateAdminUser).not.toHaveBeenCalled();
    expect(mocks.createAdminUserMembership).not.toHaveBeenCalled();
  });

  it("prevents duplicate mutations while a checkbox request is pending", async () => {
    let resolveMutation!: (value: AdminUserMembershipDto) => void;
    mocks.listAdminUserMemberships
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([activeFoodMembership]);
    mocks.createAdminUserMembership.mockReturnValue(
      new Promise((resolve) => {
        resolveMutation = resolve;
      }),
    );
    const page = await mountPage();
    await openEditor(page);

    const control = checkbox(page.container, "Bucătărie / Food la Barrels Pub");
    await dispatchClick(control);
    expect(checkbox(page.container, "Bucătărie / Food la Barrels Pub").disabled).toBe(true);
    await dispatchClick(checkbox(page.container, "Bucătărie / Food la Barrels Pub"));
    expect(mocks.createAdminUserMembership).toHaveBeenCalledTimes(1);

    resolveMutation(activeFoodMembership);
    await settle();
  });

  it("refetches memberships and catalog after a stale conflict and hides raw errors", async () => {
    mocks.listAdminUserMemberships
      .mockResolvedValueOnce([activeFoodMembership])
      .mockResolvedValueOnce([inactiveFoodMembership]);
    mocks.deactivateAdminUserMembership.mockRejectedValue(
      new ApiError("raw database constraint detail", 409, "membership_already_inactive"),
    );
    const page = await mountPage();
    await openEditor(page);

    await dispatchClick(checkbox(page.container, "Bucătărie / Food la Barrels Pub"));
    await settle();

    expect(mocks.listAdminUserMemberships).toHaveBeenCalledTimes(2);
    // Initial reads for both independent sections, then the membership conflict refresh.
    expect(mocks.listAdminLocations).toHaveBeenCalledTimes(3);
    expect(mocks.listAdminDivisions).toHaveBeenCalledTimes(3);
    expect(mocks.listAdminLocationDivisions).toHaveBeenCalledTimes(3);
    expect(checkbox(page.container, "Bucătărie / Food la Barrels Pub").checked).toBe(false);
    expect(page.container.textContent).toContain(
      "Apartenența era deja inactivă. Datele au fost reîncărcate.",
    );
    expect(page.container.textContent).not.toContain("raw database constraint detail");
  });

  it("refreshes authoritative user state after membership_user_inactive", async () => {
    const inactiveBeveragesMembership = membership(
      "50000000-0000-4000-8000-000000000002",
      beverages,
      barrelsPub,
      false,
    );
    const inactiveUser = { ...activeUser, active: false };
    mocks.listAdminDivisions.mockResolvedValue([food, beverages, dining]);
    mocks.listAdminLocationDivisions.mockResolvedValue([
      foodMapping,
      beveragesMapping,
      mapping("40000000-0000-4000-8000-000000000006", barrelsPub, dining),
    ]);
    mocks.listAdminUserMemberships.mockResolvedValue([
      activeFoodMembership,
      inactiveBeveragesMembership,
    ]);
    mocks.activateAdminUserMembership.mockRejectedValue(
      new ApiError("raw user state", 409, "membership_user_inactive"),
    );
    const page = await mountPage();
    await openEditor(page);
    mocks.listAdminUsers.mockResolvedValue([inactiveUser]);

    await dispatchClick(checkbox(page.container, "Bar & Beverages la Barrels Pub"));
    await settle();

    expect(mocks.listAdminUsers).toHaveBeenCalledTimes(2);
    expect(checkboxInTextLabel(page.container, "Cont activ").checked).toBe(false);
    expect(checkbox(page.container, "Bar & Beverages la Barrels Pub").disabled).toBe(true);
    expect(checkbox(page.container, "Sala de mese la Barrels Pub").disabled).toBe(true);
    const activeControl = checkbox(page.container, "Bucătărie / Food la Barrels Pub");
    expect(activeControl.checked).toBe(true);
    expect(activeControl.disabled).toBe(false);
    expect(page.container.textContent).toContain("Utilizatorul este inactiv.");
    expect(page.container.textContent).toContain("Datele au fost reîncărcate.");
    expect(page.container.textContent).not.toContain("raw user state");
  });

  it("closes a stale editor when authoritative refresh reports user_not_found", async () => {
    mocks.listAdminUserMemberships.mockResolvedValue([activeFoodMembership]);
    mocks.deactivateAdminUserMembership.mockRejectedValue(
      new ApiError("raw missing user", 404, "user_not_found"),
    );
    const page = await mountPage();
    await openEditor(page);
    mocks.listAdminUsers.mockResolvedValue([]);

    await dispatchClick(checkbox(page.container, "Bucătărie / Food la Barrels Pub"));
    await settle();

    expect(mocks.listAdminUsers).toHaveBeenCalledTimes(2);
    expect(page.container.textContent).not.toContain("Apartenențe organizaționale");
    expect(page.container.textContent).toContain(
      "Utilizatorul nu mai există. Editorul a fost închis.",
    );
    expect(page.container.textContent).not.toContain("Datele au fost reîncărcate.");
    expect(page.container.textContent).not.toContain("raw missing user");
  });

  it("keeps the confirmed mutation DTO when its subsequent refetch fails", async () => {
    mocks.listAdminUserMemberships
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error("refresh unavailable"));
    mocks.createAdminUserMembership.mockResolvedValue(activeFoodMembership);
    const page = await mountPage();
    await openEditor(page);

    await dispatchClick(checkbox(page.container, "Bucătărie / Food la Barrels Pub"));
    await settle();

    expect(checkbox(page.container, "Bucătărie / Food la Barrels Pub").checked).toBe(true);
    expect(page.container.textContent).toContain("Modificarea apartenenței a fost salvată.");
    expect(page.container.textContent).toContain(
      "Datele nu au putut fi reîncărcate. Reîncearcă actualizarea.",
    );
    expect(page.container.textContent).not.toContain("Apartenența nu a putut fi actualizată.");
    expect(page.container.textContent).not.toContain("refresh unavailable");
  });

  it("ignores a delayed User A response after User B has loaded", async () => {
    const secondUser: AdminUserDto = {
      ...activeUser,
      displayName: "Manager Secundar",
      employeeCode: "manager.secundar",
      id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4200",
    };
    const secondUserMembership = membership(
      "50000000-0000-4000-8000-000000000020",
      beverages,
      barrelsPub,
      true,
      secondUser.id,
    );
    let resolveFirstUser!: (value: AdminUserMembershipDto[]) => void;
    const firstUserMemberships = new Promise<AdminUserMembershipDto[]>((resolve) => {
      resolveFirstUser = resolve;
    });
    mocks.listAdminUsers.mockResolvedValue([activeUser, secondUser]);
    mocks.listAdminUserMemberships.mockImplementation(
      (_token: string, requestedUserId: string) =>
        requestedUserId === userId
          ? firstUserMemberships
          : Promise.resolve([secondUserMembership]),
    );
    mounted = await mountReact(createElement(AdminUsersPage));
    await settle();
    const page = mounted;

    await dispatchClick(button(userCard(page.container, activeUser.displayName), "Editează accesul"));
    await settle();
    await dispatchClick(button(userCard(page.container, secondUser.displayName), "Editează accesul"));
    await settle();

    expect(page.container.querySelector(".admin-user-card.editing h2")?.textContent).toBe(
      secondUser.displayName,
    );
    expect(checkbox(page.container, "Bar & Beverages la Barrels Pub").checked).toBe(true);

    resolveFirstUser([activeFoodMembership]);
    await settle();

    expect(page.container.querySelector(".admin-user-card.editing h2")?.textContent).toBe(
      secondUser.displayName,
    );
    expect(checkbox(page.container, "Bar & Beverages la Barrels Pub").checked).toBe(true);
    expect(checkbox(page.container, "Bucătărie / Food la Barrels Pub").checked).toBe(false);
  });

  it("maps every stable membership error to safe human-readable copy", () => {
    const stableCodes = [
      "membership_user_inactive",
      "membership_parent_inactive",
      "membership_mapping_unavailable",
      "membership_already_active",
      "membership_already_inactive",
      "membership_inactive_exists",
      "user_membership_not_found",
      "user_not_found",
      "location_not_found",
      "division_not_found",
    ];
    for (const stableCode of stableCodes) {
      const message = membershipErrorMessage(new ApiError("raw backend detail", 409, stableCode));
      expect(message).not.toBe("raw backend detail");
      expect(message.length).toBeGreaterThan(20);
    }
    expect(membershipErrorMessage(new Error("raw unknown detail"))).toBe(
      "Apartenența nu a putut fi actualizată.",
    );
  });

  it("keeps new-user creation unchanged and defers memberships until edit", async () => {
    const createdUser: AdminUserDto = {
      ...activeUser,
      displayName: "Utilizator Nou",
      employeeCode: "utilizator.nou",
      id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4199",
    };
    mocks.createAdminUser.mockResolvedValue(createdUser);
    const page = await mountPage();

    await dispatchClick(button(page.container, "Adaugă utilizator"));
    expect(page.container.textContent).not.toContain("Apartenențe organizaționale");
    expect(mocks.listAdminUserMemberships).not.toHaveBeenCalled();

    const displayName = page.container.querySelector('input[name="admin-user-display-name"]');
    const employeeCode = page.container.querySelector('input[name="admin-user-employee-code"]');
    const secret = page.container.querySelector('input[name="admin-user-new-secret"]');
    if (
      !(displayName instanceof HTMLInputElement) ||
      !(employeeCode instanceof HTMLInputElement) ||
      !(secret instanceof HTMLInputElement)
    ) {
      throw new Error("Create-user controls are missing.");
    }
    await setInputValue(displayName, "Utilizator Nou");
    await setInputValue(employeeCode, "utilizator.nou");
    await setInputValue(secret, "1234");
    await dispatchClick(checkboxInTextLabel(page.container, "Barrels Pub"));
    const form = displayName.closest("form");
    if (!(form instanceof HTMLFormElement)) throw new Error("Create-user form is missing.");
    await dispatchEventInAct(form, new Event("submit", { bubbles: true, cancelable: true }));
    await settle();

    expect(mocks.createAdminUser).toHaveBeenCalledWith("header.current.signature", {
      active: true,
      displayName: "Utilizator Nou",
      email: undefined,
      employeeCode: "utilizator.nou",
      locationIds: [barrelsPub.id],
      roles: ["STAFF"],
      secret: "1234",
    });
    expect(mocks.createAdminUserMembership).not.toHaveBeenCalled();
    expect(mocks.activateAdminUserMembership).not.toHaveBeenCalled();
    expect(page.container.textContent).toContain(
      "După crearea utilizatorului, îi poți configura apartenențele organizaționale din editare.",
    );
  });
});
