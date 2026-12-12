import { randomUUID } from "node:crypto";
import type {
  AuthPrincipal,
  TaskReportAssigneeOptionDto,
  TaskReportExportQuery,
  TaskReportNormalizedFilters,
  TaskReportPreviewDto,
  TaskReportPreviewQuery,
} from "@barrels/contracts";
import {
  taskReportAssigneeOptionsQuerySchema,
  taskReportExportQuerySchema,
  taskReportPreviewQuerySchema,
} from "@barrels/contracts";
import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { AuditService } from "../audit/audit.service";
import { AuthorizationService } from "../authorization/authorization.service";
import type { DatabaseTransaction } from "../database/database.service";
import { ReportingRepository } from "./reporting.repository";
import type { ReportCohort, ReportDimension } from "./report-analytics";
import {
  ReportingXlsxService,
  TASK_REPORT_XLSX_MIME,
  type TaskReportWorkbookMetadata,
} from "./reporting-xlsx.service";

export const TASK_REPORT_TIMEZONE = "Europe/Bucharest" as const;
export const TASK_REPORT_EXPORT_LIMIT = 10_000;

export interface TaskReportExportResult {
  buffer: Buffer;
  filename: string;
  mime: typeof TASK_REPORT_XLSX_MIME;
}

type TaskReportFilterQuery = TaskReportExportQuery | TaskReportPreviewQuery;

function normalizedFilters(query: TaskReportFilterQuery): TaskReportNormalizedFilters {
  return {
    assigneeId: query.assigneeId ?? null,
    blocked: query.blocked,
    codePrefix: query.codePrefix ?? null,
    dateField: query.dateField,
    from: query.from ?? null,
    locationIds: query.locationIds ?? [],
    overdue: query.overdue,
    responsibleDivisionId: query.responsibleDivisionId ?? null,
    statuses: query.statuses ?? [],
    to: query.to ?? null,
  };
}

@Injectable()
export class ReportingService {
  constructor(
    private readonly audit: AuditService,
    private readonly authorization: AuthorizationService,
    private readonly repository: ReportingRepository,
    private readonly xlsx: ReportingXlsxService,
  ) {}

  async preview(rawQuery: unknown, principal: AuthPrincipal): Promise<TaskReportPreviewDto> {
    const generatedAt = new Date().toISOString();
    this.authorization.assertCanAccessReports(principal);
    const query = this.parse(taskReportPreviewQuerySchema.safeParse(rawQuery));
    const filters = normalizedFilters(query);
    const effectiveLocationIds = this.authorization.getEffectiveReportLocationIds(
      principal,
      query.locationIds,
    );
    const result = await this.repository.findTasks({
      effectiveLocationIds,
      filters,
      generatedAt,
      page: query.page,
      pageSize: query.pageSize,
    });
    return {
      generatedAt,
      items: result.items,
      normalizedFilters: filters,
      page: query.page,
      pageSize: query.pageSize,
      timezone: TASK_REPORT_TIMEZONE,
      total: result.total,
    };
  }

  async summarizeForAssistant(principal: AuthPrincipal, where: TaskReportNormalizedFilters, generatedAt: string,
    cohorts: readonly ReportCohort[], dimensions: readonly ReportDimension[],
    divisionIds: readonly string[], attention: "upcoming" | "unacknowledged" | null, transaction: DatabaseTransaction, includeContributions = false) {
    const effectiveLocationIds = this.authorization.getEffectiveReportLocationIds(principal, where.locationIds);
    return this.repository.summarize({ effectiveLocationIds, filters: where, generatedAt }, cohorts, dimensions, divisionIds,
      attention, transaction, includeContributions);
  }

  async listAssigneesForAssistant(principal: AuthPrincipal, locationIds: readonly string[], transaction: DatabaseTransaction) {
    return this.repository.listAssigneeOptions(this.authorization.getEffectiveReportLocationIds(principal, locationIds), transaction);
  }

