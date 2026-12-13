// @vitest-environment jsdom

import type {
  AiHelpAnalytics,
  AdminDivisionDto,
  AdminLocationDto,
  AuthPrincipal,
  TaskReportPreviewDto,
  TaskReportRowDto,
} from "@barrels/contracts";
import { createElement } from "react";
import { readFileSync } from "node:fs";
import { MemoryRouter, Outlet } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { AdminReportsPage } from "./AdminReportsPage";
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
  exportTaskReport: vi.fn(),
  getTaskReport: vi.fn(),
  getAiHelpAnalytics: vi.fn(),
  getAiHelpCatalog: vi.fn(),
  listAdminLocationDivisions: vi.fn(),
  getTaskReportAssignees: vi.fn(),
  listAdminLocations: vi.fn(),
  listAdminDivisions: vi.fn(),
}));

const authState = vi.hoisted(() => ({
  token: "header.current.signature",
  principal: {
    displayName: "Executive Test",
    locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01", "80d56d4a-2165-4c0e-a0e9-d0bf50d69a03"],
    roles: ["EXECUTIVE_MANAGER"],
    userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
  } as AuthPrincipal,
}));

vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  ...mocks,
}));

vi.mock("./auth", () => ({
  useAuth: () => ({
    principal: authState.principal,
    status: "authenticated",
    token: authState.token,
  }),
}));

vi.mock("./AppShell", () => ({ AppShell: () => createElement(Outlet) }));

vi.mock("./HomePage", () => ({ HomePage: () => createElement("div", null, "Home route marker") }));

const locations: AdminLocationDto[] = [
  {
    active: true,
    code: "BP",
    createdAt: "2026-09-01T00:00:00.000Z",
    id: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01",
    name: "Barrels Pub",
    updatedAt: "2026-09-01T00:00:00.000Z",
  },
  {
    active: true,
    code: "RN",
    createdAt: "2026-09-01T00:00:00.000Z",
    id: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a02",
    name: "Restaurant Nava",
    updatedAt: "2026-09-01T00:00:00.000Z",
  },
  {
    active: false,
    code: "CP",
    createdAt: "2026-09-01T00:00:00.000Z",
    id: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a03",
    name: "Corner Pub",
    updatedAt: "2026-09-01T00:00:00.000Z",
  },
];

const barrelsPubId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";

const technicalId = "50000000-0000-4000-8000-000000000001";
const marketingId = "50000000-0000-4000-8000-000000000002";
const technicalDivision: AdminDivisionDto = {
  active: true,
  code: "TECHNICAL",
  createdAt: "2026-09-01T00:00:00.000Z",
  id: technicalId,
  name: "Întreținere / Tehnic",
  updatedAt: "2026-09-01T00:00:00.000Z",
};
const marketingDivision: AdminDivisionDto = {
  active: false,
  code: "MARKETING",
  createdAt: "2026-09-01T00:00:00.000Z",
  id: marketingId,
  name: "Marketing",
  updatedAt: "2026-09-01T00:00:00.000Z",
};
const divisions: AdminDivisionDto[] = [technicalDivision, marketingDivision];

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: Error) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

const reportRow: TaskReportRowDto = {
  acknowledgedAt: "2026-09-03T08:10:00.000Z",
  adminClosedAt: null,
  assigneeId: "20000000-0000-4000-8000-000000000001",
  assigneeName: "Executant Istoric",
  blockReason: "Așteaptă piesă",
  blocked: true,
  blockedAt: "2026-09-03T09:00:00.000Z",
  blockedReviewAt: "2026-09-04T09:00:00.000Z",
  closureReason: null,
  createdAt: "2026-09-03T07:00:00.000Z",
  description: "Descriere operațională",
  dueAt: "2026-09-03T10:00:00.000Z",
  locationCode: "BP",
  locationId: barrelsPubId,
  locationName: "Barrels Pub",
  managerDecision: null,
  overdue: true,
  reopenedAt: null,
  reopenReason: null,
  resolutionNotes: null,
  resolvedAt: null,
  responsibleDivisionCode: null,
  responsibleDivisionId: null,
  responsibleDivisionName: null,
  seenAt: "2026-09-03T08:00:00.000Z",
  sourceRequestCode: "REQ-20",
  sourceRequestId: "30000000-0000-4000-8000-000000000001",
  startedAt: "2026-09-03T08:20:00.000Z",
  status: "BLOCKED",
  taskCode: "TASK-20",
  taskId: "40000000-0000-4000-8000-000000000001",
  title: "Repară instalația",
  verifiedAt: null,
  verifiedById: null,
};

function preview(overrides: Partial<TaskReportPreviewDto> = {}): TaskReportPreviewDto {
  return {
    generatedAt: "2026-09-03T16:30:00.000Z",
    items: [reportRow],
    normalizedFilters: {
      assigneeId: null,
      blocked: "ALL",
      codePrefix: null,
      dateField: "createdAt",
      from: null,
      locationIds: authState.principal.locationIds,
      overdue: "ALL",
      responsibleDivisionId: null,
      statuses: [],
      to: null,
    },
    page: 1,
    pageSize: 50,
    timezone: "Europe/Bucharest",
    total: 1,
    ...overrides,
  };
}

