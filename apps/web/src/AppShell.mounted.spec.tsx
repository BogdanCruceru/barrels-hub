// @vitest-environment jsdom

import type { AuthPrincipal } from "@barrels/contracts";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "./AppShell";
import {
  dispatchClick,
  dispatchEventInAct,
  enableReactActEnvironment,
  flushReact,
  type MountedReact,
  mountReact,
} from "./test/mounted-react";

const mocks = vi.hoisted(() => ({
  getManagerNotificationSummary: vi.fn(),
  getTaskSummary: vi.fn(),
  listInbox: vi.fn(),
  getAttentionOverview: vi.fn(),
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
  getAttentionOverview: mocks.getAttentionOverview,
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
  it("preserves cached notification badges after transient revalidation failure", async () => {
    mocks.getManagerNotificationSummary.mockResolvedValue({ unread: 3 });
    mocks.getAttentionOverview.mockResolvedValue({actionCount:3});
    mounted = await mountReact(createElement(MemoryRouter,null,createElement(AppShell)));
    await flushReact();
    expect(mounted.container.querySelector(".notification-badge")?.textContent).toBe("3");
    mocks.getManagerNotificationSummary.mockRejectedValue(new Error("Access unavailable"));
    mocks.getAttentionOverview.mockRejectedValue(new Error("Access unavailable"));
    await dispatchEventInAct(window,new Event("focus")); await flushReact();
    expect(mounted.container.querySelector(".notification-badge")?.textContent).toBe("3");
    expect(mounted.container.querySelector('[role="status"]')?.textContent).toContain("Se reîncearcă automat");
  });
  let mounted: MountedReact | undefined;
  let restoreActEnvironment: (() => void) | undefined;

  beforeEach(() => {
    restoreActEnvironment = enableReactActEnvironment();
    principal.roles = ["STAFF"];
    mocks.logout.mockReset();
    mocks.getTaskSummary.mockReset().mockResolvedValue(null);
    mocks.getManagerNotificationSummary.mockReset().mockResolvedValue(null);
    mocks.listInbox.mockReset().mockResolvedValue([]);
    mocks.getAttentionOverview.mockReset().mockResolvedValue({tasks:[],entries:[],actionCount:0,unreadInformationCount:0});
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

  it("uses the deduplicated authoritative action count and clears them on the next revoked-scope read",async()=>{
    mocks.getAttentionOverview.mockResolvedValue({actionCount:1});
    mocks.listInbox.mockResolvedValue([
      {kind:"APPROVAL_REQUEST",sourceTaskId:"parent",status:"SUBMITTED"},
      {kind:"APPROVAL_REQUEST",sourceTaskId:"parent",status:"IN_REVIEW"},
      {kind:"APPROVAL_REQUEST",sourceTaskId:"parent",status:"APPROVED",decisionReadAt:"seen"},
    ]);
    mounted=await mountReact(createElement(MemoryRouter,null,createElement(AppShell)));await flushReact();
    expect(mounted.container.querySelector(".notification-badge")?.textContent).toBe("1");
    mocks.listInbox.mockResolvedValue([]);
    mocks.getAttentionOverview.mockResolvedValue({actionCount:0});
    await dispatchEventInAct(window,new Event("barrels:notifications-changed"));await flushReact();
    expect(mounted.container.querySelector(".notification-badge")).toBeNull();
  });

  it("counts unread reporter redirections in the detailed Inbox view", async () => {
    const entry = { id: crypto.randomUUID(), kind: "redirection", action: false, read: false };
    mocks.getAttentionOverview.mockResolvedValue({ entries: [entry], actionCount: 0, unreadInformationCount: 1 });
    mounted = await mountReact(createElement(MemoryRouter, { initialEntries: ["/inbox"] }, createElement(AppShell)));
    await flushReact();
    expect(mounted.container.querySelector(".notification-badge")?.textContent).toBe("1");
    mocks.getAttentionOverview.mockResolvedValue({ entries: [{ ...entry, read: true }], actionCount: 0, unreadInformationCount: 0 });
    await dispatchEventInAct(window, new Event("barrels:notifications-changed"));
    await flushReact();
    expect(mounted.container.querySelector(".notification-badge")).toBeNull();
  });

  it("shows the admin destinations only to an Executive Manager", async () => {
    principal.roles = ["EXECUTIVE_MANAGER"];
    mounted = await mountReact(createElement(MemoryRouter, null, createElement(AppShell)));

    const adminNavigation = mounted.container.querySelector('nav[aria-label="Administrare"]');
    expect(adminNavigation?.textContent).toContain("Utilizatori");
    expect(adminNavigation?.textContent).toContain("Locații");
    expect(adminNavigation?.textContent).toContain("Divizii");
    expect(adminNavigation?.textContent).toContain("Rapoarte");
    expect(
      Array.from(adminNavigation?.querySelectorAll("a") ?? []).map((link) =>
        link.getAttribute("href"),
      ),
    ).toEqual(["/admin/users", "/admin/locations", "/admin/divisions", "/admin/reports"]);
  });

  it("provides the compact mobile admin menu and closes it after every existing action", async () => {
    principal.roles = ["EXECUTIVE_MANAGER"];
    mocks.logout.mockResolvedValue(undefined);
    mounted = await mountReact(createElement(MemoryRouter, null, createElement(AppShell)));

    const trigger = (): HTMLButtonElement => {
      const result = Array.from(mounted?.container.querySelectorAll("button") ?? []).find(
        (candidate) => candidate.textContent === "Administrativ",
      );
      if (!(result instanceof HTMLButtonElement)) throw new Error("Missing Administrativ button");
      return result;
    };
    expect(trigger().getAttribute("aria-haspopup")).toBe("menu");
    expect(trigger().getAttribute("aria-expanded")).toBe("false");

    for (const [label, href] of [
      ["Utilizatori", "/admin/users"],
      ["Locații", "/admin/locations"],
      ["Divizii", "/admin/divisions"],
      ["Rapoarte", "/admin/reports"],
    ]) {
      await dispatchClick(trigger());
      const menu = mounted.container.querySelector('[role="menu"]');
      expect(trigger().getAttribute("aria-expanded")).toBe("true");
      const link = Array.from(menu?.querySelectorAll("a") ?? []).find(
        (candidate) => candidate.textContent === label,
      );
      expect(link?.getAttribute("href")).toBe(href);
      if (!link) throw new Error(`Missing ${label} menu link`);
      await dispatchClick(link);
      expect(mounted.container.querySelector('[role="menu"]')).toBeNull();
      await dispatchClick(mounted.container.querySelector('.bottom-nav a[href="/"]')!);
    }

    await dispatchClick(trigger());
    const logoutButton = Array.from(
      mounted.container.querySelectorAll('[role="menu"] button'),
    ).find((candidate) => candidate.textContent === "Ieșire");
    if (!logoutButton) throw new Error("Missing mobile logout action");
    await dispatchClick(logoutButton);
    await flushReact();
    expect(mocks.logout).toHaveBeenCalledTimes(1);
    expect(mounted.container.querySelector('[role="menu"]')).toBeNull();
  });

  it("closes the mobile admin menu on outside pointer and Escape", async () => {
    principal.roles = ["EXECUTIVE_MANAGER"];
    mounted = await mountReact(createElement(MemoryRouter, null, createElement(AppShell)));
    const trigger = Array.from(mounted.container.querySelectorAll("button")).find(
      (candidate) => candidate.textContent === "Administrativ",
    );
    if (!trigger) throw new Error("Missing Administrativ button");

    await dispatchClick(trigger);
    await dispatchEventInAct(document.body, new Event("pointerdown", { bubbles: true }));
    expect(mounted.container.querySelector('[role="menu"]')).toBeNull();

    await dispatchClick(trigger);
    const menuLink = mounted.container.querySelector<HTMLAnchorElement>('[role="menu"] a');
    menuLink?.focus();
    expect(document.activeElement).toBe(menuLink);
    await dispatchEventInAct(document, new KeyboardEvent("keydown", { bubbles: true, key: "Escape" }));
    expect(mounted.container.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    await dispatchClick(trigger);
    const outsideLink = mounted.container.querySelector<HTMLAnchorElement>('.bottom-nav a');
    outsideLink?.focus();
    await dispatchEventInAct(document, new KeyboardEvent("keydown", { bubbles: true, key: "Escape" }));
    expect(mounted.container.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(outsideLink);
  });

  it("does not expose admin navigation to a non-Executive", async () => {
    mounted = await mountReact(createElement(MemoryRouter, null, createElement(AppShell)));
    expect(mounted.container.querySelector('nav[aria-label="Administrare"]')).toBeNull();
    expect(mounted.container.textContent).not.toContain("Administrativ");
  });
});
