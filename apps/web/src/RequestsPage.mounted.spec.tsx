// @vitest-environment jsdom

import type {
  AuthPrincipal,
  DirectoryUserDto,
  ManagerNotificationDto,
  TaskDto,
  WorkRequestDto,
} from "@barrels/contracts";
import { createElement, type ChangeEvent } from "react";
import { createMemoryRouter, MemoryRouter, Outlet, Route, RouterProvider, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import {
  markAttachmentFeatureAvailable,
  resetAttachmentFeatureAvailabilityForTests,
} from "./attachments/attachment-feature-state";
import { AuthProvider } from "./auth";
import { saveStoredAuthSession } from "./auth-session";
import { RequestsPage } from "./RequestsPage";
import type { TaskDeadlineParts } from "./TaskDeadlinePicker";
import {
  dispatchClick,
  dispatchEventInAct,
  enableReactActEnvironment,
  flushReact,
  type MountedReact,
  mountReact,
  runInAct,
} from "./test/mounted-react";

const apiMocks = vi.hoisted(() => ({
  assignRequest: vi.fn(),
  commandProblemTriage: vi.fn(),
  decideAssignment: vi.fn(),
  decideRequestReview: vi.fn(),
  decideTaskApproval: vi.fn(),
  getMe: vi.fn(),
  listAssignableUsers: vi.fn(),
  listAssignmentDivisionOptions: vi.fn(),
  listAssignmentEligibleAssignees: vi.fn(),
  listProblemTriageAssignees: vi.fn(),
  listInbox: vi.fn(),
  listManagerNotifications: vi.fn(),
  listJustificationNotifications: vi.fn(),
  listTaskAssignmentNotifications: vi.fn(),
  listRequestAttachments: vi.fn(),
  listRequests: vi.fn(),
  listTasks: vi.fn(),
  getAttentionOverview: vi.fn(),
  markManagerNotificationRead: vi.fn(),
  markRequestDecisionRead: vi.fn(),
  problemTriageDetail: vi.fn(),
  supportsProblemTriage: vi.fn(),
  takeRequestForReview: vi.fn(),
}));

vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  assignRequest: apiMocks.assignRequest,
  commandProblemTriage: apiMocks.commandProblemTriage,
  decideAssignment: apiMocks.decideAssignment,
  decideRequestReview: apiMocks.decideRequestReview,
  decideTaskApproval: apiMocks.decideTaskApproval,
  getMe: apiMocks.getMe,
  listAssignableUsers: apiMocks.listAssignableUsers,
  listRequestAssignmentDivisionOptions: apiMocks.listAssignmentDivisionOptions,
  listRequestAssignmentEligibleAssignees: apiMocks.listAssignmentEligibleAssignees,
  listProblemTriageAssignees: apiMocks.listProblemTriageAssignees,
  listInbox: apiMocks.listInbox,
  listManagerNotifications: apiMocks.listManagerNotifications,
  listJustificationNotifications: apiMocks.listJustificationNotifications,
  listTaskAssignmentNotifications: apiMocks.listTaskAssignmentNotifications,
  listRequestAttachments: apiMocks.listRequestAttachments,
  listRequests: apiMocks.listRequests,
  listTasks: apiMocks.listTasks,
  getAttentionOverview: apiMocks.getAttentionOverview,
  markManagerNotificationRead: apiMocks.markManagerNotificationRead,
  markRequestDecisionRead: apiMocks.markRequestDecisionRead,
  problemTriageDetail: apiMocks.problemTriageDetail,
  supportsProblemTriage: apiMocks.supportsProblemTriage,
  takeRequestForReview: apiMocks.takeRequestForReview,
}));

vi.mock("./TaskDeadlinePicker", () => {
  function MockTaskDeadlinePicker({
    disabled,
    onClear,
    onConfirm,
    value,
  }: {
    disabled?: boolean;
    onClear(): void;
    onConfirm(value: TaskDeadlineParts): void;
    value: TaskDeadlineParts;
  }): React.JSX.Element {
    function update(event: ChangeEvent<HTMLInputElement>): void {
      const match = /^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2})$/.exec(event.currentTarget.value);
      if (!match) throw new Error("Malformed deadline test value.");
      const [, date, hour, minute] = match;
      if (date === undefined || hour === undefined || minute === undefined) {
        throw new Error("Deadline test value is missing a required capture group.");
      }
      onConfirm({ date, hour, minute });
    }

    return createElement(
      "div",
      { className: "assignment-deadline-picker", "data-minute": value.minute },
      createElement("input", {
        "aria-label": "Termen",
        disabled,
        onChange: update,
        value: value.date ? `${value.date} ${value.hour}:${value.minute}` : "",
      }),
      createElement("button", { disabled, onClick: onClear, type: "button" }, "Curăță termenul"),
    );
  }

  return { TaskDeadlinePicker: MockTaskDeadlinePicker };
});

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const requestId = "84f652d3-12c0-4e31-8373-1a4785fb58ef";
const divisionId = "20000000-0000-4000-8000-000000000001";
const principal: AuthPrincipal = {
  displayName: "Synthetic Manager",
  locationIds: [locationId],
  roles: ["EXECUTIVE_MANAGER"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
};
const request: WorkRequestDto = {
  canManageIndependent: true,
  code: "BR-TEST-001",
  createdAt: "2026-08-23T00:00:00.000Z",
  description: "Synthetic request for mounted UI verification.",
  expectedBenefit: "Mounted UI verification",
  id: requestId,
  kind: "SUGGESTION",
  locationId,
  reporterId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
  status: "SUBMITTED",
  title: "Synthetic mounted request",
  updatedAt: "2026-08-23T00:00:00.000Z",
};
const assignmentRequest: WorkRequestDto = {
  ...request,
  expectedBenefit: undefined,
  kind: "PROBLEM_REPORT",
  status: "AWAITING_TRIAGE",
};
const assignee: DirectoryUserDto = {
  displayName: "Synthetic Operator",
  id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103",
  locationIds: [locationId],
  roles: ["STAFF"],
};
const reporterPrincipal: AuthPrincipal = {
  displayName: "Synthetic Reporter",
  locationIds: [locationId],
  roles: ["STAFF"],
  userId: request.reporterId,
};
const operationalNotification: ManagerNotificationDto = {
  assigneeName: "Synthetic Operator",
  createdAt: "2026-08-23T01:00:00.000Z",
  id: "84f652d3-12c0-4e31-8373-1a4785fb58f0",
  locationId,
  message: "Synthetic operational notification.",
  read: false,
  requestCode: "BR-TEST-002",
  requestId: "84f652d3-12c0-4e31-8373-1a4785fb58f1",
  taskCode: "BT-TEST-001",
  taskId: "84f652d3-12c0-4e31-8373-1a4785fb58f2",
  title: "Synthetic operational task",
  type: "TASK_BLOCKED",
};
const assignedTask: TaskDto = {
  assigneeId: principal.userId,
  assigneeName: principal.displayName,
  blockedReviewAt: null,
  code: "BT-TEST-002",
  createdAt: "2026-08-23T02:00:00.000Z",
  description: "Synthetic assigned task awaiting acknowledgement.",
  id: "84f652d3-12c0-4e31-8373-1a4785fb58f4",
  locationId,
  sourceRequestCode: "BR-TEST-003",
  sourceRequestId: "84f652d3-12c0-4e31-8373-1a4785fb58f5",
  status: "ASSIGNED",
  title: "Synthetic assigned task",
  updatedAt: "2026-08-23T02:00:00.000Z",
};

function photoButton(container: HTMLElement): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button")).find((candidate) =>
    candidate.textContent?.startsWith("Fotografii"),
  );
  if (!(button instanceof HTMLButtonElement)) throw new Error("Photo button is missing.");
  return button;
}

function inboxFilterButton(
  container: HTMLElement,
  groupLabel: "Filtru categorie" | "Filtru stare",
  buttonLabel: string,
): HTMLButtonElement {
  const group = container.querySelector(`[aria-label="${groupLabel}"]`);
  const button = Array.from(group?.querySelectorAll("button") ?? []).find(
    (candidate) => candidate.textContent?.trim() === buttonLabel,
  );
  if (!(button instanceof HTMLButtonElement)) {
    throw new Error(`${groupLabel} / ${buttonLabel} button is missing.`);
  }
  return button;
}

function inboxItemTitles(container: HTMLElement): Array<string | undefined> {
  return Array.from(container.querySelectorAll(".inbox-list > .inbox-item"), (item) =>
    item.querySelector("h2, h3")?.textContent?.trim(),
  );
}

function exactButton(container: ParentNode, label: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button")).find(
    (candidate) => candidate.textContent?.trim() === label,
  );
  if (!(button instanceof HTMLButtonElement)) throw new Error(`${label} button is missing.`);
  return button;
}

function labelSelect(container: ParentNode, labelText: string): HTMLSelectElement {
  const label = Array.from(container.querySelectorAll("label")).find(
    (candidate) => candidate.childNodes[0]?.textContent?.trim() === labelText,
  );
  const select = label?.querySelector("select");
  if (!(select instanceof HTMLSelectElement)) throw new Error(`${labelText} select is missing.`);
  return select;
}

async function changeValue(
  element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
  value: string,
): Promise<void> {
  const prototype =
    element instanceof HTMLInputElement ? HTMLInputElement.prototype :
      element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLSelectElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  if (!setter) throw new Error("The form control value setter is missing.");
  setter.call(element, value);
  await dispatchEventInAct(element, new Event("change", { bubbles: true }));
  await flushReact();
}

