// @vitest-environment jsdom

import type {
  AdminLocationDto,
  AuthPrincipal,
  TaskReportPreviewDto,
  TaskReportRowDto,
} from "@barrels/contracts";
import { createElement } from "react";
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
  getTaskReportAssignees: vi.fn(),
  listAdminLocations: vi.fn(),
}));

const authState = vi.hoisted(() => ({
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
    token: "header.current.signature",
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
    for (const mock of Object.values(mocks)) mock.mockReset();
    mocks.listAdminLocations.mockResolvedValue(locations);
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
  });

  async function mountPage(): Promise<MountedReact> {
    mounted = await mountReact(createElement(MemoryRouter, null, createElement(AdminReportsPage)));
    await settle();
    return mounted;
  }

  it("loads the default preview and renders totals, Romania generation time, desktop rows, mobile cards, and details", async () => {
    const page = await mountPage();

    expect(mocks.getTaskReport).toHaveBeenCalledWith("header.current.signature", {
      blocked: "ALL",
      dateField: "createdAt",
      overdue: "ALL",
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
    expect(mounted.container.textContent).toContain("Se încarcă raportul");
    resolveInitial?.(preview({ items: [], total: 0 }));
    await settle();
    expect(mounted.container.textContent).toContain("Nu există taskuri pentru filtrele selectate.");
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

    expect(mocks.getTaskReport).toHaveBeenCalledTimes(1);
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

  it("prevents an inverted date range and Reset restores and requests the defaults", async () => {
    const page = await mountPage();
    await setValue(control(page.container, "De la"), "2026-09-04");
    await setValue(control(page.container, "Până la"), "2026-09-03");
    await dispatchClick(button(page.container, "Aplică filtre"));
    await settle();

    expect(page.container.textContent).toContain(
      "Data de început nu poate fi după data de sfârșit.",
    );
    expect(mocks.getTaskReport).toHaveBeenCalledTimes(1);

    await dispatchClick(button(page.container, "Resetează"));
    await settle();
    expect(control<HTMLInputElement>(page.container, "De la").value).toBe("");
    expect(mocks.getTaskReport).toHaveBeenLastCalledWith("header.current.signature", {
      blocked: "ALL",
      dateField: "createdAt",
      overdue: "ALL",
      page: 1,
      pageSize: 50,
    });
  });

  it("uses the applied filter snapshot for pagination while newer draft edits remain unapplied", async () => {
    mocks.getTaskReport.mockImplementation((_token: string, query: { page: number }) =>
      Promise.resolve(preview({ page: query.page, total: 120 })),
    );
    const page = await mountPage();
    expect(button(page.container, "Anterior").disabled).toBe(true);
    await setValue(control(page.container, "Cod task sau cerere"), "TASK-A");
    await dispatchClick(button(page.container, "Aplică filtre"));
    await settle();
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
