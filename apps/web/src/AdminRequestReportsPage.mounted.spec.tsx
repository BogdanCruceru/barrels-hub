// @vitest-environment jsdom
import { MemoryRouter } from "react-router-dom";
import type { RequestReportPage, RequestReportRow } from "@barrels/contracts";
import { workRequestStatuses } from "@barrels/contracts";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminReportsPage } from "./AdminReportsPage";
import { ApiError } from "./api";
import { requestKindLabels, requestStatusLabels } from "./request-labels";
import {
  dispatchClick,
  dispatchEventInAct,
  enableReactActEnvironment,
  flushReact,
  mountReact,
  type MountedReact,
} from "./test/mounted-react";

const mocks = vi.hoisted(() => ({
  getRequestReport: vi.fn(),
  getRequestReporters: vi.fn(),
  exportRequestReport: vi.fn(),
  listAdminLocations: vi.fn(),
  listAdminDivisions: vi.fn(),
  listAdminUsers: vi.fn(),
  getTaskReport: vi.fn(),
  getTaskReportAssignees: vi.fn(),
}));
vi.mock("./api", async (original) => ({ ...(await original<typeof import("./api")>()), ...mocks }));
vi.mock("./auth", () => ({
  useAuth: () => ({
    token: "test-token",
    principal: {
      roles: ["EXECUTIVE_MANAGER"],
      locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01", "90000000-0000-4000-8000-000000000002"],
    },
  }),
}));
const location = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const newLocation = "90000000-0000-4000-8000-000000000002";
const division = "20000000-0000-4000-8000-000000000001";
function row(code: string): RequestReportRow {
  return {
    id: code,
    code,
    type: "APPROVAL_REQUEST",
    status: "REJECTED",
    title: "Aprobare istorică",
    description: "Descriere",
    createdAt: "2026-03-29T10:00:00.000Z",
    updatedAt: "2026-03-29T10:00:00.000Z",
    reporterId: "reporter",
    reporterName: "Reporter istoric",
    locationId: location,
    locationCode: "BP",
    locationName: "Barrels Pub",
    assignedTaskId: null,
    assignedTaskCode: null,
    assignedTaskResponsibleDivisionId: null,
    assignedTaskResponsibleDivisionCode: null,
    assignedTaskResponsibleDivisionName: null,
    assignedTaskStatus: null,
    assignedTaskAssigneeId: null,
    assignedTaskAssigneeName: null,
    assignedTaskCreatedAt: null,
    assignmentProposalStatus: null,
    linked: true,
    sourceTaskId: "task",
    sourceTaskCode: "BT-1",
    sourceTaskResponsibleDivisionId: null,
    sourceTaskResponsibleDivisionCode: null,
    sourceTaskResponsibleDivisionName: null,
    approvalAuthorityType: "DIVISION",
    approvalDivisionId: division,
    approvalDivisionCode: "OLD",
    approvalDivisionName: "Divizie inactivă",
    requestedDecision: "Ce trebuie aprobat",
    blocksCompletion: true,
    decision: "REJECTED",
    decisionActorId: null,
    decisionActorName: null,
    decisionAt: null,
    decisionReason: null,
    fulfillmentDivisionId: division,
    fulfillmentDivisionCode: "OLD",
    fulfillmentDivisionName: "Divizie inactivă",
    fulfillmentTaskId: "ft",
    fulfillmentTaskCode: "BT-2",
    fulfillmentTaskStatus: "ADMIN_CLOSED",
    fulfillmentTaskManagerDecision: "CLOSED",
    fulfillmentState: "ADMIN_CLOSED",
    supersedesApprovalId: null,
    supersedesApprovalCode: null,
    supersededByApprovalId: "next",
    supersededByApprovalCode: "REQ-next",
    isSuperseded: true,
    expectedBenefit: null,
  };
}
function result(code = "REQ-current", total = 1): RequestReportPage {
  return {
    items: total ? [row(code)] : [],
    total,
    page: 1,
    pageSize: 50,
    generatedAt: "2026-03-29T10:00:00.000Z",
    timezone: "Europe/Bucharest",
    normalizedFilters: {
      createdFrom: null,
      createdTo: null,
      locationIds: [],
      requestType: "ALL",
      requestStatus: "ALL",
      reporterId: null,
      approvalLinkage: "ALL",
      sourceTaskCode: null,
      approvalAuthorityType: "ALL",
      approvalDivisionId: null,
      fulfillmentDivisionId: null,
      fulfillmentState: "ALL",
    },
  };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
let mounted: MountedReact | undefined;
let restore: () => void;
function button(text: string) {
  const el = [...mounted!.container.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === text,
  );
  if (!el) throw new Error(`Missing ${text}`);
  return el;
}
function control(text: string): HTMLInputElement | HTMLSelectElement {
  const label = [...mounted!.container.querySelectorAll("label")].find(
    (l) => l.firstChild?.textContent === text,
  );
  const input = label?.querySelector("input,select");
  if (!(input instanceof HTMLInputElement || input instanceof HTMLSelectElement))
    throw new Error(`Missing ${text}`);
  return input;
}
async function set(text: string, value: string) {
  const el = control(text);
  Object.getOwnPropertyDescriptor(
    el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype,
    "value",
  )?.set?.call(el, value);
  await dispatchEventInAct(
    el,
    new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }),
  );
}
function locationCheckbox(label = "BP — Barrels Pub") {
  const checkbox = mounted!.container.querySelector(
    `.report-location-grid input[aria-label="${label}"]`,
  );
  if (!(checkbox instanceof HTMLInputElement)) throw new Error(`Missing location ${label}`);
  return checkbox;
}
async function settle() {
  for (let i = 0; i < 5; i++) await flushReact();
}
async function open() {
  mounted = await mountReact(<MemoryRouter><AdminReportsPage /></MemoryRouter>);
  await settle();
  await dispatchClick(button("Cereri"));
  await settle();
}
async function generate() {
  await set("Tip", "APPROVAL_REQUEST");
  await dispatchClick(button("Aplică filtre"));
  await settle();
}
beforeEach(() => {
  restore = enableReactActEnvironment();
  vi.clearAllMocks();
  mocks.getRequestReport.mockResolvedValue(result());
  mocks.getRequestReporters.mockResolvedValue([
    { id: "10000000-0000-4000-8000-000000000001", displayName: "Reporter istoric" },
  ]);
  mocks.listAdminLocations.mockResolvedValue([
    { id: location, code: "BP", name: "Barrels Pub", active: false },
  ]);
  mocks.listAdminDivisions.mockResolvedValue([
    { id: division, code: "OLD", name: "Divizie inactivă", active: false },
  ]);
  mocks.getTaskReport.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 50 });
  mocks.getTaskReportAssignees.mockResolvedValue([]);
  mocks.exportRequestReport.mockResolvedValue({
    blob: new Blob(["PK"]),
    filename: "barrel-hub-requests.xlsx",
  });
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  restore();
  vi.restoreAllMocks();
});
describe("Request Reporting mounted UI", () => {
  it("keeps the active report switcher in either header and Export after Apply/Reset", async () => {
    mounted = await mountReact(<MemoryRouter><AdminReportsPage /></MemoryRouter>);
    await settle();
    for (const active of ["Taskuri", "Cereri", "Taskuri"]) {
      await dispatchClick(button(active));
      await settle();
      const tabs = mounted.container.querySelectorAll(
        ".report-page-heading .report-header-actions [role=tab]",
      );
      expect([...tabs].map((tab) => tab.textContent?.trim())).toEqual(["Taskuri", "Cereri"]);
      expect([...tabs].map((tab) => tab.getAttribute("aria-selected"))).toEqual(
        active === "Taskuri" ? ["true", "false"] : ["false", "true"],
      );
      expect(mounted.container.querySelectorAll("[role=tablist]")).toHaveLength(1);
      expect(
        [...mounted.container.querySelectorAll("form .report-filter-actions button")].map((b) =>
          b.textContent?.trim(),
        ),
      ).toEqual(["Aplică filtre", "Resetează", "Exportă Excel"]);
      expect(button("Aplică filtre").className).toBe("primary compact");
      expect(button("Resetează").className).toBe("secondary compact");
      expect(button("Exportă Excel").className).toBe("secondary compact");
      expect(button("Exportă Excel").disabled).toBe(true);
      expect(mounted.container.querySelector(".section-heading h2")?.textContent).toBe(
        active === "Taskuri" ? "Raport taskuri" : "Raport cereri",
      );
    }
    expect(mocks.getTaskReport).not.toHaveBeenCalled();
    expect(mocks.getRequestReport).not.toHaveBeenCalled();
  });

  it("selects multiple dynamic locations with checkboxes and keeps empty selection as all authorized", async () => {
    mocks.listAdminLocations.mockResolvedValue([
      { id: location, code: "BP", name: "Barrels Pub", active: false },
      { id: newLocation, code: "NOU", name: "Locație dinamică", active: true },
      {
        id: "90000000-0000-4000-8000-000000000003",
        code: "EXT",
        name: "În afara ariei",
        active: true,
      },
    ]);
    await open();
    expect(mounted!.container.querySelector("select[multiple]")).toBeNull();
    expect(
      mounted!.container.querySelectorAll(".report-location-grid input[type=checkbox]"),
    ).toHaveLength(2);
    expect(mounted!.container.textContent).not.toContain("În afara ariei");
    expect(locationCheckbox().closest("label")?.textContent).toContain("Inactivă");
    await dispatchClick(locationCheckbox());
    await dispatchClick(locationCheckbox("NOU — Locație dinamică"));
    expect(locationCheckbox().checked).toBe(true);
    expect(locationCheckbox("NOU — Locație dinamică").checked).toBe(true);
    expect(mocks.getRequestReport).not.toHaveBeenCalled();
    await dispatchClick(button("Aplică filtre"));
    await settle();
    expect(mocks.getRequestReport.mock.lastCall?.[1].locationIds).toEqual([location, newLocation]);
    expect(button("Exportă Excel").disabled).toBe(false);
    await dispatchClick(locationCheckbox());
    expect(button("Exportă Excel").disabled).toBe(true);
    await dispatchClick(button("Aplică filtre"));
    await settle();
    expect(mocks.getRequestReport.mock.lastCall?.[1].locationIds).toEqual([newLocation]);
    await dispatchClick(locationCheckbox("NOU — Locație dinamică"));
    await dispatchClick(button("Aplică filtre"));
    expect(mocks.getRequestReport).toHaveBeenCalledTimes(2);
    await set("Tip", "SUGGESTION");
    await dispatchClick(button("Aplică filtre"));
    await settle();
    expect(mocks.getRequestReport.mock.lastCall?.[1].locationIds).toBeUndefined();
    expect(mocks.getRequestReport.mock.lastCall?.[1].requestType).toBe("SUGGESTION");
    await dispatchClick(button("Resetează"));
    expect(button("Exportă Excel").disabled).toBe(true);
    expect(
      [
        ...mounted!.container.querySelectorAll<HTMLInputElement>(".report-location-grid input"),
      ].every((c) => !c.checked),
    ).toBe(true);
  });

  it.each([
    ["NEW", "Nouă"],
    ["AWAITING_TRIAGE", "În așteptarea triajului"],
    ["IN_PROGRESS", "În rezolvare"],
    ["APPROVED", "Aprobată"],
    ["REJECTED", "Respinsă"],
    ["CLOSED", "Închisă"],
  ] as const)(
    "shows canonical Romanian status %s while sending its enum",
    async (status, label) => {
      const report = result();
      report.items[0]!.status = status;
      mocks.getRequestReport.mockResolvedValue(report);
      await open();
      const options = [...(control("Status cerere") as HTMLSelectElement).options];
      expect(options.slice(1).map((o) => [o.value, o.textContent])).toEqual(
        workRequestStatuses.map((s) => [s, requestStatusLabels[s]]),
      );
      expect(options.find((o) => o.value === status)?.textContent).toBe(label);
      expect(
        [...(control("Tip") as HTMLSelectElement).options]
          .slice(1)
          .map((o) => [o.value, o.textContent]),
      ).toEqual(Object.entries(requestKindLabels));
      await set("Status cerere", status);
      await dispatchClick(button("Aplică filtre"));
      await settle();
      expect(mocks.getRequestReport.mock.lastCall?.[1].requestStatus).toBe(status);
      expect(mounted!.container.querySelector("tbody tr td:nth-child(3)")?.textContent).toBe(label);
      expect(
        mounted!.container.querySelector(".report-mobile-cards strong")?.textContent,
      ).toContain(label);
    },
  );

  it.each([
    ["REJECTED", "Respinsă"],
    ["APPROVED", "Aprobată"],
    ["ACCEPTED", "Acceptată"],
  ] as const)(
    "expands desktop/mobile details with canonical %s decision text",
    async (decision, label) => {
      const report = result();
      report.items[0]!.decision = decision;
      report.items[0]!.status = decision;
      mocks.getRequestReport.mockResolvedValue(report);
      await open();
      await set("Status cerere", decision);
      await dispatchClick(button("Aplică filtre"));
      await settle();
      expect(mocks.getRequestReport.mock.lastCall?.[1].requestStatus).toBe(decision);
      expect(mounted!.container.querySelector("tbody tr td:nth-child(3)")?.textContent).toBe(label);
      const details = mounted!.container.querySelectorAll<HTMLDetailsElement>(
        ".report-table-wrap details, .report-mobile-cards details",
      );
      expect(details).toHaveLength(2);
      for (const detail of details) {
        expect(detail.open).toBe(false);
        await dispatchClick(detail.querySelector("summary")!);
        expect(detail.open).toBe(true);
        const term = [...detail.querySelectorAll("dt")].find((dt) => dt.textContent === "Decizie");
        expect(term?.nextElementSibling?.textContent).toBe(label);
        expect(detail.textContent).not.toContain(decision);
        expect(detail.textContent).not.toContain("ADMIN_CLOSED");
        expect(detail.textContent).not.toContain("CLOSED");
        expect(detail.textContent).toContain("Închis administrativ");
      }
    },
  );

  it("reuses existing linked Task and proposal labels and omits an absent Request decision", async () => {
    const report = result();
    Object.assign(report.items[0]!, {
      decision: null,
      status: "IN_PROGRESS",
      assignedTaskStatus: "IN_PROGRESS",
      assignmentProposalStatus: "REJECTED",
      fulfillmentTaskManagerDecision: "REOPENED",
    });
    mocks.getRequestReport.mockResolvedValue(report);
    await open();
    await generate();
    const detail = mounted!.container.querySelector<HTMLDetailsElement>(
      ".report-table-wrap details",
    )!;
    await dispatchClick(detail.querySelector("summary")!);
    expect(detail.open).toBe(true);
    const fields = Object.fromEntries(
      [...detail.querySelectorAll("dt")].map((dt) => [
        dt.textContent,
        dt.nextElementSibling?.textContent,
      ]),
    );
    expect(fields).toMatchObject({
      "Status Task atribuit": "În lucru",
      "Status propunere": "Respinsă",
      "Status Task fulfillment": "Închis administrativ",
      "Decizie manager fulfillment": "Redeschis",
    });
    expect(fields).not.toHaveProperty("Decizie");
    expect(detail.textContent).not.toMatch(/IN_PROGRESS|REJECTED|ADMIN_CLOSED|REOPENED/);
    expect(mounted!.container.querySelector("tbody tr td:nth-child(3)")?.textContent).toBe(
      "În rezolvare",
    );
  });

  it("consumes only scoped reporter DTOs, retaining historical names and clearing selection on location change", async () => {
    const historical = {
      id: "10000000-0000-4000-8000-000000000001",
      displayName: "Reporter istoric",
    };
    const current = { id: "10000000-0000-4000-8000-000000000002", displayName: "Reporter curent" };
    mocks.getRequestReporters.mockResolvedValue([historical, current]);
    mocks.listAdminUsers.mockResolvedValue([{ id: "non-reporter", displayName: "Fără cereri" }]);
    await open();
    expect(mocks.getRequestReporters).toHaveBeenLastCalledWith("test-token", {
      locationIds: undefined,
    });
    expect(
      [...(control("Raportat de") as HTMLSelectElement).options].map((o) => [
        o.value,
        o.textContent,
      ]),
    ).toEqual([
      ["", "Toți"],
      [historical.id, historical.displayName],
      [current.id, current.displayName],
    ]);
    expect(control("Raportat de").textContent).not.toContain(historical.id);
    await set("Raportat de", historical.id);
    await dispatchClick(button("Aplică filtre"));
    await settle();
    expect(mocks.getRequestReport.mock.lastCall?.[1].reporterId).toBe(historical.id);
    mocks.getRequestReporters.mockResolvedValueOnce([historical]);
    await dispatchClick(locationCheckbox());
    await settle();
    expect(mocks.getRequestReporters).toHaveBeenLastCalledWith("test-token", {
      locationIds: [location],
    });
    expect(control("Raportat de").value).toBe("");
    expect(control("Raportat de").textContent).toBe("ToțiReporter istoric");
    expect(mocks.listAdminUsers).not.toHaveBeenCalled();
  });

  it("uses shared filter cards, responsive grids and contained results with navigation clearance", async () => {
    await open();
    const form = mounted!.container.querySelector(".reports-page form.report-filters")!;
    expect(form.querySelector(".section-heading .eyebrow")?.textContent).toBe("FILTRARE");
    expect(form.querySelector(".report-timezone-help")?.textContent).toContain("Europe/Bucharest");
    const locations = form.querySelector(".access-fieldset.report-location-fieldset")!;
    expect(locations.parentElement).toBe(form);
    expect(locations.querySelector(".choice-grid.report-location-grid")).not.toBeNull();
    await set("Tip", "APPROVAL_REQUEST");
    await set("Legătură aprobare", "LINKED");
    expect(form.querySelector(".access-fieldset.report-advanced-grid legend")?.textContent).toBe(
      "Filtre aprobări legate de Task",
    );
    await dispatchClick(button("Aplică filtre"));
    await settle();
    expect(mounted!.container.querySelector(".report-table-wrap > .report-table")).not.toBeNull();
    const css = readFileSync("src/styles.css", "utf8");
    expect(css).toMatch(/\.report-tabs\s*\{[^}]*border-radius:[^}]*background:/s);
    expect(css).toMatch(/\.report-tabs \[aria-selected="true"\]\s*\{[^}]*background:\s*#efb367/s);
    expect(css).toContain('.report-tabs [role="tab"]:focus-visible');
    expect(css).toMatch(/\.report-header-actions\s*\{[^}]*margin-left:\s*auto/s);
    expect(css).toMatch(
      /@media \(min-width: 720px\)[\s\S]*\.report-primary-filters\s*\{[^}]*grid-template-columns:/,
    );
    expect(css).toMatch(
      /@media \(max-width: 719px\)[\s\S]*\.report-header-actions,[\s\S]*\.report-filter-actions button\s*\{\s*width: 100%/,
    );
    expect(css).toMatch(/\.report-table-wrap\s*\{[^}]*max-width:\s*100%[^}]*overflow-x:\s*auto/s);
    expect(css).toMatch(
      /\.reports-page\s*\{[^}]*padding-bottom:\s*calc\(100px \+ env\(safe-area-inset-bottom\)\)/s,
    );
  });

  it.each(["location", "date", "division"])(
    "applies a %s filter and Reset clears the whole generated report",
    async (kind) => {
      await open();
      if (kind === "location") await dispatchClick(locationCheckbox());
      if (kind === "date") await set("Creat de la", "2026-09-01");
      if (kind === "division") {
        await set("Tip", "APPROVAL_REQUEST");
        await set("Legătură aprobare", "LINKED");
        await set("Divizie aprobare", division);
      }
      expect(mocks.getRequestReport).not.toHaveBeenCalled();
      await dispatchClick(button("Aplică filtre"));
      await settle();
      expect(mocks.getRequestReport).toHaveBeenCalledOnce();
      expect(mocks.getRequestReport.mock.lastCall?.[1]).toMatchObject(
        kind === "location"
          ? { locationIds: [location] }
          : kind === "date"
            ? { createdFrom: "2026-09-01" }
            : { approvalDivisionId: division },
      );
      expect(mounted!.container.textContent).toContain("REQ-current");
      expect(mounted!.container.textContent).toContain("Rezultate: 1");
      expect(mounted!.container.textContent).toContain("Generat la");
      expect(button("Exportă Excel").disabled).toBe(false);
      await dispatchClick(button("Resetează"));
      await settle();
      expect(control("Tip").value).toBe("ALL");
      expect(control("Creat de la").value).toBe("");
      expect(locationCheckbox().checked).toBe(false);
      expect(mounted!.container.querySelector("tbody")).toBeNull();
      expect(mounted!.container.textContent).not.toContain("Rezultate:");
      expect(mounted!.container.textContent).not.toContain("Generat la");
      expect(button("Exportă Excel").disabled).toBe(true);
      expect(mocks.getRequestReport).toHaveBeenCalledOnce();
    },
  );
  it("Reset ignores a pending result and does not reload unfiltered data", async () => {
    const pending = deferred<RequestReportPage>();
    mocks.getRequestReport.mockReturnValueOnce(pending.promise);
    await open();
    await generate();
    await dispatchClick(button("Resetează"));
    pending.resolve(result("REQ-late"));
    await settle();
    expect(mounted!.container.textContent).not.toContain("REQ-late");
    expect(mounted!.container.textContent).not.toContain("Generat la");
    expect(mocks.getRequestReport).toHaveBeenCalledOnce();
    expect(button("Exportă Excel").disabled).toBe(true);
  });
  it("both tabs start without results; a filtered request renders compact desktop/mobile history", async () => {
    mounted = await mountReact(<MemoryRouter><AdminReportsPage /></MemoryRouter>);
    await settle();
    expect(mocks.getTaskReport).not.toHaveBeenCalled();
    expect(mocks.getRequestReport).not.toHaveBeenCalled();
    await dispatchClick(button("Cereri"));
    await settle();
    expect(mocks.getRequestReport).not.toHaveBeenCalled();
    expect(mounted.container.textContent).toContain("Selectează cel puțin un filtru și apasă");
    expect(mounted.container.textContent).not.toContain("Rezultate:");
    expect(mounted.container.textContent).not.toContain("Generat la");
    expect(mounted.container.querySelector("tbody")).toBeNull();
    expect(mocks.getRequestReporters).toHaveBeenCalledOnce();
    await dispatchClick(button("Aplică filtre"));
    expect(mounted.container.textContent).toContain(
      "Selectează cel puțin un filtru pentru a genera raportul.",
    );
    expect(button("Exportă Excel").disabled).toBe(true);
    await dispatchClick(button("Exportă Excel"));
    expect(mocks.getRequestReport).not.toHaveBeenCalled();
    expect(mocks.exportRequestReport).not.toHaveBeenCalled();
    await generate();
    expect(mocks.getRequestReport).toHaveBeenCalledOnce();
    expect(mounted.container.textContent).toContain("REQ-current");
    expect(mounted.container.textContent).toContain("REQ-next");
    expect(mounted.container.textContent).toContain("Închis administrativ");
    expect(mounted.container.querySelectorAll("thead th")).toHaveLength(8);
    expect(mounted.container.querySelector(".report-mobile-cards")).not.toBeNull();
    expect(mounted.container.querySelector("details")).not.toBeNull();
    expect(mounted.container.textContent).toContain("Divizie inactivă");
  });
  it("draft never affects export, apply resets page, export failure preserves valid report", async () => {
    mocks.getRequestReport.mockResolvedValue(result("REQ-current", 101));
    await open();
    await generate();
    await dispatchClick(button("Pagina următoare"));
    await settle();
    expect(mocks.getRequestReport.mock.lastCall?.[1].page).toBe(2);
    await set("Tip", "SUGGESTION");
    expect(mocks.getRequestReport.mock.calls).toHaveLength(2);
    mocks.exportRequestReport.mockRejectedValue(new Error("network"));
    await dispatchClick(button("Exportă Excel"));
    await settle();
    expect(mocks.exportRequestReport).not.toHaveBeenCalled();
    expect(button("Exportă Excel").disabled).toBe(true);
    expect(mounted!.container.textContent).toContain("Filtrele au fost modificate");
    expect(mounted!.container.textContent).toContain("REQ-current");
    await dispatchClick(button("Aplică filtre"));
    await settle();
    expect(mocks.getRequestReport.mock.lastCall?.[1]).toMatchObject({
      requestType: "SUGGESTION",
      page: 1,
    });
    await dispatchClick(button("Exportă Excel"));
    await settle();
    expect(mocks.exportRequestReport.mock.lastCall?.[1].requestType).toBe("SUGGESTION");
    expect(mounted!.container.textContent).toContain("Export eșuat");
    expect(mounted!.container.textContent).toContain("REQ-current");
  });
  it("linked filters require approval context, clear incompatible fields and retain inactive options", async () => {
    await open();
    expect(mounted!.container.textContent).not.toContain("Cod Task părinte (exact)");
    await set("Tip", "APPROVAL_REQUEST");
    await set("Legătură aprobare", "LINKED");
    await set("Cod Task părinte (exact)", "BT-1");
    await set("Divizie aprobare", division);
    await set("Autoritate aprobare", "EXECUTIVE");
    expect(control("Divizie aprobare").value).toBe("");
    expect(control("Divizie aprobare").disabled).toBe(true);
    await set("Divizie fulfillment", division);
    await set("Stare fulfillment", "NONE");
    expect(control("Divizie fulfillment").value).toBe("");
    expect(control("Divizie fulfillment").disabled).toBe(true);
    await dispatchClick(button("Aplică filtre"));
    await settle();
    expect(mocks.getRequestReport.mock.lastCall?.[1]).toMatchObject({
      requestType: "APPROVAL_REQUEST",
      approvalLinkage: "LINKED",
      sourceTaskCode: "BT-1",
      fulfillmentState: "NONE",
    });
    await set("Tip", "PROBLEM_REPORT");
    await dispatchClick(button("Aplică filtre"));
    await settle();
    expect(mocks.getRequestReport.mock.lastCall?.[1]).toMatchObject({
      approvalLinkage: "ALL",
      approvalAuthorityType: "ALL",
      fulfillmentState: "ALL",
    });
    expect(mocks.getRequestReport.mock.lastCall?.[1].sourceTaskCode).toBeUndefined();
  });
  it("invalid dates are blocked before HTTP; empty/forbidden/retry states clear and explicit", async () => {
    mocks.getRequestReport.mockResolvedValue(result("none", 0));
    await open();
    await generate();
    expect(mounted!.container.textContent).toContain(
      "Nu există rezultate pentru filtrele selectate.",
    );
    await set("Creat de la", "2026-09-10");
    await set("Creat până la", "2026-09-01");
    await dispatchClick(button("Aplică filtre"));
    expect(mocks.getRequestReport).toHaveBeenCalledOnce();
    expect(mounted!.container.textContent).toContain("Filtre incompatibile");
    await dispatchClick(button("Resetează"));
    await set("Creat de la", "2026-09-01");
    mocks.getRequestReport.mockRejectedValueOnce(new ApiError("forbidden", 403));
    await dispatchClick(button("Aplică filtre"));
    await settle();
    expect(mounted!.container.textContent).toContain("Nu ai permisiunea");
    expect(mounted!.container.textContent).not.toContain(
      "Nu există rezultate pentru filtrele selectate.",
    );
    await dispatchClick(button("Reîncearcă"));
    await settle();
    expect(mounted!.container.textContent).toContain(
      "Nu există rezultate pentru filtrele selectate.",
    );
  });
  it("old-tab responses and exports cannot populate or download in the new tab", async () => {
    const stale = deferred<RequestReportPage>();
    const exported = deferred<{ blob: Blob; filename: string }>();
    mocks.exportRequestReport.mockReturnValueOnce(exported.promise);
    await open();
    await generate();
    await dispatchClick(button("Exportă Excel"));
    mocks.getRequestReport.mockReturnValueOnce(stale.promise);
    await set("Tip", "SUGGESTION");
    await dispatchClick(button("Aplică filtre"));
    expect(mounted!.container.textContent).toContain("Se încarcă raportul de cereri");
    await dispatchClick(button("Taskuri"));
    await settle();
    stale.resolve(result("REQ-stale"));
    exported.resolve({ blob: new Blob(["PK"]), filename: "stale.xlsx" });
    await settle();
    expect(mounted!.container.textContent).not.toContain("REQ-stale");
    await dispatchClick(button("Cereri"));
    await settle();
    expect(mounted!.container.textContent).not.toContain("REQ-current");
    await generate();
    expect(mounted!.container.textContent).toContain("REQ-current");
    expect(mounted!.container.textContent).not.toContain("REQ-stale");
  });
  it("out-of-order applied requests and reporter location options cannot overwrite current state", async () => {
    const stale = deferred<RequestReportPage>();
    await open();
    mocks.getRequestReport.mockReturnValueOnce(stale.promise);
    await set("Tip", "SUGGESTION");
    await dispatchClick(button("Aplică filtre"));
    await set("Tip", "PROBLEM_REPORT");
    mocks.getRequestReport.mockResolvedValueOnce(result("REQ-newest"));
    await dispatchClick(button("Aplică filtre"));
    await settle();
    stale.resolve(result("REQ-old"));
    await settle();
    expect(mounted!.container.textContent).toContain("REQ-newest");
    expect(mounted!.container.textContent).not.toContain("REQ-old");
    const oldOptions = deferred<Array<{ id: string; displayName: string }>>();
    mocks.getRequestReporters.mockReturnValueOnce(oldOptions.promise);
    await dispatchClick(locationCheckbox());
    mocks.getRequestReporters.mockResolvedValueOnce([
      { id: "current", displayName: "Current option" },
    ]);
    await dispatchClick(locationCheckbox());
    await settle();
    oldOptions.resolve([{ id: "old", displayName: "Foreign stale option" }]);
    await settle();
    expect(control("Raportat de").textContent).toContain("Current option");
    expect(control("Raportat de").textContent).not.toContain("Foreign stale option");
  });
});
