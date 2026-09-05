import { afterEach, describe, expect, it, vi } from "vitest";
import { listAssignmentEligibleAssignees } from "./api";

afterEach(() => vi.unstubAllGlobals());

describe("assignment eligible assignees API client", () => {
  it("uses the exact authenticated route, encoded query and minimal response DTO", async () => {
    const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
    const divisionId = "20000000-0000-4000-8000-000000000001";
    const users = [{ userId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103", displayName: "Operator" }];
    const fetchMock = vi
      .fn()
      .mockImplementation(() =>
        Promise.resolve(new Response(JSON.stringify(users), { status: 200 })),
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      listAssignmentEligibleAssignees("test-token", locationId, divisionId),
    ).resolves.toEqual(users);
    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      `http://localhost:3000/api/v1/requests/assignment-options/assignees?locationId=${locationId}&responsibleDivisionId=${divisionId}`,
    );
    expect((url.match(/\/api\/v1/g) ?? []).length).toBe(1);
    expect(options.method ?? "GET").toBe("GET");
    expect(options.body).toBeUndefined();
    expect(new Headers(options.headers).get("Authorization")).toBe("Bearer test-token");

    await listAssignmentEligibleAssignees("test-token", "location&other=1", "division +/");
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      "http://localhost:3000/api/v1/requests/assignment-options/assignees?locationId=location%26other%3D1&responsibleDivisionId=division+%2B%2F",
    );
  });

  it("preserves an empty authoritative list without a generic fallback", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("[]", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      listAssignmentEligibleAssignees("test-token", "location", "division"),
    ).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("propagates a stable domain conflict through the central client", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ error: "assignee_not_eligible_for_division" }), {
            status: 409,
          }),
        ),
    );
    await expect(
      listAssignmentEligibleAssignees("test-token", "location", "division"),
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 409,
      stableCode: "assignee_not_eligible_for_division",
      message: expect.any(String),
    });
  });
});
