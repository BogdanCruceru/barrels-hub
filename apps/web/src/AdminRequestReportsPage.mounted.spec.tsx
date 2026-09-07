// @vitest-environment jsdom
import type { RequestReportPage, RequestReportRow } from "@barrels/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminReportsPage } from "./AdminReportsPage";
import { ApiError } from "./api";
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
  getTaskReport: vi.fn(),
  getTaskReportAssignees: vi.fn(),
}));
vi.mock("./api", async (original) => ({ ...(await original<typeof import("./api")>()), ...mocks }));
vi.mock("./auth", () => ({
  useAuth: () => ({
    token: "test-token",
    principal: {
      roles: ["EXECUTIVE_MANAGER"],
      locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
    },
  }),
}));
const location = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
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
async function settle() {
  for (let i = 0; i < 5; i++) await flushReact();
}
async function open() {
  mounted = await mountReact(<AdminReportsPage />);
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
  it.each(["location", "date", "division"])(
    "applies a %s filter and Reset clears the whole generated report",
    async (kind) => {
      await open();
      if (kind === "location") await set("Locații", location);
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
      expect((control("Locații") as HTMLSelectElement).selectedOptions).toHaveLength(0);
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
    mounted = await mountReact(<AdminReportsPage />);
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
    await set("Locații", location);
    mocks.getRequestReporters.mockResolvedValueOnce([
      { id: "current", displayName: "Current option" },
    ]);
    await set("Locații", "");
    await settle();
    oldOptions.resolve([{ id: "old", displayName: "Foreign stale option" }]);
    await settle();
    expect(control("Raportat de").textContent).toContain("Current option");
    expect(control("Raportat de").textContent).not.toContain("Foreign stale option");
  });
});
