import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, createAdminUser, getAdminUserAccessState, updateAdminUser } from "./api";
import { catalogFixture, json, snapshotFixture, tokenA, uid } from "./test/admin-users-fixture";
afterEach(() => vi.unstubAllGlobals());
describe("Admin Users aggregate API client", () => {
  it("reads one authenticated complete access-state snapshot", async () => {
    const snapshot = snapshotFixture(catalogFixture());
    const fetchMock = vi.fn().mockResolvedValue(json(snapshot));
    vi.stubGlobal("fetch", fetchMock);
    expect(await getAdminUserAccessState("test", uid)).toEqual(snapshot);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, options] = fetchMock.mock.calls[0]!;
    expect(url).toContain(`/admin/users/${uid}/access-state`);
    expect(new Headers(options.headers).get("Authorization")).toBe("Bearer test");
  });
  it("sends the complete desired configuration and current token in one PATCH", async () => {
    const snapshot = snapshotFixture(catalogFixture());
    const fetchMock = vi.fn().mockResolvedValue(json(snapshot));
    vi.stubGlobal("fetch", fetchMock);
    const input = {
      active: true,
      displayName: "Test User",
      employeeCode: "test.user",
      roles: snapshot.roles,
      locationIds: snapshot.locationIds,
      expectedAccessStateToken: tokenA,
      accessConfiguration: { memberships: [], managementScopes: [] },
    };
    expect(await updateAdminUser("test", uid, input)).toEqual(snapshot);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]![1].method).toBe("PATCH");
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual(input);
  });
  it("sends create as a single aggregate POST with no subresource follow-up", async () => {
    const snapshot = snapshotFixture(catalogFixture());
    const fetchMock = vi.fn().mockResolvedValue(json(snapshot));
    vi.stubGlobal("fetch", fetchMock);
    const input = {
      active: true,
      displayName: "Test User",
      employeeCode: "test.user",
      secret: "4826",
      roles: snapshot.roles,
      locationIds: snapshot.locationIds,
      accessConfiguration: { memberships: [], managementScopes: [] },
    };
    expect(await createAdminUser("test", input)).toEqual(snapshot);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]![1].method).toBe("POST");
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual(input);
  });
  it("exposes stale 409 without auto-retrying the aggregate", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(json({ error: "admin_user_state_stale", message: "Stale" }, 409));
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      updateAdminUser("test", uid, {
        active: false,
        displayName: "Test User",
        roles: ["STAFF"],
        locationIds: [],
        expectedAccessStateToken: tokenA,
        accessConfiguration: { memberships: [], managementScopes: [] },
      }),
    ).rejects.toMatchObject({
      status: 409,
      stableCode: "admin_user_state_stale",
    } satisfies Partial<ApiError>);
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
