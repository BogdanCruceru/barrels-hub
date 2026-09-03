// @vitest-environment jsdom

import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import {
  enableReactActEnvironment,
  flushReact,
  type MountedReact,
  mountReact,
} from "./test/mounted-react";

const state = vi.hoisted(() => ({ roles: ["EXECUTIVE_MANAGER"] as string[] }));

vi.mock("./auth", () => ({
  useAuth: () => ({
    principal: {
      displayName: "Synthetic User",
      locationIds: [],
      roles: state.roles,
      userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4101",
    },
    status: "authenticated",
    token: "header.current.signature",
  }),
}));

vi.mock("./AppShell", async () => {
  const { createElement: create } = await import("react");
  const { Outlet } = await import("react-router-dom");
  return { AppShell: () => create(Outlet) };
});

vi.mock("./AdminOrganizationPage", async () => {
  const { createElement: create } = await import("react");
  return { AdminOrganizationPage: () => create("div", null, "Organization route marker") };
});

vi.mock("./HomePage", async () => {
  const { createElement: create } = await import("react");
  return { HomePage: () => create("div", null, "Home route marker") };
});

describe("Admin Organization route access", () => {
  let mounted: MountedReact | undefined;
  let restoreActEnvironment: (() => void) | undefined;

  beforeEach(() => {
    restoreActEnvironment = enableReactActEnvironment();
    state.roles = ["EXECUTIVE_MANAGER"];
  });

  afterEach(async () => {
    await mounted?.unmount();
    mounted = undefined;
    restoreActEnvironment?.();
  });

  async function mountRoute(): Promise<void> {
    mounted = await mountReact(
      createElement(MemoryRouter, { initialEntries: ["/admin/organization"] }, createElement(App)),
    );
    await flushReact();
  }

  it("allows an Executive Manager to open the Organization page", async () => {
    await mountRoute();
    expect(mounted?.container.textContent).toContain("Organization route marker");
  });

  it("redirects a non-Executive through the existing Executive-only guard", async () => {
    state.roles = ["STAFF"];
    await mountRoute();
    expect(mounted?.container.textContent).toContain("Home route marker");
    expect(mounted?.container.textContent).not.toContain("Organization route marker");
  });
});
