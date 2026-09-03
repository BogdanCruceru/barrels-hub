import { afterEach, describe, expect, it, vi } from "vitest";
import {
  activateAdminUserMembership,
  createAdminUserMembership,
  deactivateAdminUserMembership,
  listAdminUserMemberships,
} from "./api";

const token = "header.current.signature";
const userId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4104";
const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const divisionId = "20000000-0000-4000-8000-000000000001";
const membershipId = "50000000-0000-4000-8000-000000000001";

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
    status: 200,
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("Admin user memberships API client", () => {
  it("lists memberships through the authenticated user route", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse([]));
    vi.stubGlobal("fetch", fetchMock);

    await listAdminUserMemberships(token, userId);

    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`http://localhost:3000/api/v1/admin/users/${userId}/memberships`);
    expect(options.method).toBeUndefined();
    expect(new Headers(options.headers).get("Authorization")).toBe(`Bearer ${token}`);
  });

  it("creates a membership with the exact typed pair", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ id: membershipId }));
    vi.stubGlobal("fetch", fetchMock);

    await createAdminUserMembership(token, userId, { divisionId, locationId });

    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`http://localhost:3000/api/v1/admin/users/${userId}/memberships`);
    expect(options.method).toBe("POST");
    expect(JSON.parse(String(options.body))).toEqual({ divisionId, locationId });
    expect(new Headers(options.headers).get("Authorization")).toBe(`Bearer ${token}`);
  });

  it("activates and deactivates the same membership ID without request bodies", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(() => Promise.resolve(jsonResponse({ id: membershipId })));
    vi.stubGlobal("fetch", fetchMock);

    await activateAdminUserMembership(token, userId, membershipId);
    await deactivateAdminUserMembership(token, userId, membershipId);

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      `http://localhost:3000/api/v1/admin/users/${userId}/memberships/${membershipId}/activate`,
      `http://localhost:3000/api/v1/admin/users/${userId}/memberships/${membershipId}/deactivate`,
    ]);
    for (const [, options] of fetchMock.mock.calls as Array<[string, RequestInit]>) {
      expect(options.method).toBe("POST");
      expect(options.body).toBeUndefined();
      expect(new Headers(options.headers).get("Authorization")).toBe(`Bearer ${token}`);
    }
  });
});
