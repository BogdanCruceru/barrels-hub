// @vitest-environment jsdom
import type { AuthPrincipal, ManagerNotificationSummaryDto, TaskSummaryDto } from "@barrels/contracts";
import { StrictMode } from "react";
import { MemoryRouter, Route, Routes, useOutletContext } from "react-router-dom";
import type { ConversationSoundControl } from "./conversation-sound";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "./AppShell";
import {
  advanceTimers, dispatchClick, dispatchEventInAct, enableReactActEnvironment,
  flushReact, mountReact, type MountedReact,
} from "./test/mounted-react";

// Actual AppShell scheduling and api.ts; only auth and HTTP are injected.
const identity = vi.hoisted(() => ({
  token: "synthetic-session-a" as string | null,
  principal: { userId: "user-a", displayName: "Synthetic", roles: ["STAFF"], locationIds: ["location-a"] } as AuthPrincipal,
}));
vi.mock("./auth", () => ({ useAuth: () => ({ ...identity, logout: vi.fn() }) }));

const paths = ["/requests/task-summary", "/requests/notification-summary", "/attention-overview"] as const;
type CounterPath = typeof paths[number];
type Pending = {
  path: CounterPath;
  authorization: string | null;
  search: URLSearchParams;
  resolve: (response: Response) => void;
  reject: (error: Error) => void;
};
let calls: Pending[];
let active: Map<string, number>;
let maxima: Map<string, number>;
let mounted: MountedReact | undefined;
let restoreAct: () => void;
const shell = () => <MemoryRouter><AppShell /></MemoryRouter>;
function SoundControl() {
  const sound = useOutletContext<ConversationSoundControl>();
  return <button type="button" aria-pressed={sound.enabled} onClick={sound.toggle}>Sunet conversații</button>;
}
const count = (path: CounterPath) => calls.filter(call => call.path === path).length;
const request = (path: CounterPath, index: number) => {
  const found = calls.filter(call => call.path === path)[index];
  if (!found) throw new Error(`Missing synthetic ${path} request ${index}`);
  return found;
};
function payload(path: CounterPath, value: number): unknown {
  if (path === paths[0]) return {
    active: value, assigned: 0, blocked: 0, blockedActive: 0,
    blockedNeedsDecision: 0, inProgress: 0, overdue: 0, unread: 0,
  } satisfies TaskSummaryDto;
  if (path === paths[1]) return {
    unread: value, adminClosed: 0, blocked: 0, resumed: 0, resolved: 0,
  } satisfies ManagerNotificationSummaryDto;
  return {tasks:[],entries:[],actionCount:value,unreadInformationCount:0};
}
function respond(path: CounterPath, index: number, value: number, status = 200): void {
  request(path, index).resolve(new Response(JSON.stringify(status === 200 ? payload(path, value) : {
    message: "Synthetic failure", error: status === 403 ? "forbidden" : "unavailable",
  }), { status, headers: { "Content-Type": "application/json" } }));
}
function badge(path: CounterPath): string | null {
  return mounted?.container.querySelector(path === paths[0] ? ".task-badge" : ".notification-badge")?.textContent ?? null;
}
async function start(): Promise<void> {
  mounted = await mountReact(shell());
  await flushReact();
}
async function signalStorm(): Promise<void> {
  for (let index = 0; index < 4; index++) {
    for (const type of ["focus", "barrels:tasks-changed", "barrels:task-access-revalidate", "barrels:notifications-changed"]) {
      await dispatchEventInAct(window, new Event(type));
    }
    await dispatchEventInAct(document, new Event("visibilitychange"));
  }
}
beforeEach(() => {
  restoreAct = enableReactActEnvironment();
  vi.useFakeTimers();
  identity.token = "synthetic-session-a";
  identity.principal = { userId: "user-a", displayName: "Synthetic", roles: ["STAFF"], locationIds: ["location-a"] };
  calls = []; active = new Map(); maxima = new Map();
  vi.stubGlobal("fetch", vi.fn<typeof fetch>((input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const path = url.pathname.replace(/^\/api\/v1/, "");
    if (!paths.includes(path as CounterPath)) throw new Error(`Unexpected HTTP route ${path}`);
    expect(init?.method ?? "GET").toBe("GET");
    const authorization = new Headers(init?.headers).get("Authorization");
    // Count per endpoint across ALL tokens/contexts, not per session.
    const key = path;
    active.set(key, (active.get(key) ?? 0) + 1);
    maxima.set(key, Math.max(maxima.get(key) ?? 0, active.get(key) ?? 0));
    return new Promise<Response>((resolve, reject) => {
      calls.push({ path: path as CounterPath, authorization, search: url.searchParams, resolve, reject });
    }).finally(() => active.set(key, (active.get(key) ?? 1) - 1));
  }));
});
afterEach(async () => {
  await mounted?.unmount(); mounted = undefined;
  vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); restoreAct();
});

