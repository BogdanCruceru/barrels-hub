// @vitest-environment jsdom
import type { AuthPrincipal, ManagerNotificationDto, TaskDto } from "@barrels/contracts";
import { createElement } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { AuthProvider } from "./auth";
import { saveStoredAuthSession } from "./auth-session";
import { ResolvedTaskReview } from "./ResolvedTaskReview";
import { RequestsPage } from "./RequestsPage";
import { FollowUpFeedback } from "./FollowUpFeedback";
import { TasksPage } from "./TasksPage";
import { dispatchClick, dispatchEventInAct, enableReactActEnvironment, flushReact, mountReact, runInAct, type MountedReact } from "./test/mounted-react";
const api = vi.hoisted(() => ({ getMe: vi.fn(), getTaskFollowUpOptions: vi.fn(), createTaskFollowUp: vi.fn(),
  listAssignmentEligibleAssignees: vi.fn(), verifyTaskResolution: vi.fn(), listTasks: vi.fn(),
  getTaskFilterOptions: vi.fn(), listTaskOperationalHistory: vi.fn(), getTaskResumePlan: vi.fn(),
  getTaskResponsibleDivisionOptions: vi.fn(), listInbox: vi.fn(), listManagerNotifications: vi.fn(), listJustificationNotifications: vi.fn(),
}));
vi.mock("./api", async original => ({ ...await original<typeof import("./api")>(), ...api }));
vi.mock("./attachments/AttachmentPanel", () => ({ AttachmentPanel: () => null }));
vi.mock("./TaskApprovalsPanel", () => ({ TaskApprovalsPanel: () => null, LinkedApprovalInboxActions: () => null, approvalGateWarning: "Aprobare necesară" }));
const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01", divisionId = "20000000-0000-4000-8000-000000000001";
const principal: AuthPrincipal = { userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101", displayName: "Manager sintetic", roles: ["EXECUTIVE_MANAGER"], locationIds: [locationId] };
const task: TaskDto = { id: "0fe92e90-19c9-4117-a386-eaaae80ecad8", code: "BT-101", title: "Lucrare inițială", description: "Original nemodificat",
  sourceRequestId: "84f652d3-12c0-4e31-8373-1a4785fb58ef", sourceRequestCode: "BR-1", locationId, responsibleDivisionId: divisionId,
  assigneeId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103", assigneeName: "Executant curent", status: "RESOLVED", blockedReviewAt: null,
  dueAt: "2026-10-04T12:00:00Z", resolutionNotes: "Dovadă existentă", createdAt: "2026-10-02T09:00:00Z", updatedAt: "2026-10-03T07:00:00Z" };
const child: TaskDto = { ...task, id: "0fe92e90-19c9-4117-a386-eaaae80ecad9", code: "BT-102", description: "Intervenție suplimentară", status: "ASSIGNED",
  predecessorTaskId: task.id, resolutionNotes: undefined, updatedAt: "2026-10-03T08:13:00Z" };
const notification: ManagerNotificationDto = { id: "notification", taskId: task.id, taskCode: task.code, requestId: task.sourceRequestId, requestCode: task.sourceRequestCode,
  locationId, assigneeId: task.assigneeId, assigneeName: task.assigneeName, title: task.title, message: "Rezolvare", read: false,
  type: "TASK_RESOLVED", taskStatus: task.status, taskUpdatedAt: task.updatedAt, createdAt: task.updatedAt };
const result = { predecessor: { ...task, managerDecision: "CLOSED" as const }, task: child };
let mounted: MountedReact | undefined, restore: () => void;
function Location() { return createElement("output", { "data-testid": "route" }, useLocation().pathname + useLocation().search); }
beforeEach(() => {
  restore = enableReactActEnvironment();
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-10-03T10:12:00"));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, media: "", onchange: null, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  for (const mock of Object.values(api)) mock.mockReset();
  localStorage.clear(); saveStoredAuthSession(localStorage, { principal, token: "test-token" });
  api.getMe.mockResolvedValue(principal);
  api.getTaskFollowUpOptions.mockResolvedValue({ canCreateFollowUp: true, responsibleDivisions: [{ divisionId, code: "TECH", name: "Tehnic" }] });
  api.listAssignmentEligibleAssignees.mockResolvedValue([{ userId: task.assigneeId, displayName: task.assigneeName }, { userId: principal.userId, displayName: "Alt executant" }]);
  api.createTaskFollowUp.mockResolvedValue(result);
  api.listTasks.mockResolvedValue([task]); api.getTaskFilterOptions.mockResolvedValue({ locations: [], divisions: [] });
  api.listTaskOperationalHistory.mockResolvedValue([]); api.getTaskResumePlan.mockResolvedValue({ state: "NONE", canDecide: false });
  api.getTaskResponsibleDivisionOptions.mockResolvedValue({ taskId: task.id, locationId, currentResponsibleDivision: null, options: [] });
  api.listInbox.mockResolvedValue([]); api.listManagerNotifications.mockResolvedValue([notification]); api.listJustificationNotifications.mockResolvedValue([]);
});
afterEach(async () => { await mounted?.unmount(); mounted = undefined; localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); restore(); });
async function settle() { for (let n = 0; n < 6; n++) await flushReact(); }
function button(text: string, root: ParentNode = mounted!.container): HTMLButtonElement {
  const node = [...root.querySelectorAll("button")].find(node => node.textContent?.trim() === text || node.getAttribute("aria-label") === text);
  if (!(node instanceof HTMLButtonElement)) throw new Error(`Missing button: ${text}`); return node;
}
async function text(selector: string, value: string) {
  const node = mounted!.container.querySelector(selector) as HTMLTextAreaElement;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(node, value);
  await dispatchEventInAct(node, new Event("input", { bubbles: true }));
}
async function select(label: string, optionText: string) {
  const node = mounted!.container.querySelector(`input[aria-label="${label}"]`)!;
  await dispatchEventInAct(node, new MouseEvent("mousedown", { bubbles: true })); await settle();
  const option = [...document.querySelectorAll(".ant-select-item-option")].find(node => node.textContent?.trim() === optionText)!;
  await dispatchClick(option); await settle();
}
async function deadline(hour = "11") {
  await dispatchClick(mounted!.container.querySelector(".follow-up-panel .ant-picker input")!); await settle();
  const popup = document.querySelector(".ant-picker-dropdown")!;
  await dispatchClick(popup.querySelector('td[title="2026-10-03"]')!);
  const columns = popup.querySelectorAll(".ant-picker-time-panel-column");
  for (const [index, value] of [hour, "05"].entries()) {
    const node = [...columns.item(index).querySelectorAll("li")].find(node => node.textContent?.trim() === value)!;
    await dispatchClick(node);
  }
  await dispatchClick(button("OK", popup)); await settle();
}
async function openForm() {
  if (!mounted!.container.querySelector(".follow-up-panel")) await dispatchClick(button("Intervenție suplimentară"));
  await settle();
}
async function fill(assignee = task.assigneeName) {
  await openForm();
  await text('.follow-up-panel textarea', "Intervenție suplimentară");
  await select("Divizia responsabilă pentru intervenție", "Tehnic");
  await select("Executant pentru intervenție", assignee); await deadline();
}
async function review(viewer = principal, callbacks = {}) {
  mounted = await mountReact(createElement(ResolvedTaskReview, { notification, principal: viewer, token: "test-token", locationId, ...callbacks })); await settle();
}
async function page(surface: "inbox" | "task", selectedTaskId = task.id) {
  mounted = await mountReact(createElement(MemoryRouter, { initialEntries: [surface === "task" ? `/tasks?taskId=${selectedTaskId}` : "/inbox"] },
    createElement(AuthProvider, null, createElement(Location), createElement(Routes, null,
      createElement(Route, { path: "/inbox", element: createElement(RequestsPage, { inbox: true }) }),
      createElement(Route, { path: "/tasks", element: createElement(TasksPage) }))))); await settle();
}
describe("C2B shared resolved review", () => {
  it.each(["EXECUTIVE_MANAGER", "DIVISION_MANAGER"] as const)("uses authoritative capability for eligible %s", async role => {
    await review({ ...principal, roles: [role] });
    expect(button("Intervenție suplimentară").getAttribute("aria-expanded")).toBe("false");
    expect(mounted!.container.querySelector(".follow-up-panel")).toBeNull();
    await openForm();
    expect(mounted!.container.textContent).toContain("Lucrarea actuală va fi acceptată");
    expect(api.getTaskFollowUpOptions).toHaveBeenCalledWith("test-token", task.id);
    expect(mounted!.container.textContent).toContain("Confirmă și închide");
    expect(mounted!.container.textContent).toContain("Solicită corectare");
  });
  it.each(["LOCATION_MANAGER", "DEPARTMENT_MANAGER", "STAFF", "DIVISION_MANAGER"] as const)("hides follow-up when backend denies %s, without removing existing review options", async role => {
    api.getTaskFollowUpOptions.mockResolvedValue({ canCreateFollowUp: false, responsibleDivisions: [] });
    await review({ ...principal, roles: [role] });
    expect(mounted!.container.querySelector(".follow-up-panel")).toBeNull();
    expect(mounted!.container.textContent).toContain("Confirmă și închide");
  });
  it("hides unsupported Request/fulfillment scope and failed capability reads", async () => {
    api.getTaskFollowUpOptions.mockResolvedValue({ canCreateFollowUp: false, responsibleDivisions: [] }); await review();
    expect(mounted!.container.querySelector(".follow-up-panel")).toBeNull();
    await mounted!.unmount(); mounted = undefined;
    api.getTaskFollowUpOptions.mockRejectedValue(new ApiError("Unavailable", 503)); await review();
    expect(mounted!.container.querySelector(".follow-up-panel")).toBeNull();
    expect(mounted!.container.textContent).toContain("Opțiunile pentru intervenție nu au putut fi încărcate.");
  });
  it.each(["Executant curent", "Alt executant"])("submits canonical command for %s and blocks double clicks", async name => {
    let resolve!: (value: typeof result) => void;
    api.createTaskFollowUp.mockReturnValue(new Promise(done => { resolve = done; }));
    const created = vi.fn(); await review(principal, { onFollowUpCreated: created }); await fill(name);
    const submit = button("Acceptă și creează task follow-up"); expect(submit.disabled).toBe(false);
    await dispatchClick(submit); await dispatchClick(submit);
    expect(submit.disabled).toBe(true); expect(button("Confirmă și închide").disabled).toBe(true);
    expect(api.createTaskFollowUp).toHaveBeenCalledTimes(1);
    expect(api.createTaskFollowUp).toHaveBeenCalledWith("test-token", task.id, {
      instruction: "Intervenție suplimentară", responsibleDivisionId: divisionId, assigneeId: name === task.assigneeName ? task.assigneeId : principal.userId,
      dueAt: new Date("2026-10-03T11:05").toISOString(), expectedTaskUpdatedAt: task.updatedAt, idempotencyKey: expect.any(String) });
    await runInAct(() => resolve(result)); await settle();
    expect(created).toHaveBeenCalledWith(result); expect(mounted!.container.textContent).toContain("Taskul nou BT-102 a fost creat.");
    expect(mounted!.container.querySelector(".follow-up-panel")).toBeNull();
  });
  it("requires all fields and explains past deadline, clearing the error for future time", async () => {
    await review(); await openForm(); expect(button("Acceptă și creează task follow-up").disabled).toBe(true);
    await text(".follow-up-panel textarea", "Instrucțiune"); expect(button("Acceptă și creează task follow-up").disabled).toBe(true);
    await select("Divizia responsabilă pentru intervenție", "Tehnic"); expect(button("Acceptă și creează task follow-up").disabled).toBe(true);
    await select("Executant pentru intervenție", task.assigneeName); expect(button("Acceptă și creează task follow-up").disabled).toBe(true);
    await deadline("08"); expect(mounted!.container.textContent).toContain("Termenul trebuie să fie în viitor.");
    expect(mounted!.container.querySelector(".follow-up-panel .ant-picker input")!.getAttribute("aria-invalid")).toBe("true");
    await dispatchClick(button("Acceptă și creează task follow-up")); expect(api.createTaskFollowUp).not.toHaveBeenCalled();
    await deadline("11"); expect(mounted!.container.textContent).not.toContain("Termenul trebuie să fie în viitor.");
    expect(button("Acceptă și creează task follow-up").disabled).toBe(false);
    await text(".follow-up-panel textarea", "   "); expect(button("Acceptă și creează task follow-up").disabled).toBe(true);
  });
  it.each([400, 403, 409, 500])("keeps prior state on API %s failure and retries the identical command", async status => {
    api.createTaskFollowUp.mockRejectedValue(new ApiError("Technical error", status)); const created = vi.fn();
    await review(principal, { onFollowUpCreated: created }); await fill(); await dispatchClick(button("Acceptă și creează task follow-up")); await settle();
    expect(created).not.toHaveBeenCalled(); expect(mounted!.container.textContent).not.toContain("a fost creat.");
    expect(mounted!.container.querySelector(".follow-up-panel [role=alert]")).not.toBeNull();
    expect(button("Confirmă și închide").disabled).toBe(status === 500);
    expect(button("Intervenție suplimentară").disabled).toBe(status === 500);
    expect(button("Renunță").disabled).toBe(status === 500);
    await dispatchClick(button(status === 500 ? "Reîncearcă aceeași intervenție" : "Acceptă și creează task follow-up"));
    await settle();
    expect(api.createTaskFollowUp.mock.calls[1]![2]).toEqual(api.createTaskFollowUp.mock.calls[0]![2]);
    if (status === 500) {
      api.createTaskFollowUp.mockResolvedValue(result);
      await dispatchClick(button("Reîncearcă aceeași intervenție"));
      await settle();
    }
  });
  it("requires an eligible assignee and allows retry after eligibility loading fails", async () => {
    api.listAssignmentEligibleAssignees.mockRejectedValueOnce(new ApiError("Unavailable", 500));
    await review(); await openForm(); await text(".follow-up-panel textarea", "Instrucțiune");
    await select("Divizia responsabilă pentru intervenție", "Tehnic"); await deadline();
    expect(mounted!.container.textContent).toContain("Executanții eligibili nu au putut fi încărcați.");
    expect(button("Acceptă și creează task follow-up").disabled).toBe(true);
    await dispatchClick(button("Reîncarcă executanții")); await settle();
    await select("Executant pentru intervenție", task.assigneeName);
    expect(button("Acceptă și creează task follow-up").disabled).toBe(false);
  });
  it("does not submit when the selected division has no eligible executors", async () => {
    api.listAssignmentEligibleAssignees.mockResolvedValue([]);
    await review(); await openForm(); await text(".follow-up-panel textarea", "Instrucțiune");
    await select("Divizia responsabilă pentru intervenție", "Tehnic"); await deadline();
    expect(mounted!.container.textContent).toContain("Nu există executanți eligibili în divizia selectată.");
    await dispatchClick(button("Acceptă și creează task follow-up")); expect(api.createTaskFollowUp).not.toHaveBeenCalled();
  });
  it("removes revoked capability on authoritative refresh and ignores older pending options", async () => {
    await review(); await fill();
    let completeOld!: (value: { canCreateFollowUp: boolean; responsibleDivisions: [] }) => void;
    api.getTaskFollowUpOptions.mockReturnValueOnce(new Promise(done => { completeOld = done; }));
    await dispatchEventInAct(window, new Event("focus"));
    api.getTaskFollowUpOptions.mockResolvedValue({ canCreateFollowUp: false, responsibleDivisions: [] });
    await dispatchEventInAct(window, new Event("focus")); await settle();
    expect(mounted!.container.querySelector(".follow-up-panel")).toBeNull();
    await runInAct(() => completeOld({ canCreateFollowUp: true, responsibleDivisions: [] })); await settle();
    expect(mounted!.container.querySelector(".follow-up-panel")).toBeNull();
    expect(api.createTaskFollowUp).not.toHaveBeenCalled();
  });
  it("keeps the original pending result visible if a Task refresh replaces its review", async () => {
    let complete!: (value: typeof result) => void;
    api.createTaskFollowUp.mockReturnValueOnce(new Promise(done => { complete = done; }));
    const created = vi.fn();
    const render = (taskUpdatedAt: string) => <MemoryRouter>
      <ResolvedTaskReview notification={{ ...notification, taskUpdatedAt }} principal={principal}
        token="test-token" locationId={locationId} onFollowUpCreated={created} />
      <FollowUpFeedback userId={principal.userId} token="test-token" />
    </MemoryRouter>;
    mounted = await mountReact(render(task.updatedAt));
    await settle(); await fill();
    await dispatchClick(button("Acceptă și creează task follow-up"));
    await mounted.rerender(render("2026-10-03T08:15:00Z")); await settle();
    expect(mounted.container.textContent).toContain("Se verifică rezultatul intervenției suplimentare.");
    expect(mounted.container.querySelector(".follow-up-toggle")).toBeNull();
    await runInAct(() => complete(result)); await settle();
    expect(created).not.toHaveBeenCalled();
    expect(mounted.container.textContent).toContain("Taskul nou BT-102 a fost creat.");
    await dispatchClick(button("Închide"));
    expect(button("Intervenție suplimentară").getAttribute("aria-expanded")).toBe("false");
    await openForm();
    expect(mounted.container.querySelector<HTMLTextAreaElement>(".follow-up-panel textarea")!.value).toBe("");
  });

  it("replays the exact operation after the former review disappears following an uncertain response", async () => {
    const view = (showReview: boolean) => <MemoryRouter>
      {showReview && <ResolvedTaskReview notification={notification} principal={principal}
        token="test-token" locationId={locationId} />}
      <FollowUpFeedback userId={principal.userId} token="test-token" />
    </MemoryRouter>;
    api.createTaskFollowUp.mockRejectedValueOnce(new ApiError("Response lost", 503));
    mounted = await mountReact(view(true));
    await settle(); await fill();
    await dispatchClick(button("Acceptă și creează task follow-up")); await settle();
    await mounted.rerender(view(false)); await settle();
    expect(mounted.container.textContent).toContain("Rezultatul rămâne neconfirmat.");
    await dispatchClick(button("Reîncearcă aceeași intervenție")); await settle();
    expect(api.createTaskFollowUp.mock.calls[1]).toEqual(api.createTaskFollowUp.mock.calls[0]);
    expect(mounted.container.textContent).toContain("Taskul nou BT-102 a fost creat.");
    await dispatchClick(button("Închide"));
  });
  it.each(["inbox", "task"] as const)("keeps and explicitly discards a follow-up draft on %s", async surface => {
    await page(surface);
    const disclosure = button("Intervenție suplimentară");
    expect(disclosure.getAttribute("aria-expanded")).toBe("false");
    expect(mounted!.container.querySelector(".follow-up-panel")).toBeNull();
    await fill();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await dispatchClick(disclosure);
    expect(mounted!.container.querySelector(".follow-up-panel")).toBeNull();
    expect(mounted!.container.querySelector('[data-navigation-draft="true"]')).not.toBeNull();
    await dispatchClick(disclosure);
    expect(mounted!.container.querySelector<HTMLTextAreaElement>(".follow-up-panel textarea")?.value).toBe("Intervenție suplimentară");
    expect(button("Acceptă și creează task follow-up").disabled).toBe(false);
    await dispatchClick(button("Renunță"));
    expect(disclosure.getAttribute("aria-expanded")).toBe("true");
    confirm.mockReturnValue(true);
    await dispatchClick(button("Renunță"));
    expect(disclosure.getAttribute("aria-expanded")).toBe("false");
    await openForm();
    expect(mounted!.container.querySelector<HTMLTextAreaElement>(".follow-up-panel textarea")?.value).toBe("");
    expect(api.createTaskFollowUp).not.toHaveBeenCalled();
    expect(api.verifyTaskResolution).not.toHaveBeenCalled();
  });
  it.each(["inbox", "task"] as const)("creates and opens canonical child from %s, then preserves it after refresh", async surface => {
    await page(surface); await fill();
    api.createTaskFollowUp.mockImplementation(async () => { api.listTasks.mockResolvedValue([result.predecessor, child]); api.listManagerNotifications.mockResolvedValue([]); return result; });
    await dispatchClick(button("Acceptă și creează task follow-up")); await settle();
    expect(mounted!.container.querySelector('[data-testid="route"]')!.textContent).toContain(`taskId=${child.id}`);
    expect(mounted!.container.querySelectorAll(`#task-${child.id}`)).toHaveLength(1);
    expect(mounted!.container.querySelectorAll(".task-card")).toHaveLength(1);
    expect(mounted!.container.querySelector(`#task-${task.id}`)).toBeNull();
    expect(mounted!.container.textContent).toContain("Taskul nou BT-102 a fost creat.");
    expect(mounted!.container.querySelector(".verification-panel")).toBeNull();
    await dispatchEventInAct(window, new Event("focus")); await settle();
    expect(mounted!.container.querySelectorAll(`#task-${child.id}`)).toHaveLength(1);
    await mounted!.unmount(); mounted = undefined; await page("task", child.id);
    expect(mounted!.container.querySelectorAll(`#task-${child.id}`)).toHaveLength(1);
    expect(mounted!.container.querySelectorAll(".task-card")).toHaveLength(1);
    expect(mounted!.container.querySelector(`#task-${task.id}`)).toBeNull();
    expect(mounted!.container.querySelector(".verification-panel")).toBeNull();
    await dispatchClick(button("Înapoi")); await settle();
    expect(mounted!.container.querySelectorAll(`#task-${child.id}`)).toHaveLength(1);
    expect(mounted!.container.querySelectorAll(`#task-${task.id}`)).toHaveLength(1);
  });
});
