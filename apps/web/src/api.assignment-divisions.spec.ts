import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assignRequest,
  createRequest,
  decideAssignment,
  listAssignmentDivisionOptions,
} from "./api";

const token = "header.current.signature";
const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const requestId = "84f652d3-12c0-4e31-8373-1a4785fb58ef";
const assigneeId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4103";
const divisionId = "20000000-0000-4000-8000-000000000001";
const dueAt = "2030-09-03T15:00:00.000Z";

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
    status: 200,
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("Task assignment Division API client", () => {
  it("loads authoritative location options through the authenticated central client", async () => {
    const options = [{ code: "TECHNICAL", divisionId, name: "Întreținere / Tehnic" }];
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(options));
    vi.stubGlobal("fetch", fetchMock);

    await expect(listAssignmentDivisionOptions(token, locationId)).resolves.toEqual(options);

    const [url, request] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      `http://localhost:3000/api/v1/requests/assignment-options/divisions?locationId=${locationId}`,
    );
    expect(request.method).toBeUndefined();
    expect(new Headers(request.headers).get("Authorization")).toBe(`Bearer ${token}`);
  });

  it("serializes Division only for Task-creating assignment operations", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(() => Promise.resolve(jsonResponse({ id: requestId })));
    vi.stubGlobal("fetch", fetchMock);

    await createRequest(
      token,
      {
        assigneeId,
        description: "Synthetic direct assignment",
        dueAt,
        kind: "PROBLEM_REPORT",
        locationId,
        reportedSeverity: "NORMAL",
        responsibleDivisionId: divisionId,
        title: "Synthetic problem",
      },
      "synthetic-idempotency-key",
    );
    await createRequest(
      token,
      {
        description: "Synthetic reporter request",
        kind: "PROBLEM_REPORT",
        locationId,
        reportedSeverity: "NORMAL",
        title: "Synthetic report",
      },
      "synthetic-reporter-key",
    );
    await assignRequest(token, requestId, { assigneeId, dueAt, responsibleDivisionId: divisionId });
    await decideAssignment(token, requestId, {
      action: "APPROVE",
      dueAt,
      responsibleDivisionId: divisionId,
    });
    await decideAssignment(token, requestId, {
      action: "CHANGE",
      assigneeId,
      dueAt,
      responsibleDivisionId: divisionId,
    });
    await decideAssignment(token, requestId, { action: "REJECT", reason: "Nu se aprobă." });

    const calls = fetchMock.mock.calls as Array<[string, RequestInit]>;
    const bodies = calls.map(
      ([, request]) => JSON.parse(String(request.body)) as Record<string, unknown>,
    );
    expect(bodies[0]).toMatchObject({ responsibleDivisionId: divisionId });
    expect(bodies[1]).not.toHaveProperty("responsibleDivisionId");
    expect(bodies[2]).toEqual({ assigneeId, dueAt, responsibleDivisionId: divisionId });
    expect(bodies[2]).not.toHaveProperty("locationId");
    expect(bodies[3]).toEqual({ action: "APPROVE", dueAt, responsibleDivisionId: divisionId });
    expect(bodies[3]).not.toHaveProperty("locationId");
    expect(bodies[4]).toEqual({
      action: "CHANGE",
      assigneeId,
      dueAt,
      responsibleDivisionId: divisionId,
    });
    expect(bodies[4]).not.toHaveProperty("locationId");
    expect(bodies[5]).toEqual({ action: "REJECT", reason: "Nu se aprobă." });
    expect(bodies[5]).not.toHaveProperty("responsibleDivisionId");

    for (const [, request] of calls) {
      expect(new Headers(request.headers).get("Authorization")).toBe(`Bearer ${token}`);
    }
  });
});