describe("AppShell counter forward progress through real HTTP", () => {
  it("selects personal conversation and acknowledgement information when computing the Inbox badge", async () => {
    await start();
    const overview = request(paths[2], 0);
    expect(overview.search.get("includeConversation")).toBe("1");
    expect(overview.search.get("includeAcknowledgements")).toBe("1");
    expect(overview.search.get("includeTaskStarted")).toBe("1");
    const entries = [
      { kind: "conversation", id: "c1", taskId: "chat-task", read: false, action: false },
      { kind: "conversation", id: "c2", taskId: "chat-task", read: false, action: false },
      { kind: "assignment", id: "a1", taskId: "ack-task", assignmentType: "TASK_ACKNOWLEDGED", read: false, action: false },
      { kind: "conversation", id: "c3", taskId: "action-task", read: false, action: false },
      { kind: "manager", id: "m1", taskId: "action-task", read: false, action: true },
      { kind: "conversation", id: "c4", taskId: "read-task", read: true, action: false },
      { kind: "justification", id: "j1", taskId: "older-closed-task", read: false, action: false },
    ];
    overview.resolve(new Response(JSON.stringify({ tasks: [], entries, actionCount: 1, unreadInformationCount: 5 }), {
      headers: { "Content-Type": "application/json" },
    }));
    await flushReact();
    expect(badge(paths[2])).toBe("3");
  });

  it("plays one opt-in cue per new conversation batch and skips old and background messages", async () => {
    identity.principal = { ...identity.principal, roles: ["LOCATION_MANAGER"] };
    const startTone = vi.fn();
    const close = vi.fn().mockResolvedValue(undefined);
    class SyntheticAudio {
      state = "running";
      currentTime = 0;
      destination = {};
      resume = vi.fn().mockResolvedValue(undefined);
      close = close;
      createOscillator = () => ({ frequency: { value: 0 }, start: startTone, stop: vi.fn(), connect: (node: unknown) => node });
      createGain = () => ({
        connect: vi.fn(),
        gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
      });
    }
    vi.stubGlobal("AudioContext", SyntheticAudio);
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    mounted = await mountReact(
      <MemoryRouter><Routes><Route element={<AppShell />}>
        <Route index element={<SoundControl />} />
      </Route></Routes></MemoryRouter>,
    );
    await flushReact();

    const notice = (id: string, time: number, kind = "conversation") => ({
      id, taskId: "task", kind, read: false, action: false, createdAt: new Date(time).toISOString(),
    });
    const send = (index: number, entries: ReturnType<typeof notice>[]) => {
      request(paths[2], index).resolve(new Response(JSON.stringify({
        tasks: [], taskActions: [], entries, actionCount: 0, unreadInformationCount: entries.length,
      }), { headers: { "Content-Type": "application/json" } }));
    };
    const old = notice("old", Date.now() - 60_000);
    send(0, [old]);
    await flushReact();
    const button = [...mounted.container.querySelectorAll("button")].find(item => item.textContent === "Sunet conversații")!;
    await dispatchClick(button);
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(startTone).not.toHaveBeenCalled();

    await advanceTimers(15_000);
    const first = notice("new", Date.now());
    const second = notice("also-new", Date.now());
    send(1, [old, first, second]);
    await flushReact();
    expect(startTone).toHaveBeenCalledTimes(1);

    await advanceTimers(15_000);
    send(2, [old, first, second, notice("task-start", Date.now(), "assignment")]);
    await flushReact();
    expect(startTone).toHaveBeenCalledTimes(1);

    visibility.mockReturnValue("hidden");
    await dispatchEventInAct(document, new Event("visibilitychange"));
    await advanceTimers(15_000);
    const background = notice("background", Date.now());
    send(3, [old, first, second, background]);
    await flushReact();
    visibility.mockReturnValue("visible");
    await dispatchEventInAct(document, new Event("visibilitychange"));
    send(4, [old, first, second, background]);
    await flushReact();
    expect(startTone).toHaveBeenCalledTimes(1);
    await dispatchClick(button);
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("does not issue reads queued by the discarded StrictMode effect", async () => {
    mounted = await mountReact(<StrictMode>{shell()}</StrictMode>);
    await flushReact();
    expect(paths.map(count)).toEqual([1, 1, 1]);
    expect([...maxima.values()]).toEqual([1, 1, 1]);
    expect(vi.getTimerCount()).toBe(1);
    for (const path of paths) respond(path, 0, 2);
    await flushReact();
    expect(badge(paths[0])).toBe("2");
  });

  it.each(paths)("accepts slow %s responses despite polling and coalesces independent endpoint refreshes", async path => {
    await start();
    await advanceTimers(45_000);
    await signalStorm();
    expect(paths.map(count)).toEqual([1, 1, 1]);
    respond(path, 0, 7);
    await flushReact();
    if(path!==paths[1])expect(badge(path)).toBe("7");
    expect(count(path)).toBe(2);
    for (const other of paths.filter(other => other !== path)) expect(count(other)).toBe(1);
    // No tick/signal since follow-up started: it must not schedule a third read.
    respond(path, 1, 0);
    await flushReact();
    expect(badge(path)).toBeNull();
    expect(count(path)).toBe(2);
    expect([...maxima.values()]).toEqual([1, 1, 1]);
  });

  it.each(paths)("does not turn persistent 25-second %s reads into a timer-only request train", async path => {
    await start();
    for (let index = 0; index < 3; index++) {
      // Starts at t=0/30/60; ticks at t=15/45/75 happen while busy.
      await advanceTimers(25_000);
      expect(count(path)).toBe(index + 1);
      respond(path, index, index + 1);
      await flushReact();
      if(path!==paths[1])expect(badge(path)).toBe(String(index + 1));
      expect(count(path)).toBe(index + 1); // No immediate poll-only follow-up.
      await advanceTimers(4_999);
      expect(count(path)).toBe(index + 1);
      await advanceTimers(1); // Only the next scheduled opportunity starts work.
      expect(count(path)).toBe(index + 2);
    }
    expect([...maxima.values()]).toEqual([1, 1, 1]);
    for (const other of paths.filter(other => other !== path)) expect(count(other)).toBe(1);
  });

  it("treats navigation as a coalesced refresh, not as a new auth context", async () => {
    await start();
    const link = mounted?.container.querySelector('a[href="/tasks"]');
    if (!link) throw new Error("Missing Task navigation");
    await dispatchClick(link);
    expect(paths.map(count)).toEqual([1, 1, 1]);
    respond(paths[0], 0, 4);
    await flushReact();
    expect(badge(paths[0])).toBe("4");
    expect(count(paths[0])).toBe(2);
  });

  it.each(["user", "session", "locations", "roles"])("invalidates previous %s context without accepting its late results", async change => {
    await start();
    await signalStorm();
    if (change === "user") identity.principal = { ...identity.principal, userId: "user-b" };
    if (change === "session") identity.token = "synthetic-session-b";
    if (change === "locations") identity.principal = { ...identity.principal, locationIds: ["location-b"] };
    if (change === "roles") identity.principal = { ...identity.principal, roles: ["EXECUTIVE_MANAGER"] };
    await mounted?.rerender(shell());
    await signalStorm();
    expect(paths.map(count)).toEqual([1, 1, 1]);
    expect(badge(paths[0])).toBeNull(); expect(badge(paths[1])).toBeNull();
    // An old endpoint settling unlocks ONLY that endpoint, not all counters.
    respond(paths[0], 0, 9);
    await flushReact();
    expect(paths.map(count)).toEqual([2, 1, 1]);
    expect(badge(paths[0])).toBeNull();
    for (const path of paths.slice(1)) respond(path, 0, 9);
    await flushReact();
    expect(paths.map(count)).toEqual([2, 2, 2]);
    expect(badge(paths[1])).toBeNull();
    for (const path of paths) {
      expect(request(path, 1).authorization).toBe(`Bearer ${identity.token}`);
      respond(path, 1, 2);
    }
    await flushReact();
    expect(badge(paths[0])).toBe("2");
    expect(badge(paths[1])).toBe("2");
    expect(paths.map(count)).toEqual([2, 2, 2]);
    expect([...maxima.values()]).toEqual([1, 1, 1]);
  });

  it("uses only the newest context after A → B → logout → C while A remains active", async () => {
    await start();
    identity.token = "synthetic-session-b";
    await mounted?.rerender(shell()); await signalStorm();
    identity.token = null;
    await mounted?.rerender(shell());
    await advanceTimers(30_000);
    identity.token = "synthetic-session-c";
    identity.principal = { ...identity.principal, userId: "user-c" };
    await mounted?.rerender(shell()); await signalStorm();
    expect(paths.map(count)).toEqual([1, 1, 1]);
    for (const path of paths) respond(path, 0, 9);
    await flushReact();
    expect(paths.map(count)).toEqual([2, 2, 2]);
    expect(badge(paths[0])).toBeNull();
    for (const path of paths) {
      expect(request(path, 1).authorization).toBe(`Bearer ${identity.token}`);
      respond(path, 1, 2);
    }
    await flushReact();
    expect(badge(paths[0])).toBe("2");
    expect(paths.map(count)).toEqual([2, 2, 2]);
    expect([...maxima.values()]).toEqual([1, 1, 1]);
  });

  it.each([401, 403])("ignores stale A HTTP %s and refreshes B after settlement without clearing B's other counters", async status => {
    await start();
    for (const path of paths) respond(path, 0, 3);
    await flushReact();
    await advanceTimers(15_000);
    identity.token = "synthetic-session-b";
    identity.principal = { ...identity.principal, userId: "user-b" };
    await mounted?.rerender(shell()); await signalStorm();
    expect(paths.map(count)).toEqual([2, 2, 2]);
    // Other endpoints settle and refresh B while A's task-summary is still pending.
    for (const path of paths.slice(1)) respond(path, 1, 9);
    await flushReact();
    for (const path of paths.slice(1)) respond(path, 2, 2);
    await flushReact();
    expect(badge(paths[1])).toBe("2");
    respond(paths[0], 1, 0, status);
    await flushReact();
    expect(paths.map(count)).toEqual([3, 3, 3]);
    expect(badge(paths[1])).toBe("2");
    expect(mounted?.container.querySelector('[role="status"]')).toBeNull();
    respond(paths[0], 2, 5);
    await flushReact();
    expect(badge(paths[0])).toBe("5");
    expect(paths.map(count)).toEqual([3, 3, 3]);
    expect([...maxima.values()]).toEqual([1, 1, 1]);
  });

  it.each(["roles", "locations"])("ignores same-set reorder/duplicates but invalidates a real %s removal", async change => {
    identity.principal = { ...identity.principal, roles: ["STAFF", "EXECUTIVE_MANAGER"], locationIds: ["location-b", "location-a"] };
    const initialRoles = [...identity.principal.roles], initialLocations = [...identity.principal.locationIds];
    await start();
    expect(identity.principal.roles).toEqual(initialRoles);
    expect(identity.principal.locationIds).toEqual(initialLocations);
    for (const path of paths) respond(path, 0, 3);
    await flushReact();
    await advanceTimers(15_000); // A valid same-context request is also in flight.
    identity.principal = { ...identity.principal, roles: ["EXECUTIVE_MANAGER", "STAFF", "STAFF"], locationIds: ["location-a", "location-b", "location-a"] };
    const reorderedRoles = [...identity.principal.roles], reorderedLocations = [...identity.principal.locationIds];
    await mounted?.rerender(shell());
    expect(identity.principal.roles).toEqual(reorderedRoles);
    expect(identity.principal.locationIds).toEqual(reorderedLocations);
    expect(badge(paths[0])).toBe("3"); expect(badge(paths[1])).toBe("3");
    expect(paths.map(count)).toEqual([2, 2, 2]);
    for (const path of paths) respond(path, 1, 4);
    await flushReact();
    expect(badge(paths[0])).toBe("4"); expect(badge(paths[1])).toBe("4");
    expect(paths.map(count)).toEqual([2, 2, 2]);
    if (change === "roles") identity.principal = { ...identity.principal, roles: ["STAFF"] };
    else identity.principal = { ...identity.principal, locationIds: ["location-a"] };
    await mounted?.rerender(shell());
    expect(paths.map(count)).toEqual([3, 3, 3]);
    expect(badge(paths[0])).toBeNull(); expect(badge(paths[1])).toBeNull();
    for (const path of paths) respond(path, 2, 1);
    await flushReact();
    expect(badge(paths[0])).toBe("1");
    expect([...maxima.values()]).toEqual([1, 1, 1]);
  });

  it("resets badges on logout and never reuses cached counts on login", async () => {
    await start();
    for (const path of paths) respond(path, 0, 3);
    await flushReact();
    expect(badge(paths[0])).toBe("3");
    identity.token = null;
    await mounted?.rerender(shell());
    expect(badge(paths[0])).toBeNull(); expect(badge(paths[1])).toBeNull();
    await advanceTimers(45_000); await signalStorm();
    expect(paths.map(count)).toEqual([1, 1, 1]);
    identity.token = "synthetic-session-b";
    await mounted?.rerender(shell());
    expect(badge(paths[0])).toBeNull();
    expect(paths.map(count)).toEqual([2, 2, 2]);
  });

  it.each(["network", "server"])("preserves all valid counts on %s failure and recovers on the next poll", async failure => {
    await start();
    for (const path of paths) respond(path, 0, 3);
    await flushReact();
    await advanceTimers(15_000);
    for (const path of paths) {
      if (failure === "network") request(path, 1).reject(new TypeError("Synthetic network failure"));
      else respond(path, 1, 0, 503);
    }
    await flushReact();
    expect(badge(paths[0])).toBe("3"); expect(badge(paths[1])).toBe("3");
    expect(mounted?.container.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(paths.map(count)).toEqual([2, 2, 2]);
    await advanceTimers(15_000);
    for (const path of paths) respond(path, 2, 1);
    await flushReact();
    expect(badge(paths[0])).toBe("1"); expect(badge(paths[1])).toBe("1");
    expect(mounted?.container.querySelector('[role="status"]')).toBeNull();
    expect([...maxima.values()]).toEqual([1, 1, 1]);
  });

  it("clears only the authoritatively denied endpoint and preserves unrelated counters", async () => {
    await start();
    for (const path of paths) respond(path, 0, 3);
    await flushReact();
    await advanceTimers(15_000);
    respond(paths[1], 1, 0, 403);
    await flushReact();
    expect(badge(paths[0])).toBe("3"); expect(badge(paths[1])).toBe("3");
  });

  it.each(["success", "failure"])("discards late %s and pending follow-ups after unmount, cleaning all triggers", async outcome => {
    await start();
    await advanceTimers(45_000); await signalStorm();
    await mounted?.unmount();
    expect(vi.getTimerCount()).toBe(0);
    for (const path of paths) {
      if (outcome === "success") respond(path, 0, 5);
      else request(path, 0).reject(new TypeError("Synthetic late failure"));
    }
    await flushReact();
    await advanceTimers(60_000); await signalStorm();
    expect(paths.map(count)).toEqual([1, 1, 1]);
    expect(document.querySelector(".task-badge")).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
