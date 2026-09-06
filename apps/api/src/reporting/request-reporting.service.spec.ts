import {
  requestReportExportQuerySchema,
  requestReportQuerySchema,
  roleCodes,
} from "@barrels/contracts";
import { describe, expect, it, vi } from "vitest";
import type { AuditService } from "../audit/audit.service";
import { AuthorizationService } from "../authorization/authorization.service";
import type { ReportingRepository } from "./reporting.repository";
import type { RequestReportingRepository } from "./request-reporting.repository";
import type { RequestReportingXlsxService } from "./request-reporting-xlsx.service";
import { RequestReportingService } from "./request-reporting.service";
import {
  reportExecutive as executive,
  reportForeignLocationId as foreign,
  reportLocationId as location,
  requestRow,
} from "./request-reporting.test-fixture";

function setup() {
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const repo = {
    findRequests: vi.fn().mockResolvedValue({ items: [requestRow()], total: 1 }),
    listReporters: vi.fn().mockResolvedValue([]),
  };
  const xlsx = {
    generate: vi.fn().mockResolvedValue({ buffer: Buffer.from("PK"), filename: "requests.xlsx" }),
  };
  const catalog = {
    listLocationCodes: vi.fn().mockResolvedValue(new Map([[location, "BP"]])),
    findDivisionLabelById: vi.fn().mockResolvedValue({ code: "OLD", name: "Divizie inactivă" }),
  };
  const service = new RequestReportingService(
    audit as unknown as AuditService,
    new AuthorizationService(),
    repo as unknown as RequestReportingRepository,
    xlsx as unknown as RequestReportingXlsxService,
    catalog as unknown as ReportingRepository,
  );
  return { service, audit, repo, xlsx, catalog };
}
describe("Request Reporting authorization, contract and export orchestration", () => {
  it.each(roleCodes.filter((r) => r !== "EXECUTIVE_MANAGER"))(
    "denies %s on preview/export/options before querying",
    async (role) => {
      const { service, repo, audit } = setup();
      const actor = { ...executive, roles: [role] };
      for (const call of [
        () => service.preview({}, actor),
        () => service.export({}, actor),
        () => service.reporters({}, actor),
      ])
        await expect(call()).rejects.toMatchObject({ status: 403 });
      expect(repo.findRequests).not.toHaveBeenCalled();
      expect(repo.listReporters).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    },
  );
  it("rejects even one foreign location on every route", async () => {
    const { service, repo } = setup();
    for (const call of [
      () => service.preview({ locationIds: `${location},${foreign}` }, executive),
      () => service.export({ locationIds: foreign }, executive),
      () => service.reporters({ locationIds: foreign }, executive),
    ])
      await expect(call()).rejects.toMatchObject({ status: 403 });
    expect(repo.findRequests).not.toHaveBeenCalled();
    expect(repo.listReporters).not.toHaveBeenCalled();
  });
  it("defaults to only authorized locations; reporter options minimal and preview audit-free", async () => {
    const { service, repo, audit } = setup();
    const page = await service.preview({}, executive);
    await service.reporters({}, executive);
    expect(page).toMatchObject({ page: 1, pageSize: 50, timezone: "Europe/Bucharest", total: 1 });
    expect(repo.findRequests).toHaveBeenCalledWith(
      expect.objectContaining({ effectiveLocationIds: [location] }),
    );
    expect(repo.listReporters).toHaveBeenCalledWith([location]);
    expect(audit.record).not.toHaveBeenCalled();
  });
  it.each([
    { requestType: "PROBLEM_REPORT", approvalLinkage: "LINKED" },
    { requestType: "SUGGESTION", fulfillmentDivisionId: location },
    { approvalAuthorityType: "DIVISION" },
    { sourceTaskCode: "BT-1" },
    { requestType: "APPROVAL_REQUEST", approvalLinkage: "INDEPENDENT", fulfillmentState: "NONE" },
    {
      requestType: "APPROVAL_REQUEST",
      approvalLinkage: "LINKED",
      approvalAuthorityType: "EXECUTIVE",
      approvalDivisionId: location,
    },
    {
      requestType: "APPROVAL_REQUEST",
      approvalLinkage: "LINKED",
      fulfillmentState: "NONE",
      fulfillmentDivisionId: location,
    },
    { createdFrom: "2026-02-30" },
    { createdFrom: "2026-09-03", createdTo: "2026-09-01" },
    { createdTo: "not-date" },
    { reporterId: "invalid" },
    { page: "0" },
    { pageSize: "201" },
    { randomFilter: "ignored?" },
  ])("rejects invalid filter combination %j", async (query) => {
    const { service, repo } = setup();
    await expect(service.preview(query, executive)).rejects.toMatchObject({ status: 400 });
    expect(repo.findRequests).not.toHaveBeenCalled();
  });
  it("strict export excludes pagination and accepts full linked context", () => {
    expect(requestReportExportQuerySchema.safeParse({ page: "1" }).success).toBe(false);
    expect(
      requestReportQuerySchema.parse({
        requestType: "APPROVAL_REQUEST",
        approvalLinkage: "LINKED",
        approvalAuthorityType: "DIVISION",
        approvalDivisionId: location,
        sourceTaskCode: " BT-1 ",
        fulfillmentDivisionId: location,
        fulfillmentState: "VERIFIED_COMPLETE",
        page: "2",
        pageSize: "200",
      }),
    ).toMatchObject({ page: 2, pageSize: 200, sourceTaskCode: "BT-1" });
  });
  it("preview/export use identical normalized predicates, safe filter labels and post-generation audit", async () => {
    const { service, repo, audit, xlsx } = setup();
    const query = {
      requestType: "APPROVAL_REQUEST",
      approvalLinkage: "LINKED",
      approvalDivisionId: location,
      createdTo: "2026-03-29",
      locationIds: location,
    };
    await service.preview(query, executive);
    await service.export(query, executive);
    expect(repo.findRequests.mock.calls[0]?.[0].filters).toEqual(
      repo.findRequests.mock.calls[1]?.[0].filters,
    );
    expect(xlsx.generate.mock.calls[0]?.[1].labels).toContainEqual([
      "Divizie aprobare",
      "OLD — Divizie inactivă",
    ]);
    const event = audit.record.mock.calls[0]?.[0];
    expect(event).toMatchObject({
      action: "report.exported",
      metadata: { reportType: "REQUESTS", rowCount: 1, effectiveLocationIds: [location] },
    });
    expect(JSON.stringify(event)).not.toMatch(/Titlu|Descriere|requestedDecision|expectedBenefit/);
    expect(xlsx.generate.mock.invocationCallOrder[0]).toBeLessThan(
      audit.record.mock.invocationCallOrder[0]!,
    );
  });
  it("allows exactly 10000 and explicitly refuses 10001 without generation/audit", async () => {
    const { service, repo, xlsx, audit } = setup();
    repo.findRequests.mockResolvedValueOnce({
      items: Array.from({ length: 10000 }, () => requestRow()),
      total: 10000,
    });
    await service.export({}, executive);
    expect(xlsx.generate.mock.calls[0]?.[0]).toHaveLength(10000);
    repo.findRequests.mockResolvedValueOnce({ items: [], total: 10001 });
    await expect(service.export({}, executive)).rejects.toMatchObject({
      status: 422,
      response: { error: "report_export_too_large", matchedCount: 10001 },
    });
    expect(xlsx.generate).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledTimes(1);
  });
  it("does not audit failed generation, and never releases a file if audit fails", async () => {
    const { service, xlsx, audit } = setup();
    xlsx.generate.mockRejectedValueOnce(new Error("generation"));
    await expect(service.export({}, executive)).rejects.toMatchObject({ status: 500 });
    expect(audit.record).not.toHaveBeenCalled();
    audit.record.mockRejectedValueOnce(new Error("audit unavailable"));
    await expect(service.export({}, executive)).rejects.toThrow("audit unavailable");
  });
});
