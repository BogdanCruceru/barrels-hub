// @vitest-environment jsdom

import type {
  AuthPrincipal,
  ManagerNotificationSummaryDto,
  TaskSummaryDto,
} from "@barrels/contracts";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "./AppShell";
import { AuthProvider } from "./auth";
import { saveStoredAuthSession } from "./auth-session";
import { HomePage } from "./HomePage";
import {
  enableReactActEnvironment,
  flushReact,
  type MountedReact,
  mountReact,
} from "./test/mounted-react";

const apiMocks = vi.hoisted(() => ({
  getManagerNotificationSummary: vi.fn(),
  getMe: vi.fn(),
  getTaskSummary: vi.fn(),
}));

vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  getManagerNotificationSummary: apiMocks.getManagerNotificationSummary,
  getMe: apiMocks.getMe,
  getTaskSummary: apiMocks.getTaskSummary,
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
  resolved: 0,
  unread: 0,
};
const activeInProgress: TaskSummaryDto = {
  active: 1,
  assigned: 0,
  blocked: 0,
  inProgress: 1,
  overdue: 0,
  unread: 0,
};

describe("task notification UX", () => {
  const mountedRoots: MountedReact[] = [];
  let restoreActEnvironment: (() => void) | undefined;

  beforeEach(() => {
    restoreActEnvironment = enableReactActEnvironment();
    localStorage.clear();
    saveStoredAuthSession(localStorage, { principal, token: "test-token" });
    apiMocks.getMe.mockReset().mockResolvedValue(principal);
    apiMocks.getTaskSummary.mockReset().mockResolvedValue(activeInProgress);
    apiMocks.getManagerNotificationSummary.mockReset().mockResolvedValue(noManagerNotifications);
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

  it("uses Inbox for the initial assigned signal while Taskuri keeps the active count", async () => {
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
});
