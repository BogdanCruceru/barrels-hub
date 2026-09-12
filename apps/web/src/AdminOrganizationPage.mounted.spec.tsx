// @vitest-environment jsdom

import type { AdminDivisionDto, AdminLocationDto, LocationDivisionDto } from "@barrels/contracts";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminOrganizationPage } from "./AdminOrganizationPage";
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

const session = vi.hoisted(() => ({ token: "header.current.signature", userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101" }));

const mocks = vi.hoisted(() => ({
  activateAdminDivision: vi.fn(),
  activateAdminLocation: vi.fn(),
  activateAdminLocationDivision: vi.fn(),
  createAdminDivision: vi.fn(),
  createAdminLocation: vi.fn(),
  createAdminLocationDivision: vi.fn(),
  deactivateAdminDivision: vi.fn(),
  deactivateAdminLocation: vi.fn(),
  deactivateAdminLocationDivision: vi.fn(),
  listAdminDivisions: vi.fn(),
  listAdminLocationDivisions: vi.fn(),
  listAdminLocations: vi.fn(),
  updateAdminDivision: vi.fn(),
  updateAdminLocation: vi.fn(),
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
      userId: session.userId,
    },
    status: "authenticated",
    token: session.token,
  }),
}));

const barrelsPub: AdminLocationDto = {
  active: true,
  code: "BP",
  createdAt: "2026-09-01T00:00:00.000Z",
  id: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01",
  name: "Barrels Pub",
  updatedAt: "2026-09-01T00:00:00.000Z",
};
const restaurantNava: AdminLocationDto = {
  active: true,
  code: "RN",
  createdAt: "2026-09-01T00:00:00.000Z",
  id: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02",
  name: "Restaurant Nava",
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
const locations: AdminLocationDto[] = [barrelsPub, restaurantNava, cornerPub];

const operationsDivision: AdminDivisionDto = {
  active: true,
  code: "OPS",
  createdAt: "2026-09-01T00:00:00.000Z",
  id: "20000000-0000-4000-8000-000000000001",
  name: "Operațiuni",
  updatedAt: "2026-09-01T00:00:00.000Z",
};
const inactiveDivision: AdminDivisionDto = {
  active: false,
  code: "OLD",
  createdAt: "2026-09-01T00:00:00.000Z",
  id: "20000000-0000-4000-8000-000000000002",
  name: "Divizie inactivă",
  updatedAt: "2026-09-01T00:00:00.000Z",
};
const divisions: AdminDivisionDto[] = [operationsDivision, inactiveDivision];

function mapping(
  overrides: Pick<LocationDivisionDto, "active" | "id" | "locationId">,
): LocationDivisionDto {
  return {
    ...overrides,
    createdAt: "2026-09-01T00:00:00.000Z",
    divisionId: operationsDivision.id,
    updatedAt: "2026-09-01T00:00:00.000Z",
  };
}

function button(container: HTMLElement, label: string): HTMLButtonElement {
  const result = Array.from(container.querySelectorAll("button")).find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  if (!(result instanceof HTMLButtonElement)) throw new Error(`Button ${label} is missing.`);
  return result;
}

function expectNoInactiveLocationUi(container: HTMLElement): void {
  expect(container.querySelector(".organization-inactive-toggle, #inactive-locations")).toBeNull();
  expect(container.textContent).not.toMatch(/Arată locațiile inactive|Ascunde locațiile inactive|Reactivează/);
  expect(container.querySelector('[role="tabpanel"] [aria-expanded]')).toBeNull();
}

function card(container: HTMLElement, heading: string): HTMLElement {
  const title = Array.from(container.querySelectorAll("h3")).find(
    (candidate) => candidate.textContent === heading,
  );
  const result = title?.closest("article");
  if (!(result instanceof HTMLElement)) throw new Error(`Card ${heading} is missing.`);
  return result;
}

function input(container: HTMLElement, label: string): HTMLInputElement {
  const result = container.querySelector(`input[aria-label="${label}"]`);
  if (!(result instanceof HTMLInputElement)) throw new Error(`Input ${label} is missing.`);
  return result;
}

async function setInputValue(control: HTMLInputElement, value: string): Promise<void> {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(control, value);
  await dispatchEventInAct(control, new Event("input", { bubbles: true }));
}

async function submit(form: HTMLFormElement): Promise<void> {
  await dispatchEventInAct(form, new Event("submit", { bubbles: true, cancelable: true }));
  await settle();
}

async function settle(cycles = 6): Promise<void> {
  for (let index = 0; index < cycles; index += 1) await flushReact();
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

const catalogConflict = () => new ApiError("Synthetic stale mutation", 409, "catalog_state_conflict");

describe("AdminOrganizationPage", () => {
  let mounted: MountedReact | undefined;
  let restoreActEnvironment: (() => void) | undefined;

  beforeEach(() => {
    session.token = "header.current.signature";
    session.userId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101";
    restoreActEnvironment = enableReactActEnvironment();
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.listAdminLocations.mockResolvedValue(locations);
    mocks.listAdminDivisions.mockResolvedValue([]);
    mocks.listAdminLocationDivisions.mockResolvedValue([]);
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  afterEach(async () => {
    await mounted?.unmount();
    mounted = undefined;
    restoreActEnvironment?.();
    vi.restoreAllMocks();
  });

  async function mountPage(): Promise<MountedReact> {
    mounted = await mountReact(
      createElement(MemoryRouter, null, createElement(AdminOrganizationPage)),
    );
    await settle();
    return mounted;
  }

  async function rotateSession(page: MountedReact): Promise<void> {
    session.token = "synthetic.rotated.session";
    await page.rerender(createElement(MemoryRouter, null, createElement(AdminOrganizationPage)));
    await settle();
  }

  describe("conflict recovery eligibility", () => {
    it.each(["token", "principal"])("ignores an old conflict after newer success on %s change", async (change) => {
      const mutation = deferred<AdminLocationDto>();
      mocks.deactivateAdminLocation.mockReturnValueOnce(mutation.promise);
      const page = await mountPage();
      await dispatchClick(button(card(page.container, "Barrels Pub"), "Dezactivează"));
      mocks.listAdminLocations.mockResolvedValue([restaurantNava]);
      if (change === "principal") session.userId = "10000000-0000-4000-8000-000000000099";
      else session.token = "synthetic.new.session";
      await page.rerender(createElement(MemoryRouter, null, createElement(AdminOrganizationPage)));
      await settle();
      expect(card(page.container, "Restaurant Nava")).toBeTruthy();
      const currentView = page.container.innerHTML;

      await runInAct(() => mutation.reject(catalogConflict()));
      await settle();

      expect(page.container.innerHTML).toBe(currentView);
      expect(page.container.textContent).not.toMatch(/Se încarcă organizarea|Nu există locații active\./);
      expect(page.container.querySelector('[role="alert"]')).toBeNull();
      expect(mocks.listAdminLocations).toHaveBeenCalledTimes(2);
      expect(mocks.listAdminDivisions).toHaveBeenCalledTimes(2);
      expect(mocks.listAdminLocationDivisions).toHaveBeenCalledTimes(2);
    });

    it.each(["pending", "ready"])("ignores an old conflict when a newer same-session read is %s", async (state) => {
      const olderMutation = deferred<AdminLocationDto>();
      const newerRead = deferred<AdminLocationDto[]>();
      mocks.deactivateAdminLocation.mockReturnValueOnce(olderMutation.promise)
        .mockRejectedValueOnce(catalogConflict());
      const page = await mountPage();
      mocks.listAdminLocations.mockReturnValueOnce(newerRead.promise);
      await dispatchClick(button(card(page.container, "Barrels Pub"), "Dezactivează"));
      // A second current mutation's conflict starts R2 without changing session identity.
      await dispatchClick(button(card(page.container, "Restaurant Nava"), "Dezactivează"));
      await settle();
      expect(mocks.listAdminLocations).toHaveBeenCalledTimes(2);
      expect(page.container.textContent).toContain("Se încarcă organizarea");
      if (state === "ready") {
        await runInAct(() => newerRead.resolve([cornerPub]));
        await settle();
      }
      const currentView = page.container.innerHTML;

      await runInAct(() => olderMutation.reject(catalogConflict()));
      await settle();

      expect(page.container.innerHTML).toBe(currentView);
      expect(mocks.listAdminLocations).toHaveBeenCalledTimes(2);
      expect(mocks.listAdminDivisions).toHaveBeenCalledTimes(2);
      expect(mocks.listAdminLocationDivisions).toHaveBeenCalledTimes(2);
      if (state === "pending") {
        await runInAct(() => newerRead.resolve([cornerPub]));
        await settle();
      }
      expect(page.container.textContent).not.toContain("Corner Pub");
      expect(page.container.textContent).toContain("Nu există locații active.");
      expect(page.container.textContent).not.toContain("Se încarcă organizarea");
    });

    it("allows exactly one current recovery load and applies its successful result", async () => {
      const mutation = deferred<AdminLocationDto>();
      const recovery = deferred<AdminLocationDto[]>();
      mocks.deactivateAdminLocation.mockReturnValueOnce(mutation.promise);
      const page = await mountPage();
      mocks.listAdminLocations.mockReturnValueOnce(recovery.promise);
      await dispatchClick(button(card(page.container, "Barrels Pub"), "Dezactivează"));
      await runInAct(() => mutation.reject(catalogConflict()));
      await settle();
      expect(mocks.listAdminLocations).toHaveBeenCalledTimes(2);
      expect(page.container.textContent).toContain("Se încarcă organizarea");

      await runInAct(() => recovery.resolve([{ ...barrelsPub, active: false }]));
      await settle();

      expect(page.container.textContent).not.toContain("Barrels Pub");
      expect(page.container.textContent).toContain("Nu există locații active.");
      expect(page.container.textContent).toContain("Catalogul a fost reîncărcat.");
      expect(page.container.textContent).not.toContain("Se încarcă organizarea");
      expect(mocks.listAdminLocations).toHaveBeenCalledTimes(2);
    });

    it("ends a failed current recovery with an actionable retry and no false empty/success", async () => {
      mocks.deactivateAdminLocation.mockRejectedValueOnce(catalogConflict());
      const page = await mountPage();
      mocks.listAdminLocations.mockRejectedValueOnce(new Error("Synthetic recovery unavailable"));
      await dispatchClick(button(card(page.container, "Barrels Pub"), "Dezactivează"));
      await settle();

      expect(page.container.textContent).toContain("Synthetic recovery unavailable");
      expect(page.container.textContent).not.toMatch(/Se încarcă organizarea|Nu există locații active\.|Catalogul a fost reîncărcat/);
      await dispatchClick(button(page.container, "Încearcă din nou"));
      await settle();
      expect(card(page.container, "Barrels Pub")).toBeTruthy();
      expect(page.container.querySelector('[role="alert"]')).toBeNull();
      expect(mocks.listAdminLocations).toHaveBeenCalledTimes(3);
    });

    it("does not start recovery or apply state after unmount", async () => {
      const mutation = deferred<AdminLocationDto>();
      mocks.deactivateAdminLocation.mockReturnValueOnce(mutation.promise);
      const page = await mountPage();
      await dispatchClick(button(card(page.container, "Barrels Pub"), "Dezactivează"));
      await page.unmount();
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

      await runInAct(() => mutation.reject(catalogConflict()));
      await settle();

      expect(mocks.listAdminLocations).toHaveBeenCalledTimes(1);
      expect(mocks.listAdminDivisions).toHaveBeenCalledTimes(1);
      expect(mocks.listAdminLocationDivisions).toHaveBeenCalledTimes(1);
      expect(page.container.innerHTML).toBe("");
      expect(consoleError).not.toHaveBeenCalled();
    });

    it.each(["success", "failure"])("ignores a superseded accepted recovery's late %s and finalization", async (outcome) => {
      const recovery = deferred<AdminLocationDto[]>();
      const currentMutation = deferred<AdminLocationDto>();
      mocks.deactivateAdminLocation.mockRejectedValueOnce(catalogConflict())
        .mockReturnValueOnce(currentMutation.promise);
      const page = await mountPage();
      mocks.listAdminLocations.mockReturnValueOnce(recovery.promise);
      await dispatchClick(button(card(page.container, "Barrels Pub"), "Dezactivează"));
      await settle();
      await rotateSession(page);
      await dispatchClick(button(card(page.container, "Barrels Pub"), "Dezactivează"));
      expect(button(card(page.container, "Barrels Pub"), "Dezactivează").disabled).toBe(true);
      const currentView = page.container.innerHTML;

      await runInAct(() => outcome === "success" ? recovery.resolve([]) : recovery.reject(new Error("Obsolete recovery failure")));
      await settle();

      expect(page.container.innerHTML).toBe(currentView);
      expect(mocks.listAdminLocations).toHaveBeenCalledTimes(3);
      expect(page.container.textContent).not.toMatch(/Nu există locații active\.|Obsolete recovery failure/);
      await runInAct(() => currentMutation.resolve({ ...barrelsPub, active: false }));
      await settle();
      expect(page.container.textContent).not.toContain("Barrels Pub");
      expect(card(page.container, "Restaurant Nava")).toBeTruthy();
    });
  });

  it("R1: a late old empty catalog cannot replace the current populated catalog", async () => {
    let resolveOld!: (rows: AdminLocationDto[]) => void;
    mocks.listAdminLocations.mockReturnValueOnce(new Promise<AdminLocationDto[]>((resolve) => { resolveOld = resolve; }));
    const page = await mountPage();
    expect(page.container.textContent).not.toContain("Nu există locații active.");
    await rotateSession(page);
    expect(page.container.textContent).toContain("Barrels Pub");
    await runInAct(() => resolveOld([]));
    await settle();
    expect(page.container.textContent).toContain("Barrels Pub");
    expect(page.container.textContent).not.toContain("Nu există locații active.");
  });

  it("R1: old rejection cannot complete a newer pending load or replace its result", async () => {
    let rejectOld!: (error: Error) => void;
    let resolveNew!: (rows: AdminLocationDto[]) => void;
    mocks.listAdminLocations
      .mockReturnValueOnce(new Promise<AdminLocationDto[]>((_, reject) => { rejectOld = reject; }))
      .mockReturnValueOnce(new Promise<AdminLocationDto[]>((resolve) => { resolveNew = resolve; }));
    const page = await mountPage();
    await rotateSession(page);
    await runInAct(() => rejectOld(new Error("Obsolete catalog failure")));
    await settle();
    expect(page.container.textContent).toContain("Se încarcă organizarea");
    expect(page.container.textContent).not.toContain("Obsolete catalog failure");
    expect(page.container.textContent).not.toContain("Nu există locații active.");
    await runInAct(() => resolveNew(locations));
    await settle();
    expect(page.container.textContent).toContain("Barrels Pub");
  });

  it("R1: current failure stays unknown and only a successful retry establishes empty", async () => {
    mocks.listAdminLocations.mockRejectedValueOnce(new Error("Current catalog failure")).mockResolvedValueOnce([]);
    const page = await mountPage();
    expect(page.container.textContent).toContain("Current catalog failure");
    expect(page.container.textContent).not.toContain("Nu există locații active.");
    await dispatchClick(button(page.container, "Încearcă din nou"));
    await settle();
    expect(page.container.textContent).toContain("Nu există locații active.");
  });

  it("failed Division creation retains input and does not advance persisted guidance", async () => {
    mocks.createAdminDivision.mockRejectedValueOnce(new Error("Division save unavailable"));
    const page = await mountPage();
    await dispatchClick(button(page.container, "Deschide diviziile"));
    await dispatchClick(button(page.container, "Adaugă prima divizie"));
    await setInputValue(input(page.container, "Cod divizie"), "OPS");
    await setInputValue(input(page.container, "Nume divizie"), "Operațiuni");
    await submit(input(page.container, "Nume divizie").closest("form")!);
    expect(page.container.textContent).toContain("Division save unavailable");
    expect(input(page.container, "Nume divizie").value).toBe("Operațiuni");
    expect(page.container.querySelectorAll(".organization-card")).toHaveLength(0);
    expect(page.container.textContent).not.toContain("Alege locațiile acestei divizii");
    await dispatchClick(button(page.container, "Locații"));
    expect(page.container.textContent).toContain("Continuă cu diviziile");
  });

  it("guides first Location creation only after a persisted success, then offers Divisions", async () => {
    mocks.listAdminLocations.mockResolvedValue([]);
    mocks.createAdminLocation.mockRejectedValueOnce(new Error("Salvare indisponibilă."))
      .mockResolvedValueOnce(barrelsPub);
    const page = await mountPage();
    expect(page.container.textContent).toContain("Nu există locații active.");
    await dispatchClick(button(page.container, "Adaugă locație"));
    await setInputValue(input(page.container, "Cod locație"), "BP");
    await setInputValue(input(page.container, "Nume locație"), "Barrels Pub");
    await submit(input(page.container, "Nume locație").closest("form")!);
    expect(input(page.container, "Nume locație").value).toBe("Barrels Pub");
    expect(page.container.textContent).not.toContain("Continuă cu diviziile");
    await submit(input(page.container, "Nume locație").closest("form")!);
    expect(page.container.textContent).toContain("Continuă cu diviziile");
    await dispatchClick(button(page.container, "Deschide diviziile"));
    expect(page.container.textContent).toContain("Adaugă diviziile în care va lucra echipa.");
    expect(mocks.createAdminLocation.mock.lastCall?.[1]).toEqual({ code: "BP", name: "Barrels Pub" });
  });

  it("mapping guidance survives failure and disappears only on confirmed active association", async () => {
    mocks.listAdminDivisions.mockResolvedValue([operationsDivision]);
    mocks.createAdminLocationDivision.mockRejectedValueOnce(new Error("Asociere indisponibilă."))
      .mockResolvedValueOnce(mapping({ active: true, id: "40000000-0000-4000-8000-000000000003", locationId: barrelsPub.id }));
    const page = await mountPage();
    await dispatchClick(button(page.container, "Divizii"));
    const division = card(page.container, "Operațiuni");
    expect(division.textContent).toContain("Alege locațiile acestei divizii");
    const control = input(division, "Barrels Pub pentru Operațiuni");
    await dispatchClick(control);
    await settle();
    expect(control.checked).toBe(false);
    expect(division.textContent).toContain("Alege locațiile acestei divizii");
    await dispatchClick(control);
    await settle();
    expect(control.checked).toBe(true);
    expect(division.textContent).not.toContain("Alege locațiile acestei divizii");
  });

  it("preserves the no-Location mapping prerequisite and does not invite impossible associations", async () => {
    mocks.listAdminLocations.mockResolvedValue([]);
    mocks.listAdminDivisions.mockResolvedValue([operationsDivision]);
    const page = await mountPage();
    await dispatchClick(button(page.container, "Divizii"));
    expect(page.container.textContent).toContain("Nu există locații disponibile.");
    expect(page.container.textContent).not.toContain("Alege locațiile acestei divizii");
  });

  it("renders catalog locations and lifecycle controls without an obsolete roadmap notice or delete action", async () => {
    const page = await mountPage();

    expect(page.container.textContent).not.toContain("etapa următoare");
    expect(page.container.querySelector(".organization-notice")).toBeNull();
    expect(page.container.textContent).toContain("Barrels Pub");
    expect(page.container.textContent).toContain("Restaurant Nava");
    expect(page.container.textContent).not.toContain("Corner Pub");
    expect(card(page.container, "Barrels Pub").textContent).toContain("Activă");
    expectNoInactiveLocationUi(page.container);
    expect(page.container.textContent).not.toMatch(/șterge|delete/i);
  });

  describe("inactive Location visibility", () => {
    const active = { ...barrelsPub, code: "NORTH", name: "North office" };
    const inactive = { ...cornerPub, code: "ARCHIVE", name: "Archive office" };

    afterEach(() => { delete document.documentElement.dataset.brand; });

    it.each(["barrel-hub", "report-track"])("renders only active Locations without inactive controls or counts for %s", async (brand) => {
      document.documentElement.dataset.brand = brand;
      const archived = [inactive, ...[1, 2].map((n) => ({ ...inactive, id: `archived-${n}`, code: `ARCHIVE_${n}`, name: `Archive ${n}` }))];
      mocks.listAdminLocations.mockResolvedValue([active, ...archived]);
      const page = await mountPage();
      expect(card(page.container, active.name)).toBeTruthy();
      expect(button(card(page.container, active.name), "Editează")).toBeTruthy();
      expect(button(card(page.container, active.name), "Dezactivează")).toBeTruthy();
      expect(page.container.querySelectorAll(".organization-card")).toHaveLength(1);
      for (const location of archived) {
        expect(page.container.textContent).not.toContain(location.name);
        expect(page.container.textContent).not.toContain(location.code);
      }
      expectNoInactiveLocationUi(page.container);
      expect(page.container.textContent).not.toContain("(3)");
      expect(page.container.textContent).not.toContain("Nu există locații active.");
      expect(mocks.activateAdminLocation).not.toHaveBeenCalled();
      expect(mocks.deactivateAdminLocation).not.toHaveBeenCalled();
    });

    it.each([
      { brand: "barrel-hub", catalog: [] },
      { brand: "barrel-hub", catalog: [inactive] },
      { brand: "report-track", catalog: [] },
      { brand: "report-track", catalog: [inactive] },
    ])("shows the active empty state for %j", async ({ brand, catalog }) => {
      document.documentElement.dataset.brand = brand;
      mocks.listAdminLocations.mockResolvedValue(catalog);
      const page = await mountPage();
      expect(page.container.querySelectorAll(".organization-card")).toHaveLength(0);
      expect(page.container.textContent).toContain("Nu există locații active.");
      expect(page.container.textContent).not.toContain(inactive.name);
      expect(page.container.textContent).not.toContain("Continuă cu diviziile");
      expect(button(page.container, "Adaugă locație")).toBeTruthy();
      expectNoInactiveLocationUi(page.container);
      expect(mocks.activateAdminLocation).not.toHaveBeenCalled();
      expect(mocks.deactivateAdminLocation).not.toHaveBeenCalled();
    });

    it("creates an active Location while stored inactive Locations remain absent", async () => {
      mocks.listAdminLocations.mockResolvedValue([inactive]);
      mocks.createAdminLocation.mockResolvedValue(active);
      const page = await mountPage();
      await dispatchClick(button(page.container, "Adaugă locație"));
      await setInputValue(input(page.container, "Cod locație"), active.code);
      await setInputValue(input(page.container, "Nume locație"), active.name);
      await submit(input(page.container, "Nume locație").closest("form")!);
      expect(mocks.createAdminLocation).toHaveBeenCalledExactlyOnceWith(session.token, { code: active.code, name: active.name });
      expect(button(card(page.container, active.name), "Editează")).toBeTruthy();
      expect(page.container.textContent).not.toContain(inactive.name);
      expect(page.container.textContent).not.toContain("Nu există locații active.");
      expectNoInactiveLocationUi(page.container);
      expect(mocks.activateAdminLocation).not.toHaveBeenCalled();
      expect(mocks.deactivateAdminLocation).not.toHaveBeenCalled();
    });

    it.each([false, true])("shows the active empty state after deactivating the last active Location, editing=%s", async (editing) => {
      mocks.listAdminLocations.mockResolvedValue([active, inactive]);
      mocks.deactivateAdminLocation.mockResolvedValue({ ...active, active: false });
      const page = await mountPage();
      if (editing) await dispatchClick(button(card(page.container, active.name), "Editează"));
      await dispatchClick(button(card(page.container, active.name), "Dezactivează"));
      await settle();
      expect(mocks.deactivateAdminLocation).toHaveBeenCalledExactlyOnceWith(session.token, active.id);
      expect(page.container.querySelectorAll(".organization-card")).toHaveLength(0);
      expect(page.container.textContent).toContain("Nu există locații active.");
      expect(page.container.textContent).not.toContain(active.name);
      expect(page.container.textContent).not.toContain(inactive.name);
      expectNoInactiveLocationUi(page.container);
      expect(button(page.container, "Adaugă locație")).toBeTruthy();
      expect(page.container.querySelector("form")).toBeNull();
    });

    it("keeps inactive Locations absent after revisiting the tab and refreshing the session", async () => {
      mocks.listAdminLocations.mockResolvedValue([active, inactive]);
      const page = await mountPage();
      await dispatchClick(button(page.container, "Divizii"));
      await dispatchClick(button(page.container, "Locații"));
      expect(page.container.textContent).not.toContain(inactive.name);
      expectNoInactiveLocationUi(page.container);
      await rotateSession(page);
      expect(card(page.container, active.name)).toBeTruthy();
      expect(page.container.textContent).not.toContain(inactive.name);
      expectNoInactiveLocationUi(page.container);
    });
  });

  it("normalizes a new location code and maps a known backend conflict safely", async () => {
    const page = await mountPage();
    mocks.createAdminLocation.mockRejectedValue(
      new ApiError("raw backend message", 409, "location_code_conflict"),
    );

    await dispatchClick(button(page.container, "Adaugă locație"));
    await setInputValue(input(page.container, "Cod locație"), " bp ");
    await setInputValue(input(page.container, "Nume locație"), "Locație nouă");
    const form = input(page.container, "Nume locație").closest("form");
    if (!(form instanceof HTMLFormElement)) throw new Error("Location form is missing.");
    await submit(form);

    expect(mocks.createAdminLocation).toHaveBeenCalledWith("header.current.signature", {
      code: "BP",
      name: "Locație nouă",
    });
    expect(page.container.textContent).toContain("Există deja o locație cu acest cod.");
    expect(page.container.textContent).not.toContain("raw backend message");
  });

  it("edits only the active location name and removes its card after confirmed deactivation", async () => {
    const page = await mountPage();
    const updated = { ...barrelsPub, name: "Barrels Pub Central" };
    mocks.updateAdminLocation.mockResolvedValue(updated);
    mocks.deactivateAdminLocation.mockResolvedValue({ ...updated, active: false });

    await dispatchClick(button(card(page.container, "Barrels Pub"), "Editează"));
    const codeControl = input(page.container, "Cod locație");
    expect(codeControl.readOnly).toBe(true);
    await setInputValue(input(page.container, "Nume locație"), "Barrels Pub Central");
    const form = input(page.container, "Nume locație").closest("form");
    if (!(form instanceof HTMLFormElement)) throw new Error("Location form is missing.");
    await submit(form);

    expect(mocks.updateAdminLocation).toHaveBeenCalledWith(
      "header.current.signature",
      barrelsPub.id,
      { name: "Barrels Pub Central" },
    );
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    await dispatchClick(button(card(page.container, "Barrels Pub Central"), "Dezactivează"));
    await settle();
    expect(window.confirm).toHaveBeenCalledWith(
      "Sigur vrei să dezactivezi această locație? Locația nu va mai putea fi folosită pentru configurări noi cât timp este inactivă. Datele și relațiile existente sunt păstrate.",
    );
    const confirmation = vi.mocked(window.confirm).mock.lastCall?.[0];
    expect(confirmation).not.toMatch(/etapa următoare|după conectarea|fluxurile operaționale/i);
    expect(mocks.deactivateAdminLocation).not.toHaveBeenCalled();
    expect(button(card(page.container, "Barrels Pub Central"), "Dezactivează")).toBeTruthy();

    await dispatchClick(button(card(page.container, "Barrels Pub Central"), "Dezactivează"));
    await settle();
    expect(window.confirm).toHaveBeenCalledTimes(2);
    expect(mocks.deactivateAdminLocation).toHaveBeenCalledExactlyOnceWith(
      "header.current.signature",
      barrelsPub.id,
    );

    expect(page.container.textContent).not.toContain("Barrels Pub Central");
    expect(page.container.textContent).not.toContain("Corner Pub");
    expectNoInactiveLocationUi(page.container);
    expect(mocks.activateAdminLocation).not.toHaveBeenCalled();
  });

  it("refreshes a location after a stale lifecycle conflict", async () => {
    const inactiveBarrelsPub = { ...barrelsPub, active: false };
    mocks.listAdminLocations
      .mockResolvedValueOnce(locations)
      .mockResolvedValueOnce([inactiveBarrelsPub, restaurantNava, cornerPub]);
    mocks.deactivateAdminLocation.mockRejectedValue(
      new ApiError("raw stale response", 409, "catalog_state_conflict"),
    );
    const page = await mountPage();

    await dispatchClick(button(card(page.container, "Barrels Pub"), "Dezactivează"));
    await settle();

    expect(mocks.listAdminLocations).toHaveBeenCalledTimes(2);
    expect(mocks.listAdminLocationDivisions).toHaveBeenCalledTimes(2);
    expect(page.container.textContent).not.toContain("Barrels Pub");
    expect(card(page.container, "Restaurant Nava")).toBeTruthy();
    expect(page.container.textContent).toContain(
      "Starea catalogului s-a schimbat între timp. Catalogul a fost reîncărcat.",
    );
    expect(page.container.textContent).not.toContain("raw stale response");
  });

  it("refreshes a division after a stale lifecycle conflict", async () => {
    const inactiveOperations = { ...operationsDivision, active: false };
    mocks.listAdminDivisions
      .mockResolvedValueOnce([operationsDivision])
      .mockResolvedValueOnce([inactiveOperations]);
    mocks.deactivateAdminDivision.mockRejectedValue(
      new ApiError("raw stale response", 409, "catalog_state_conflict"),
    );
    const page = await mountPage();
    await dispatchClick(button(page.container, "Divizii"));

    await dispatchClick(button(card(page.container, "Operațiuni"), "Dezactivează"));
    await settle();

    expect(mocks.listAdminDivisions).toHaveBeenCalledTimes(2);
    expect(mocks.listAdminLocationDivisions).toHaveBeenCalledTimes(2);
    expect(card(page.container, "Operațiuni").textContent).toContain("Inactivă");
    expect(page.container.textContent).toContain(
      "Starea catalogului s-a schimbat între timp. Catalogul a fost reîncărcat.",
    );
    expect(page.container.textContent).not.toContain("raw stale response");
  });

  it("removes a missing catalog entity after a lifecycle not-found response", async () => {
    mocks.listAdminLocations
      .mockResolvedValueOnce(locations)
      .mockResolvedValueOnce([restaurantNava, cornerPub]);
    mocks.deactivateAdminLocation.mockRejectedValue(
      new ApiError("raw missing response", 404, "location_not_found"),
    );
    const page = await mountPage();

    await dispatchClick(button(card(page.container, "Barrels Pub"), "Dezactivează"));
    await settle();

    expect(mocks.listAdminLocations).toHaveBeenCalledTimes(2);
    expect(page.container.textContent).not.toContain("Barrels Pub");
    expect(page.container.textContent).toContain(
      "Locația nu mai este disponibilă. Catalogul a fost reîncărcat.",
    );
    expect(page.container.textContent).not.toContain("raw missing response");
  });

  it("shows the division empty state and supports create, name-only edit, and lifecycle", async () => {
    mocks.listAdminDivisions.mockResolvedValue(divisions);
    const page = await mountPage();
    await dispatchClick(button(page.container, "Divizii"));

    const updated = { ...operationsDivision, name: "Operațiuni Centrale" };
    mocks.updateAdminDivision.mockResolvedValue(updated);
    mocks.deactivateAdminDivision.mockResolvedValue({ ...updated, active: false });
    mocks.activateAdminDivision.mockResolvedValue({ ...inactiveDivision, active: true });

    await dispatchClick(button(card(page.container, "Operațiuni"), "Editează"));
    expect(input(page.container, "Cod divizie").readOnly).toBe(true);
    await setInputValue(input(page.container, "Nume divizie"), "Operațiuni Centrale");
    const form = input(page.container, "Nume divizie").closest("form");
    if (!(form instanceof HTMLFormElement)) throw new Error("Division form is missing.");
    await submit(form);
    expect(mocks.updateAdminDivision).toHaveBeenCalledWith(
      "header.current.signature",
      operationsDivision.id,
      { name: "Operațiuni Centrale" },
    );

    await dispatchClick(button(card(page.container, "Operațiuni Centrale"), "Dezactivează"));
    await settle();
    await dispatchClick(button(card(page.container, "Divizie inactivă"), "Reactivează"));
    await settle();
    expect(mocks.deactivateAdminDivision).toHaveBeenCalledTimes(1);
    expect(mocks.activateAdminDivision).toHaveBeenCalledTimes(1);
  });

  it("offers the division empty CTA and creates the first division", async () => {
    const page = await mountPage();
    await dispatchClick(button(page.container, "Divizii"));
    expect(page.container.textContent).toContain("Nu există încă divizii.");

    mocks.createAdminDivision.mockResolvedValue(operationsDivision);
    await dispatchClick(button(page.container, "Adaugă prima divizie"));
    await setInputValue(input(page.container, "Cod divizie"), " ops ");
    await setInputValue(input(page.container, "Nume divizie"), "Operațiuni");
    const form = input(page.container, "Nume divizie").closest("form");
    if (!(form instanceof HTMLFormElement)) throw new Error("Division form is missing.");
    await submit(form);

    expect(mocks.createAdminDivision).toHaveBeenCalledWith("header.current.signature", {
      code: "OPS",
      name: "Operațiuni",
    });
    expect(page.container.textContent).toContain("Divizia a fost adăugată.");
  });

  it("creates, deactivates, and reactivates the same association while disabling inactive parents", async () => {
    const inactiveLocation: AdminLocationDto = {
      ...cornerPub,
      code: "OFF",
      id: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a04",
      name: "Locație inactivă",
    };
    const activeMapping = mapping({
      active: true,
      id: "40000000-0000-4000-8000-000000000001",
      locationId: restaurantNava.id,
    });
    const inactiveMapping = mapping({
      active: false,
      id: "40000000-0000-4000-8000-000000000002",
      locationId: cornerPub.id,
    });
    mocks.listAdminLocations.mockResolvedValue([
      barrelsPub,
      restaurantNava,
      { ...cornerPub, active: true },
      inactiveLocation,
    ]);
    mocks.listAdminDivisions.mockResolvedValue(divisions);
    mocks.listAdminLocationDivisions.mockResolvedValue([activeMapping, inactiveMapping]);
    mocks.createAdminLocationDivision.mockResolvedValue(
      mapping({
        active: true,
        id: "40000000-0000-4000-8000-000000000003",
        locationId: barrelsPub.id,
      }),
    );
    mocks.deactivateAdminLocationDivision.mockResolvedValue({ ...activeMapping, active: false });
    mocks.activateAdminLocationDivision.mockResolvedValue({ ...inactiveMapping, active: true });

    const page = await mountPage();
    await dispatchClick(button(page.container, "Divizii"));
    const activeDivisionCard = card(page.container, "Operațiuni");

    await dispatchClick(input(activeDivisionCard, "Barrels Pub pentru Operațiuni"));
    await settle();
    await dispatchClick(input(activeDivisionCard, "Restaurant Nava pentru Operațiuni"));
    await settle();
    await dispatchClick(input(activeDivisionCard, "Corner Pub pentru Operațiuni"));
    await settle();

    expect(mocks.createAdminLocationDivision).toHaveBeenCalledWith("header.current.signature", {
      divisionId: operationsDivision.id,
      locationId: barrelsPub.id,
    });
    expect(mocks.deactivateAdminLocationDivision).toHaveBeenCalledWith(
      "header.current.signature",
      activeMapping.id,
    );
    expect(mocks.activateAdminLocationDivision).toHaveBeenCalledWith(
      "header.current.signature",
      inactiveMapping.id,
    );
    expect(input(activeDivisionCard, "Locație inactivă pentru Operațiuni").disabled).toBe(true);
    expect(
      Array.from(
        card(page.container, "Divizie inactivă").querySelectorAll('input[type="checkbox"]'),
      ).every((control) => (control as HTMLInputElement).disabled),
    ).toBe(true);
  });

  it("refetches stale association state and keeps the checkbox aligned with the backend", async () => {
    mocks.listAdminDivisions.mockResolvedValue([operationsDivision]);
    mocks.createAdminLocationDivision.mockRejectedValue(
      new ApiError("raw stale response", 409, "mapping_inactive_exists"),
    );
    const page = await mountPage();
    await dispatchClick(button(page.container, "Divizii"));
    const control = input(card(page.container, "Operațiuni"), "Barrels Pub pentru Operațiuni");

    await dispatchClick(control);
    await settle();

    expect(mocks.listAdminLocations).toHaveBeenCalledTimes(2);
    expect(mocks.listAdminDivisions).toHaveBeenCalledTimes(2);
    expect(mocks.listAdminLocationDivisions).toHaveBeenCalledTimes(2);
    expect(control.checked).toBe(false);
    expect(page.container.textContent).toContain(
      "Asocierea există deja, dar este inactivă. Catalogul a fost reîncărcat.",
    );
    expect(page.container.textContent).not.toContain("raw stale response");
  });

  it("shows an actionable load error and retries the three catalog reads", async () => {
    mocks.listAdminLocations
      .mockRejectedValueOnce(new Error("Catalog indisponibil."))
      .mockResolvedValue(locations);
    const page = await mountPage();
    expect(page.container.textContent).toContain("Catalog indisponibil.");

    await dispatchClick(button(page.container, "Încearcă din nou"));
    await settle();
    expect(mocks.listAdminLocations).toHaveBeenCalledTimes(2);
    expect(page.container.textContent).toContain("Barrels Pub");
  });
});
