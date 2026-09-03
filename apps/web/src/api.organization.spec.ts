import { afterEach, describe, expect, it, vi } from "vitest";
import {
  activateAdminDivision,
  activateAdminLocation,
  activateAdminLocationDivision,
  createAdminDivision,
  createAdminLocation,
  createAdminLocationDivision,
  deactivateAdminDivision,
  deactivateAdminLocation,
  deactivateAdminLocationDivision,
  listAdminDivisions,
  listAdminLocationDivisions,
  listAdminLocations,
  updateAdminDivision,
  updateAdminLocation,
} from "./api";

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const divisionId = "20000000-0000-4000-8000-000000000001";
const mappingId = "40000000-0000-4000-8000-000000000001";
const token = "header.current.signature";

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
    status: 200,
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("Admin Organization API client", () => {
  it("lists locations, divisions, and associations through authenticated GET requests", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse([]))
      .mockResolvedValueOnce(jsonResponse([]));
    vi.stubGlobal("fetch", fetchMock);

    await listAdminLocations(token);
    await listAdminDivisions(token);
    await listAdminLocationDivisions(token);

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "http://localhost:3000/api/v1/admin/locations",
      "http://localhost:3000/api/v1/admin/divisions",
      "http://localhost:3000/api/v1/admin/location-divisions",
    ]);
    for (const [, options] of fetchMock.mock.calls as Array<[string, RequestInit]>) {
      expect(options.method).toBeUndefined();
      expect(new Headers(options.headers).get("Authorization")).toBe(`Bearer ${token}`);
    }
  });

  it("uses the exact typed create and rename contracts", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(() => Promise.resolve(jsonResponse({ id: locationId })));
    vi.stubGlobal("fetch", fetchMock);

    await createAdminLocation(token, { code: "BP", name: "Barrels Pub" });
    await updateAdminLocation(token, locationId, { name: "Barrels Pub Central" });
    await createAdminDivision(token, { code: "OPS", name: "Operațiuni" });
    await updateAdminDivision(token, divisionId, { name: "Operațiuni Centrale" });
    await createAdminLocationDivision(token, { divisionId, locationId });

    const expected = [
      ["/admin/locations", "POST", { code: "BP", name: "Barrels Pub" }],
      [`/admin/locations/${locationId}`, "PATCH", { name: "Barrels Pub Central" }],
      ["/admin/divisions", "POST", { code: "OPS", name: "Operațiuni" }],
      [`/admin/divisions/${divisionId}`, "PATCH", { name: "Operațiuni Centrale" }],
      ["/admin/location-divisions", "POST", { divisionId, locationId }],
    ] as const;

    expected.forEach(([path, method, body], index) => {
      const [url, options] = fetchMock.mock.calls[index] as [string, RequestInit];
      expect(url).toBe(`http://localhost:3000/api/v1${path}`);
      expect(options.method).toBe(method);
      expect(JSON.parse(String(options.body))).toEqual(body);
      expect(new Headers(options.headers).get("Authorization")).toBe(`Bearer ${token}`);
    });
  });

  it("uses POST lifecycle endpoints without request bodies", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(() => Promise.resolve(jsonResponse({ active: true })));
    vi.stubGlobal("fetch", fetchMock);

    await activateAdminLocation(token, locationId);
    await deactivateAdminLocation(token, locationId);
    await activateAdminDivision(token, divisionId);
    await deactivateAdminDivision(token, divisionId);
    await activateAdminLocationDivision(token, mappingId);
    await deactivateAdminLocationDivision(token, mappingId);

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      `http://localhost:3000/api/v1/admin/locations/${locationId}/activate`,
      `http://localhost:3000/api/v1/admin/locations/${locationId}/deactivate`,
      `http://localhost:3000/api/v1/admin/divisions/${divisionId}/activate`,
      `http://localhost:3000/api/v1/admin/divisions/${divisionId}/deactivate`,
      `http://localhost:3000/api/v1/admin/location-divisions/${mappingId}/activate`,
      `http://localhost:3000/api/v1/admin/location-divisions/${mappingId}/deactivate`,
    ]);
    for (const [, options] of fetchMock.mock.calls as Array<[string, RequestInit]>) {
      expect(options).toMatchObject({ method: "POST" });
      expect(options.body).toBeUndefined();
      expect(new Headers(options.headers).get("Authorization")).toBe(`Bearer ${token}`);
    }
  });
});
