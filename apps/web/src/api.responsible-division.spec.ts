import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  getTaskResponsibleDivisionOptions,
  setTaskResponsibleDivision,
} from "./api";

const token = "header.current.signature";
const taskId = "0fe92e90-19c9-4117-a386-eaaae80ecad8";
const divisionId = "20000000-0000-4000-8000-000000000001";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
    status,
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("Task Responsible Division API client", () => {
  it("uses the exact authenticated options and classification routes", async () => {
    const options = {
      currentResponsibleDivision: null,
      locationId: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01",
      options: [{ code: "FOOD", divisionId, name: "Bucătărie / Food" }],
      taskId,
    };
    const result = {
      responsibleDivisionCode: "FOOD",
      responsibleDivisionId: divisionId,
      responsibleDivisionName: "Bucătărie / Food",
      taskId,
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(options))
      .mockResolvedValueOnce(jsonResponse(result));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getTaskResponsibleDivisionOptions(token, taskId)).resolves.toEqual(options);
    await expect(
      setTaskResponsibleDivision(token, taskId, { responsibleDivisionId: divisionId }),
    ).resolves.toEqual(result);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [getUrl, getOptions] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(getUrl).toBe(
      `http://localhost:3000/api/v1/admin/tasks/${taskId}/responsible-division-options`,
    );
    expect(getOptions.method).toBeUndefined();
    expect(new Headers(getOptions.headers).get("Authorization")).toBe(`Bearer ${token}`);

    const [patchUrl, patchOptions] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(patchUrl).toBe(
      `http://localhost:3000/api/v1/admin/tasks/${taskId}/responsible-division`,
    );
    expect(patchOptions.method).toBe("PATCH");
    expect(JSON.parse(String(patchOptions.body))).toEqual({ responsibleDivisionId: divisionId });
    expect(Object.keys(JSON.parse(String(patchOptions.body)))).toEqual([
      "responsibleDivisionId",
    ]);
    expect(new Headers(patchOptions.headers).get("Authorization")).toBe(`Bearer ${token}`);
  });

  it("preserves stable domain errors for safe UI handling", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            error: "responsible_division_mapping_inactive",
            message: "Asocierea nu mai este activă.",
          },
          409,
        ),
      ),
    );

    const rejection = setTaskResponsibleDivision(token, taskId, {
      responsibleDivisionId: divisionId,
    });

    await expect(rejection).rejects.toBeInstanceOf(ApiError);
    await expect(rejection).rejects.toMatchObject({
      stableCode: "responsible_division_mapping_inactive",
      status: 409,
    });
  });
});
