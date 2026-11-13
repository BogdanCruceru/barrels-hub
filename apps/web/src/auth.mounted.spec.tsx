// @vitest-environment jsdom

import type { AuthPrincipal } from "@barrels/contracts";
import { createElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { ApiError, listLocations } from "./api";
import { AuthProvider, useAuth } from "./auth";
import { principalKey, saveStoredAuthSession, tokenKey } from "./auth-session";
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
  getMe: vi.fn(),
  login: vi.fn(),
  loginRenewable: vi.fn(),
  logoutRenewable: vi.fn(),
  refreshRenewable: vi.fn(),
}));
const pushMocks = vi.hoisted(() => ({
  unsubscribePushOnExplicitLogout: vi.fn(),
}));

vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  getMe: apiMocks.getMe,
  login: apiMocks.login,
  loginRenewable: apiMocks.loginRenewable,
  logoutRenewable: apiMocks.logoutRenewable,
  refreshRenewable: apiMocks.refreshRenewable,
}));

vi.mock("./push-notifications", () => ({
  unsubscribePushOnExplicitLogout: pushMocks.unsubscribePushOnExplicitLogout,
}));

vi.mock("./AppShell", () => ({
  AppShell: () => createElement("div", { "data-testid": "protected-app" }, "PROTECTED APP"),
}));

const principal: AuthPrincipal = {
  displayName: "Synthetic Staff",
  locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
  roles: ["STAFF"],
  userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4102",
};

function storeSession(token = "retained-token"): void {
  saveStoredAuthSession(localStorage, {
    principal: { ...principal, displayName: "Stored principal must stay hidden" },
    token,
  });
}

function buttonByText(container: HTMLElement, text: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button")).find(
    (candidate) => candidate.textContent?.trim() === text,
  );
  if (!(button instanceof HTMLButtonElement)) throw new Error(`Missing button: ${text}`);
  return button;
}

function AuthProbe(): React.JSX.Element {
  const auth = useAuth();
  return (
    <div>
      <output data-testid="auth-status">{auth.status}</output>
      <output data-testid="auth-token">{auth.token ?? "none"}</output>
      <output data-testid="auth-principal">{auth.principal?.displayName ?? "none"}</output>
      <output data-testid="auth-locations">{auth.principal?.locationIds.length ?? 0}</output>
      <button onClick={() => void auth.reloadAccess().catch(() => undefined)} type="button">Test reload access</button>
      <button onClick={() => void auth.login({ pin: "2468", username: "staff.pub" })} type="button">
        Test login
      </button>
      <button onClick={() => void auth.logout()} type="button">
        Test logout
      </button>
    </div>
  );
}

function AuthLoginFailureProbe(): React.JSX.Element {
  const auth = useAuth();
  return (
    <button
      onClick={() => void auth.login({ pin: "2468", username: "staff.pub" }).catch(() => undefined)}
      type="button"
    >
      Test rejected login
    </button>
  );
}

