import { afterEach, describe, expect, it, vi } from "vitest";
import { listRequestManagementLocations, listRequestAssignmentDivisionOptions, listRequestAssignmentEligibleAssignees } from "./api";
afterEach(() => vi.unstubAllGlobals());
describe("independent Request capability API", () => {
  it("uses purpose-specific read-only endpoints without changing Task options", async () => {
    const fetcher = vi.fn().mockImplementation(async () => new Response("[]", { status: 200 }));
    vi.stubGlobal("fetch", fetcher);
    expect(await listRequestManagementLocations("test-token")).toEqual([]);
    expect(await listRequestAssignmentDivisionOptions("test-token", "location&other=1")).toEqual([]);
    expect(await listRequestAssignmentEligibleAssignees("test-token", "location", "division")).toEqual([]);
    expect(fetcher.mock.calls.map(call => call[0])).toEqual([
      "http://localhost:3000/api/v1/requests/management-locations",
      "http://localhost:3000/api/v1/requests/request-assignment-options/divisions?locationId=location%26other%3D1",
      "http://localhost:3000/api/v1/requests/request-assignment-options/assignees?locationId=location&responsibleDivisionId=division",
    ]);
    for (const call of fetcher.mock.calls) {
      const options = call[1] as RequestInit;
      expect(options.method ?? "GET").toBe("GET");
      expect(options.body).toBeUndefined();
      expect(new Headers(options.headers).get("Authorization")).toBe("Bearer test-token");
    }
  });
  it("fails closed on capability error without a generic fallback", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response('{"error":"request_management_forbidden"}', { status: 403 }));
    vi.stubGlobal("fetch", fetcher);
    await expect(listRequestManagementLocations("test-token")).rejects.toMatchObject({ status: 403 });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
