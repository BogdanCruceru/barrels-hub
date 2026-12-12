import type {
  TaskReportAssigneeOptionDto,
  TaskReportDateField,
  TaskReportNormalizedFilters,
  TaskReportRowDto,
  TaskStatus,
} from "@barrels/contracts";
import { Injectable } from "@nestjs/common";
import type { QueryResultRow } from "pg";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { reportCohorts, reportContributions, reportDistributions, type ReportCohort, type ReportDimension, type TaskReportAggregate } from "./report-analytics";

const REPORT_TIMEZONE = "Europe/Bucharest";
const ACTIVE_OVERDUE_STATUSES = ["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS"] as const;

function safePayloadTimestamp(field: string): string {
  const value = `NULLIF(tasks.payload->>'${field}', '')`;
  const year = `substring(${value} from 1 for 4)::integer`;
  const month = `substring(${value} from 6 for 2)::integer`;
  const day = `substring(${value} from 9 for 2)::integer`;
  const daysInMonth = `(CASE ${month}
    WHEN 2 THEN CASE
      WHEN (${year} % 400 = 0 OR (${year} % 4 = 0 AND ${year} % 100 <> 0)) THEN 29
      ELSE 28
    END
    WHEN 4 THEN 30
    WHEN 6 THEN 30
    WHEN 9 THEN 30
    WHEN 11 THEN 30
    ELSE 31
  END)`;
  return `(CASE
    WHEN ${value} ~ '^\\d{4}-(0[1-9]|1[0-2])-([0-2]\\d|3[01])T([01]\\d|2[0-3]):[0-5]\\d:[0-5]\\d\\.\\d{3}Z$'
      THEN CASE
        WHEN ${year} BETWEEN 1 AND 9999 AND ${day} BETWEEN 1 AND ${daysInMonth}
          THEN ${value}::timestamptz
        ELSE NULL
      END
    ELSE NULL
  END)`;
}

const DATE_FIELD_EXPRESSIONS: Readonly<Record<TaskReportDateField, string>> = {
  adminClosedAt: safePayloadTimestamp("closedAt"),
  createdAt: "tasks.created_at",
  dueAt: "tasks.due_at",
  reopenedAt: safePayloadTimestamp("reopenedAt"),
  resolvedAt: safePayloadTimestamp("resolvedAt"),
  verifiedAt: safePayloadTimestamp("verifiedAt"),
};

function overdueExpression(generatedAtParameter = "$2"): string {
  return `COALESCE(
    tasks.due_at < ${generatedAtParameter}::timestamptz
    AND tasks.payload->>'status' IN (${ACTIVE_OVERDUE_STATUSES.map((status) => `'${status}'`).join(", ")}),
    false
  )`;
}

interface CountRow extends QueryResultRow {
  total: string | number;
}

interface TaskReportDatabaseRow extends QueryResultRow {
  acknowledged_at: string | null;
  admin_closed_at: string | null;
  assignee_id: string;
  assignee_name: string | null;
  block_reason: string | null;
  blocked: boolean;
  blocked_at: string | null;
  blocked_review_at: Date | string | null;
  closure_reason: string | null;
  created_at: Date | string;
  description: string | null;
  due_at: Date | string | null;
  location_code: string | null;
  location_id: string;
  location_name: string | null;
  manager_decision: string | null;
  overdue: boolean;
  reopened_at: string | null;
  reopen_reason: string | null;
  resolution_notes: string | null;
  resolved_at: string | null;
  responsible_division_id: string | null;
  responsible_division_code: string | null;
  responsible_division_name: string | null;
  seen_at: string | null;
  source_request_code: string | null;
  source_request_id: string;
  started_at: string | null;
  status: string;
  task_code: string | null;
  task_id: string;
  title: string | null;
  verified_at: string | null;
  verified_by_id: string | null;
}

interface AssigneeOptionRow extends QueryResultRow {
  active: boolean | null;
  id: string;
  name: string;
}

interface LocationCodeRow extends QueryResultRow {
  code: string;
  id: string;
}

interface DivisionLabelRow extends QueryResultRow {
  id: string;
  code: string;
  name: string;
}

export interface TaskReportRepositoryQuery {
  effectiveLocationIds: readonly string[];
  filters: TaskReportNormalizedFilters;
  generatedAt: string;
  maxRows?: number;
  page?: number;
  pageSize?: number;
}

export interface TaskReportRepositoryResult {
  items: TaskReportRowDto[];
  total: number;
}

interface BuiltWhere {
  sql: string;
  values: unknown[];
}

function escapeLikePrefix(value: string): string {
  return `${value.replaceAll("!", "!!").replaceAll("%", "!%").replaceAll("_", "!_")}%`;
}