describe("RequestsPage mounted attachment integration", () => {
  function CurrentAddress(): React.JSX.Element {
    return createElement("output", { "data-address": true }, useLocation().search);
  }
  async function mountRequestRead() {
    const mounted = await mountReact(createElement(MemoryRouter, { initialEntries: [`/requests?requestId=${request.id}`] },
      createElement(AuthProvider, null, createElement(RequestsPage), createElement(CurrentAddress))));
    mountedRoots.push(mounted); await flushReact(); await flushReact();
    return mounted;
  }
  const destinationId = "20000000-0000-4000-8000-000000000022";
  function useTriage() {
    const routed = { ...assignmentRequest, canManageIndependent: false, triageDivisionId: divisionId,
      triageDivisionName: "Financiar Contabil", canAssignTriage: true, canRedirectTriage: true };
    apiMocks.supportsProblemTriage.mockReturnValue(true);
    apiMocks.listRequests.mockResolvedValue([routed]);
    apiMocks.problemTriageDetail.mockResolvedValue({
      canAssign: true,
      assignmentDivisions: [{ divisionId, name: "Financiar Contabil", code: "FIN" }],
      redirectionDivisions: [{ divisionId: destinationId, name: "Tehnic", code: "TECH" }],
      history: [], canRejectRecommendation: false,
    });
    apiMocks.listProblemTriageAssignees.mockResolvedValue([{ userId: assignee.id, displayName: assignee.displayName }]);
    return routed;
  }
  it("uses the Request-scoped assignment command from the existing detail panel", async () => {
    const routed = useTriage();
    apiMocks.commandProblemTriage.mockImplementation(async (_token, _id, command) =>
      ({ operationId: command.operationId, outcome: "ASSIGNED" }));
    const { container } = await mountRequestRead();
    await changeValue(labelSelect(container, "Executant"), assignee.id);
    await changeValue(container.querySelector<HTMLInputElement>('input[aria-label="Termen"]')!, "2030-10-10 18:00");
    await dispatchClick(exactButton(container, "Atribuie Task"));
    await flushReact();
    expect(apiMocks.commandProblemTriage).toHaveBeenCalledWith(
      "test-token", routed.id, expect.objectContaining({ action: "ASSIGN", responsibleDivisionId: divisionId, assigneeId: assignee.id }),
    );
    expect(apiMocks.assignRequest).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Taskul a fost atribuit.");
  });
  it("reconciles a redirection with the same command after the source card disappears", async () => {
    const routed = useTriage();
    apiMocks.commandProblemTriage.mockRejectedValueOnce(new TypeError("synthetic response lost"))
      .mockImplementation(async (_token, _id, command) => ({ operationId: command.operationId, outcome: "REDIRECTED" }));
    const { container } = await mountRequestRead();
    await dispatchClick(exactButton(container, "Redirecționează"));
    await changeValue(labelSelect(container, "Divizia destinatară"), destinationId);
    await dispatchClick(exactButton(container, "Redirecționează"));
    await flushReact();
    expect(container.textContent).toContain("Rezultatul nu a putut fi confirmat.");
    apiMocks.listRequests.mockResolvedValue([]);
    await dispatchEventInAct(window, new Event("focus"));
    await flushReact();
    expect(container.querySelector(`#request-${routed.id}`)).toBeNull();
    await dispatchClick(exactButton(container, "Verifică rezultatul"));
    await flushReact();
    expect(apiMocks.commandProblemTriage).toHaveBeenCalledTimes(2);
    expect(apiMocks.commandProblemTriage.mock.calls[0]).toEqual(apiMocks.commandProblemTriage.mock.calls[1]);
    expect(container.textContent).toContain("Problema a fost redirecționată.");
  });
  it("shows a stale-command conflict without reporting a successful redirection", async () => {
    useTriage();
    apiMocks.commandProblemTriage.mockRejectedValueOnce(new ApiError(
      "Problema a fost actualizată între timp. Reîncarcă detaliile.", 409, "problem_triage_changed",
    ));
    const { container } = await mountRequestRead();
    await dispatchClick(exactButton(container, "Redirecționează"));
    await changeValue(labelSelect(container, "Divizia destinatară"), destinationId);
    await dispatchClick(exactButton(container, "Redirecționează"));
    await flushReact();
    expect(container.textContent).toContain("Problema a fost actualizată între timp.");
    expect(container.textContent).not.toContain("Problema a fost redirecționată.");
  });
  it("renders a reporter-only redirection notice as information, with a Request link", async () => {
    apiMocks.supportsProblemTriage.mockReturnValue(true);
    apiMocks.listInbox.mockResolvedValue([]);
    apiMocks.getAttentionOverview.mockResolvedValue({
      entries: [{ kind: "redirection", id: crypto.randomUUID(), requestId, title: "Probă redirecționată",
        divisionName: "Tehnic", read: false, action: false }], tasks: [], taskActions: [], actionCount: 0, unreadInformationCount: 1,
    });
    const mounted = await mountReact(createElement(MemoryRouter, { initialEntries: ["/inbox"] },
      createElement(AuthProvider, null, createElement(RequestsPage, { inbox: true }))));
    mountedRoots.push(mounted);
    await flushReact();
    expect(mounted.container.textContent).toContain("Problema a fost redirecționată către Tehnic.");
    expect(mounted.container.querySelector(`a[href="/requests?requestId=${requestId}"]`)).not.toBeNull();
    expect(mounted.container.textContent).not.toContain("Atribuie Task");
  });
  it("authoritative revocation removes cached detail, attachment panel and deep link", async () => {
    apiMocks.listRequestAttachments.mockResolvedValue([]);
    markAttachmentFeatureAvailable();
    const mounted = await mountRequestRead();
    await dispatchClick(photoButton(mounted.container)); await flushReact();
    expect(mounted.container.textContent).toContain(request.description);
    expect(apiMocks.listRequestAttachments).toHaveBeenCalled();
    apiMocks.listRequests.mockResolvedValue([]);
    await dispatchEventInAct(window, new Event("focus")); await flushReact();
    expect(mounted.container.textContent).not.toContain(request.title);
    expect(mounted.container.textContent).not.toContain(request.description);
    expect(mounted.container.querySelector("[data-address]")?.textContent).not.toContain("requestId");
    expect(mounted.container.querySelector(`#request-${request.id}`)).toBeNull();
    expect(mounted.container.textContent).not.toContain("Fotografii sugestie");
  });
  it("transport failure preserves readable cached detail and deep link", async () => {
    const mounted = await mountRequestRead();
    apiMocks.listRequests.mockRejectedValue(new Error("Synthetic network failure"));
    await dispatchEventInAct(window, new Event("focus")); await flushReact();
    expect(mounted.container.textContent).toContain(request.title);
    expect(mounted.container.textContent).toContain(request.description);
    expect(mounted.container.querySelector("[data-address]")?.textContent).toContain(request.id);
    expect(mounted.container.textContent).toContain("Synthetic network failure");
  });
  it("purpose-specific decision 403 is local and never proves Request read revocation", async () => {
    const reviewed = { ...request, status: "IN_REVIEW" as const };
    apiMocks.listRequests.mockResolvedValue([reviewed]);
    apiMocks.decideRequestReview.mockRejectedValue(new ApiError("Synthetic action denied", 403, "request_management_forbidden"));
    const mounted = await mountRequestRead();
    await dispatchClick(exactButton(mounted.container, "Acceptă")); await flushReact();
    expect(apiMocks.decideRequestReview).toHaveBeenCalledTimes(1);
    expect(mounted.container.textContent).toContain("Synthetic action denied");
    await dispatchEventInAct(window, new Event("focus")); await flushReact();
    expect(mounted.container.textContent).toContain(request.title);
    expect(mounted.container.querySelector("[data-address]")?.textContent).toContain(request.id);
  });
  it("keeps a manager's own approval visible but hides decision controls", async () => {
    apiMocks.listRequests.mockResolvedValue([{ ...request, kind: "APPROVAL_REQUEST", status: "IN_REVIEW", reporterId: principal.userId, canManageIndependent: true }]);
    const mounted = await mountRequestRead();
    expect(mounted.container.textContent).toContain("Nu poți aproba sau respinge propria cerere.");
    expect([...mounted.container.querySelectorAll("button")].some(button => ["Aprobă", "Respinge"].includes(button.textContent ?? ""))).toBe(false);
  });
  it("role alone never renders independent review buttons without the server capability", async () => {
    apiMocks.listRequests.mockResolvedValue([{ ...request, status: "IN_REVIEW", canManageIndependent: false }]);
    const mounted = await mountRequestRead();
    expect(mounted.container.textContent).toContain(request.title);
    expect(Array.from(mounted.container.querySelectorAll("button")).some(button => button.textContent === "Acceptă")).toBe(false);
  });
  it("coalesces refresh hints without a request storm and does not restore revoked cards", async () => {
    let resolve!: (rows: WorkRequestDto[]) => void;
    const mounted = await mountRequestRead();
    const pending = new Promise<WorkRequestDto[]>(done => { resolve = done; });
    apiMocks.listRequests.mockReturnValueOnce(pending).mockResolvedValue([]);
    const before = apiMocks.listRequests.mock.calls.length;
    for (let i = 0; i < 5; i++) await dispatchEventInAct(window, new Event("focus"));
    expect(apiMocks.listRequests).toHaveBeenCalledTimes(before + 1);
    resolve([request]); await flushReact(); await flushReact();
    expect(mounted.container.textContent).not.toContain(request.title);
    expect(apiMocks.listRequests).toHaveBeenCalledTimes(before + 2);
  });
  it("late response from the previous page cannot populate a new Request context", async () => {
    let resolve!: (rows: WorkRequestDto[]) => void;
    apiMocks.listRequests.mockReturnValueOnce(new Promise<WorkRequestDto[]>(done => { resolve = done; }));
    const old = await mountRequestRead();
    await old.unmount(); mountedRoots.splice(mountedRoots.indexOf(old), 1);
    apiMocks.listRequests.mockResolvedValue([]);
    const current = await mountRequestRead();
    resolve([request]); await flushReact();
    expect(current.container.textContent).not.toContain(request.title);
    expect(current.container.querySelector("[data-address]")?.textContent).not.toContain(request.id);
  });
  it("revoked Task notifications disappear on focus without changing approval/request Inbox", async () => {
    apiMocks.listManagerNotifications.mockResolvedValue([operationalNotification]);
    const mounted = await mountReact(createElement(MemoryRouter,{initialEntries:["/inbox"]},
      createElement(AuthProvider,null,createElement(RequestsPage,{inbox:true}))));
    mountedRoots.push(mounted); await flushReact(); await flushReact();
    expect(mounted.container.textContent).toContain(operationalNotification.title);
    apiMocks.listManagerNotifications.mockResolvedValue([]);
    await dispatchEventInAct(window,new Event("focus")); await flushReact();
    expect(mounted.container.textContent).not.toContain(operationalNotification.title);
    expect(mounted.container.textContent).toContain(request.title);
    expect(apiMocks.markManagerNotificationRead).not.toHaveBeenCalled();
  });
  const mountedRoots: MountedReact[] = [];
  let restoreActEnvironment: (() => void) | undefined;
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    restoreActEnvironment = enableReactActEnvironment();
    localStorage.clear();
    saveStoredAuthSession(localStorage, { principal, token: "test-token" });
    for (const mock of Object.values(apiMocks)) mock.mockReset();
    apiMocks.getMe.mockResolvedValue(principal);
    apiMocks.listInbox.mockResolvedValue([request]);
    apiMocks.listRequests.mockResolvedValue([request]);
    apiMocks.listTasks.mockResolvedValue([]);
    apiMocks.getAttentionOverview.mockImplementation(async (token:string) => {
      const tasks:TaskDto[] = await apiMocks.listTasks(token);
      const states=tasks.filter(t=>t.assigneeId===principal.userId && t.status==="ASSIGNED").map(task=>({task,priority:2,reasons:["De preluat"],actions:[],managerial:false,workloadReasons:[],justificationActions:[]}));
      return {tasks:states,taskActions:states,entries:[],actionCount:states.length,unreadInformationCount:0};
    });
    apiMocks.listJustificationNotifications.mockResolvedValue([]);
    apiMocks.listTaskAssignmentNotifications.mockResolvedValue([]);
    apiMocks.markManagerNotificationRead.mockImplementation(
      async (_token: string, _notificationId: string) => ({
        ...operationalNotification,
        read: true,
        readAt: "2026-08-23T01:05:00.000Z",
      }),
    );
    apiMocks.markRequestDecisionRead.mockImplementation(
      async (_token: string, _requestId: string) => ({
        ...request,
        decisionReadAt: "2026-08-23T04:05:00.000Z",
      }),
    );
    apiMocks.listManagerNotifications.mockResolvedValue([]);
    apiMocks.listAssignableUsers.mockResolvedValue([assignee]);
    apiMocks.listAssignmentEligibleAssignees.mockResolvedValue([
      { displayName: assignee.displayName, userId: assignee.id },
    ]);
    apiMocks.listAssignmentDivisionOptions.mockResolvedValue([
      { code: "TECHNICAL", divisionId, name: "Întreținere / Tehnic" },
    ]);
    apiMocks.listRequestAttachments.mockRejectedValue(
      new ApiError("Unavailable", 503, "attachments_unavailable"),
    );
    resetAttachmentFeatureAvailabilityForTests();
    errorSpy = vi.spyOn(console, "error");
    warnSpy = vi.spyOn(console, "warn");
  });

  afterEach(async () => {
    for (const mounted of mountedRoots.splice(0).reverse()) await mounted.unmount();
    const unexpectedErrors = [...errorSpy.mock.calls];
    const unexpectedWarnings = [...warnSpy.mock.calls];
    errorSpy.mockRestore();
    warnSpy.mockRestore();
    localStorage.clear();
    resetAttachmentFeatureAvailabilityForTests();
    restoreActEnvironment?.();
    vi.restoreAllMocks();
    expect(unexpectedErrors).toEqual([]);
    expect(unexpectedWarnings).toEqual([]);
  });

  it("folds ordinary Request details without unmounting its attachment panel", async () => {
    apiMocks.listRequests.mockResolvedValue([{...request,kind:'PROBLEM_REPORT',expectedBenefit:undefined,reporterId:principal.userId}]);
    apiMocks.listRequestAttachments.mockResolvedValue([]);
    const mounted = await mountReact(createElement(MemoryRouter,{initialEntries:['/requests']},createElement(AuthProvider,null,createElement(RequestsPage))));
    mountedRoots.push(mounted);await flushReact();
    expect(mounted.container.textContent).not.toContain(request.description);
    const reads = apiMocks.listRequestAttachments.mock.calls.length;
    await dispatchClick(exactButton(mounted.container,'Deschide'));
    expect(mounted.container.textContent).toContain(request.description);
    const panel=mounted.container.querySelector('.attachment-panel');
    await dispatchClick(exactButton(mounted.container,'Închide'));
    expect(mounted.container.querySelector('.attachment-panel')).toBe(panel);
    expect(apiMocks.listRequestAttachments).toHaveBeenCalledTimes(reads);
  });

  it("keeps the real Inbox request card and assignment UI usable when photos disable", async () => {
    apiMocks.listInbox.mockResolvedValue([assignmentRequest]);
    const mounted = await mountReact(
      createElement(
        MemoryRouter,
        { initialEntries: ["/inbox"] },
        createElement(AuthProvider, null, createElement(RequestsPage, { inbox: true })),
      ),
    );
    mountedRoots.push(mounted);
    await flushReact();
    await flushReact();

    expect(mounted.container.querySelector("h1")?.textContent).toBe("Inbox");
    expect(mounted.container.textContent).toContain(request.title);
    expect(mounted.container.textContent).toContain("Atribuie direct");
    expect(apiMocks.listAssignableUsers).not.toHaveBeenCalled();
    expect(apiMocks.listAssignmentEligibleAssignees).not.toHaveBeenCalled();
    await changeValue(labelSelect(mounted.container, "Divizie responsabilă"), divisionId);
    await flushReact();
    expect(mounted.container.textContent).toContain(assignee.displayName);
    expect(apiMocks.listRequestAttachments).not.toHaveBeenCalled();

    await dispatchClick(photoButton(mounted.container));
    await flushReact();
    expect(apiMocks.listRequestAttachments).toHaveBeenCalledTimes(1);
    expect(apiMocks.listRequestAttachments).toHaveBeenCalledWith("test-token", requestId);

    expect(mounted.container.querySelector("h1")?.textContent).toBe("Inbox");
    expect(mounted.container.textContent).toContain(request.title);
    expect(mounted.container.textContent).toContain("Atribuie direct");
    expect(mounted.container.querySelector('input[type="file"]')).toBeNull();
    const buttonLabels = Array.from(mounted.container.querySelectorAll("button"), (button) =>
      button.textContent?.trim(),
    );
    expect(buttonLabels).not.toContain("Încarcă fotografie");
    expect(buttonLabels).not.toContain("Șterge fotografia");
    expect(buttonLabels).not.toContain("Anulează fotografia");
  });

  it("linked approver can decide in Inbox without broad Task access or legacy review actions",async()=>{
    const linked={id:requestId,code:request.code,title:request.title,description:request.description,requestedDecision:"Synthetic decision",
      sourceTaskId:assignedTask.id,locationId,status:"SUBMITTED" as const,approvalAuthorityType:"EXECUTIVE" as const,
      approvalDivision:null,fulfillmentDivision:null,blocksCompletion:true,reporter:{id:request.reporterId,displayName:"Synthetic reporter"},
      createdAt:request.createdAt,decidedById:null,decidedAt:null,decisionReason:null,supersedesApprovalId:null,fulfillmentTask:null};
    apiMocks.listInbox.mockResolvedValue([{...request,kind:"APPROVAL_REQUEST",sourceTaskId:assignedTask.id,linkedApproval:linked}]);
    apiMocks.listTasks.mockResolvedValue([]);apiMocks.decideTaskApproval.mockResolvedValue({...linked,status:"APPROVED"});
    const mounted=await mountReact(createElement(MemoryRouter,{initialEntries:["/inbox"]},createElement(AuthProvider,null,createElement(RequestsPage,{inbox:true}))));
    mountedRoots.push(mounted);await flushReact();await flushReact();
    expect(mounted.container.querySelector('[aria-label="Decizie aprobare linked"]')).not.toBeNull();
    expect(mounted.container.textContent).not.toContain("Preia");
    expect(apiMocks.listRequestAttachments).not.toHaveBeenCalled();
    await dispatchClick(exactButton(mounted.container,"Aprobă"));
    apiMocks.listInbox.mockResolvedValue([]);
    await dispatchEventInAct(mounted.container.querySelector('form[aria-label="Decizie aprobare"]')!,new Event("submit",{bubbles:true,cancelable:true}));
    await flushReact();expect(apiMocks.decideTaskApproval).toHaveBeenCalledWith("test-token",assignedTask.id,requestId,{decision:"APPROVE"});
    expect(apiMocks.takeRequestForReview).not.toHaveBeenCalled();expect(apiMocks.decideRequestReview).not.toHaveBeenCalled();
    expect(apiMocks.listInbox).toHaveBeenCalledTimes(2);
  });

  it.each(["direct", "approve", "change"] as const)(
    "defaults the %s assignment deadline to minute 00 and resets it after success",
    async (mode) => {
      const proposal = {
        id: "5b7574ee-13a4-44a8-8ec0-d5a1da3e4104",
        proposedAssigneeId: assignee.id,
        proposedAssigneeName: assignee.displayName,
        proposedAt: "2026-08-23T00:30:00.000Z",
        proposedById: request.reporterId,
        status: "PENDING",
      } as const;
      const item =
        mode === "direct"
          ? assignmentRequest
          : { ...assignmentRequest, assignmentProposal: proposal };
      apiMocks.listInbox.mockResolvedValue([item]);
      apiMocks.assignRequest.mockResolvedValue(item);
      apiMocks.decideAssignment.mockResolvedValue(item);
      const mounted = await mountReact(
        createElement(
          MemoryRouter,
          { initialEntries: ["/inbox"] },
          createElement(AuthProvider, null, createElement(RequestsPage, { inbox: true })),
        ),
      );
      mountedRoots.push(mounted);
      await flushReact();
      await flushReact();

      const panel = mounted.container.querySelector(".assignment-panel");
      if (!(panel instanceof HTMLElement)) throw new Error("Assignment panel is missing.");
      const deadline = panel.querySelector('.assignment-deadline-picker input[aria-label="Termen"]');
      if (!(deadline instanceof HTMLInputElement)) throw new Error("Deadline picker is missing.");
      const selectedDivision = labelSelect(panel, "Divizie responsabilă");
      expect(panel.querySelector(".assignment-deadline-picker")?.getAttribute("data-minute")).toBe("00");
      const label =
        mode === "direct"
          ? "Atribuie direct"
          : mode === "approve"
            ? "Aprobă atribuirea"
            : "Schimbă și atribuie";
      await changeValue(selectedDivision, divisionId);
      await flushReact();
      if (mode === "change") await dispatchClick(exactButton(panel, "Modifică"));
      if (mode !== "approve") {
        await changeValue(
          labelSelect(panel, mode === "direct" ? "Executant" : "Alt executant eligibil"),
          assignee.id,
        );
      }
      expect(exactButton(panel, label).disabled).toBe(true);
      await changeValue(deadline, "2020-09-03 18:00");
      expect(exactButton(panel, label).disabled).toBe(true);
      await changeValue(deadline, "2030-09-03 18:00");
      expect(exactButton(panel, label).disabled).toBe(false);
      await dispatchClick(exactButton(panel, label));
      await flushReact();
      const dueAt = new Date("2030-09-03T18:00").toISOString();
      if (mode === "direct") {
        expect(apiMocks.assignRequest).toHaveBeenCalledWith("test-token", requestId, {
          assigneeId: assignee.id,
          dueAt,
          responsibleDivisionId: divisionId,
        });
      } else {
        expect(apiMocks.decideAssignment).toHaveBeenCalledWith(
          "test-token",
          requestId,
          mode === "approve"
            ? { action: "APPROVE", dueAt, responsibleDivisionId: divisionId }
            : {
                action: "CHANGE",
                assigneeId: assignee.id,
                dueAt,
                responsibleDivisionId: divisionId,
              },
        );
      }
      expect(deadline.value).toBe("");
      expect(panel.querySelector(".assignment-deadline-picker")?.getAttribute("data-minute")).toBe("00");
    },
  );

  it.each([
    ["PROBLEM_REPORT", "Fotografii sesizare"],
    ["APPROVAL_REQUEST", "Fotografii justificative"],
    ["SUGGESTION", "Fotografii sugestie"],
  ] as const)("uses the contextual %s request photo label", async (kind, photoLabel) => {
    const current: WorkRequestDto = {
      ...request,
      expectedBenefit: kind === "SUGGESTION" ? request.expectedBenefit : undefined,
      kind,
      requestedDecision: kind === "APPROVAL_REQUEST" ? "Decizie sintetică" : undefined,
      status: kind === "PROBLEM_REPORT" ? "AWAITING_TRIAGE" : "SUBMITTED",
    };
    saveStoredAuthSession(localStorage, { principal: reporterPrincipal, token: "test-token" });
    apiMocks.getMe.mockResolvedValue(reporterPrincipal);
    apiMocks.listRequests.mockResolvedValue([current]);
    apiMocks.listRequestAttachments.mockResolvedValue([]);
    markAttachmentFeatureAvailable();
    const mounted = await mountReact(
      createElement(
        MemoryRouter,
        { initialEntries: ["/requests"] },
        createElement(AuthProvider, null, createElement(RequestsPage)),
      ),
    );
    mountedRoots.push(mounted);
    await flushReact();
    await flushReact();

    await dispatchClick(photoButton(mounted.container));
    await flushReact();

    expect(
      Array.from(mounted.container.querySelectorAll("h4")).some(
        (heading) => heading.textContent === photoLabel,
      ),
    ).toBe(true);
    expect(mounted.container.querySelector(`ul[aria-label="${photoLabel}"]`)).toBeNull();
    expect(mounted.container.textContent).toContain(photoLabel);
    expect(mounted.container.textContent).toContain("Nu există fotografii.");
  });

  it.each([
    ["APPROVAL_REQUEST", "Aprobare"],
    ["SUGGESTION", "Sugestie"],
  ] as const)(
    "takes a submitted %s for review, navigates to Cereri, and opens the exact item",
    async (kind, label) => {
      const submitted: WorkRequestDto = {
        ...request,
        expectedBenefit: kind === "SUGGESTION" ? request.expectedBenefit : undefined,
        kind,
        requestedDecision: kind === "APPROVAL_REQUEST" ? "Decizie sintetică" : undefined,
      };
      const reviewed: WorkRequestDto = {
        ...submitted,
        status: "IN_REVIEW",
      };
      apiMocks.listInbox.mockResolvedValue([submitted]);
      apiMocks.listRequests.mockResolvedValue([reviewed]);
      apiMocks.takeRequestForReview.mockResolvedValue(reviewed);
      const mounted = await mountReact(
        createElement(
          MemoryRouter,
          { initialEntries: ["/inbox"] },
          createElement(
            AuthProvider,
            null,
            createElement(
              Routes,
              null,
              createElement(Route, {
                element: createElement(RequestsPage, { inbox: true }),
                path: "/inbox",
              }),
              createElement(Route, { element: createElement(RequestsPage), path: "/requests" }),
            ),
          ),
        ),
      );
      mountedRoots.push(mounted);
      await flushReact();

      expect(mounted.container.textContent).toContain(label);
      expect(mounted.container.textContent).toContain("Trimisă");
      expect(mounted.container.textContent).not.toContain("Atribuie direct");
      const takeButton = Array.from(mounted.container.querySelectorAll("button")).find(
        (button) => button.textContent?.trim() === "Preia spre analiză",
      );
      if (!(takeButton instanceof HTMLButtonElement)) {
        throw new Error("Review takeover button is missing.");
      }

      await dispatchClick(takeButton);
      await flushReact();
      await flushReact();

      expect(apiMocks.takeRequestForReview).toHaveBeenCalledWith("test-token", requestId);
      expect(apiMocks.listRequests).toHaveBeenCalledTimes(1);
      expect(mounted.container.textContent).toContain("Cererile mele");
      expect(mounted.container.textContent).toContain(submitted.title);
      expect(mounted.container.textContent).toContain("În analiză");
      expect(mounted.container.querySelector('button[aria-expanded="true"]')).not.toBeNull();
      expect(document.activeElement?.id).toBe(`request-${requestId}`);
      expect(mounted.container.textContent).toContain(
        kind === "APPROVAL_REQUEST" ? "Decizia solicitată:" : "Beneficiul așteptat:",
      );
    },
  );

  it.each([
    ["APPROVAL_REQUEST", "Decizia solicitată:", "Decizie sintetică"],
    ["SUGGESTION", "Beneficiul așteptat:", "Mounted UI verification"],
  ] as const)("opens a %s card manually in Cereri", async (kind, detailLabel, detailValue) => {
    const reviewItem: WorkRequestDto = {
      ...request,
      expectedBenefit: kind === "SUGGESTION" ? detailValue : undefined,
      kind,
      requestedDecision: kind === "APPROVAL_REQUEST" ? detailValue : undefined,
      status: "IN_REVIEW",
    };
    apiMocks.listRequests.mockResolvedValue([reviewItem]);
    const mounted = await mountReact(
      createElement(
        MemoryRouter,
        { initialEntries: ["/requests"] },
        createElement(AuthProvider, null, createElement(RequestsPage)),
      ),
    );
    mountedRoots.push(mounted);
    await flushReact();

    expect(mounted.container.textContent).toContain("În analiză");
    expect(mounted.container.querySelector(".request-status.review")?.textContent).toContain(
      "În analiză",
    );
    expect(mounted.container.textContent).not.toContain(detailLabel);
    const openButton = Array.from(mounted.container.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Deschide",
    );
    if (!(openButton instanceof HTMLButtonElement)) throw new Error("Open button is missing.");
    await dispatchClick(openButton);
    await flushReact();

    expect(openButton.getAttribute("aria-expanded")).toBe("true");
    expect(mounted.container.textContent).toContain(detailLabel);
    expect(mounted.container.textContent).toContain(detailValue);
    expect(mounted.container.textContent).toContain(
      kind === "APPROVAL_REQUEST" ? "Aprobă" : "Acceptă",
    );
    expect(mounted.container.textContent).toContain("Respinge");
  });

  it("opens the requested review card after refreshing Cereri", async () => {
    apiMocks.listRequests.mockResolvedValue([{ ...request, status: "IN_REVIEW" }]);
    const mounted = await mountReact(
      createElement(
        MemoryRouter,
        { initialEntries: [`/requests?requestId=${request.id}`] },
        createElement(AuthProvider, null, createElement(RequestsPage)),
      ),
    );
    mountedRoots.push(mounted);
    await flushReact();
    await flushReact();

    expect(mounted.container.querySelector('button[aria-expanded="true"]')).not.toBeNull();
    expect(document.activeElement?.id).toBe(`request-${requestId}`);
    expect(mounted.container.textContent).toContain("Beneficiul așteptat:");
  });

  it.each([
    ["APPROVAL_REQUEST", "Aprobă", "APPROVE", "APPROVED", "Aprobată", "positive"],
    ["APPROVAL_REQUEST", "Respinge", "REJECT", "REJECTED", "Respinsă", "negative"],
    ["SUGGESTION", "Acceptă", "ACCEPT", "ACCEPTED", "Acceptată", "positive"],
    ["SUGGESTION", "Respinge", "REJECT", "REJECTED", "Respinsă", "negative"],
  ] as const)(
    "updates an in-review %s after the %s action and keeps its card in Cereri",
    async (kind, buttonLabel, action, status, statusLabel, tone) => {
      const reviewItem: WorkRequestDto = {
        ...request,
        expectedBenefit: kind === "SUGGESTION" ? request.expectedBenefit : undefined,
        kind,
        requestedDecision: kind === "APPROVAL_REQUEST" ? "Decizie sintetică" : undefined,
        status: "IN_REVIEW",
      };
      apiMocks.listRequests.mockResolvedValue([reviewItem]);
      apiMocks.decideRequestReview.mockResolvedValue({ ...reviewItem, status });
      const mounted = await mountReact(
        createElement(
          MemoryRouter,
          { initialEntries: [`/requests?requestId=${requestId}`] },
          createElement(AuthProvider, null, createElement(RequestsPage)),
        ),
      );
      mountedRoots.push(mounted);
      await flushReact();
      await flushReact();

      const actionButton = Array.from(mounted.container.querySelectorAll("button")).find(
        (button) => button.textContent?.trim() === buttonLabel,
      );
      if (!(actionButton instanceof HTMLButtonElement)) {
        throw new Error(`${buttonLabel} button is missing.`);
      }
      if (kind === "APPROVAL_REQUEST") {
        const comment = mounted.container.querySelector(".review-decision-actions textarea");
        if (!(comment instanceof HTMLTextAreaElement)) throw new Error("Comment field missing");
        await changeValue(comment, "Instrucțiune sintetică");
      }
      await dispatchClick(actionButton);
      await flushReact();

      expect(apiMocks.decideRequestReview).toHaveBeenCalledWith("test-token", requestId, {
        action,
        ...(kind === "APPROVAL_REQUEST" ? { decisionComment: "Instrucțiune sintetică" } : {}),
      });
      expect(mounted.container.textContent).toContain(reviewItem.title);
      expect(mounted.container.querySelector(`.request-status.${tone}`)?.textContent).toContain(
        statusLabel,
      );
      expect(mounted.container.querySelector('button[aria-expanded="true"]')).not.toBeNull();
      expect(mounted.container.textContent).not.toContain("Marchează ca implementată");
    },
  );

  it("renders actionable Tasks before informational Approval, Suggestion, and Blockage history", async () => {
    const approval: WorkRequestDto = {
      ...request,
      createdAt: "2026-08-23T03:00:00.000Z",
      expectedBenefit: undefined,
      id: "84f652d3-12c0-4e31-8373-1a4785fb58f3",
      kind: "APPROVAL_REQUEST",
      requestedDecision: "Synthetic approval decision.",
      title: "Synthetic submitted approval",
    };
    apiMocks.listInbox.mockResolvedValue([request, approval]);
    apiMocks.listManagerNotifications.mockResolvedValue([operationalNotification]);
    apiMocks.listTasks.mockResolvedValue([assignedTask]);

    const mounted = await mountReact(
      createElement(
        MemoryRouter,
        { initialEntries: ["/inbox"] },
        createElement(AuthProvider, null, createElement(RequestsPage, { inbox: true })),
      ),
    );
    mountedRoots.push(mounted);
    await flushReact();

    const feedItems = Array.from(mounted.container.querySelectorAll(".inbox-list > .inbox-item"));
    expect(feedItems).toHaveLength(4);
    expect(feedItems.map((item) => item.querySelector("h2, h3")?.textContent)).toEqual([
      assignedTask.title,
      approval.title,
      operationalNotification.title,
      request.title,
    ]);
    expect(feedItems.map((item) => item.querySelector(".request-meta span")?.textContent)).toEqual([
      "Task",
      "Aprobare",
      "Blocaj raportat",
      "Sugestie",
    ]);
    expect(mounted.container.textContent).toContain("De preluat");
    expect(mounted.container.textContent).not.toContain("Necesită atenție");
    expect(mounted.container.textContent).not.toContain("Blocaje și rezolvări");
  });

  it("defaults to unread information and sorts all notice types together with Toate", async () => {
    const unreadApproval: WorkRequestDto = {
      ...request,
      createdAt: "2026-08-23T03:00:00.000Z",
      expectedBenefit: undefined,
      id: "84f652d3-12c0-4e31-8373-1a4785fb5801",
      kind: "APPROVAL_REQUEST",
      requestedDecision: "Synthetic approval decision.",
      title: "Unread approval",
    };
    const readDecision: WorkRequestDto = {
      ...unreadApproval,
      decisionReadAt: "2026-08-23T06:05:00.000Z",
      id: "84f652d3-12c0-4e31-8373-1a4785fb5802",
      reporterId: principal.userId,
      status: "APPROVED",
      title: "Read approval decision",
      updatedAt: "2026-08-23T06:00:00.000Z",
    };
    const readNotification: ManagerNotificationDto = {
      ...operationalNotification,
      createdAt: "2026-08-23T05:00:00.000Z",
      id: "84f652d3-12c0-4e31-8373-1a4785fb5803",
      read: true,
      readAt: "2026-08-23T05:05:00.000Z",
      title: "Read task notification",
    };
    apiMocks.listInbox.mockResolvedValue([request, unreadApproval, readDecision]);
    apiMocks.listManagerNotifications.mockResolvedValue([operationalNotification, readNotification]);
    apiMocks.listTasks.mockResolvedValue([assignedTask]);
    apiMocks.listJustificationNotifications.mockResolvedValue([{
      id: "notice-j", taskId: assignedTask.id, taskCode: "BT-J", title: "Justificare recentă",
      justificationRequestId: "req", assignmentCycleId: "cycle", type: "JUSTIFICATION_RESPONDED",
      state: "COMPLETED", currentAssignment: true, createdAt: "2026-08-23T03:30:00.000Z", read: false, reason: null,
    }]);
    apiMocks.listTaskAssignmentNotifications.mockResolvedValue([{
      id: "notice-a", task: { ...assignedTask, title: "Task început recent" }, type: "TASK_STARTED",
      createdAt: "2026-08-23T03:15:00.000Z",
    }]);
    const baseOverview = apiMocks.getAttentionOverview.getMockImplementation()!;
    apiMocks.getAttentionOverview.mockImplementation(async (token: string) => ({
      ...await baseOverview(token),
      entries: [
        { kind: "assignment", id: "notice-a", taskId: assignedTask.id, action: false, read: false },
        { kind: "conversation", id: "notice-chat", taskId: assignedTask.id, title: "Conversație nouă",
          action: false, read: false, createdAt: "2026-08-23T04:00:00.000Z" },
        { kind: "conversation", id: "notice-old-chat", taskId: assignedTask.id, title: "Conversație citită",
          action: false, read: true, createdAt: "2026-08-23T07:00:00.000Z" },
      ],
    }));

    const mounted = await mountReact(
      createElement(
        MemoryRouter,
        { initialEntries: ["/inbox"] },
        createElement(AuthProvider, null, createElement(RequestsPage, { inbox: true })),
      ),
    );
    mountedRoots.push(mounted);
    await flushReact();

    expect(
      inboxFilterButton(mounted.container, "Filtru stare", "Necitite").getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      inboxFilterButton(mounted.container, "Filtru categorie", "Toate").getAttribute(
        "aria-pressed",
      ),
    ).toBe("true");
    const unreadTitles = [
      assignedTask.title, "Conversație nouă", "BT-J · Justificare recentă", "Task început recent",
      unreadApproval.title, operationalNotification.title, request.title,
    ];
    expect(inboxItemTitles(mounted.container)).toEqual(unreadTitles);
    await dispatchClick(inboxFilterButton(mounted.container, "Filtru stare", "Toate"));
    expect(inboxItemTitles(mounted.container)).toEqual([
      ...unreadTitles, "Conversație citită", readDecision.title, readNotification.title,
    ]);
    await dispatchClick(inboxFilterButton(mounted.container, "Filtru stare", "Citite"));
    expect(inboxItemTitles(mounted.container)).toEqual([
      assignedTask.title, "Conversație citită", readDecision.title, readNotification.title,
    ]);
  });

  it("filters by read state and domain category with AND semantics", async () => {
    const problem: WorkRequestDto = {
      ...assignmentRequest,
      createdAt: "2026-08-23T03:00:00.000Z",
      id: "84f652d3-12c0-4e31-8373-1a4785fb5810",
      title: "Operational problem",
    };
    const approval: WorkRequestDto = {
      ...request,
      createdAt: "2026-08-23T04:00:00.000Z",
      expectedBenefit: undefined,
      id: "84f652d3-12c0-4e31-8373-1a4785fb5811",
      kind: "APPROVAL_REQUEST",
      requestedDecision: "Synthetic approval decision.",
      title: "Pending approval",
    };
    const readSuggestion: WorkRequestDto = {
      ...request,
      decisionReadAt: "2026-08-23T05:05:00.000Z",
      id: "84f652d3-12c0-4e31-8373-1a4785fb5812",
      reporterId: principal.userId,
      status: "ACCEPTED",
      title: "Read suggestion decision",
      updatedAt: "2026-08-23T05:00:00.000Z",
    };
    const readNotification: ManagerNotificationDto = {
      ...operationalNotification,
      createdAt: "2026-08-23T06:00:00.000Z",
      id: "84f652d3-12c0-4e31-8373-1a4785fb5813",
      read: true,
      readAt: "2026-08-23T06:05:00.000Z",
      title: "Read task notification",
    };
    apiMocks.listInbox.mockResolvedValue([problem, approval, request, readSuggestion]);
    apiMocks.listManagerNotifications.mockResolvedValue([operationalNotification, readNotification]);
    apiMocks.listTasks.mockResolvedValue([assignedTask]);

    const mounted = await mountReact(
      createElement(
        MemoryRouter,
        { initialEntries: ["/inbox"] },
        createElement(AuthProvider, null, createElement(RequestsPage, { inbox: true })),
      ),
    );
    mountedRoots.push(mounted);
    await flushReact();

    await dispatchClick(inboxFilterButton(mounted.container, "Filtru stare", "Necitite"));
    expect(inboxItemTitles(mounted.container)).not.toContain(readSuggestion.title);
    expect(inboxItemTitles(mounted.container)).not.toContain(readNotification.title);

    await dispatchClick(inboxFilterButton(mounted.container, "Filtru categorie", "Task"));
    expect(inboxItemTitles(mounted.container)).toEqual([
      assignedTask.title,
      problem.title,
      operationalNotification.title,
    ]);

    await dispatchClick(inboxFilterButton(mounted.container, "Filtru stare", "Citite"));
    expect(inboxItemTitles(mounted.container)).toEqual([assignedTask.title, readNotification.title]);

    await dispatchClick(inboxFilterButton(mounted.container, "Filtru categorie", "Aprobare"));
    expect(inboxItemTitles(mounted.container)).toEqual([]);

    await dispatchClick(inboxFilterButton(mounted.container, "Filtru stare", "Toate"));
    expect(inboxItemTitles(mounted.container)).toEqual([approval.title]);

    await dispatchClick(inboxFilterButton(mounted.container, "Filtru categorie", "Sugestie"));
    expect(inboxItemTitles(mounted.container)).toEqual([request.title, readSuggestion.title]);
  });

  it("reorders and filters task notifications immediately after they are marked read", async () => {
    const secondUnread: ManagerNotificationDto = {
      ...operationalNotification,
      createdAt: "2026-08-23T00:30:00.000Z",
      id: "84f652d3-12c0-4e31-8373-1a4785fb5820",
      taskId: "84f652d3-12c0-4e31-8373-1a4785fb5821",
      title: "Second unread task notification",
    };
    const existingRead: ManagerNotificationDto = {
      ...operationalNotification,
      createdAt: "2026-08-23T02:00:00.000Z",
      id: "84f652d3-12c0-4e31-8373-1a4785fb5822",
      read: true,
      readAt: "2026-08-23T02:05:00.000Z",
      taskId: "84f652d3-12c0-4e31-8373-1a4785fb5823",
      title: "Existing read task notification",
    };
    apiMocks.listInbox.mockResolvedValue([]);
    let notifications = [operationalNotification, secondUnread, existingRead];
    apiMocks.listManagerNotifications.mockImplementation(async () => notifications);
    apiMocks.markManagerNotificationRead.mockImplementation(async (_token: string, notificationId: string) => {
      const updated = { ...notifications.find(item => item.id === notificationId)!, read: true, readAt: "2026-08-23T03:00:00.000Z" };
      notifications = notifications.map(item => item.id === notificationId ? updated : item);
      return updated;
    });

    const router = createMemoryRouter([{
      path: "*",
      element: createElement(AuthProvider, null, createElement(Routes, null,
        createElement(Route, { path: "/inbox", element: createElement(RequestsPage, { inbox: true }) }),
        createElement(Route, { path: "/tasks", element: createElement("div", null, "Task detail") }))),
    }], { initialEntries: ["/inbox"] });
    const mounted = await mountReact(createElement(RouterProvider, { router }));
    mountedRoots.push(mounted);
    await flushReact();

    await dispatchClick(inboxFilterButton(mounted.container, "Filtru stare", "Toate"));
    expect(inboxItemTitles(mounted.container)).toEqual([
      operationalNotification.title,
      secondUnread.title,
      existingRead.title,
    ]);
    const firstOpenButton = Array.from(mounted.container.querySelectorAll(`#notification-task-${operationalNotification.taskId} button`)).find(b=>b.textContent==="Deschide taskul");
    if (!(firstOpenButton instanceof HTMLButtonElement)) {
      throw new Error("First open task button is missing.");
    }
    await dispatchClick(firstOpenButton);
    expect(router.state.location.pathname).toBe("/tasks");
    await runInAct(() => router.navigate(-1));
    await flushReact();
    expect(inboxItemTitles(mounted.container)).toEqual([
      secondUnread.title,
      existingRead.title,
      operationalNotification.title,
    ]);

    await dispatchClick(inboxFilterButton(mounted.container, "Filtru stare", "Necitite"));
    expect(inboxItemTitles(mounted.container)).toEqual([secondUnread.title]);
    const secondOpenButton = Array.from(mounted.container.querySelectorAll(`#notification-task-${secondUnread.taskId} button`)).find(b=>b.textContent==="Deschide taskul");
    if (!(secondOpenButton instanceof HTMLButtonElement)) {
      throw new Error("Second open task button is missing.");
    }
    await dispatchClick(secondOpenButton);
    expect(router.state.location.pathname).toBe("/tasks");
    await runInAct(() => router.navigate(-1));
    await flushReact();

    expect(inboxItemTitles(mounted.container)).toEqual([]);
    await dispatchClick(inboxFilterButton(mounted.container, "Filtru stare", "Citite"));
    expect(inboxItemTitles(mounted.container)).toEqual([
      existingRead.title,
      operationalNotification.title,
      secondUnread.title,
    ]);
  });

  it("renders an assigned task as an actionable Inbox item", async () => {
    apiMocks.listTasks.mockResolvedValue([assignedTask]);
    const mounted = await mountReact(
      createElement(
        MemoryRouter,
        { initialEntries: ["/inbox"] },
        createElement(AuthProvider, null, createElement(RequestsPage, { inbox: true })),
      ),
    );
    mountedRoots.push(mounted);
    await flushReact();

    expect(mounted.container.textContent).toContain(assignedTask.title);
    expect(mounted.container.textContent).toContain("Așteaptă preluarea");
    expect(
      mounted.container.querySelector(
        `a[href="/tasks?taskId=${encodeURIComponent(assignedTask.id)}"]`,
      )?.textContent,
    ).toContain("Deschide taskul");
  });

  function managerOpenButton(mounted: MountedReact): HTMLButtonElement {
    const button = [...mounted.container.querySelectorAll(".notification-card button")]
      .find(candidate => candidate.textContent === "Deschide taskul");
    if (!(button instanceof HTMLButtonElement)) throw new Error("Missing operational Task navigation button.");
    return button;
  }

  it("makes a failed or uncertain read explicit, leaves the route open, and retries through the same receipt", async () => {
    apiMocks.listInbox.mockResolvedValue([]);
    apiMocks.listManagerNotifications.mockResolvedValue([operationalNotification]);
    apiMocks.markManagerNotificationRead
      .mockRejectedValueOnce(new ApiError("Accesul a fost refuzat.", 403))
      .mockRejectedValueOnce(new TypeError("Network connection lost"))
      .mockResolvedValueOnce({ ...operationalNotification, read: true });
    const mounted = await mountReact(createElement(MemoryRouter, { initialEntries: ["/inbox"] },
      createElement(AuthProvider, null, createElement(Routes, null,
        createElement(Route, { path: "/inbox", element: createElement(RequestsPage, { inbox: true }) }),
        createElement(Route, { path: "/tasks", element: createElement(CurrentAddress) }),
      )),
    ));
    mountedRoots.push(mounted);
    await flushReact();

    await dispatchClick(managerOpenButton(mounted));
    await flushReact();
    expect(mounted.container.querySelector("[role=alert]")?.textContent).toBe("Accesul a fost refuzat.");
    expect(managerOpenButton(mounted).disabled).toBe(false);
    await dispatchClick(managerOpenButton(mounted));
    await flushReact();
    expect(mounted.container.querySelector("[role=alert]")?.textContent).toContain("Citirea nu a putut fi confirmată.");
    expect(mounted.container.querySelector(".notification-card.unread")).not.toBeNull();
    expect(mounted.container.querySelector("[data-address]")).toBeNull();

    await dispatchClick(managerOpenButton(mounted));
    await flushReact();
    const receipt = `inbox-read:${principal.userId}:manager:${operationalNotification.id}`;
    expect(apiMocks.markManagerNotificationRead.mock.calls).toEqual([
      ["test-token", operationalNotification.id, receipt],
      ["test-token", operationalNotification.id, receipt],
      ["test-token", operationalNotification.id, receipt],
    ]);
    expect(mounted.container.querySelector("[data-address]")?.textContent).toBe(`?taskId=${operationalNotification.taskId}`);
  });

  it("does not override Back when an Inbox read settles after leaving the page", async () => {
    apiMocks.listInbox.mockResolvedValue([]);
    apiMocks.listManagerNotifications.mockResolvedValue([operationalNotification]);
    let confirmRead!: (notification: ManagerNotificationDto) => void;
    apiMocks.markManagerNotificationRead.mockImplementationOnce(() =>
      new Promise<ManagerNotificationDto>(resolve => { confirmRead = resolve; }));
    const router = createMemoryRouter([{
      element: createElement(AuthProvider, null, createElement(Outlet)),
      children: [
        { path: "/", element: createElement("p", null, "Before Inbox") },
        { path: "/inbox", element: createElement(RequestsPage, { inbox: true }) },
        { path: "/tasks", element: createElement(CurrentAddress) },
      ],
    }], { initialEntries: ["/", "/inbox"], initialIndex: 1 });
    const mounted = await mountReact(createElement(RouterProvider, { router }));
    mountedRoots.push(mounted);
    await flushReact();
    await dispatchClick(managerOpenButton(mounted));
    await runInAct(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe("/");
    await runInAct(() => confirmRead({ ...operationalNotification, read: true }));
    await flushReact();
    expect(router.state.location.pathname).toBe("/");
    expect(mounted.container.textContent).toContain("Before Inbox");
  });

  it("marks an unread blockage notification and keeps task navigation working", async () => {
    apiMocks.listInbox.mockResolvedValue([]);
    apiMocks.listManagerNotifications.mockResolvedValue([operationalNotification]);
    let confirmRead!: (notification: ManagerNotificationDto) => void;
    apiMocks.markManagerNotificationRead.mockImplementationOnce(() =>
      new Promise<ManagerNotificationDto>(resolve => { confirmRead = resolve; }));
    const invalidate = vi.fn();
    window.addEventListener("barrels:notifications-changed", invalidate);
    try {
      const mounted = await mountReact(
        createElement(
          MemoryRouter,
          { initialEntries: ["/inbox"] },
          createElement(AuthProvider, null, createElement(Routes, null,
            createElement(Route, { element: createElement(RequestsPage, { inbox: true }), path: "/inbox" }),
            createElement(Route, { element: createElement("p", null, "Synthetic task route"), path: "/tasks" }),
          )),
        ),
      );
      mountedRoots.push(mounted);
      await flushReact();

      const button = managerOpenButton(mounted);
      await dispatchClick(button);
      await flushReact();
      expect(button.disabled).toBe(true);
      expect(button.getAttribute("aria-busy")).toBe("true");
      expect(mounted.container.querySelector(".notification-card [role=status]")?.textContent)
        .toBe("Se deschide notificarea…");
      expect(mounted.container.querySelector(".notification-card.unread")).not.toBeNull();
      expect(mounted.container.textContent).not.toContain("Synthetic task route");
      expect(invalidate).not.toHaveBeenCalled();
      await dispatchClick(button);
      expect(apiMocks.markManagerNotificationRead).toHaveBeenCalledTimes(1);
      expect(apiMocks.markManagerNotificationRead).toHaveBeenCalledWith(
        "test-token", operationalNotification.id, `inbox-read:${principal.userId}:manager:${operationalNotification.id}`,
      );

      await runInAct(() => confirmRead({ ...operationalNotification, read: true }));
      await flushReact();
      expect(invalidate).toHaveBeenCalledTimes(1);
      expect(mounted.container.textContent).toContain("Synthetic task route");
    } finally {
      window.removeEventListener("barrels:notifications-changed", invalidate);
    }
  });

  it("opens the exact Task conversation from an unread resolution review in Inbox", async () => {
    const resolved: ManagerNotificationDto = {
      ...operationalNotification, type: "TASK_RESOLVED", taskStatus: "RESOLVED", assigneeId: "other-executor",
      message: "Prima rezolvare:\nVerificat: probă inițială.",
    };
    apiMocks.listInbox.mockResolvedValue([]);
    apiMocks.listManagerNotifications.mockResolvedValue([resolved]);
    apiMocks.markManagerNotificationRead.mockResolvedValue({ ...resolved, read: true });
    const mounted = await mountReact(createElement(
      MemoryRouter, { initialEntries: ["/inbox"] },
      createElement(AuthProvider, null, createElement(Routes, null,
        createElement(Route, { path: "/inbox", element: createElement(RequestsPage, { inbox: true }) }),
        createElement(Route, { path: "/tasks", element: createElement(CurrentAddress) }),
      )),
    ));
    mountedRoots.push(mounted);
    await flushReact();
    const panel = mounted.container.querySelector(".verification-panel")!;
    const open = [...panel.querySelectorAll("button")].find(button => button.textContent === "Deschide conversația");
    expect(mounted.container.querySelector(".notification-body strong.reported-resolution")?.textContent).toBe(resolved.message);
    expect(open).toBeDefined();
    expect(panel.querySelector("textarea")).toBeNull();
    await dispatchClick(open!); await flushReact();
    expect(apiMocks.markManagerNotificationRead).toHaveBeenCalledWith(
      "test-token", resolved.id, `inbox-read:${principal.userId}:manager:${resolved.id}`,
    );
    expect(mounted.container.querySelector("[data-address]")?.textContent).toBe(`?taskId=${resolved.taskId}&conversation=1`);
  });

  it.each([
    ["TASK_BLOCKAGE_REVIEW_SCHEDULED", "Blocaj în așteptare", "Reverificare la"],
    ["TASK_BLOCKAGE_REVIEW_DUE", "Blocaj necesită reevaluare", "Necesită reevaluare"],
  ] as const)("renders %s as a current blocked Inbox state", async (type, heading, state) => {
    const notification: ManagerNotificationDto = {
      ...operationalNotification,
      blockedReviewAt:
        type === "TASK_BLOCKAGE_REVIEW_SCHEDULED"
          ? new Date(Date.now() + 86_400_000).toISOString()
          : new Date(Date.now() - 1_000).toISOString(),
      taskStatus: "BLOCKED",
      type,
    };
    apiMocks.listInbox.mockResolvedValue([]);
    apiMocks.listManagerNotifications.mockResolvedValue([notification]);
    const mounted = await mountReact(
      createElement(
        MemoryRouter,
        { initialEntries: ["/inbox"] },
        createElement(AuthProvider, null, createElement(RequestsPage, { inbox: true })),
      ),
    );
    mountedRoots.push(mounted);
    await flushReact();

    expect(mounted.container.textContent).toContain(heading);
    expect(mounted.container.textContent).toContain(state);
    expect(mounted.container.querySelector(".notification-icon.blocked")).toBeInstanceOf(
      HTMLElement,
    );
  });

  it.each([
    ["AWAITING", "Așteaptă confirmarea planului", "Revizuiește planul"],
    ["CONFIRMED", "Plan confirmat", "Deschide taskul"],
    ["MODIFIED", "Plan modificat", "Deschide taskul"],
    ["SUPERSEDED", "Planul reluării nu mai este curent", "Deschide taskul"],
  ] as const)("renders the TASK_RESUMED %s state independently from read state", async (state, text, button) => {
    const resumed: ManagerNotificationDto = {
      ...operationalNotification,
      dueAt: "2030-08-23T10:07:00.000Z",
      resumePlanDecision:
        state === "CONFIRMED" || state === "MODIFIED"
          ? {
              decidedAt: "2026-08-29T11:00:00.000Z",
              decidedById: principal.userId,
              decidedByName: principal.displayName,
              resultingAssigneeId: assignee.id,
              resultingAssigneeName: assignee.displayName,
              resultingDueAt: "2030-08-24T10:07:00.000Z",
              resultingTaskUpdatedAt: "2026-08-29T11:00:00.000Z",
              status: state,
            }
          : undefined,
      resumePlanState: state,
      type: "TASK_RESUMED",
    };
    apiMocks.listInbox.mockResolvedValue([]);
    apiMocks.listManagerNotifications.mockResolvedValue([resumed]);
    const mounted = await mountReact(
      createElement(
        MemoryRouter,
        { initialEntries: ["/inbox"] },
        createElement(AuthProvider, null, createElement(RequestsPage, { inbox: true })),
      ),
    );
    mountedRoots.push(mounted);
    await flushReact();

    expect(mounted.container.textContent).toContain(text);
    expect(mounted.container.textContent).toContain("Necitită");
    expect(
      Array.from(mounted.container.querySelectorAll("button")).some(
        (candidate) => candidate.textContent?.trim() === button,
      ),
    ).toBe(true);
  });

  it.each([
    ["APPROVAL_REQUEST", "APPROVED", "Aprobată"],
    ["APPROVAL_REQUEST", "REJECTED", "Respinsă"],
    ["SUGGESTION", "ACCEPTED", "Acceptată"],
    ["SUGGESTION", "REJECTED", "Respinsă"],
  ] as const)(
    "shows the reporter %s/%s decision without management actions and opens it safely",
    async (kind, status, label) => {
      saveStoredAuthSession(localStorage, { principal: reporterPrincipal, token: "test-token" });
      apiMocks.getMe.mockResolvedValue(reporterPrincipal);
      const decision: WorkRequestDto = {
        ...request,
        expectedBenefit: kind === "SUGGESTION" ? request.expectedBenefit : undefined,
        kind,
        reporterId: reporterPrincipal.userId,
        requestedDecision: kind === "APPROVAL_REQUEST" ? "Synthetic decision" : undefined,
        status,
        updatedAt: "2026-08-23T04:00:00.000Z",
      };
      apiMocks.listInbox.mockResolvedValue([decision]);
      apiMocks.listRequests.mockResolvedValue([decision]);
      const mounted = await mountReact(
        createElement(
          MemoryRouter,
          { initialEntries: [`/inbox?requestId=${requestId}`] },
          createElement(
            AuthProvider,
            null,
            createElement(
              Routes,
              null,
              createElement(Route, {
                element: createElement(RequestsPage, { inbox: true }),
                path: "/inbox",
              }),
              createElement(Route, {
                element: createElement("p", null, "Synthetic request route"),
                path: "/requests",
              }),
            ),
          ),
        ),
      );
      mountedRoots.push(mounted);
      await flushReact();

      expect(mounted.container.textContent).toContain(label);
      expect(document.activeElement?.id).toBe(`request-${requestId}`);
      expect(mounted.container.textContent).not.toContain("Preia spre analiză");
      expect(mounted.container.textContent).not.toContain("Atribuie direct");
      const openButton = Array.from(mounted.container.querySelectorAll("button")).find(
        (button) => button.textContent?.trim() === "Deschide cererea",
      );
      if (!(openButton instanceof HTMLButtonElement)) throw new Error("Decision button missing.");
      await dispatchClick(openButton);
      await flushReact();

      expect(apiMocks.markRequestDecisionRead).toHaveBeenCalledWith(
        "test-token", requestId, expect.stringMatching(new RegExp(`^inbox-read:[^:]+:decision:${requestId}$`)),
      );
      expect(mounted.container.textContent).toContain("Synthetic request route");
    },
  );

  it("uses the verified counters without redundant empty messages in the default Inbox", async () => {
    apiMocks.listInbox.mockResolvedValue([]);
    const mounted = await mountReact(
      createElement(
        MemoryRouter,
        { initialEntries: ["/inbox"] },
        createElement(AuthProvider, null, createElement(RequestsPage, { inbox: true })),
      ),
    );
    mountedRoots.push(mounted);
    await flushReact();

    expect(mounted.container.textContent).toContain("0 de rezolvat");
    expect(mounted.container.textContent).toContain("0 necitite");
    expect(mounted.container.querySelector(".inbox-empty")).toBeNull();
    expect(mounted.container.querySelector(".inbox-filter-values")?.textContent).toContain("Necitite · Toate");
    expect(mounted.container.querySelector(".empty")).toBeNull();
    expect(mounted.container.textContent).not.toContain("De preluat");
    expect(mounted.container.textContent).not.toContain("Necesită atenție");
    expect(mounted.container.textContent).not.toContain("Blocaje și rezolvări");
  });

  it.each([
    ["TASK_ASSIGNED", "Task atribuit"],
    ["TASK_UNACKNOWLEDGED_REMINDER", "Task nepreluat după 5 minute"],
    ["TASK_ACKNOWLEDGED", "Task preluat"],
    ["TASK_STARTED", "Lucrul a început"],
  ] as const)(
    "keeps persistent %s visible after ACK without a false empty message",
    async (type, label) => {
      const acknowledgedTask: TaskDto = {
        ...assignedTask,
        status: "ACKNOWLEDGED",
        acknowledgedAt: "2026-08-23T01:05:00.000Z",
      };
      apiMocks.listInbox.mockResolvedValue([]);
      apiMocks.listTasks.mockResolvedValue([acknowledgedTask]);
      apiMocks.listTaskAssignmentNotifications.mockResolvedValue([{
        id: "persistent-assignment-notice", type,
        createdAt: assignedTask.createdAt, task: acknowledgedTask,
      }]);
      const mounted = await mountReact(createElement(MemoryRouter, { initialEntries: ["/inbox"] },
        createElement(AuthProvider, null, createElement(RequestsPage, { inbox: true }))));
      mountedRoots.push(mounted);
      await flushReact();
      const notices = mounted.container.querySelectorAll(`article[aria-label="${label}"]`);
      expect(notices).toHaveLength(1);
      expect(notices[0]?.textContent).toContain(acknowledgedTask.title);
      expect(notices[0]?.textContent).toContain(label);
      expect(mounted.container.querySelector(".inbox-empty")).toBeNull();
    },
  );

  it("waits for assignment notifications before explaining an empty Inbox history", async () => {
    apiMocks.listInbox.mockResolvedValue([]);
    let resolveNotices!: (items: []) => void;
    apiMocks.listTaskAssignmentNotifications.mockReturnValue(new Promise<[]>(resolve => { resolveNotices = resolve; }));
    const mounted = await mountReact(createElement(MemoryRouter, { initialEntries: ["/inbox?read=ALL"] },
      createElement(AuthProvider, null, createElement(RequestsPage, { inbox: true }))));
    mountedRoots.push(mounted);
    await flushReact();
    expect(mounted.container.querySelector(".inbox-empty")).toBeNull();
    resolveNotices([]);
    await flushReact();
    expect(mounted.container.querySelector(".inbox-empty")?.textContent).toBe("Nu ai informări.");
  });

  it("shows persistent justification notifications in the real Inbox without a false empty message", async () => {
    apiMocks.listInbox.mockResolvedValue([]);
    apiMocks.listJustificationNotifications.mockResolvedValue([{
      id: "justification-notice", taskId: assignedTask.id, taskCode: assignedTask.code, title: "Justification Task",
      justificationRequestId: "request", assignmentCycleId: "cycle", type: "JUSTIFICATION_REQUESTED",
      currentAssignment: true, state: "PENDING", createdAt: assignedTask.createdAt, read: false, reason: null,
    }]);
    const mounted = await mountReact(createElement(MemoryRouter, { initialEntries: ["/inbox"] },
      createElement(AuthProvider, null, createElement(RequestsPage, { inbox: true }))));
    mountedRoots.push(mounted); await flushReact();
    expect(mounted.container.textContent).toContain("Justification Task");
    expect(mounted.container.querySelector(".inbox-empty")).toBeNull();
  });

  it("shows request REPORT upload controls only to the eligible reporter outside Inbox", async () => {
    saveStoredAuthSession(localStorage, { principal: reporterPrincipal, token: "test-token" });
    apiMocks.getMe.mockResolvedValue(reporterPrincipal);
    apiMocks.listRequestAttachments.mockResolvedValue([]);
    const mounted = await mountReact(
      createElement(
        MemoryRouter,
        { initialEntries: ["/requests"] },
        createElement(AuthProvider, null, createElement(RequestsPage)),
      ),
    );
    mountedRoots.push(mounted);
    await flushReact();
    await dispatchClick(photoButton(mounted.container));
    await flushReact();

    expect(mounted.container.querySelector('input[aria-label="Fotografiază"]')).not.toBeNull();
    expect(
      mounted.container.querySelector('input[aria-label="Alege fotografii din galerie"]'),
    ).not.toBeNull();
  });

  it.each(["CLOSED", "CANCELLED"] as const)(
    "keeps upload controls absent for a reporter request in %s",
    async (status) => {
      saveStoredAuthSession(localStorage, { principal: reporterPrincipal, token: "test-token" });
      apiMocks.getMe.mockResolvedValue(reporterPrincipal);
      apiMocks.listRequests.mockResolvedValue([{ ...request, status }]);
      apiMocks.listRequestAttachments.mockResolvedValue([]);
      const mounted = await mountReact(
        createElement(
          MemoryRouter,
          { initialEntries: ["/requests"] },
          createElement(AuthProvider, null, createElement(RequestsPage)),
        ),
      );
      mountedRoots.push(mounted);
      await flushReact();
      await dispatchClick(photoButton(mounted.container));
      await flushReact();

      expect(mounted.container.querySelector('input[type="file"]')).toBeNull();
    },
  );

  it("shows neutral disabled feedback and removes upload controls for the reporter", async () => {
    saveStoredAuthSession(localStorage, { principal: reporterPrincipal, token: "test-token" });
    apiMocks.getMe.mockResolvedValue(reporterPrincipal);
    const mounted = await mountReact(
      createElement(
        MemoryRouter,
        { initialEntries: ["/requests"] },
        createElement(AuthProvider, null, createElement(RequestsPage)),
      ),
    );
    mountedRoots.push(mounted);
    await flushReact();
    await dispatchClick(photoButton(mounted.container));
    await flushReact();

    expect(mounted.container.textContent).toContain("Fotografiile nu sunt disponibile momentan.");
    expect(mounted.container.querySelector('input[type="file"]')).toBeNull();
  });
});
