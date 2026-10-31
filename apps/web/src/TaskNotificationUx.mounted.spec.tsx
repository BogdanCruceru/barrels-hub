// @vitest-environment jsdom

import type {
  AuthPrincipal,
  ManagerNotificationSummaryDto,
  TaskDto,
  TaskSummaryDto,
  WorkRequestDto,
} from "@barrels/contracts";
import { createElement } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "./AppShell";
import { AuthProvider } from "./auth";
import { saveStoredAuthSession } from "./auth-session";
import { HomePage } from "./HomePage";
import {
  dispatchClick,
  enableReactActEnvironment,
  flushReact,
  type MountedReact,
  mountReact,
} from "./test/mounted-react";

const apiMocks = vi.hoisted(() => ({
  getAttentionOverview: vi.fn(),
  getManagerNotificationSummary: vi.fn(),
  getMe: vi.fn(),
  getTaskSummary: vi.fn(),
  listInbox: vi.fn(),
  listTasks: vi.fn(),
}));

vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  getAttentionOverview: apiMocks.getAttentionOverview,
  getManagerNotificationSummary: apiMocks.getManagerNotificationSummary,
  getMe: apiMocks.getMe,
  getTaskSummary: apiMocks.getTaskSummary,
  listInbox: apiMocks.listInbox,
  listTasks: apiMocks.listTasks,
}));

vi.mock("./pwa", () => ({ InstallAppButton: () => null }));
vi.mock("./PushNotificationsCard", () => ({ PushNotificationsCard: () => null }));