describe("mounted authentication resilience", () => {
  const mountedRoots: MountedReact[] = [];
  let restoreActEnvironment: (() => void) | undefined;

  beforeEach(() => {
    restoreActEnvironment = enableReactActEnvironment();
    // Node 25+ exposes an unavailable native storage property. These mocked
    // mounted tests use explicit in-memory Storage, never Node's persistent store.
    const values = new Map<string, string>();
    const storage: Storage = { clear: () => values.clear(), getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(String(key), String(value)); }, removeItem: key => { values.delete(key); }, key: index => [...values.keys()][index] ?? null, get length() { return values.size; } };
    vi.stubGlobal('localStorage', storage);
    localStorage.clear();
    apiMocks.getMe.mockReset();
    apiMocks.login.mockReset();
    apiMocks.loginRenewable.mockReset();
    apiMocks.logoutRenewable.mockReset().mockResolvedValue(undefined);
    apiMocks.refreshRenewable.mockReset();
    pushMocks.unsubscribePushOnExplicitLogout.mockReset().mockResolvedValue(undefined);
  });

  afterEach(async () => {
    for (const mounted of mountedRoots.splice(0).reverse()) await mounted.unmount();
    localStorage.clear();
    restoreActEnvironment?.();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function mountApp(path = "/"): Promise<MountedReact> {
    const mounted = await mountReact(
      createElement(
        MemoryRouter,
        { initialEntries: [path] },
        createElement(AuthProvider, null, createElement(App)),
      ),
    );
    mountedRoots.push(mounted);
    await flushReact();
    return mounted;
  }

  it("access reload remains stale on transient failure and applies only a verified principal", async () => {
    storeSession();
    apiMocks.getMe.mockResolvedValueOnce({ ...principal, locationIds: [] })
      .mockRejectedValueOnce(new TypeError("Synthetic offline"))
      .mockResolvedValueOnce(principal);
    const mounted = await mountReact(createElement(AuthProvider, { mode: "legacy" }, createElement(AuthProbe)));
    mountedRoots.push(mounted);
    await flushReact();
    await dispatchClick(buttonByText(mounted.container, "Test reload access"));
    await flushReact();
    expect(mounted.container.querySelector('[data-testid="auth-locations"]')?.textContent).toBe("0");
    expect(mounted.container.querySelector('[data-testid="auth-status"]')?.textContent).toBe("authenticated");
    await dispatchClick(buttonByText(mounted.container, "Test reload access"));
    await flushReact();
    expect(mounted.container.querySelector('[data-testid="auth-locations"]')?.textContent).toBe("1");
  });

  it("coalesces access reload and rejects a late result after logout and another login", async () => {
    storeSession();
    let resolve!: (value: AuthPrincipal) => void;
    apiMocks.getMe.mockResolvedValueOnce(principal).mockReturnValueOnce(new Promise<AuthPrincipal>((done) => { resolve = done; }));
    const mounted = await mountReact(createElement(AuthProvider, { mode: "legacy" }, createElement(AuthProbe)));
    mountedRoots.push(mounted);
    await flushReact();
    await dispatchClick(buttonByText(mounted.container, "Test reload access"));
    await dispatchClick(buttonByText(mounted.container, "Test reload access"));
    expect(apiMocks.getMe).toHaveBeenCalledTimes(2);
    await dispatchClick(buttonByText(mounted.container, "Test logout"));
    apiMocks.login.mockResolvedValue({ accessToken: "new-synthetic-token", principal: { ...principal, displayName: "New session" } });
    await dispatchClick(buttonByText(mounted.container, "Test login"));
    await runInAct(() => resolve({ ...principal, displayName: "Obsolete reload", locationIds: [] }));
    await flushReact();
    expect(mounted.container.querySelector('[data-testid="auth-principal"]')?.textContent).toBe("New session");
    expect(localStorage.getItem(tokenKey)).toBe("new-synthetic-token");
    expect(JSON.parse(localStorage.getItem(principalKey)!).displayName).toBe("New session");
  });

  it("renders Login after finding no stored token", async () => {
    const mounted = await mountApp();

    expect(mounted.container.textContent).toContain("Intră în aplicație");
    expect(mounted.container.querySelector('[data-testid="protected-app"]')).toBeNull();
    expect(apiMocks.getMe).not.toHaveBeenCalled();
  });

  it("blocks protected routes and Login while startup verification is checking", async () => {
    storeSession();
    apiMocks.getMe.mockReturnValue(new Promise<AuthPrincipal>(() => undefined));

    const mounted = await mountApp("/login");

    expect(mounted.container.textContent).toContain("Se verifică sesiunea");
    expect(mounted.container.textContent).not.toContain("Intră în aplicație");
    expect(mounted.container.textContent).not.toContain("PROTECTED APP");
    expect(mounted.container.textContent).not.toContain("Stored principal must stay hidden");
  });

  it("blocks protected routes and Login while verification is temporarily unavailable", async () => {
    storeSession();
    apiMocks.getMe.mockRejectedValue(new TypeError("Failed to fetch"));

    const mounted = await mountApp("/login");

    expect(mounted.container.textContent).toContain("Sesiunea nu poate fi verificată momentan");
    expect(mounted.container.textContent).not.toContain("Intră în aplicație");
    expect(mounted.container.textContent).not.toContain("PROTECTED APP");
    expect(mounted.container.textContent).not.toContain("Stored principal must stay hidden");
    expect(localStorage.getItem(tokenKey)).toBe("retained-token");
    expect(localStorage.getItem(principalKey)).not.toBeNull();
  });

  it("retries the retained credential explicitly and authenticates only after /me succeeds", async () => {
    storeSession();
    apiMocks.getMe
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(principal);
    const mounted = await mountApp();

    await dispatchClick(buttonByText(mounted.container, "Încearcă din nou"));
    await flushReact();

    expect(apiMocks.getMe).toHaveBeenNthCalledWith(1, "retained-token");
    expect(apiMocks.getMe).toHaveBeenNthCalledWith(2, "retained-token");
    expect(mounted.container.textContent).toContain("PROTECTED APP");
    expect(JSON.parse(localStorage.getItem(principalKey) ?? "null")).toEqual(principal);
  });

  it("clears the retained credential when an explicit retry establishes auth_invalid", async () => {
    storeSession();
    apiMocks.getMe
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new ApiError("Invalid", 401, "auth_invalid"));
    const mounted = await mountApp();

    await dispatchClick(buttonByText(mounted.container, "Încearcă din nou"));
    await flushReact();

    expect(mounted.container.textContent).toContain("Intră în aplicație");
    expect(localStorage.getItem(tokenKey)).toBeNull();
    expect(localStorage.getItem(principalKey)).toBeNull();
  });

  it("retries once when the browser comes online", async () => {
    storeSession();
    apiMocks.getMe
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(principal);
    const mounted = await mountApp();

    await dispatchEventInAct(window, new Event("online"));
    await flushReact();

    expect(apiMocks.getMe).toHaveBeenCalledTimes(2);
    expect(mounted.container.textContent).toContain("PROTECTED APP");
  });

  it("deduplicates online and visibility retries while verification is already in flight", async () => {
    storeSession();
    let resolveRetry: ((value: AuthPrincipal) => void) | undefined;
    const retry = new Promise<AuthPrincipal>((resolve) => {
      resolveRetry = resolve;
    });
    apiMocks.getMe
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockReturnValueOnce(retry);
    const mounted = await mountApp();

    await dispatchEventInAct(window, new Event("online"));
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    await dispatchEventInAct(document, new Event("visibilitychange"));

    expect(apiMocks.getMe).toHaveBeenCalledTimes(2);
    await runInAct(async () => {
      resolveRetry?.(principal);
      await retry;
    });
    await flushReact();
    expect(mounted.container.textContent).toContain("PROTECTED APP");
  });

  it("keeps a newly logged-in session when an old request returns a delayed auth_invalid", async () => {
    storeSession("old-token");
    apiMocks.getMe.mockResolvedValue(principal);
    apiMocks.login.mockResolvedValue({ accessToken: "new-token", principal });
    let resolveOldRequest: ((response: Response) => void) | undefined;
    const oldResponse = new Promise<Response>((resolve) => {
      resolveOldRequest = resolve;
    });
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(oldResponse));
    const mounted = await mountReact(createElement(AuthProvider, null, createElement(AuthProbe)));
    mountedRoots.push(mounted);
    await flushReact();

    const oldRequest = listLocations("old-token");
    await dispatchClick(buttonByText(mounted.container, "Test login"));
    await flushReact();
    resolveOldRequest?.(
      new Response(JSON.stringify({ error: "auth_invalid", message: "Invalid" }), {
        headers: { "Content-Type": "application/json" },
        status: 401,
      }),
    );
    await expect(oldRequest).rejects.toBeInstanceOf(ApiError);
    await flushReact();

    expect(localStorage.getItem(tokenKey)).toBe("new-token");
    expect(mounted.container.querySelector('[data-testid="auth-token"]')?.textContent).toBe(
      "new-token",
    );
    expect(mounted.container.querySelector('[data-testid="auth-status"]')?.textContent).toBe(
      "authenticated",
    );
  });

  it("clears the current mounted session for a current-token auth_invalid response", async () => {
    storeSession("current-token");
    apiMocks.getMe.mockResolvedValue(principal);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "auth_invalid", message: "Invalid" }), {
          headers: { "Content-Type": "application/json" },
          status: 401,
        }),
      ),
    );
    const mounted = await mountReact(createElement(AuthProvider, null, createElement(AuthProbe)));
    mountedRoots.push(mounted);
    await flushReact();

    await runInAct(async () => {
      await expect(listLocations("current-token")).rejects.toBeInstanceOf(ApiError);
    });
    await flushReact();

    expect(localStorage.getItem(tokenKey)).toBeNull();
    expect(localStorage.getItem(principalKey)).toBeNull();
    expect(mounted.container.querySelector('[data-testid="auth-status"]')?.textContent).toBe(
      "unauthenticated",
    );
  });

  it("still clears credentials on explicit manual logout", async () => {
    storeSession();
    apiMocks.getMe.mockResolvedValue(principal);
    const mounted = await mountReact(createElement(AuthProvider, null, createElement(AuthProbe)));
    mountedRoots.push(mounted);
    await flushReact();

    await dispatchClick(buttonByText(mounted.container, "Test logout"));
    await flushReact();

    expect(localStorage.getItem(tokenKey)).toBeNull();
    expect(localStorage.getItem(principalKey)).toBeNull();
    expect(mounted.container.querySelector('[data-testid="auth-status"]')?.textContent).toBe(
      "unauthenticated",
    );
  });

  it("bootstraps renewable auth into memory and removes legacy browser persistence", async () => {
    localStorage.setItem(principalKey, JSON.stringify(principal));
    apiMocks.refreshRenewable.mockResolvedValue({ accessToken: "renewable-token" });
    apiMocks.getMe.mockResolvedValue(principal);
    const mounted = await mountReact(
      createElement(AuthProvider, { mode: "renewable" }, createElement(AuthProbe)),
    );
    mountedRoots.push(mounted);
    await flushReact();

    expect(apiMocks.refreshRenewable).toHaveBeenCalledTimes(1);
    expect(apiMocks.getMe).toHaveBeenCalledWith("renewable-token");
    expect(mounted.container.querySelector('[data-testid="auth-token"]')?.textContent).toBe(
      "renewable-token",
    );
    expect(localStorage.getItem(tokenKey)).toBeNull();
    expect(localStorage.getItem(principalKey)).toBeNull();
  });

  it("keeps an existing verified legacy session during the renewable migration", async () => {
    storeSession("legacy-token");
    apiMocks.getMe.mockResolvedValue(principal);
    const mounted = await mountReact(
      createElement(AuthProvider, { mode: "renewable" }, createElement(AuthProbe)),
    );
    mountedRoots.push(mounted);
    await flushReact();

    expect(apiMocks.getMe).toHaveBeenCalledWith("legacy-token");
    expect(apiMocks.refreshRenewable).not.toHaveBeenCalled();
    expect(mounted.container.querySelector('[data-testid="auth-status"]')?.textContent).toBe(
      "authenticated",
    );
    expect(localStorage.getItem(tokenKey)).toBe("legacy-token");
  });

  it("uses marked login without writing the renewable access token to localStorage", async () => {
    apiMocks.refreshRenewable.mockRejectedValue(
      new ApiError("No refresh credential", 401, "auth_invalid"),
    );
    apiMocks.loginRenewable.mockResolvedValue({
      accessToken: "renewable-token",
      principal,
    });
    const mounted = await mountReact(
      createElement(AuthProvider, { mode: "renewable" }, createElement(AuthProbe)),
    );
    mountedRoots.push(mounted);
    await flushReact();

    await dispatchClick(buttonByText(mounted.container, "Test login"));
    await flushReact();

    expect(apiMocks.loginRenewable).toHaveBeenCalledWith({ pin: "2468", username: "staff.pub" });
    expect(localStorage.getItem(tokenKey)).toBeNull();
    expect(localStorage.getItem(principalKey)).toBeNull();
    expect(mounted.container.querySelector('[data-testid="auth-token"]')?.textContent).toBe(
      "renewable-token",
    );
  });

  it("does not fall back to legacy login after a marked pilot cohort rejection", async () => {
    apiMocks.refreshRenewable.mockRejectedValue(
      new ApiError("No refresh credential", 401, "auth_invalid"),
    );
    apiMocks.loginRenewable.mockRejectedValue(
      new ApiError("Renewable unavailable", 404, "renewable_sessions_unavailable"),
    );
    const mounted = await mountReact(
      createElement(AuthProvider, { mode: "renewable" }, createElement(AuthLoginFailureProbe)),
    );
    mountedRoots.push(mounted);
    await flushReact();

    await dispatchClick(buttonByText(mounted.container, "Test rejected login"));
    await flushReact();

    expect(apiMocks.loginRenewable).toHaveBeenCalledOnce();
    expect(apiMocks.login).not.toHaveBeenCalled();
    expect(localStorage.getItem(tokenKey)).toBeNull();
    expect(localStorage.getItem(principalKey)).toBeNull();
  });

  it("confirms renewable logout before clearing the in-memory session", async () => {
    apiMocks.refreshRenewable.mockResolvedValue({ accessToken: "renewable-token" });
    apiMocks.getMe.mockResolvedValue(principal);
    const mounted = await mountReact(
      createElement(AuthProvider, { mode: "renewable" }, createElement(AuthProbe)),
    );
    mountedRoots.push(mounted);
    await flushReact();

    await dispatchClick(buttonByText(mounted.container, "Test logout"));
    await flushReact();

    expect(apiMocks.logoutRenewable).toHaveBeenCalledTimes(1);
    expect(mounted.container.querySelector('[data-testid="auth-status"]')?.textContent).toBe(
      "unauthenticated",
    );
  });
});
