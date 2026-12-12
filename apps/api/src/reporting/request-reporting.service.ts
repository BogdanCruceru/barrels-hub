import { randomUUID } from "node:crypto";
import type {
  AuthPrincipal,
  RequestReportExportQuery,
  RequestReportNormalizedFilters,
  RequestReportPage,
} from "@barrels/contracts";
import {
  requestReportExportQuerySchema,
  requestReportQuerySchema,
  requestReporterOptionsQuerySchema,
} from "@barrels/contracts";
import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { AuditService } from "../audit/audit.service";
import type { DatabaseTransaction } from "../database/database.service";
import type { ReportCohort, ReportDimension } from "./report-analytics";
import { AuthorizationService } from "../authorization/authorization.service";
import { ReportingRepository } from "./reporting.repository";
import { TASK_REPORT_XLSX_MIME } from "./reporting-xlsx.service";
import { RequestReportingRepository } from "./request-reporting.repository";
import { RequestReportingXlsxService } from "./request-reporting-xlsx.service";

export const REQUEST_EXPORT_LIMIT = 10_000;
export function normalizeRequestFilters(
  q: RequestReportExportQuery,
): RequestReportNormalizedFilters {
  return {
    createdFrom: q.createdFrom ?? null,
    createdTo: q.createdTo ?? null,
    locationIds: q.locationIds ?? [],
    requestType: q.requestType,
    requestStatus: q.requestStatus,
    reporterId: q.reporterId ?? null,
    approvalLinkage: q.approvalLinkage,
    sourceTaskCode: q.sourceTaskCode ?? null,
    approvalAuthorityType: q.approvalAuthorityType,
    approvalDivisionId: q.approvalDivisionId ?? null,
    fulfillmentDivisionId: q.fulfillmentDivisionId ?? null,
    fulfillmentState: q.fulfillmentState,
  };
}

@Injectable()
export class RequestReportingService {
  constructor(
    private readonly audit: AuditService,
    private readonly authorization: AuthorizationService,
    private readonly repository: RequestReportingRepository,
    private readonly xlsx: RequestReportingXlsxService,
    private readonly catalog: ReportingRepository,
  ) {}

  async preview(raw: unknown, principal: AuthPrincipal): Promise<RequestReportPage> {
    this.authorization.assertCanAccessReports(principal);
    const q = this.parse(requestReportQuerySchema.safeParse(raw));
    const filters = normalizeRequestFilters(q);
    const effectiveLocationIds = this.authorization.getEffectiveReportLocationIds(
      principal,
      q.locationIds,
    );
    const generatedAt = new Date().toISOString();
    const result = await this.repository.findRequests({
      effectiveLocationIds,
      filters,
      page: q.page,
      pageSize: q.pageSize,
    });
    return {
      ...result,
      page: q.page,
      pageSize: q.pageSize,
      normalizedFilters: filters,
      generatedAt,
      timezone: "Europe/Bucharest",
    };
  }

  async summarizeForAssistant(principal: AuthPrincipal, requestedLocationIds: readonly string[], cohorts: readonly ReportCohort[],
    dimensions: readonly ReportDimension[], kind: string | null, states: readonly string[] | null,
    divisionIds: readonly string[], transaction: DatabaseTransaction, includeContributions = false) {
    const locationIds = this.authorization.getEffectiveReportLocationIds(principal, requestedLocationIds);
    return this.repository.summarize(locationIds, cohorts, dimensions, kind, states, divisionIds, transaction, includeContributions);
  }

  async reporters(raw: unknown, principal: AuthPrincipal) {
    this.authorization.assertCanAccessReports(principal);
    const q = this.parse(requestReporterOptionsQuerySchema.safeParse(raw));
    return this.repository.listReporters(
      this.authorization.getEffectiveReportLocationIds(principal, q.locationIds),
    );
  }

  async export(raw: unknown, principal: AuthPrincipal) {
    this.authorization.assertCanAccessReports(principal);
    const q = this.parse(requestReportExportQuerySchema.safeParse(raw));
    const filters = normalizeRequestFilters(q);
    const effectiveLocationIds = this.authorization.getEffectiveReportLocationIds(
      principal,
      q.locationIds,
    );
    const generatedAt = new Date().toISOString();
    const result = await this.repository.findRequests({
      effectiveLocationIds,
      filters,
      maxRows: REQUEST_EXPORT_LIMIT,
    });
    if (result.total > REQUEST_EXPORT_LIMIT)
      throw new UnprocessableEntityException({
        error: "report_export_too_large",
        limit: REQUEST_EXPORT_LIMIT,
        matchedCount: result.total,
      });
    const [locations, reporters, approval, fulfillment] = await Promise.all([
      this.catalog.listLocationCodes(effectiveLocationIds),
      filters.reporterId ? this.repository.listReporters(effectiveLocationIds) : [],
      filters.approvalDivisionId
        ? this.catalog.findDivisionLabelById(filters.approvalDivisionId)
        : null,
      filters.fulfillmentDivisionId
        ? this.catalog.findDivisionLabelById(filters.fulfillmentDivisionId)
        : null,
    ]);
    const division = (value: { code: string; name: string } | null, selected: string | null) =>
      value ? `${value.code} — ${value.name}` : selected ? "Divizie indisponibilă" : "Toate";
    const labels: Array<[string, string]> = [
      [
        "Locații efective autorizate",
        effectiveLocationIds.map((id) => locations.get(id) ?? "Locație indisponibilă").join(", "),
      ],
      ["Creat de la", filters.createdFrom ?? ""],
      ["Creat până la (inclusiv)", filters.createdTo ?? ""],
      ["Tip", filters.requestType],
      ["Status", filters.requestStatus],
      [
        "Raportat de",
        filters.reporterId
          ? (reporters.find((r) => r.id === filters.reporterId)?.displayName ??
            "Reporter indisponibil")
          : "Toți",
      ],
      ["Legătură aprobare", filters.approvalLinkage],
      ["Task părinte exact", filters.sourceTaskCode ?? ""],
      ["Autoritate aprobare", filters.approvalAuthorityType],
      ["Divizie aprobare", division(approval, filters.approvalDivisionId)],
      ["Divizie fulfillment", division(fulfillment, filters.fulfillmentDivisionId)],
      ["Stare fulfillment", filters.fulfillmentState],
    ];
    let workbook: { buffer: Buffer; filename: string };
    try {
      workbook = await this.xlsx.generate(result.items, {
        generatedAt,
        rowCount: result.total,
        labels,
      });
    } catch {
      throw new InternalServerErrorException({ error: "report_xlsx_generation_failed" });
    }
    await this.audit.record({
      action: "report.exported",
      actorId: principal.userId,
      resourceId: randomUUID(),
      resourceType: "report",
      metadata: {
        reportType: "REQUESTS",
        format: "xlsx",
        normalizedFilters: filters,
        effectiveLocationIds,
        rowCount: result.total,
        generatedAt,
      },
    });
    return { ...workbook, mime: TASK_REPORT_XLSX_MIME };
  }

  private parse<T>(result: { success: boolean; data?: T; error?: { flatten(): unknown } }): T {
    if (!result.success || result.data === undefined)
      throw new BadRequestException({
        error: "report_filters_invalid",
        fields: result.error?.flatten(),
      });
    return result.data;
  }
}