const principal: AuthPrincipal = {
  displayName: "Synthetic Staff",
  locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
  roles: ["STAFF"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
};
const noManagerNotifications: ManagerNotificationSummaryDto = {
  adminClosed: 0,
  blocked: 0,
  resumed: 0,
  resolved: 0,
  unread: 0,
};
const activeInProgress: TaskSummaryDto = {
  active: 1,
  assigned: 0,
  blocked: 0,
  blockedActive: 0,
  blockedNeedsDecision: 0,
  inProgress: 1,
  overdue: 0,
  unread: 0,
};
const activeTask: TaskDto = {
  assigneeId: principal.userId,
  assigneeName: principal.displayName,
  blockedReviewAt: null,
  code: "BT-001",
  createdAt: "2026-08-24T08:00:00.000Z",
  description: "Synthetic active task",
  dueAt: "2030-08-24T08:00:00.000Z",
  id: "0fe92e90-19c9-4117-a386-eaaae80ecad8",
  locationId: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01",
  seenAt: "2026-08-24T08:00:00.000Z",
  sourceRequestCode: "BH-001",
  sourceRequestId: "84f652d3-12c0-4e31-8373-1a4785fb58ef",
  startedAt: "2026-08-24T08:00:00.000Z",
  status: "IN_PROGRESS",
  title: "Synthetic active task",
  updatedAt: "2026-08-24T08:00:00.000Z",
};

function CurrentLocation(): React.JSX.Element {
  const location = useLocation();
  return <output data-testid="current-location">{`${location.pathname}${location.search}`}</output>;
}

function reviewRequest(kind: "APPROVAL_REQUEST" | "SUGGESTION", id: string): WorkRequestDto {
  return {
    code: kind === "APPROVAL_REQUEST" ? "BA-001" : "BS-001",
    createdAt: "2026-08-24T08:00:00.000Z",
    description: "Synthetic request",
    id,
    kind,
    locationId: principal.locationIds[0]!,
    reporterId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103",
    status: "SUBMITTED",
    title: "Synthetic request",
    updatedAt: "2026-08-24T08:00:00.000Z",
    ...(kind === "APPROVAL_REQUEST"
      ? { requestedDecision: "Synthetic decision" }
      : { expectedBenefit: "Synthetic benefit" }),
  };
}

function problemRequest(
  id: string,
  status: WorkRequestDto["status"] = "AWAITING_TRIAGE",
): WorkRequestDto {
  return {
    code: "BH-001",
    createdAt: "2026-08-24T08:00:00.000Z",
    description: "Synthetic problem",
    id,
    kind: "PROBLEM_REPORT",
    locationId: principal.locationIds[0]!,
    reporterId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103",
    status,
    title: "Synthetic problem",
    updatedAt: "2026-08-24T08:00:00.000Z",
  };
}

function pendingProblemRequest(id: string): WorkRequestDto {
  return {
    ...problemRequest(id, "AWAITING_ASSIGNMENT_APPROVAL"),
    assignmentProposal: {
      id: "84f652d3-12c0-4e31-8373-1a4785fb58f4",
      proposedAssigneeId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4104",
      proposedAssigneeName: "Synthetic assignee",
      proposedAt: "2026-08-24T08:00:00.000Z",
      proposedById: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103",
      status: "PENDING",
    },
  };
}

const overview = (actionCount: number) => ({ taskActions: [], tasks: [], entries: [], actionCount, unreadInformationCount: 0 });

describe("task notification UX", () => {
  const mountedRoots: MountedReact[] = [];
  let restoreActEnvironment: (() => void) | undefined;

  beforeEach(() => {
    restoreActEnvironment = enableReactActEnvironment();
    localStorage.clear();
    saveStoredAuthSession(localStorage, { principal, token: "test-token" });
    apiMocks.getAttentionOverview.mockReset().mockResolvedValue(overview(0));
    apiMocks.getMe.mockReset().mockResolvedValue(principal);
    apiMocks.getTaskSummary.mockReset().mockResolvedValue(activeInProgress);
    apiMocks.getManagerNotificationSummary.mockReset().mockResolvedValue(noManagerNotifications);
    apiMocks.listInbox.mockReset().mockResolvedValue([]);
    apiMocks.listTasks.mockReset().mockResolvedValue([activeTask]);
  });

  afterEach(async () => {
    for (const mounted of mountedRoots.splice(0).reverse()) await mounted.unmount();
    localStorage.clear();
    restoreActEnvironment?.();
    vi.restoreAllMocks();
  });

  it("labels and counts assigned active work as Taskuri active on Home", async () => {
    const mounted = await mountReact(
      createElement(MemoryRouter, null, createElement(AuthProvider, null, createElement(HomePage))),
    );
    mountedRoots.push(mounted);
    await flushReact();

    expect(mounted.container.textContent).toContain("TASKURI ACTIVE");
    expect(mounted.container.textContent).toContain("Ai 1 task activ");
    expect(mounted.container.textContent).not.toContain("TASKURI DE EXECUTAT");
  });

  it("preserves the Home zero-task state", async () => {
    apiMocks.getTaskSummary.mockResolvedValue({
      ...activeInProgress,
      active: 0,
      inProgress: 0,
    });
    apiMocks.listTasks.mockResolvedValue([]);
    const mounted = await mountReact(
      createElement(MemoryRouter, null, createElement(AuthProvider, null, createElement(HomePage))),
    );
    mountedRoots.push(mounted);
    await flushReact();

    expect(mounted.container.querySelector(".task-alert")).toBeNull();
  });

  it("opens the exact task from Home when there is one active task", async () => {
    const mounted = await mountReact(
      createElement(
        MemoryRouter,
        { initialEntries: ["/"] },
        createElement(
          AuthProvider,
          null,
          createElement("div", null, createElement(HomePage), createElement(CurrentLocation)),
        ),
      ),
    );
    mountedRoots.push(mounted);
    await flushReact();

    const taskLink = mounted.container.querySelector("a.task-alert");
    expect(taskLink?.getAttribute("href")).toBe(`/tasks?taskId=${activeTask.id}`);
    expect(taskLink?.textContent).toContain("Deschide taskul");
    if (!(taskLink instanceof HTMLAnchorElement)) throw new Error("Task link is missing.");
    await dispatchClick(taskLink);
    await flushReact();

    expect(mounted.container.querySelector('[data-testid="current-location"]')?.textContent).toBe(
      `/tasks?taskId=${activeTask.id}`,
    );
  });

  it("keeps the general Task list CTA when there are multiple active tasks", async () => {
    apiMocks.getTaskSummary.mockResolvedValue({ ...activeInProgress, active: 2 });
    apiMocks.listTasks.mockResolvedValue([
      activeTask,
      { ...activeTask, code: "BT-002", id: "ba7fc747-7a9e-456b-924c-a1d7652fb48c" },
    ]);
    const mounted = await mountReact(
      createElement(
        MemoryRouter,
        { initialEntries: ["/"] },
        createElement(
          AuthProvider,
          null,
          createElement("div", null, createElement(HomePage), createElement(CurrentLocation)),
        ),
      ),
    );
    mountedRoots.push(mounted);
    await flushReact();

    const taskLink = mounted.container.querySelector("a.task-alert");
    expect(taskLink?.getAttribute("href")).toBe("/tasks");
    expect(taskLink?.textContent).toContain("Vezi taskurile");
    if (!(taskLink instanceof HTMLAnchorElement)) throw new Error("Task link is missing.");
    await dispatchClick(taskLink);
    await flushReact();

    expect(mounted.container.querySelector('[data-testid="current-location"]')?.textContent).toBe(
      "/tasks",
    );
  });

  it("uses the server Inbox action count while Taskuri keeps the active count", async () => {
    apiMocks.getAttentionOverview.mockResolvedValue(overview(1));
    apiMocks.getTaskSummary.mockResolvedValue({
      ...activeInProgress,
      assigned: 1,
      inProgress: 0,
      unread: 1,
    });
    const mounted = await mountReact(
      createElement(MemoryRouter, null, createElement(AuthProvider, null, createElement(AppShell))),
    );
    mountedRoots.push(mounted);
    await flushReact();

    const tasksLink = mounted.container.querySelector('a[href="/tasks"]');
    const inboxLink = mounted.container.querySelector('a[href="/inbox"]');
    expect(tasksLink?.querySelector(".task-badge")?.textContent).toBe("1");
    expect(inboxLink?.querySelector(".notification-badge")?.textContent).toBe("1");
  });

  it("keeps an in-progress task active without an initial Inbox signal", async () => {
    const mounted = await mountReact(
      createElement(MemoryRouter, null, createElement(AuthProvider, null, createElement(AppShell))),
    );
    mountedRoots.push(mounted);
    await flushReact();

    const tasksLink = mounted.container.querySelector('a[href="/tasks"]');
    const inboxLink = mounted.container.querySelector('a[href="/inbox"]');
    expect(tasksLink?.querySelector(".task-badge")?.textContent).toBe("1");
    expect(inboxLink?.querySelector(".notification-badge")).toBeNull();
  });

  it("shows the server count for approvals and suggestions", async () => {
    apiMocks.getAttentionOverview.mockResolvedValue(overview(2));
    apiMocks.getTaskSummary.mockResolvedValue({ ...activeInProgress, active: 0, inProgress: 0 });
    apiMocks.listInbox.mockResolvedValue([
      reviewRequest("APPROVAL_REQUEST", "84f652d3-12c0-4e31-8373-1a4785fb58ef"),
      reviewRequest("SUGGESTION", "84f652d3-12c0-4e31-8373-1a4785fb58f0"),
    ]);
    const mounted = await mountReact(
      createElement(MemoryRouter, null, createElement(AuthProvider, null, createElement(AppShell))),
    );
    mountedRoots.push(mounted);
    await flushReact();

    const inboxLink = mounted.container.querySelector('a[href="/inbox"]');
    expect(inboxLink?.querySelector(".notification-badge")?.textContent).toBe("2");
  });

  it("shows the server count for actionable problem reports", async () => {
    apiMocks.getAttentionOverview.mockResolvedValue(overview(2));
    apiMocks.getTaskSummary.mockResolvedValue({ ...activeInProgress, active: 0, inProgress: 0 });
    const stalePending = pendingProblemRequest("84f652d3-12c0-4e31-8373-1a4785fb58f2");
    stalePending.status = "CLOSED";
    apiMocks.listInbox.mockResolvedValue([
      problemRequest("84f652d3-12c0-4e31-8373-1a4785fb58f1"),
      pendingProblemRequest("84f652d3-12c0-4e31-8373-1a4785fb58f3"),
      stalePending,
    ]);
    const mounted = await mountReact(
      createElement(MemoryRouter, null, createElement(AuthProvider, null, createElement(AppShell))),
    );
    mountedRoots.push(mounted);
    await flushReact();

    expect(
      mounted.container.querySelector('a[href="/inbox"] .notification-badge')?.textContent,
    ).toBe("2");
  });

  it.each([
    ["APPROVAL_REQUEST", "APPROVED"],
    ["APPROVAL_REQUEST", "REJECTED"],
    ["SUGGESTION", "ACCEPTED"],
    ["SUGGESTION", "REJECTED"],
  ] as const)(
    "counts an unread reporter %s/%s decision in the Inbox badge",
    async (kind, status) => {
      apiMocks.getAttentionOverview.mockResolvedValue(overview(1));
      apiMocks.getTaskSummary.mockResolvedValue({ ...activeInProgress, active: 0, inProgress: 0 });
      apiMocks.listInbox.mockResolvedValue([
        {
          ...reviewRequest(kind, "84f652d3-12c0-4e31-8373-1a4785fb58f6"),
          reporterId: principal.userId,
          status,
        },
      ]);
      const mounted = await mountReact(
        createElement(
          MemoryRouter,
          null,
          createElement(AuthProvider, null, createElement(AppShell)),
        ),
      );
      mountedRoots.push(mounted);
      await flushReact();

      expect(
        mounted.container.querySelector('a[href="/inbox"] .notification-badge')?.textContent,
      ).toBe("1");
    },
  );

  it("updates the request Inbox badge from the server after takeover", async () => {
    apiMocks.getAttentionOverview.mockResolvedValueOnce(overview(1)).mockResolvedValue(overview(0));
    apiMocks.getTaskSummary.mockResolvedValue({ ...activeInProgress, active: 0, inProgress: 0 });
    apiMocks.listInbox
      .mockResolvedValueOnce([reviewRequest("SUGGESTION", "84f652d3-12c0-4e31-8373-1a4785fb58f0")])
      .mockResolvedValue([]);
    const mounted = await mountReact(
      createElement(MemoryRouter, null, createElement(AuthProvider, null, createElement(AppShell))),
    );
    mountedRoots.push(mounted);
    await flushReact();
    expect(
      mounted.container.querySelector('a[href="/inbox"] .notification-badge')?.textContent,
    ).toBe("1");

    window.dispatchEvent(new Event("barrels:notifications-changed"));
    await flushReact();
    expect(mounted.container.querySelector('a[href="/inbox"] .notification-badge')).toBeNull();
  });
});