function button(container: HTMLElement, label: string): HTMLButtonElement {
  const result = Array.from(container.querySelectorAll("button")).find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  if (!(result instanceof HTMLButtonElement)) throw new Error(`Button ${label} is missing.`);
  return result;
}

function control<T extends HTMLInputElement | HTMLSelectElement>(
  container: HTMLElement,
  label: string,
): T {
  const result = container.querySelector(`[aria-label="${label}"]`);
  if (!(result instanceof HTMLInputElement) && !(result instanceof HTMLSelectElement)) {
    throw new Error(`Control ${label} is missing.`);
  }
  return result as T;
}

async function setValue(input: HTMLInputElement | HTMLSelectElement, value: string): Promise<void> {
  const prototype =
    input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(input, value);
  await dispatchEventInAct(
    input,
    new Event(input instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }),
  );
}

async function toggle(input: HTMLInputElement): Promise<void> {
  await dispatchClick(input);
}

async function settle(cycles = 6): Promise<void> {
  for (let index = 0; index < cycles; index += 1) await flushReact();
}

describe("AdminReportsPage", () => {
  let mounted: MountedReact | undefined;
  let restoreActEnvironment: (() => void) | undefined;

  beforeEach(() => {
    restoreActEnvironment = enableReactActEnvironment();
    authState.principal.roles = ["EXECUTIVE_MANAGER"];
    authState.token = "header.current.signature";
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.getAiHelpCatalog.mockResolvedValue({});
    mocks.listAdminLocationDivisions.mockResolvedValue([]);
    mocks.listAdminLocations.mockResolvedValue(locations);
    mocks.listAdminDivisions.mockResolvedValue(divisions);
    mocks.getTaskReportAssignees.mockResolvedValue([
      { active: false, id: reportRow.assigneeId, name: "Executant Istoric" },
    ]);
    mocks.getTaskReport.mockResolvedValue(preview());
    mocks.exportTaskReport.mockResolvedValue({
      blob: new Blob(["xlsx"]),
      filename: "barrel-hub-tasks.xlsx",
    });
  });

  afterEach(async () => {
    await mounted?.unmount();
    mounted = undefined;
    restoreActEnvironment?.();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function mountPage(): Promise<MountedReact> {
    mounted = await mountReact(createElement(MemoryRouter, null, createElement(AdminReportsPage)));
    await settle();
    return mounted;
  }

  function stubDownload(): void {
    class TestUrl extends URL {}
    Object.assign(TestUrl, {
      createObjectURL: vi.fn().mockReturnValue("blob:report"),
      revokeObjectURL: vi.fn(),
    });
    vi.stubGlobal("URL", TestUrl);
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  }

  async function generate(page: MountedReact) {
    await setValue(control(page.container, "Cod task sau cerere"), "TASK-");
    await dispatchClick(button(page.container, "Aplică filtre"));
    await settle();
  }
  it("Reset ignores a pending result and preserves the not-generated state", async () => {
    const pending = deferred<TaskReportPreviewDto>();
    mocks.getTaskReport.mockReturnValueOnce(pending.promise);
    const page = await mountPage();
    await generate(page);
    await dispatchClick(button(page.container, "Resetează"));
    pending.resolve(preview());
    await settle();
    expect(page.container.querySelector("tbody")).toBeNull();
    expect(page.container.textContent).not.toContain("Generat la");
    expect(mocks.getTaskReport).toHaveBeenCalledOnce();
    expect(button(page.container, "Exportă Excel").disabled).toBe(true);
  });
  it("contains the table in a local scroll wrapper and reserves space for fixed navigation", async () => {
    const page = await mountPage();
    await generate(page);
    expect(
      page.container.querySelector(".reports-page .report-table-wrap > .report-table"),
    ).not.toBeNull();
    const css = readFileSync("src/styles.css", "utf8");
    expect(css).toMatch(/\.report-table-wrap\s*\{[^}]*max-width:\s*100%[^}]*overflow-x:\s*auto/s);
    expect(css).toMatch(
      /\.reports-page\s*\{[^}]*min-width:\s*0[^}]*max-width:\s*100%[^}]*padding-bottom:\s*calc\(100px \+ env\(safe-area-inset-bottom\)\)/s,
    );
    expect(css).not.toMatch(/\.report-results-wide\s*\{/);
    expect(page.container.querySelectorAll(".report-table th")).toHaveLength(9);
  });

  it("starts not generated, loads metadata only, and rejects Apply/Export without a meaningful filter", async () => {
    const page = await mountPage();
    expect(mocks.listAdminLocations).toHaveBeenCalledOnce();
    expect(mocks.getTaskReportAssignees).toHaveBeenCalledOnce();
    expect(mocks.getTaskReport).not.toHaveBeenCalled();
    expect(page.container.textContent).toContain("Selectează cel puțin un filtru și apasă");
    expect(page.container.textContent).not.toContain("Rezultate:");
    expect(page.container.textContent).not.toContain("Generat la");
    expect(page.container.querySelector("tbody")).toBeNull();
    await setValue(control(page.container, "Câmp dată"), "dueAt");
    await setValue(control(page.container, "Cod task sau cerere"), "   ");
    await dispatchClick(button(page.container, "Aplică filtre"));
    expect(page.container.textContent).toContain(
      "Selectează cel puțin un filtru pentru a genera raportul.",
    );
    expect(button(page.container, "Exportă Excel").disabled).toBe(true);
    await dispatchClick(button(page.container, "Exportă Excel"));
    expect(mocks.getTaskReport).not.toHaveBeenCalled();
    expect(mocks.exportTaskReport).not.toHaveBeenCalled();
  });

  it.each(["location", "date", "division"])(
    "generates only after applying a %s filter",
    async (kind) => {
      const page = await mountPage();
      if (kind === "location") await toggle(control(page.container, "BP — Barrels Pub"));
      if (kind === "date") await setValue(control(page.container, "De la"), "2026-09-01");
      if (kind === "division")
        await setValue(control(page.container, "Divizie responsabilă"), technicalId);
      expect(mocks.getTaskReport).not.toHaveBeenCalled();
      await dispatchClick(button(page.container, "Aplică filtre"));
      await settle();
      expect(mocks.getTaskReport).toHaveBeenCalledOnce();
      expect(mocks.getTaskReport.mock.lastCall?.[1]).toMatchObject(
        kind === "location"
          ? { locationIds: [barrelsPubId] }
          : kind === "date"
            ? { from: "2026-09-01" }
            : { responsibleDivisionId: technicalId },
      );
      expect(page.container.textContent).toContain("TASK-20");
      expect(page.container.textContent).toContain("Rezultate: 1");
      expect(page.container.textContent).toContain("Generat la");
      expect(button(page.container, "Exportă Excel").disabled).toBe(false);
      await dispatchClick(button(page.container, "Resetează"));
      await settle();
      expect(page.container.querySelector("tbody")).toBeNull();
      expect(page.container.textContent).not.toContain("Rezultate:");
      expect(page.container.textContent).not.toContain("Generat la");
      expect(button(page.container, "Exportă Excel").disabled).toBe(true);
      expect(mocks.getTaskReport).toHaveBeenCalledOnce();
    },
  );

  it("loads global active/inactive Division options without a Location or assignee cascade", async () => {
    const catalog = deferred<AdminDivisionDto[]>();
    mocks.listAdminDivisions.mockReturnValueOnce(catalog.promise);
    const page = await mountPage();
    const select = control<HTMLSelectElement>(page.container, "Divizie responsabilă");
    expect(select.disabled).toBe(true);
    expect(mocks.listAdminDivisions).toHaveBeenCalledExactlyOnceWith("header.current.signature");

    catalog.resolve(divisions);
    await settle();
    expect(select.disabled).toBe(false);
    expect(
      Array.from(select.options).map((option) => [
        option.value,
        option.textContent,
        option.disabled,
      ]),
    ).toEqual([
      ["", "Toate", false],
      [technicalId, "TECHNICAL — Întreținere / Tehnic", false],
      [marketingId, "MARKETING — Marketing (Inactivă)", false],
      ["UNASSIGNED", "Neatribuită", false],
    ]);
    await toggle(control(page.container, "BP — Barrels Pub"));
    await setValue(select, marketingId);
    await settle();
    expect(select.value).toBe(marketingId);
    expect(select.options).toHaveLength(4);
    expect(mocks.listAdminDivisions).toHaveBeenCalledTimes(1);
    expect(mocks.getTaskReportAssignees).toHaveBeenCalledExactlyOnceWith(
      "header.current.signature",
    );
    expect(control<HTMLSelectElement>(page.container, "Executant").options).toHaveLength(2);
    expect(mocks.getTaskReport).not.toHaveBeenCalled();
    expect(page.container.textContent).not.toContain("Filtrarea pe divizie va fi disponibilă");
  });

  it("applies the specific Division only on Apply, resets pagination, and clears draft/applied on Reset", async () => {
    mocks.getTaskReport.mockImplementation((_token: string, query: { page: number }) =>
      Promise.resolve(preview({ page: query.page, total: 120 })),
    );
    const page = await mountPage();
    await generate(page);
    await dispatchClick(button(page.container, "Următor"));
    await settle();
    expect(page.container.textContent).toContain("Pagina 2 din 3");
    await setValue(control(page.container, "Cod task sau cerere"), "");
    await setValue(control(page.container, "Divizie responsabilă"), technicalId);
    expect(mocks.getTaskReport).toHaveBeenCalledTimes(2);
    expect(mocks.getTaskReport.mock.lastCall?.[1]).not.toHaveProperty("responsibleDivisionId");

    await dispatchClick(button(page.container, "Aplică filtre"));
    await settle();
    expect(mocks.getTaskReport).toHaveBeenLastCalledWith("header.current.signature", {
      blocked: "ALL",
      dateField: "createdAt",
      overdue: "ALL",
      page: 1,
      pageSize: 50,
      responsibleDivisionId: technicalId,
    });
    expect(page.container.textContent).toContain("Pagina 1 din 3");

    await dispatchClick(button(page.container, "Resetează"));
    await settle();
    expect(control<HTMLSelectElement>(page.container, "Divizie responsabilă").value).toBe("");
    expect(mocks.getTaskReport).toHaveBeenCalledTimes(3);
    expect(page.container.querySelector("tbody")).toBeNull();
  });

  it("exports the applied Division, never a newer draft, including inactive, UNASSIGNED, and Reset", async () => {
    stubDownload();
    const page = await mountPage();
    await setValue(control(page.container, "Divizie responsabilă"), technicalId);
    await dispatchClick(button(page.container, "Aplică filtre"));
    await settle();
    await setValue(control(page.container, "Divizie responsabilă"), marketingId);
    await dispatchClick(button(page.container, "Exportă Excel"));
    await settle();
    expect(mocks.getTaskReport).toHaveBeenCalledTimes(1);
    expect(mocks.getTaskReport.mock.lastCall?.[1].responsibleDivisionId).toBe(technicalId);
    expect(mocks.exportTaskReport).not.toHaveBeenCalled();
    expect(button(page.container, "Exportă Excel").disabled).toBe(true);
    expect(page.container.textContent).toContain("Filtrele au fost modificate");

    for (const divisionId of [marketingId, "UNASSIGNED"]) {
      await setValue(control(page.container, "Divizie responsabilă"), divisionId);
      await dispatchClick(button(page.container, "Aplică filtre"));
      await settle();
      expect(mocks.getTaskReport.mock.lastCall?.[1].responsibleDivisionId).toBe(divisionId);
      await dispatchClick(button(page.container, "Exportă Excel"));
      await settle();
      expect(mocks.exportTaskReport).toHaveBeenLastCalledWith("header.current.signature", {
        blocked: "ALL",
        dateField: "createdAt",
        overdue: "ALL",
        responsibleDivisionId: divisionId,
      });
    }
    expect(page.container.querySelector(".report-location-cell dd")?.textContent).toBe(
      "Neatribuită",
    );
    expect(
      page.container.querySelector(".report-card-summary > div:nth-child(2) dd")?.textContent,
    ).toBe("Neatribuită");

    await dispatchClick(button(page.container, "Resetează"));
    await settle();
    await dispatchClick(button(page.container, "Exportă Excel"));
    await settle();
    expect(mocks.exportTaskReport).toHaveBeenCalledTimes(2);
    expect(button(page.container, "Exportă Excel").disabled).toBe(true);
  });

  it.each([
    ["50000000-0000-4000-8000-000000000003", "DINING", "Sala de mese", "DINING — Sala de mese"],
    [marketingId, "MARKETING", "Marketing istoric", "MARKETING — Marketing istoric"],
    [null, null, null, "Neatribuită"],
    [technicalId, null, "Întreținere / Tehnic", "Divizie indisponibilă"],
    [technicalId, "TECHNICAL", null, "Divizie indisponibilă"],
  ])(
    "renders canonical Division %s inside Location and directly after Location on mobile",
    async (id, code, name, expected) => {
      mocks.getTaskReport.mockResolvedValue(
        preview({
          items: [
            {
              ...reportRow,
              responsibleDivisionId: id,
              responsibleDivisionCode: code,
              responsibleDivisionName: name,
            },
          ],
        }),
      );
      const page = await mountPage();
      await generate(page);
      const cells = page.container.querySelectorAll(".report-table tbody tr td");
      const locationCell = cells[2];
      if (!locationCell) throw new Error("Report Location cell is missing.");
      expect(page.container.querySelectorAll(".report-table th")).toHaveLength(9);
      expect(cells).toHaveLength(9);
      expect(locationCell.textContent).toContain("BP — Barrels Pub");
      expect(locationCell.querySelector("dt")?.textContent).toBe("Divizie responsabilă");
      expect(locationCell.querySelector("dd")?.textContent).toBe(expected);
      const summary = page.container.querySelector(".report-card-summary");
      expect(
        Array.from(summary?.querySelectorAll("dt") ?? []).map((label) => label.textContent),
      ).toEqual(["Locație", "Divizie responsabilă", "Executant", "Creat", "Termen"]);
      expect(summary?.querySelector("div:nth-child(2) dd")?.textContent).toBe(expected);
      expect(summary?.closest("details")).toBeNull();
      expect(locationCell.textContent).not.toContain("Inactivă");
      expect(locationCell.textContent).not.toContain("null");
      expect(locationCell.textContent).not.toContain("undefined");
    },
  );

  it("keeps zero results for a Location/Division intersection without broadening or resetting", async () => {
    stubDownload();
    const page = await mountPage();
    mocks.getTaskReport.mockResolvedValueOnce(preview({ items: [], total: 0 }));
    await toggle(control(page.container, "BP — Barrels Pub"));
    await setValue(control(page.container, "Divizie responsabilă"), marketingId);
    await dispatchClick(button(page.container, "Aplică filtre"));
    await settle();
    expect(page.container.textContent).toContain("Nu există rezultate pentru filtrele selectate.");
    expect(control<HTMLSelectElement>(page.container, "Divizie responsabilă").value).toBe(
      marketingId,
    );
    expect(mocks.getTaskReport).toHaveBeenCalledTimes(1);
    await dispatchClick(button(page.container, "Exportă Excel"));
    await settle();
    expect(mocks.exportTaskReport).toHaveBeenLastCalledWith("header.current.signature", {
      blocked: "ALL",
      dateField: "createdAt",
      overdue: "ALL",
      locationIds: [barrelsPubId],
      responsibleDivisionId: marketingId,
    });
  });

  it("keeps the default report usable on catalog failure without fake options or raw errors", async () => {
    mocks.listAdminDivisions.mockRejectedValueOnce(new Error("private catalog failure"));
    const page = await mountPage();
    const select = control<HTMLSelectElement>(page.container, "Divizie responsabilă");
    expect(select.disabled).toBe(false);
    expect(Array.from(select.options).map((option) => [option.value, option.textContent])).toEqual([
      ["", "Toate"],
      ["UNASSIGNED", "Neatribuită"],
    ]);
    expect(select.closest("label")?.textContent).toContain(
      "Catalogul diviziilor nu a putut fi încărcat",
    );
    expect(page.container.textContent).not.toContain("private catalog failure");
    expect(page.container.textContent).not.toContain("Rezultate:");
    await generate(page);
    expect(mocks.getTaskReport).toHaveBeenCalledTimes(1);
    expect(mocks.getTaskReport.mock.lastCall?.[1]).not.toHaveProperty("responsibleDivisionId");
  });

  it.each(["resolve", "reject"] as const)(
    "ignores stale catalog %s after a token change",
    async (outcome) => {
      const oldCatalog = deferred<AdminDivisionDto[]>();
      mocks.listAdminDivisions
        .mockReturnValueOnce(oldCatalog.promise)
        .mockResolvedValueOnce([marketingDivision]);
      const page = await mountPage();
      authState.token = "header.next.signature";
      await page.rerender(createElement(MemoryRouter, null, createElement(AdminReportsPage)));
      await settle();
      if (outcome === "resolve") oldCatalog.resolve([technicalDivision]);
      else oldCatalog.reject(new Error("stale error"));
      await settle();
      expect(mocks.listAdminDivisions).toHaveBeenLastCalledWith("header.next.signature");
      const select = control<HTMLSelectElement>(page.container, "Divizie responsabilă");
      expect(Array.from(select.options).map((option) => option.value)).toEqual([
        "",
        marketingId,
        "UNASSIGNED",
      ]);
      expect(select.disabled).toBe(false);
      expect(page.container.querySelector("#report-division-error")).toBeNull();
    },
  );

  it("ignores an unmounted catalog response when another report page is mounted", async () => {
    const oldCatalog = deferred<AdminDivisionDto[]>();
    mocks.listAdminDivisions
      .mockReturnValueOnce(oldCatalog.promise)
      .mockResolvedValueOnce([marketingDivision]);
    const oldPage = await mountPage();
    await oldPage.unmount();
    mounted = undefined;
    const page = await mountPage();
    oldCatalog.resolve([technicalDivision]);
    await settle();
    expect(oldPage.container.childElementCount).toBe(0);
    expect(
      Array.from(control<HTMLSelectElement>(page.container, "Divizie responsabilă").options).map(
        (option) => option.value,
      ),
    ).toEqual(["", marketingId, "UNASSIGNED"]);
  });

  it("preserves an applied UUID absent from a refreshed catalog without inventing its name", async () => {
    stubDownload();
    const page = await mountPage();
    await setValue(control(page.container, "Divizie responsabilă"), technicalId);
    await dispatchClick(button(page.container, "Aplică filtre"));
    await settle();
    mocks.listAdminDivisions.mockResolvedValueOnce([marketingDivision]);
    authState.token = "header.next.signature";
    await page.rerender(createElement(MemoryRouter, null, createElement(AdminReportsPage)));
    await settle();
    const select = control<HTMLSelectElement>(page.container, "Divizie responsabilă");
    expect(select.value).toBe(technicalId);
    expect(select.selectedOptions[0]?.textContent).toBe("Divizie indisponibilă");
    expect(select.selectedOptions[0]?.disabled).toBe(true);
    expect(select.textContent).not.toContain("TECHNICAL");
    await dispatchClick(button(page.container, "Exportă Excel"));
    await settle();
    expect(mocks.exportTaskReport).toHaveBeenLastCalledWith("header.next.signature", {
      blocked: "ALL",
      dateField: "createdAt",
      overdue: "ALL",
      responsibleDivisionId: technicalId,
    });
  });

  it.each([
    [400, "report_filters_invalid", "Raportul nu a putut fi încărcat"],
    [403, "report_scope_forbidden", "Nu ai permisiunea necesară"],
  ])(
    "preserves safe %s preview error handling without clearing the Division",
    async (status, stableCode, message) => {
      const page = await mountPage();
      mocks.getTaskReport.mockRejectedValueOnce(
        new ApiError("private backend details", status, stableCode),
      );
      await setValue(control(page.container, "Divizie responsabilă"), technicalId);
      await dispatchClick(button(page.container, "Aplică filtre"));
      await settle();
      expect(page.container.textContent).toContain(message);
      expect(page.container.textContent).not.toContain("private backend details");
      expect(control<HTMLSelectElement>(page.container, "Divizie responsabilă").value).toBe(
        technicalId,
      );
      expect(mocks.getTaskReport).toHaveBeenCalledTimes(1);
    },
  );

  it("renders filtered totals, Romania generation time, desktop rows, mobile cards, and details", async () => {
    const page = await mountPage();
    await generate(page);

    expect(mocks.getTaskReport).toHaveBeenCalledWith("header.current.signature", {
      blocked: "ALL",
      dateField: "createdAt",
      overdue: "ALL",
      codePrefix: "TASK-",
      page: 1,
      pageSize: 50,
    });
    expect(page.container.textContent).toContain("Rezultate: 1");
    expect(page.container.textContent).toContain("03.09.2026");
    expect(page.container.textContent).toContain("Europe/Bucharest");
    expect(page.container.querySelector(".report-results-wide")).not.toBeNull();
    expect(
      Array.from(page.container.querySelectorAll(".report-table th")).map((header) =>
        header.textContent?.trim(),
      ),
    ).toEqual([
      "Cod",
      "Titlu",
      "Locație",
      "Status",
      "Executant",
      "Creat",
      "Termen",
      "Întârziat",
      "Blocat",
    ]);
    expect(page.container.querySelector(".report-table")?.textContent).toContain("TASK-20");
    expect(page.container.querySelector(".report-mobile-cards")?.textContent).toContain("TASK-20");
    expect(page.container.querySelector(".report-mobile-cards")?.textContent).toContain(
      "Întârziat",
    );
    expect(page.container.querySelector(".report-mobile-cards")?.textContent).toContain("Blocat");
    expect(page.container.querySelector(".report-details")?.textContent).toContain("Motiv blocaj");
    expect(page.container.textContent).not.toContain("Filtru divizie");
  });

  it("shows loading, an empty result, and a safe retryable preview error", async () => {
    let resolveInitial: ((value: TaskReportPreviewDto) => void) | undefined;
    mocks.getTaskReport.mockReset().mockImplementationOnce(
      () =>
        new Promise<TaskReportPreviewDto>((resolve) => {
          resolveInitial = resolve;
        }),
    );
    mounted = await mountReact(createElement(MemoryRouter, null, createElement(AdminReportsPage)));
    await settle();
    await setValue(control(mounted.container, "De la"), "2026-09-01");
    await dispatchClick(button(mounted.container, "Aplică filtre"));
    expect(mounted.container.textContent).toContain("Se încarcă raportul");
    resolveInitial?.(preview({ items: [], total: 0 }));
    await settle();
    expect(mounted.container.textContent).toContain(
      "Nu există rezultate pentru filtrele selectate.",
    );
    expect(mounted.container.querySelector('[aria-label="Paginare raport"]')).toBeNull();

    mocks.getTaskReport.mockRejectedValueOnce(new Error("SQL details must stay hidden"));
    await dispatchClick(button(mounted.container, "Aplică filtre"));
    await settle();
    expect(mounted.container.textContent).toContain("Raportul nu a putut fi încărcat");
    expect(mounted.container.textContent).not.toContain("SQL details");
    expect(button(mounted.container, "Încearcă din nou")).toBeTruthy();
  });

  it("keeps draft edits local, applies every filter at page one, and preserves inactive historical options", async () => {
    const page = await mountPage();
    expect(page.container.textContent).toContain("Executant Istoric — Inactiv");
    expect(page.container.textContent).toContain("CP — Corner PubInactivă");
    expect(page.container.textContent).not.toContain("RN — Restaurant Nava");

    await setValue(control(page.container, "Câmp dată"), "dueAt");
    await setValue(control(page.container, "De la"), "2026-08-01");
    await setValue(control(page.container, "Până la"), "2026-09-03");
    await toggle(control(page.container, "BP — Barrels Pub"));
    await toggle(control(page.container, "Atribuit"));
    await toggle(control(page.container, "În lucru"));
    await setValue(control(page.container, "Executant"), reportRow.assigneeId);
    await setValue(control(page.container, "Întârziere"), "OVERDUE");
    await setValue(control(page.container, "Blocaj"), "NOT_BLOCKED");
    await setValue(control(page.container, "Cod task sau cerere"), " TASK- ");

    expect(mocks.getTaskReport).not.toHaveBeenCalled();
    await dispatchClick(button(page.container, "Aplică filtre"));
    await settle();

    expect(mocks.getTaskReport).toHaveBeenLastCalledWith("header.current.signature", {
      assigneeId: reportRow.assigneeId,
      blocked: "NOT_BLOCKED",
      codePrefix: "TASK-",
      dateField: "dueAt",
      from: "2026-08-01",
      locationIds: [barrelsPubId],
      overdue: "OVERDUE",
      page: 1,
      pageSize: 50,
      statuses: ["ASSIGNED", "IN_PROGRESS"],
      to: "2026-09-03",
    });
  });

  it("prevents an inverted date range and Reset restores defaults without requesting results", async () => {
    const page = await mountPage();
    await setValue(control(page.container, "De la"), "2026-09-04");
    await setValue(control(page.container, "Până la"), "2026-09-03");
    await dispatchClick(button(page.container, "Aplică filtre"));
    await settle();

    expect(page.container.textContent).toContain(
      "Data de început nu poate fi după data de sfârșit.",
    );
    expect(mocks.getTaskReport).not.toHaveBeenCalled();

    await dispatchClick(button(page.container, "Resetează"));
    await settle();
    expect(control<HTMLInputElement>(page.container, "De la").value).toBe("");
    expect(mocks.getTaskReport).not.toHaveBeenCalled();
  });

  it("uses the applied filter snapshot for pagination while newer draft edits remain unapplied", async () => {
    mocks.getTaskReport.mockImplementation((_token: string, query: { page: number }) =>
      Promise.resolve(preview({ page: query.page, total: 120 })),
    );
    const page = await mountPage();
    await setValue(control(page.container, "Cod task sau cerere"), "TASK-A");
    await dispatchClick(button(page.container, "Aplică filtre"));
    await settle();
    expect(button(page.container, "Anterior").disabled).toBe(true);
    await setValue(control(page.container, "Cod task sau cerere"), "TASK-B");
    await dispatchClick(button(page.container, "Următor"));
    await settle();

    expect(mocks.getTaskReport).toHaveBeenLastCalledWith("header.current.signature", {
      blocked: "ALL",
      codePrefix: "TASK-A",
      dateField: "createdAt",
      overdue: "ALL",
      page: 2,
      pageSize: 50,
    });
    expect(page.container.textContent).toContain("Pagina 2 din 3");
    expect(button(page.container, "Anterior").disabled).toBe(false);
    await dispatchClick(button(page.container, "Următor"));
    await settle();
    expect(page.container.textContent).toContain("Pagina 3 din 3");
    expect(button(page.container, "Următor").disabled).toBe(true);
  });

  it("exports only applied filters, triggers a Blob download, revokes the URL, and blocks duplicates", async () => {
    let resolveExport: ((value: { blob: Blob; filename: string }) => void) | undefined;
    mocks.exportTaskReport.mockReset().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveExport = resolve;
        }),
    );
    const createObjectURL = vi.fn().mockReturnValue("blob:report");
    const revokeObjectURL = vi.fn();
    const NativeUrl = URL;
    class TestUrl extends NativeUrl {}
    Object.assign(TestUrl, { createObjectURL, revokeObjectURL });
    vi.stubGlobal("URL", TestUrl);
    let clickedFilename = "";
    const anchorClick = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function captureDownload(this: HTMLAnchorElement) {
        clickedFilename = this.download;
      });
    const page = await mountPage();
    await setValue(control(page.container, "Cod task sau cerere"), "APPLIED");
    await dispatchClick(button(page.container, "Aplică filtre"));
    await settle();
    await setValue(control(page.container, "Cod task sau cerere"), "UNAPPLIED");
    expect(mocks.exportTaskReport).not.toHaveBeenCalled();
    expect(button(page.container, "Exportă Excel").disabled).toBe(true);
    await dispatchClick(button(page.container, "Exportă Excel"));
    expect(mocks.exportTaskReport).not.toHaveBeenCalled();
    await setValue(control(page.container, "Cod task sau cerere"), "APPLIED");

    await dispatchClick(button(page.container, "Exportă Excel"));
    expect(button(page.container, "Se generează...").disabled).toBe(true);
    await dispatchClick(button(page.container, "Se generează..."));
    expect(mocks.exportTaskReport).toHaveBeenCalledTimes(1);
    expect(mocks.exportTaskReport).toHaveBeenCalledWith("header.current.signature", {
      blocked: "ALL",
      codePrefix: "APPLIED",
      dateField: "createdAt",
      overdue: "ALL",
    });

    resolveExport?.({ blob: new Blob(["xlsx"]), filename: "report.xlsx" });
    await settle();
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);
    expect(clickedFilename).toBe("report.xlsx");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:report");
    expect(button(page.container, "Exportă Excel").disabled).toBe(false);
  });

  it("maps oversized, forbidden, and generic export failures to safe Romanian messages", async () => {
    const page = await mountPage();
    await generate(page);
    mocks.exportTaskReport.mockRejectedValueOnce(
      new ApiError("raw", 422, "report_export_too_large"),
    );
    await dispatchClick(button(page.container, "Exportă Excel"));
    await settle();
    expect(page.container.textContent).toContain("Raportul conține prea multe rezultate");

    mocks.exportTaskReport.mockRejectedValueOnce(new ApiError("raw", 403, "reports_forbidden"));
    await dispatchClick(button(page.container, "Exportă Excel"));
    await settle();
    expect(page.container.textContent).toContain("Nu ai permisiunea necesară");

    mocks.exportTaskReport.mockRejectedValueOnce(new Error("technical details"));
    await dispatchClick(button(page.container, "Exportă Excel"));
    await settle();
    expect(page.container.textContent).toContain("Exportul Excel nu a putut fi generat");
    expect(page.container.textContent).not.toContain("technical details");
  });

  it("opens the seven AI Analytics sections from both reports and separates masked from published values", async () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addListener() {}, removeListener() {},
      addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false })));
    mocks.getAiHelpCatalog.mockResolvedValue({
      screen: "other", generationEnabled: true, suggestions: [], guides: [], version: "ro-test", contextVersion: "a".repeat(64),
      features: { quality: true },
    });
    const masked: AiHelpAnalytics = {
      days: 7, cutoff: "2026-12-12", generationEnabled: true, limits: { dayNanos: 5e9, monthNanos: 20e9 },
      requests: null, feedback: null, reasons: null, categories: null, outcomes: null, routes: null, latency: null,
      consumption: { settledNanos: null, outstandingNanos: null, inputTokens: null, outputTokens: null },
    };
    const published: AiHelpAnalytics = {
      ...masked, days: 30, requests: 140,
      feedback: { offered: [125, 149], positive: [50, 74], negative: [25, 49] },
      reasons: { incorrect: [25, 49] }, categories: { app: 90, tasks: 50 }, outcomes: { complete: 120, clarify: 20 },
      routes: { local: 125, gpt: 15 }, latency: { sample: 140, median: "0–2 s", p95: "5–10 s" },
      consumption: { settledNanos: [4_000_000, 6_000_000], outstandingNanos: null,
        inputTokens: [500_000, 500_999], outputTokens: [100_000, 100_999] },
    };
    mocks.getAiHelpAnalytics.mockImplementation(async (_token, days) => days === 30 ? published : masked);
    mounted = await mountReact(
      createElement(MemoryRouter, { initialEntries: ["/admin/reports"] }, createElement(App)),
    );
    await settle();
    const link = () => [...mounted!.container.querySelectorAll("a")].find(item => item.textContent === "Statistici AI")!;
    expect(link().getAttribute("href")).toBe("/admin/ai-analytics");
    await dispatchClick(button(mounted.container, "Cereri"));
    await settle();
    expect(link().getAttribute("href")).toBe("/admin/ai-analytics");
    await dispatchClick(link());
    await settle();
    const page = mounted.container.querySelector(".ai-analytics")!;
    const cells = () => [...page.querySelectorAll("dd")].map(item => item.textContent);
    expect(page.querySelectorAll(".ant-card")).toHaveLength(7);
    expect(page.querySelector("time")?.getAttribute("datetime")).toBe("2026-12-12T00:00:00Z");
    expect(page.textContent).toMatch(/5\s*[-–—]\s*11 decembrie 2026/);
    expect(page.textContent).toContain("regulile de confidențialitate");
    expect(cells()).toContain("Date insuficiente");
    expect(cells()).not.toContain("0");
    await dispatchClick(page.querySelector('input[type="radio"][value="30"]')!);
    await settle();
    expect(mocks.getAiHelpAnalytics).toHaveBeenLastCalledWith(authState.token, 30, expect.any(AbortSignal));
    expect(page.textContent).toContain("12 noiembrie");
    expect(page.querySelectorAll(".ant-card")).toHaveLength(7);
    expect(cells()).toEqual(expect.arrayContaining(["140", "Date insuficiente", "0–2 s", "5–10 s"]));
    expect(page.textContent).toContain("Tokeni de intrare decontați");
    expect(page.textContent).toContain("Tokeni de ieșire decontați");
    expect(cells()).not.toContain("0");
  });

  it("keeps AI Analytics out of reach for direct non-Executive navigation", async () => {
    authState.principal.roles = ["LOCATION_MANAGER"];
    mounted = await mountReact(
      createElement(MemoryRouter, { initialEntries: ["/admin/ai-analytics"] }, createElement(App)),
    );
    await settle();
    expect(mounted.container.textContent).toContain("Home route marker");
    expect(mounted.container.querySelector(".ai-analytics")).toBeNull();
    expect(mocks.getAiHelpAnalytics).not.toHaveBeenCalled();
    expect(mocks.getAiHelpCatalog).not.toHaveBeenCalled();
  });

  it("allows the Executive route and redirects direct non-Executive navigation through the current guard", async () => {
    mounted = await mountReact(
      createElement(MemoryRouter, { initialEntries: ["/admin/reports"] }, createElement(App)),
    );
    await settle();
    expect(mounted.container.textContent).toContain("Raport taskuri");
    await mounted.unmount();
    mounted = undefined;

    authState.principal.roles = ["STAFF"];
    mounted = await mountReact(
      createElement(MemoryRouter, { initialEntries: ["/admin/reports"] }, createElement(App)),
    );
    await settle();
    expect(mounted.container.textContent).toContain("Home route marker");
    expect(mounted.container.textContent).not.toContain("Raport taskuri");
  });
});
