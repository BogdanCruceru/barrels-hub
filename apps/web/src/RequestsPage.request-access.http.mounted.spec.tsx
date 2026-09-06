// @vitest-environment jsdom
import type { AuthPrincipal, WorkRequestDto } from "@barrels/contracts";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RequestsPage } from "./RequestsPage";
import { markAttachmentFeatureAvailable, resetAttachmentFeatureAvailabilityForTests } from "./attachments/attachment-feature-state";
import { advanceTimers, dispatchClick, dispatchEventInAct, enableReactActEnvironment, flushReact, mountReact, type MountedReact } from "./test/mounted-react";

// Real RequestsPage, api.ts, action component, refresh watcher and attachments.
// Only the authenticated identity and HTTP transport are injected.
const identity = vi.hoisted(() => ({ token: "synthetic-test-token", principal: { userId: "synthetic-manager", displayName: "Synthetic",
  roles: ["EXECUTIVE_MANAGER"], locationIds: ["location"] } as AuthPrincipal }));
vi.mock("./auth", () => ({ useAuth: () => ({ token: identity.token, principal: identity.principal }) }));
const request: WorkRequestDto = { id: "request-a", code: "BR-SYNTH-A", title: "Synthetic Request A",
  description: "Sensitive detail A", kind: "SUGGESTION", expectedBenefit: "Synthetic benefit",
  status: "IN_REVIEW", canManageIndependent: true, locationId: "location", reporterId: "reporter",
  createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" };
const other: WorkRequestDto = { ...request, id: "request-b", title: "Synthetic Request B", description: "Sensitive detail B" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let mounted: MountedReact | undefined, restore: () => void;
let rows: WorkRequestDto[], failure: "none" | "transport" | "server", pending: Promise<Response> | undefined;
let calls: string[], unexpected: string[];
let inFlight: number, maxInFlight: number;
const listPath = "/requests", actionPath = `/requests/${request.id}/review-decision`;
const count = (path: string) => calls.filter(value => value === path).length;
beforeEach(() => {
  restore = enableReactActEnvironment(); vi.useFakeTimers(); markAttachmentFeatureAvailable();
  rows = [request]; failure = "none"; pending = undefined; calls = []; unexpected = [];
  identity.token = "synthetic-test-token"; inFlight = 0; maxInFlight = 0;
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    const path = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url).pathname.replace(/^\/api\/v1/, "");
    calls.push(path);
    if (count(path) > 12) return json({ message: "Unexpected request loop" }, 500);
    if (path === listPath) {
      inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        if (pending) return await pending;
        if (failure === "transport") throw new TypeError("Synthetic transport failure");
        return failure === "server" ? json({ message: "Synthetic server failure" }, 503) : json(rows);
      } finally { inFlight--; }
    }
    if (path === actionPath && init?.method === "POST") {
      expect(JSON.parse(String(init.body))).toEqual({ action: "ACCEPT" });
      return json({ error: "request_management_forbidden", message: "Synthetic stricter action denied" }, 403);
    }
    if (path.startsWith("/attachments/requests/")) return json([]);
    unexpected.push(path); return json({ message: "Unexpected HTTP request" }, 500);
  }));
});
afterEach(async () => {
  await mounted?.unmount(); mounted = undefined;
  vi.useRealTimers(); vi.unstubAllGlobals(); resetAttachmentFeatureAvailabilityForTests(); restore();
  expect(unexpected).toEqual([]);
});
function Address() { return <output data-address>{useLocation().search}</output>; }
async function render() {
  mounted = await mountReact(<MemoryRouter initialEntries={[`/requests?requestId=${request.id}`]}><RequestsPage /><Address /></MemoryRouter>);
  await flushReact(); return mounted;
}
function button(page: MountedReact, text: string) {
  const found = [...page.container.querySelectorAll("button")].find(b => b.textContent === text);
  if (!found) throw new Error(`Missing button ${text}`);
  return found;
}
function expectReadable(page: MountedReact) {
  expect(page.container.textContent).toContain(request.title);
  expect(page.container.textContent).toContain(request.description);
  expect(page.container.querySelector("[data-address]")?.textContent).toContain(request.id);
}
function deferredResponse() {
  let resolve!: (response: Response) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<Response>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
describe("independent Request access via real api.ts + HTTP", () => {
  it("slow polling applies the FIRST revoked response after three intervals, before the coalesced follow-up", async () => {
    const page = await render(); expectReadable(page);
    const photo = [...page.container.querySelectorAll("button")].find(b => b.textContent?.includes("Fotografii"))!;
    await dispatchClick(photo); await flushReact();
    const slow = deferredResponse(), followUp = deferredResponse();
    pending = slow.promise;
    await dispatchEventInAct(window, new Event("focus"));
    await advanceTimers(45_000);
    expectReadable(page); expect(count(listPath)).toBe(2);
    expect(inFlight).toBe(1); expect(maxInFlight).toBe(1);
    pending = followUp.promise; slow.resolve(json([])); await flushReact();
    expect(count(listPath)).toBe(3); expect(inFlight).toBe(1);
    expect(page.container.querySelector(`#request-${request.id}`)).toBeNull();
    expect(page.container.textContent).not.toContain(request.description);
    expect(page.container.textContent).not.toContain("Fotografii sugestie");
    expect(page.container.querySelector("[data-address]")?.textContent).not.toContain("requestId");
    pending = undefined; rows = []; followUp.resolve(json([])); await flushReact();
    expect(count(listPath)).toBe(3); expect(inFlight).toBe(0); expect(maxInFlight).toBe(1);
  });
  it("slow polling applies initial authorized response and settles loading before the coalesced follow-up", async () => {
    const slow = deferredResponse(), followUp = deferredResponse(); pending = slow.promise;
    const page = await render();
    expect(page.container.textContent).toContain("Se încarcă…");
    await advanceTimers(45_000);
    expect(count(listPath)).toBe(1); expect(inFlight).toBe(1);
    pending = followUp.promise; slow.resolve(json([request])); await flushReact();
    expectReadable(page); expect(page.container.textContent).not.toContain("Se încarcă…");
    expect(count(listPath)).toBe(2); expect(inFlight).toBe(1); expect(maxInFlight).toBe(1);
    pending = undefined; followUp.resolve(json([request])); await flushReact();
    expectReadable(page); expect(count(listPath)).toBe(2); expect(inFlight).toBe(0);
  });
  it("slow polling updates an already visible R instead of silently retaining its cached DTO", async () => {
    const page = await render(); expectReadable(page);
    const slow = deferredResponse(), followUp = deferredResponse(); pending = slow.promise;
    await dispatchEventInAct(window, new Event("focus")); await advanceTimers(45_000);
    expectReadable(page); expect(count(listPath)).toBe(2); expect(maxInFlight).toBe(1);
    const updated = { ...request, expectedBenefit: "Authoritative refreshed benefit" };
    pending = followUp.promise; slow.resolve(json([updated])); await flushReact();
    expectReadable(page); expect(page.container.textContent).toContain(updated.expectedBenefit);
    expect(page.container.textContent).not.toContain("Se încarcă…");
    expect(count(listPath)).toBe(3); expect(inFlight).toBe(1);
    pending = undefined; followUp.resolve(json([updated])); await flushReact();
    expect(count(listPath)).toBe(3); expect(inFlight).toBe(0); expect(maxInFlight).toBe(1);
  });
  it.each(["transport", "server"] as const)("slow polling %s failure retains R and starts only one pending retry", async mode => {
    const page = await render(); const slow = deferredResponse(), followUp = deferredResponse();
    pending = slow.promise; await dispatchEventInAct(window, new Event("focus"));
    await advanceTimers(45_000); expect(count(listPath)).toBe(2);
    pending = followUp.promise;
    if (mode === "transport") slow.reject(new TypeError("Synthetic transport failure"));
    else slow.resolve(json({ message: "Synthetic server failure" }, 503));
    await flushReact(); expectReadable(page);
    expect(page.container.textContent).toContain(`Synthetic ${mode} failure`);
    expect(page.container.textContent).not.toContain("Se încarcă…");
    expect(count(listPath)).toBe(3); expect(maxInFlight).toBe(1);
    pending = undefined; followUp.resolve(json([request])); await flushReact();
    expectReadable(page); expect(count(listPath)).toBe(3); expect(inFlight).toBe(0);
    expect(page.container.textContent).not.toContain(`Synthetic ${mode} failure`);
  });
  it("session context change ignores the old response after the new authoritative list revoked R", async () => {
    const page = await render(); const old = deferredResponse(); pending = old.promise;
    await dispatchEventInAct(window, new Event("focus"));
    await advanceTimers(45_000);
    identity.token = "synthetic-replacement-token"; pending = undefined; rows = [];
    await page.rerender(<MemoryRouter><RequestsPage /><Address /></MemoryRouter>); await flushReact();
    expect(page.container.textContent).not.toContain(request.title);
    expect(count(listPath)).toBe(3);
    old.resolve(json([request])); await flushReact();
    expect(page.container.textContent).not.toContain(request.title);
    expect(page.container.textContent).not.toContain(request.description);
    expect(count(listPath)).toBe(3); expect(inFlight).toBe(0);
  });
  it("unmount cancels pending refresh hints and ignores late success", async () => {
    const page = await render(); const old = deferredResponse(); pending = old.promise;
    await dispatchEventInAct(window, new Event("focus")); await advanceTimers(45_000);
    await page.unmount(); old.resolve(json([request])); await flushReact();
    await advanceTimers(45_000); await dispatchEventInAct(window, new Event("focus"));
    expect(count(listPath)).toBe(2); expect(inFlight).toBe(0);
    expect(page.container.textContent).toBe("");
  });
  it("readable Request survives stricter action 403 with stable selection and bounded requests", async () => {
    const page = await render(); const card = page.container.querySelector(`#request-${request.id}`);
    await dispatchClick(button(page, "Acceptă")); await flushReact();
    expectReadable(page);
    expect(page.container.textContent).toContain("Synthetic stricter action denied");
    expect(page.container.querySelector(`#request-${request.id}`)).toBe(card);
    expect(count(listPath)).toBe(1); expect(count(actionPath)).toBe(1);
    await advanceTimers(30_000);
    expectReadable(page); expect(count(listPath)).toBe(3); expect(count(actionPath)).toBe(1);
  });
  it("authoritative absence clears selected detail, attachment state and deep link", async () => {
    const page = await render();
    const photo = [...page.container.querySelectorAll("button")].find(b => b.textContent?.includes("Fotografii"));
    expect(photo).toBeDefined(); await dispatchClick(photo!); await flushReact();
    expect(count(`/attachments/requests/${request.id}`)).toBe(1);
    rows = []; await dispatchEventInAct(window, new Event("focus")); await flushReact();
    expect(page.container.textContent).not.toContain(request.title);
    expect(page.container.textContent).not.toContain(request.description);
    expect(page.container.querySelector(`#request-${request.id}`)).toBeNull();
    expect(page.container.querySelector("[data-address]")?.textContent).not.toContain("requestId");
    expect(page.container.textContent).not.toContain("Fotografii sugestie");
    expect(count(listPath)).toBe(2);
  });
  it.each(["transport", "server"] as const)("%s failure means unknown access, not revocation", async mode => {
    const page = await render(); failure = mode;
    await dispatchEventInAct(window, new Event("focus")); await flushReact();
    expectReadable(page); expect(page.container.textContent).toContain(`Synthetic ${mode} failure`);
    expect(count(listPath)).toBe(2);
    failure = "none"; await dispatchEventInAct(window, new Event("focus")); await flushReact();
    expectReadable(page); expect(count(listPath)).toBe(3);
  });
  it("A-to-B selection survives an older refresh and coalesced authoritative removal cannot restore A", async () => {
    rows = [request, other]; const page = await render();
    let finish!: (value: Response) => void;
    pending = new Promise<Response>(resolve => { finish = resolve; });
    await dispatchEventInAct(window, new Event("focus"));
    // Close URL-selected A, then select B while the previous list is still in flight.
    await dispatchClick(button(page, "Închide"));
    const b = page.container.querySelector(`#request-${other.id}`)!;
    await dispatchClick([...b.querySelectorAll("button")].find(el => el.textContent === "Deschide")!);
    for (let i = 0; i < 5; i++) await dispatchEventInAct(window, new Event("focus"));
    expect(count(listPath)).toBe(2);
    const followUp = deferredResponse(); pending = followUp.promise; finish(json([request]));
    await flushReact();
    // The old A-context response cannot close B, even before the next list completes.
    expect(page.container.textContent).toContain(other.description);
    expect(count(listPath)).toBe(3);
    pending = undefined; rows = [other]; followUp.resolve(json(rows)); await flushReact();
    expect(page.container.textContent).not.toContain(request.title);
    expect(page.container.textContent).toContain(other.description);
    expect(count(listPath)).toBe(3);
  });
});
