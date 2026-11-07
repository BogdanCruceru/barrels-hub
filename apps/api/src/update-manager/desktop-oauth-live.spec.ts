import { describe, expect, it, vi } from "vitest";
import { runDesktopOAuth } from "./desktop-oauth-live";
import { createLocalOAuthSession } from "./railway-oauth-local";

type Session = ReturnType<typeof createLocalOAuthSession>;
const fake = (ok: boolean): Session => ({
  begin: vi.fn(async () => ({ authorizationUrl: "synthetic-only", completed: Promise.resolve(ok) })),
  close: vi.fn(async () => {}), isAuthenticated: () => ok,
  read: vi.fn(async () => ({ status: "UNKNOWN" as const, provenance: "UNVERIFIED" as const, authorizedToDeploy: false as const, observedAt: "2026-01-01T00:00:00.000Z", services: { api: { id: "11111111-1111-1111-1111-111111111111", sha: "a".repeat(40), state: "SUCCESS" }, web: null } })),
});
describe("desktop OAuth process boundary", () => {
  it("rejects an unapproved target before starting a session", async () => {
    const createSession = vi.fn(() => fake(true)), send = vi.fn();
    await runDesktopOAuth({ instanceId: "unapproved" }, { createSession, send });
    expect(createSession).not.toHaveBeenCalled(); expect(send).toHaveBeenCalledWith(expect.objectContaining({ status: "UNKNOWN", authorizedToDeploy: false }));
  });
  it("rejects extra arguments without starting a session", async () => {
    const createSession = vi.fn(() => fake(true)), send = vi.fn();
    await runDesktopOAuth({ instanceId: "commercial", url: "https://example.invalid" }, { createSession, send });
    expect(createSession).not.toHaveBeenCalled(); expect(send).toHaveBeenCalledWith(expect.objectContaining({ status: "UNKNOWN", authorizedToDeploy: false }));
  });
  it("emits only a browser request and sanitized observation", async () => {
    const session = fake(true), send = vi.fn();
    await runDesktopOAuth({ instanceId: "commercial" }, { createSession: () => session, send });
    expect(send).toHaveBeenCalledTimes(2); expect(send.mock.calls[1]?.[0]).toMatchObject({ type: "RESULT", instanceId: "commercial", provenance: "UNVERIFIED", authorizedToDeploy: false });
    expect(session.close).toHaveBeenCalledOnce();
  });
  it("fails closed when authorization fails and closes the session", async () => {
    const session = fake(false), send = vi.fn(); await runDesktopOAuth({ instanceId: "commercial" }, { createSession: () => session, send });
    expect(session.read).not.toHaveBeenCalled(); expect(session.close).toHaveBeenCalledOnce(); expect(send.mock.calls[1]?.[0]).toMatchObject({ status: "UNKNOWN", authorizedToDeploy: false });
  });
  it("sanitizes a rejected read without leaking error contents", async () => {
    const session: Session = { ...fake(true), read: vi.fn(async () => { throw new Error("synthetic-private"); }) }, send = vi.fn();
    await runDesktopOAuth({ instanceId: "commercial" }, { createSession: () => session, send });
    expect(session.close).toHaveBeenCalledOnce(); expect(JSON.stringify(send.mock.calls)).not.toContain("synthetic-private"); expect(send.mock.calls[1]?.[0]).toMatchObject({ status: "UNKNOWN", authorizedToDeploy: false });
  });
});
