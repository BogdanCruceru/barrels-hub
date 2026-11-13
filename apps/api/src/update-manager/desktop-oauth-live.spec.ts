import { describe, expect, it, vi } from "vitest";
import { runDesktopOAuth } from "./desktop-oauth-live";
import { createLocalOAuthSession } from "./railway-oauth-local";

type Session = ReturnType<typeof createLocalOAuthSession>;
const fake = (ok: boolean): Session => ({
  begin: vi.fn(async () => ({ authorizationUrl: "synthetic-only", completed: Promise.resolve(ok) })),
  close: vi.fn(async () => {}), refresh: vi.fn(async () => false), isAuthenticated: () => ok, expiresAt: () => ok ? Date.now() + 60_000 : null, diagnostic: () => null, grantStatus: () => null,
  readClientConfiguration: vi.fn(async () => null),
  readSettings: vi.fn(async () => null),
  readSavedConfiguration: vi.fn(async () => null),
  readHistory: vi.fn(async () => null),
  inspectConfigMigration: vi.fn(async () => { throw Error("SESSION_REQUIRED"); }),
  stageConfigMigration: vi.fn(async () => { throw Error("SESSION_REQUIRED"); }),
  saveConfigMigration: vi.fn(async () => { throw Error("SESSION_REQUIRED"); }),
  read: vi.fn(async () => ({ status: "UNKNOWN" as const, provenance: "UNVERIFIED" as const, authorizedToDeploy: false as const, observedAt: "2026-01-01T00:00:00.000Z", diagnostics: [], services: { api: { id: "11111111-1111-1111-1111-111111111111", sha: "a".repeat(40), state: "SUCCESS" }, web: null } })),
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
  it("does not sign a fully populated injected report as verified", async () => {
    const base = await fake(true).read("commercial");
    const row = { id: "22222222-2222-2222-2222-222222222222", sha: "b".repeat(40), state: "SUCCESS" as const };
    const session: Session = { ...fake(true), read: vi.fn(async () => ({ ...base, provenance: "UNVERIFIED" as const, diagnostics: [], observedAt: new Date().toISOString(), services: { api: row, web: { ...row, id: "33333333-3333-3333-3333-333333333333" } } })) };
    const send = vi.fn(), seal = vi.fn(() => "fake-signature");
    await runDesktopOAuth({ instanceId: "commercial" }, { createSession: () => session, send, seal });
    expect(seal).not.toHaveBeenCalled(); expect(send.mock.calls[1]?.[0]).toMatchObject({ type: "RESULT", provenance: "UNVERIFIED", status: "UNKNOWN", authorizedToDeploy: false });
  });
  it("rejects a session that simply claims verified provenance", async () => {
    const session = { ...fake(true), read: vi.fn(async () => ({ provenance: "VERIFIED", authorizedToDeploy: false, services: { api: null, web: null } })) } as unknown as Session;
    const send = vi.fn(), seal = vi.fn(() => "synthetic-signature");
    await runDesktopOAuth({ instanceId: "commercial" }, { createSession: () => session, send, seal });
    expect(seal).not.toHaveBeenCalled(); expect(send.mock.calls[1]?.[0]).toMatchObject({ type: "RESULT", provenance: "UNVERIFIED", authorizedToDeploy: false });
  });
  it("fails closed when authorization fails and closes the session", async () => {
    const session = fake(false), send = vi.fn(); await runDesktopOAuth({ instanceId: "commercial" }, { createSession: () => session, send });
    expect(session.read).not.toHaveBeenCalled(); expect(session.close).toHaveBeenCalledOnce(); expect(send.mock.calls[1]?.[0]).toMatchObject({ status: "UNKNOWN", authorizedToDeploy: false });
  });
  it("forwards only the sanitized token failure category", async () => {
    const session: Session = { ...fake(false), diagnostic: () => "TOKEN_EXCHANGE_FAILED" }, send = vi.fn();
    await runDesktopOAuth({ instanceId: "commercial" }, { createSession: () => session, send });
    expect(send.mock.calls[1]?.[0]).toMatchObject({ instanceId: "commercial", diagnostics: ["TOKEN_EXCHANGE_FAILED"], authorizedToDeploy: false });
  });
  it("forwards GraphQL diagnostic categories without raw values", async () => {
    const data = await fake(true).read("commercial");
    const session: Session = { ...fake(true), read: vi.fn(async () => ({ ...data, provenance: "UNVERIFIED" as const, diagnostics: ["PERMISSION_DENIED" as const] })) }, send = vi.fn();
    await runDesktopOAuth({ instanceId: "commercial" }, { createSession: () => session, send });
    expect(send.mock.calls[1]?.[0]).toMatchObject({ diagnostics: ["PERMISSION_DENIED"], authorizedToDeploy: false });
  });
  it.each(["PERMISSION_DENIED", "GRAPHQL_FAILED", "IDENTITY_MISMATCH", "INCOMPLETE_RESPONSE"] as const)("forwards %s conservatively", async code => {
    const data = await fake(true).read("commercial");
    const session: Session = { ...fake(true), read: vi.fn(async () => ({ ...data, provenance: "UNVERIFIED" as const, diagnostics: [code] })) }, send = vi.fn();
    await runDesktopOAuth({ instanceId: "commercial" }, { createSession: () => session, send });
    expect(send.mock.calls[1]?.[0]).toMatchObject({ diagnostics: [code], status: "UNKNOWN", authorizedToDeploy: false });
  });
  it("forwards token validation failure conservatively", async () => {
    const session: Session = { ...fake(false), diagnostic: () => "TOKEN_VALIDATION_FAILED" }, send = vi.fn();
    await runDesktopOAuth({ instanceId: "commercial" }, { createSession: () => session, send });
    expect(send.mock.calls[1]?.[0]).toMatchObject({ diagnostics: ["TOKEN_VALIDATION_FAILED"], status: "UNKNOWN", authorizedToDeploy: false });
  });
  it.each(["TOKEN_MISSING", "TOKEN_TYPE_INVALID", "TOKEN_SCOPE_INVALID", "TOKEN_EXPIRATION_INVALID", "REFRESH_TOKEN_UNEXPECTED"] as const)("forwards %s without response data", async code => {
    const session: Session = { ...fake(false), diagnostic: () => code }, send = vi.fn();
    await runDesktopOAuth({ instanceId: "commercial" }, { createSession: () => session, send });
    expect(send.mock.calls[1]?.[0]).toMatchObject({ diagnostics: [code], status: "UNKNOWN", authorizedToDeploy: false });
  });
  it("sanitizes a rejected read without leaking error contents", async () => {
    const session: Session = { ...fake(true), read: vi.fn(async () => { throw new Error("synthetic-private"); }) }, send = vi.fn();
    await runDesktopOAuth({ instanceId: "commercial" }, { createSession: () => session, send });
    expect(session.close).toHaveBeenCalledOnce(); expect(JSON.stringify(send.mock.calls)).not.toContain("synthetic-private"); expect(send.mock.calls[1]?.[0]).toMatchObject({ status: "UNKNOWN", authorizedToDeploy: false });
  });
});