  async listAssigneeOptions(
    rawQuery: unknown,
    principal: AuthPrincipal,
  ): Promise<TaskReportAssigneeOptionDto[]> {
    this.authorization.assertCanAccessReports(principal);
    const query = this.parse(taskReportAssigneeOptionsQuerySchema.safeParse(rawQuery));
    const effectiveLocationIds = this.authorization.getEffectiveReportLocationIds(
      principal,
      query.locationIds,
    );
    return this.repository.listAssigneeOptions(effectiveLocationIds);
  }

  async export(rawQuery: unknown, principal: AuthPrincipal): Promise<TaskReportExportResult> {
    const generatedAt = new Date().toISOString();
    this.authorization.assertCanAccessReports(principal);
    const query = this.parse(taskReportExportQuerySchema.safeParse(rawQuery));
    const filters = normalizedFilters(query);
    const authorizedLocationIds = this.authorization.getAuthorizedReportLocationIds(principal);
    const effectiveLocationIds = this.authorization.getEffectiveReportLocationIds(
      principal,
      query.locationIds,
    );
    const result = await this.repository.findTasks({
      effectiveLocationIds,
      filters,
      generatedAt,
      maxRows: TASK_REPORT_EXPORT_LIMIT,
    });
    if (result.total > TASK_REPORT_EXPORT_LIMIT) {
      throw new UnprocessableEntityException({
        error: "report_export_too_large",
        limit: TASK_REPORT_EXPORT_LIMIT,
        matchedCount: result.total,
        message: "Exportul depășește limita sincronă de rânduri.",
      });
    }

    const locationCodes = await this.repository.listLocationCodes([
      ...new Set([...authorizedLocationIds, ...effectiveLocationIds]),
    ]);
    const codesFor = (ids: readonly string[]): string[] =>
      ids.map((id) => locationCodes.get(id) ?? id);
    let responsibleDivisionLabel = "Toate";
    if (filters.responsibleDivisionId === "UNASSIGNED") {
      responsibleDivisionLabel = "Neatribuită";
    } else if (filters.responsibleDivisionId) {
      const division = await this.repository.findDivisionLabelById(filters.responsibleDivisionId);
      responsibleDivisionLabel = division
        ? `${division.code} — ${division.name}`
        : filters.responsibleDivisionId;
    }
    const metadata: TaskReportWorkbookMetadata = {
      authorizedLocationCodes: codesFor(authorizedLocationIds),
      effectiveLocationCodes: codesFor(effectiveLocationIds),
      filters,
      generatedAt,
      requestedLocationCodes: codesFor(filters.locationIds),
      responsibleDivisionLabel,
      rowCount: result.total,
      timezone: TASK_REPORT_TIMEZONE,
    };

    let workbook: { buffer: Buffer; filename: string };
    try {
      workbook = await this.xlsx.generate(result.items, metadata);
    } catch {
      throw new InternalServerErrorException({
        error: "report_xlsx_generation_failed",
        message: "Fișierul XLSX nu a putut fi generat.",
      });
    }

    await this.audit.record({
      action: "report.exported",
      actorId: principal.userId,
      metadata: {
        effectiveLocationCodes: metadata.effectiveLocationCodes,
        effectiveLocationIds,
        format: "xlsx",
        generatedAt,
        normalizedFilters: filters,
        reportType: "TASKS",
        requestedLocationCodes: metadata.requestedLocationCodes,
        requestedLocationIds: filters.locationIds,
        rowCount: result.total,
      },
      resourceId: randomUUID(),
      resourceType: "report",
    });

    return { ...workbook, mime: TASK_REPORT_XLSX_MIME };
  }

  private parse<Input>(result: {
    data?: Input;
    error?: { flatten(): { fieldErrors: Record<string, string[] | undefined> } };
    success: boolean;
  }): Input {
    if (!result.success || result.data === undefined) {
      throw new BadRequestException({
        error: "report_filters_invalid",
        fields: result.error?.flatten().fieldErrors ?? {},
        message: "Filtrele raportului nu sunt valide.",
      });
    }
    return result.data;
  }
}
