import type { RequestReportExportQuery } from "@barrels/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { exportRequestReport, getRequestReport, getRequestReporters } from "./api";
afterEach(() => vi.unstubAllGlobals());
describe("Request Reporting HTTP client", () => {
  it("preview/export serialize every applied filter identically; binary and safe filename preserved", async () => {
    const query: RequestReportExportQuery = {
      createdFrom: "2026-03-29",
      createdTo: "2026-04-02",
      locationIds: ["80d56d4a-2165-4c0e-a0e9-d0bf50d69a01"],
      requestType: "APPROVAL_REQUEST",
      requestStatus: "APPROVED",
      reporterId: "10000000-0000-4000-8000-000000000001",
      approvalLinkage: "LINKED",
      sourceTaskCode: "BT-1",
      approvalAuthorityType: "DIVISION",
      approvalDivisionId: "20000000-0000-4000-8000-000000000001",
      fulfillmentDivisionId: "20000000-0000-4000-8000-000000000002",
      fulfillmentState: "VERIFIED_COMPLETE",
    };
    const bytes = new Uint8Array([80, 75, 3, 4, 10]);
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [], total: 0 }), {
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(bytes, {
          headers: {
            "Content-Disposition":
              'attachment; filename="barrel-hub-requests-20260906-140000.xlsx"',
          },
        }),
      );
    vi.stubGlobal("fetch", fetcher);
    await getRequestReport("test-token", { ...query, page: 2, pageSize: 50 });
    const file = await exportRequestReport("test-token", query);
    const preview = new URL(String(fetcher.mock.calls[0]?.[0]));
    const exported = new URL(String(fetcher.mock.calls[1]?.[0]));
    expect(preview.pathname.endsWith("/admin/reports/requests")).toBe(true);
    expect(exported.pathname.endsWith("/admin/reports/requests/export")).toBe(true);
    preview.searchParams.delete("page");
    preview.searchParams.delete("pageSize");
    expect(preview.searchParams.toString()).toBe(exported.searchParams.toString());
    for (const [key, value] of Object.entries(query))
      expect(exported.searchParams.get(key)).toBe(Array.isArray(value) ? value.join(",") : value);
    expect(file.filename).toBe("barrel-hub-requests-20260906-140000.xlsx");
    expect(new Uint8Array(await file.blob.arrayBuffer())).toEqual(bytes);
    expect(new Headers(fetcher.mock.calls[0]?.[1].headers).get("Authorization")).toBe(
      "Bearer test-token",
    );
  });
  it("reporters uses scoped locations only, no global users route", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(new Response("[]", { headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetcher);
    await getRequestReporters("test-token", { locationIds: ["location-a", "location-b"] });
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.pathname.endsWith("/admin/reports/requests/reporters")).toBe(true);
    expect(url.searchParams.get("locationIds")).toBe("location-a,location-b");
  });
  it.each([400, 403, 422, 500])("preserves safe error status %s for export", async (status) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "report_error" }), {
          status,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );
    await expect(
      exportRequestReport("test-token", {
        requestType: "ALL",
        requestStatus: "ALL",
        approvalLinkage: "ALL",
        approvalAuthorityType: "ALL",
        fulfillmentState: "ALL",
      }),
    ).rejects.toMatchObject({ name: "ApiError", status });
  });
});
