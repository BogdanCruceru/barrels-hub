// @vitest-environment jsdom

import type { AuthPrincipal } from "@barrels/contracts";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "./AppShell";
import {
  dispatchClick,
  enableReactActEnvironment,
  flushReact,
  type MountedReact,
  mountReact,
} from "./test/mounted-react";

const mocks = vi.hoisted(() => ({
  getManagerNotificationSummary: vi.fn(),
  getTaskSummary: vi.fn(),
  listInbox: vi.fn(),
  logout: vi.fn(),
}));

const principal: AuthPrincipal = {
  displayName: "Synthetic Staff",
  locationIds: [],
  roles: ["STAFF"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
};

vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  getManagerNotificationSummary: mocks.getManagerNotificationSummary,
  getTaskSummary: mocks.getTaskSummary,
  listInbox: mocks.listInbox,
}));

vi.mock("./auth", () => ({
  useAuth: () => ({
    login: vi.fn(),
    logout: mocks.logout,
    principal,
    ready: true,
    reason: null,
    retrySessionVerification: vi.fn(),
    status: "authenticated",
    token: "header.current.signature",
  }),
}));

describe("AppShell renewable logout failure UX", () => {
  let mounted: MountedReact | undefined;
  let restoreActEnvironment: (() => void) | undefined;

  beforeEach(() => {
    restoreActEnvironment = enableReactActEnvironment();
    principal.roles = ["STAFF"];
    mocks.logout.mockReset();
    mocks.getTaskSummary.mockReset().mockResolvedValue(null);
    mocks.getManagerNotificationSummary.mockReset().mockResolvedValue(null);
    mocks.listInbox.mockReset().mockResolvedValue([]);
  });

  afterEach(async () => {
    await mounted?.unmount();
    mounted = undefined;
    restoreActEnvironment?.();
  });

  it("shows the Romanian retry message when logout is not confirmed", async () => {
    mocks.logout.mockRejectedValue(new TypeError("Failed to fetch"));
    mounted = await mountReact(createElement(MemoryRouter, null, createElement(AppShell)));

    const logoutButton = Array.from(mounted.container.querySelectorAll("button")).find(
      (button) => button.textContent === "Ieșire",
    );
    if (!logoutButton) throw new Error("Missing logout button");
    await dispatchClick(logoutButton);
    await flushReact();

    expect(mocks.logout).toHaveBeenCalledTimes(1);
    expect(mounted.container.querySelector('[role="alert"]')?.textContent).toBe(
      "Deconectarea nu a putut fi confirmată. Încearcă din nou.",
    );
  });

  it("shows the admin destinations only to an Executive Manager", async () => {
    principal.roles = ["EXECUTIVE_MANAGER"];
    mounted = await mountReact(createElement(MemoryRouter, null, createElement(AppShell)));

    const adminNavigation = mounted.container.querySelector('nav[aria-label="Administrare"]');
    expect(adminNavigation?.textContent).toContain("Utilizatori");
    expect(adminNavigation?.textContent).toContain("Organizare");
    expect(adminNavigation?.textContent).toContain("Rapoarte");
    expect(
      Array.from(adminNavigation?.querySelectorAll("a") ?? []).map((link) =>
        link.getAttribute("href"),
      ),
    ).toEqual(["/admin/users", "/admin/organization", "/admin/reports"]);
  });

  it("does not expose admin navigation to a non-Executive", async () => {
    mounted = await mountReact(createElement(MemoryRouter, null, createElement(AppShell)));
    expect(mounted.container.querySelector('nav[aria-label="Administrare"]')).toBeNull();
  });
});