function buildWhere(query: TaskReportRepositoryQuery): BuiltWhere {
  const values: unknown[] = [[...query.effectiveLocationIds], query.generatedAt];
  const predicates = ["tasks.location_id = ANY($1::uuid[])", "$2::timestamptz IS NOT NULL"];
  const add = (value: unknown): string => {
    values.push(value);
    return `$${values.length}`;
  };
  const { filters } = query;
  const dateExpression = DATE_FIELD_EXPRESSIONS[filters.dateField];

  if (filters.from) {
    const parameter = add(filters.from);
    predicates.push(
      `${dateExpression} >= (${parameter}::date::timestamp AT TIME ZONE '${REPORT_TIMEZONE}')`,
    );
  }
  if (filters.to) {
    const parameter = add(filters.to);
    predicates.push(
      `${dateExpression} < (((${parameter}::date + 1)::timestamp) AT TIME ZONE '${REPORT_TIMEZONE}')`,
    );
  }
  if (filters.statuses.length > 0) {
    predicates.push(`tasks.payload->>'status' = ANY(${add(filters.statuses)}::text[])`);
  }
  if (filters.assigneeId) {
    predicates.push(`tasks.assignee_id = ${add(filters.assigneeId)}::uuid`);
  }
  if (filters.responsibleDivisionId === "UNASSIGNED") {
    predicates.push("tasks.responsible_division_id IS NULL");
  } else if (filters.responsibleDivisionId) {
    predicates.push(`tasks.responsible_division_id = ${add(filters.responsibleDivisionId)}::uuid`);
  }
  if (filters.codePrefix) {
    const parameter = add(escapeLikePrefix(filters.codePrefix));
    predicates.push(`(
      COALESCE(tasks.payload->>'code', '') ILIKE ${parameter} ESCAPE '!'
      OR COALESCE(tasks.payload->>'sourceRequestCode', '') ILIKE ${parameter} ESCAPE '!'
    )`);
  }
  if (filters.blocked === "BLOCKED") {
    predicates.push("tasks.payload->>'status' = 'BLOCKED'");
  } else if (filters.blocked === "NOT_BLOCKED") {
    predicates.push("tasks.payload->>'status' <> 'BLOCKED'");
  }
  if (filters.overdue === "OVERDUE") {
    predicates.push(overdueExpression());
  } else if (filters.overdue === "NOT_OVERDUE") {
    predicates.push(`NOT (${overdueExpression()})`);
  }

  return { sql: predicates.join("\nAND "), values };
}

function iso(value: Date | string): string {
  return new Date(value).toISOString();
}

