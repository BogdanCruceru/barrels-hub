import type { AdminCreateUserManagementScopeInput } from "@barrels/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  activateAdminUserManagementScope,
  ApiError,
  createAdminUserManagementScope,
  deactivateAdminUserManagementScope,
  listAdminUserManagementScopes,
} from "./api";

const token = "test.access.token";
const userId = "10000000-0000-4000-8000-000000000001";
const scopeId = "20000000-0000-4000-8000-000000000001";
const locationId = "30000000-0000-4000-8000-000000000001";
const divisionId = "40000000-0000-4000-8000-000000000001";
const route = `http://localhost:3000/api/v1/admin/users/${userId}/management-scopes`;

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("Management scopes API client", () => {
  it("lists active and inactive scopes without adding a filter or touching memberships", async () => {
    const rows = [
      { id: scopeId, active: true },
      { id: "inactive", active: false },
    ];
    const fetchMock = vi.fn().mockResolvedValue(response(rows));
    vi.stubGlobal("fetch", fetchMock);
    expect(await listAdminUserManagementScopes(token, userId)).toEqual(rows);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(route);
    expect(options.method).toBeUndefined();
    expect(options.body).toBeUndefined();
    expect(new Headers(options.headers).get("Authorization")).toBe(`Bearer ${token}`);
  });

  it.each<AdminCreateUserManagementScopeInput>([
    { locationId, divisionId },
    { locationId, divisionId: null },
  ])("creates the exact typed scope %j", async (input) => {
    const saved = { id: scopeId, ...input };
    const fetchMock = vi.fn().mockResolvedValue(response(saved, 201));
    vi.stubGlobal("fetch", fetchMock);
    expect(await createAdminUserManagementScope(token, userId, input)).toEqual(saved);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(route);
    expect(options.method).toBe("POST");
    expect(JSON.parse(String(options.body))).toEqual(input);
    expect(new Headers(options.headers).get("Authorization")).toBe(`Bearer ${token}`);
  });

  it("deactivates/reactivates the same ID using the existing POST endpoints without a body", async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(response({ id: scopeId })));
    vi.stubGlobal("fetch", fetchMock);
    await deactivateAdminUserManagementScope(token, userId, scopeId);
    await activateAdminUserManagementScope(token, userId, scopeId);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      `${route}/${scopeId}/deactivate`,
      `${route}/${scopeId}/activate`,
    ]);
    for (const [, options] of fetchMock.mock.calls as Array<[string, RequestInit]>) {
      expect(options.method).toBe("POST");
      expect(options.body).toBeUndefined();
      expect(new Headers(options.headers).get("Authorization")).toBe(`Bearer ${token}`);
    }
  });

  it("preserves the stable duplicate error without retrying or writing another resource", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      response(
        {
          error: "management_scope_inactive_exists",
          message: "Reactivate the same scope.",
        },
        409,
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const request = createAdminUserManagementScope(token, userId, { locationId, divisionId });
    await expect(request).rejects.toBeInstanceOf(ApiError);
    await expect(request).rejects.toMatchObject({
      status: 409,
      stableCode: "management_scope_inactive_exists",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
