// @vitest-environment jsdom

import type {
  AuthPrincipal,
  ManagerNotificationSummaryDto,
  TaskDto,
  TaskSummaryDto,
} from "@barrels/contracts";
import { createElement } from "react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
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
  getManagerNotificationSummary: vi.fn(),
  getMe: vi.fn(),
  getTaskSummary: vi.fn(),
  getAttentionOverview: vi.fn(),
  listInbox: vi.fn(),
  listTasks: vi.fn(),
}));

vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  getManagerNotificationSummary: apiMocks.getManagerNotificationSummary,
  getMe: apiMocks.getMe,
  getTaskSummary: apiMocks.getTaskSummary,
  getAttentionOverview: apiMocks.getAttentionOverview,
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

function RoutedHome() {
  return <Routes><Route element={<AppShell />}><Route index element={<HomePage />} />
    <Route path="tasks" element={null} /></Route></Routes>;
}

describe("task notification UX", () => {
  const mountedRoots: MountedReact[] = [];
  let restoreActEnvironment: (() => void) | undefined;

  beforeEach(() => {
    restoreActEnvironment = enableReactActEnvironment();
    localStorage.clear();
    saveStoredAuthSession(localStorage, { principal, token: "test-token" });
    apiMocks.getMe.mockReset().mockResolvedValue(principal);
    apiMocks.getTaskSummary.mockReset().mockResolvedValue({ ...activeInProgress, singleActiveTaskId: activeTask.id });
    apiMocks.getAttentionOverview.mockReset().mockResolvedValue({ signalCount: 0 });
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
      createElement(MemoryRouter, null, createElement(AuthProvider, null, createElement(RoutedHome))),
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
      createElement(MemoryRouter, null, createElement(AuthProvider, null, createElement(RoutedHome))),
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
          createElement("div", null, createElement(RoutedHome), createElement(CurrentLocation)),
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
          createElement("div", null, createElement(RoutedHome), createElement(CurrentLocation)),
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

  it("uses the compact Inbox signal while Taskuri keeps the active count", async () => {
    apiMocks.getAttentionOverview.mockResolvedValue({ signalCount: 1 });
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

  it("uses actions and distinct unread communication Tasks from an older full response", async () => {
    apiMocks.getAttentionOverview.mockResolvedValue({
      actionCount: 2, tasks: [], taskActions: [{ task: { id: "ongoing" } }],
      entries: [
        { kind: "decision", id: "approval", action: true },
        { kind: "conversation", taskId: "ongoing", read: false },
        { kind: "assignment", taskId: "other", assignmentType: "TASK_ACKNOWLEDGED", read: false },
        { kind: "assignment", taskId: "other", assignmentType: "TASK_STARTED", read: false },
        { kind: "conversation", taskId: "already-read", read: true },
        { kind: "decision", id: "reporter-information", read: false, action: false },
      ],
    });
    const mounted = await mountReact(
      createElement(MemoryRouter, null, createElement(AuthProvider, null, createElement(RoutedHome))),
    );
    mountedRoots.push(mounted);
    await flushReact();
    expect(mounted.container.querySelector('a[href="/inbox"] .notification-badge')?.textContent).toBe("3");
    expect(apiMocks.listInbox).not.toHaveBeenCalled();
    expect(apiMocks.listTasks).not.toHaveBeenCalled();
  });

  it.each([0, 1, 2])("uses the older API's exact Task shortcut only for one matching Task (%i)", async count => {
    apiMocks.getTaskSummary.mockResolvedValue(activeInProgress);
    apiMocks.getAttentionOverview.mockResolvedValue({
      actionCount: 0, entries: [], taskActions: [],
      tasks: Array.from({ length: count }, (_, i) => ({ task: { ...activeTask, id: String(i + 1) } })),
    });
    const mounted = await mountReact(
      createElement(MemoryRouter, null, createElement(AuthProvider, null, createElement(RoutedHome))),
    );
    mountedRoots.push(mounted);
    await flushReact();
    expect(mounted.container.querySelector("a.task-alert")?.getAttribute("href")).toBe(count === 1 ? "/tasks?taskId=1" : "/tasks");
    expect(apiMocks.listTasks).not.toHaveBeenCalled();
  });

  it("removes a handled action after the notification change signal", async () => {
    apiMocks.getAttentionOverview.mockResolvedValueOnce({ signalCount: 1 }).mockResolvedValue({ signalCount: 0 });
    const mounted = await mountReact(
      createElement(MemoryRouter, null, createElement(AuthProvider, null, createElement(RoutedHome))),
    );
    mountedRoots.push(mounted);
    await flushReact();
    expect(mounted.container.querySelector('a[href="/inbox"] .notification-badge')?.textContent).toBe("1");
    window.dispatchEvent(new Event("barrels:notifications-changed"));
    await flushReact();
    expect(mounted.container.querySelector('a[href="/inbox"] .notification-badge')).toBeNull();
  });
});