function nullableIso(value: Date | string | null): string | null {
  if (value === null || value === "") return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function nullablePayloadIso(value: string | null): string | null {
  return nullableIso(value);
}

function taskReportRow(row: TaskReportDatabaseRow): TaskReportRowDto {
  return {
    acknowledgedAt: nullablePayloadIso(row.acknowledged_at),
    adminClosedAt: nullablePayloadIso(row.admin_closed_at),
    assigneeId: row.assignee_id,
    assigneeName: row.assignee_name ?? row.assignee_id,
    blockReason: row.block_reason,
    blocked: row.blocked,
    blockedAt: nullablePayloadIso(row.blocked_at),
    blockedReviewAt: nullableIso(row.blocked_review_at),
    closureReason: row.closure_reason,
    createdAt: iso(row.created_at),
    description: row.description ?? "",
    dueAt: nullableIso(row.due_at),
    locationCode: row.location_code,
    locationId: row.location_id,
    locationName: row.location_name,
    managerDecision:
      row.manager_decision === "CLOSED" || row.manager_decision === "REOPENED"
        ? row.manager_decision
        : null,
    overdue: row.overdue,
    reopenedAt: nullablePayloadIso(row.reopened_at),
    reopenReason: row.reopen_reason,
    resolutionNotes: row.resolution_notes,
    resolvedAt: nullablePayloadIso(row.resolved_at),
    responsibleDivisionId: row.responsible_division_id,
    responsibleDivisionCode: row.responsible_division_code,
    responsibleDivisionName: row.responsible_division_name,
    seenAt: nullablePayloadIso(row.seen_at),
    sourceRequestCode: row.source_request_code ?? "",
    sourceRequestId: row.source_request_id,
    startedAt: nullablePayloadIso(row.started_at),
    status: row.status as TaskStatus,
    taskCode: row.task_code ?? "",
    taskId: row.task_id,
    title: row.title ?? "",
    verifiedAt: nullablePayloadIso(row.verified_at),
    verifiedById: row.verified_by_id,
  };
}

@Injectable()
export class ReportingRepository {
  constructor(private readonly database: DatabaseService) {}

  async summarize(query: TaskReportRepositoryQuery, cohorts: readonly ReportCohort[],
    dimensions: readonly ReportDimension[], selectedDivisions: readonly string[], attention: "upcoming" | "unacknowledged" | null,
    transaction: DatabaseTransaction, includeContributions = false): Promise<TaskReportAggregate[]> {
    const where = buildWhere(query);
    const add = (value: unknown) => "$" + where.values.push(value);
    const periods = reportCohorts(add(JSON.stringify(cohorts)));
    const group = add(dimensions);
    const divisions = add(selectedDivisions);
    const attentionState = add(attention);
    const resolved = DATE_FIELD_EXPRESSIONS.resolvedAt;
    const groupedResolution = cohorts.length === 2 && dimensions.length > 0;
    const measuredInCohort = groupedResolution
      ? `, tasks.payload->>'status' IN ('RESOLVED','ADMIN_CLOSED') AND ${resolved} < c.ends AS resolved_in_cohort` : "";
    const { rows } = await transaction.query<TaskReportAggregate>(`
      WITH ${periods}, eligible AS MATERIALIZED (
        SELECT c.cohort, tasks.id, tasks.location_id, tasks.responsible_division_id,
          ${includeContributions ? "tasks.assignee_id AS contributor, tasks.updated_at >= tasks.created_at AND tasks.updated_at < c.ends AS stable," : ""}
          tasks.payload->>'status' AS status, tasks.due_at,
          COALESCE(tasks.payload->>'status'='ASSIGNED' AND NULLIF(tasks.payload->>'acknowledgedAt','') IS NULL,false) AS unacknowledged,
          ${overdueExpression()} AS overdue,
          COALESCE(tasks.due_at >= $2::timestamptz AND tasks.payload->>'status' IN ('ASSIGNED','ACKNOWLEDGED','IN_PROGRESS'),false) AS upcoming,
          CASE WHEN ${resolved} >= tasks.created_at AND ${resolved} <= $2::timestamptz
            THEN EXTRACT(EPOCH FROM (${resolved} - tasks.created_at))::double precision / 3600 END AS duration${measuredInCohort}
        FROM tasks JOIN cohorts c ON tasks.created_at >= c.starts AND tasks.created_at < c.ends
        WHERE ${where.sql} AND (cardinality(${divisions}::uuid[])=0 OR tasks.responsible_division_id=ANY(${divisions}::uuid[]))
          AND (${attentionState}::text IS NULL
            OR (${attentionState}='upcoming' AND tasks.due_at >= $2::timestamptz AND tasks.payload->>'status' IN ('ASSIGNED','ACKNOWLEDGED','IN_PROGRESS'))
            OR (${attentionState}='unacknowledged' AND tasks.payload->>'status'='ASSIGNED' AND NULLIF(tasks.payload->>'acknowledgedAt','') IS NULL))
      )
      SELECT c.cohort, count(e.id)::int AS total,
        count(*) FILTER (WHERE e.status IN ('ASSIGNED','ACKNOWLEDGED','IN_PROGRESS','BLOCKED'))::int AS outstanding,
        count(*) FILTER (WHERE e.overdue)::int AS overdue,
        count(*) FILTER (WHERE e.status='BLOCKED')::int AS blocked,
        count(*) FILTER (WHERE e.unacknowledged)::int AS unacknowledged,
        count(*) FILTER (WHERE e.upcoming)::int AS upcoming,
        count(*) FILTER (WHERE e.status='RESOLVED')::int AS resolved,
        count(*) FILTER (WHERE e.status='ADMIN_CLOSED')::int AS closed,
        count(*) FILTER (WHERE e.id IS NOT NULL AND e.due_at IS NULL)::int AS "missingDue",
        count(*) FILTER (WHERE e.status IN ('RESOLVED','ADMIN_CLOSED') AND e.duration IS NULL)::int AS "missingResolution",
        count(e.duration)::int AS measured,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY e.duration) AS "resolutionHours",
        ${includeContributions ? reportContributions : ""}
        ${reportDistributions(group, "('location',e.location_id::text), ('division',e.responsible_division_id::text)",
          groupedResolution ? "comparison" : dimensions.length ? "signals" : undefined)}
      FROM cohorts c LEFT JOIN eligible e ON e.cohort=c.cohort
      GROUP BY c.cohort ORDER BY c.cohort`, where.values);
    return rows;
  }

  async findTasks(query: TaskReportRepositoryQuery): Promise<TaskReportRepositoryResult> {
    const where = buildWhere(query);
    return this.database.transaction(async (transaction) => {
      await transaction.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      const count = await transaction.query<CountRow>(
        `SELECT count(*) AS total
         FROM tasks
         WHERE ${where.sql}`,
        where.values,
      );
      const total = Number(count.rows[0]?.total ?? 0);
      if (query.maxRows !== undefined && total > query.maxRows) return { items: [], total };

      const { sql: paginationSql, values } = this.pagination(query, where.values);
      const rows = await transaction.query<TaskReportDatabaseRow>(
        `SELECT
           tasks.id AS task_id,
           tasks.source_request_id,
           tasks.assignee_id,
           tasks.location_id,
           locations.code AS location_code,
           locations.name AS location_name,
           tasks.responsible_division_id,
           divisions.code AS responsible_division_code,
           divisions.name AS responsible_division_name,
           tasks.payload->>'code' AS task_code,
           tasks.payload->>'sourceRequestCode' AS source_request_code,
           tasks.payload->>'title' AS title,
           tasks.payload->>'description' AS description,
           tasks.payload->>'status' AS status,
           tasks.payload->>'assigneeName' AS assignee_name,
           tasks.created_at,
           tasks.due_at,
           ${overdueExpression()} AS overdue,
           tasks.payload->>'seenAt' AS seen_at,
           tasks.payload->>'acknowledgedAt' AS acknowledged_at,
           tasks.payload->>'startedAt' AS started_at,
           (tasks.payload->>'status' = 'BLOCKED') AS blocked,
           tasks.payload->>'blockedAt' AS blocked_at,
           tasks.payload->>'blockReason' AS block_reason,
           tasks.blocked_review_at,
           tasks.payload->>'resolvedAt' AS resolved_at,
           tasks.payload->>'resolutionNotes' AS resolution_notes,
           tasks.payload->>'verifiedAt' AS verified_at,
           tasks.payload->>'verifiedById' AS verified_by_id,
           tasks.payload->>'managerDecision' AS manager_decision,
           tasks.payload->>'closedAt' AS admin_closed_at,
           tasks.payload->>'closureReason' AS closure_reason,
           tasks.payload->>'reopenedAt' AS reopened_at,
           tasks.payload->>'reopenReason' AS reopen_reason
         FROM tasks
         LEFT JOIN locations ON locations.id = tasks.location_id
         LEFT JOIN divisions ON divisions.id = tasks.responsible_division_id
         WHERE ${where.sql}
         ORDER BY tasks.created_at DESC, tasks.id DESC
         ${paginationSql}`,
        values,
      );
      return { items: rows.rows.map(taskReportRow), total };
    });
  }

  async listAssigneeOptions(
    effectiveLocationIds: readonly string[],
    transaction: DatabaseTransaction = this.database,
  ): Promise<TaskReportAssigneeOptionDto[]> {
    const result = await transaction.query<AssigneeOptionRow>(
      `WITH ranked_assignees AS (
         SELECT
           tasks.assignee_id,
           tasks.payload->>'assigneeName' AS snapshot_name,
           row_number() OVER (
             PARTITION BY tasks.assignee_id
             ORDER BY tasks.updated_at DESC, tasks.id DESC
           ) AS snapshot_rank
         FROM tasks
         WHERE tasks.location_id = ANY($1::uuid[])
       ), assignees AS (
         SELECT
           ranked.assignee_id AS id,
           COALESCE(app_user.display_name, NULLIF(ranked.snapshot_name, ''), ranked.assignee_id::text) AS name,
           app_user.active
         FROM ranked_assignees ranked
         LEFT JOIN users app_user ON app_user.id = ranked.assignee_id
         WHERE ranked.snapshot_rank = 1
       )
       SELECT id, name, active
       FROM assignees
       ORDER BY lower(name), name, id`,
      [[...effectiveLocationIds]],
    );
    return result.rows.map((row) => ({ active: row.active, id: row.id, name: row.name }));
  }

  async findDivisionLabelById(id: string): Promise<{ id: string; code: string; name: string } | null> {
    const result = await this.database.query<DivisionLabelRow>(
      `SELECT id, code, name FROM divisions WHERE id = $1::uuid`,
      [id],
    );
    const row = result.rows[0];
    return row ? { id: row.id, code: row.code, name: row.name } : null;
  }

  async listLocationCodes(locationIds: readonly string[]): Promise<Map<string, string>> {
    const result = await this.database.query<LocationCodeRow>(
      `SELECT id, code
       FROM locations
       WHERE id = ANY($1::uuid[])
       ORDER BY code, id`,
      [[...locationIds]],
    );
    return new Map(result.rows.map((row) => [row.id, row.code]));
  }

  private pagination(
    query: TaskReportRepositoryQuery,
    values: readonly unknown[],
  ): { sql: string; values: unknown[] } {
    const result = [...values];
    if (query.page === undefined || query.pageSize === undefined)
      return { sql: "", values: result };
    result.push(query.pageSize);
    const limit = `$${result.length}`;
    result.push((query.page - 1) * query.pageSize);
    const offset = `$${result.length}`;
    return { sql: `LIMIT ${limit} OFFSET ${offset}`, values: result };
  }
}

export const reportingSql = {
  dateFieldExpressions: DATE_FIELD_EXPRESSIONS,
  reportTimezone: REPORT_TIMEZONE,
};
