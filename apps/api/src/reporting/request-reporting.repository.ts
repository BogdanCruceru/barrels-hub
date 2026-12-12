import type {
  RequestReportNormalizedFilters,
  RequestReportRow,
  RequestReporterOption,
} from "@barrels/contracts";
import { Injectable } from "@nestjs/common";
import { DatabaseService, type DatabaseTransaction } from "../database/database.service";
import { reportCohorts, reportContributions, reportDistributions, requestClosedStates, requestResolvedStates,
  type ReportCohort, type ReportDimension, type RequestReportAggregate } from "./report-analytics";

// Payload references are legacy strings. Never cast unvalidated legacy text to UUID.
const uuid = (value: string): string =>
  `(CASE WHEN ${value} ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (${value})::uuid END)`;
const base = `WITH scoped AS (
  SELECT w.*, CASE WHEN w.source_task_id IS NOT NULL THEN w.approval_location_id
    ELSE ${uuid("w.payload->>'locationId'")} END AS report_location_id
  FROM work_requests w
  WHERE w.payload->>'kind' IN ('PROBLEM_REPORT','APPROVAL_REQUEST','SUGGESTION')
    AND ((w.source_task_id IS NULL AND w.payload->>'locationId' = ANY($1::text[]))
      OR (w.source_task_id IS NOT NULL AND w.payload->>'kind' = 'APPROVAL_REQUEST'
        AND w.approval_location_id = ANY($1::uuid[])))
)`;

// Every relation is a PK or a v16 unique key, additionally constrained to the canonical
// location. In particular source_request_id alone is NOT a unique assigned-task relation.
const projection = `${base}, report AS (SELECT
 w.id, w.payload->>'code' AS code, w.payload->>'kind' AS type, w.payload->>'status' AS status,
 w.payload->>'title' AS title, w.payload->>'description' AS description,
 w.created_at AS "createdAt", w.updated_at AS "updatedAt", w.reporter_id AS "reporterId",
 reporter.display_name AS "reporterName", w.report_location_id AS "locationId",
 loc.code AS "locationCode", loc.name AS "locationName",
 assigned.id AS "assignedTaskId", assigned.payload->>'code' AS "assignedTaskCode",
 assigned.responsible_division_id AS "assignedTaskResponsibleDivisionId",
 ad.code AS "assignedTaskResponsibleDivisionCode", ad.name AS "assignedTaskResponsibleDivisionName",
 assigned.payload->>'status' AS "assignedTaskStatus", assigned.assignee_id AS "assignedTaskAssigneeId",
 assignee.display_name AS "assignedTaskAssigneeName", assigned.created_at AS "assignedTaskCreatedAt",
 CASE WHEN w.payload->>'kind' = 'PROBLEM_REPORT' THEN w.payload->'assignmentProposal'->>'status' END AS "assignmentProposalStatus",
 (w.source_task_id IS NOT NULL) AS linked,
 parent.id AS "sourceTaskId", parent.payload->>'code' AS "sourceTaskCode",
 parent.responsible_division_id AS "sourceTaskResponsibleDivisionId",
 pd.code AS "sourceTaskResponsibleDivisionCode", pd.name AS "sourceTaskResponsibleDivisionName",
 CASE WHEN w.source_task_id IS NOT NULL THEN w.approval_authority_type END AS "approvalAuthorityType",
 approval_div.id AS "approvalDivisionId", approval_div.code AS "approvalDivisionCode", approval_div.name AS "approvalDivisionName",
 CASE WHEN w.payload->>'kind' = 'APPROVAL_REQUEST' THEN w.payload->>'requestedDecision' END AS "requestedDecision",
 CASE WHEN w.source_task_id IS NOT NULL THEN w.blocks_completion END AS "blocksCompletion",
 CASE WHEN w.payload->>'kind' = 'APPROVAL_REQUEST' AND w.payload->>'status' IN ('APPROVED','REJECTED') THEN w.payload->>'status'
   WHEN w.payload->>'kind' = 'SUGGESTION' AND w.payload->>'status' IN ('ACCEPTED','REJECTED') THEN w.payload->>'status' END AS decision,
 CASE WHEN w.source_task_id IS NOT NULL THEN w.approval_decided_by_id END AS "decisionActorId",
 actor.display_name AS "decisionActorName",
 CASE WHEN w.source_task_id IS NOT NULL THEN w.approval_decided_at END AS "decisionAt",
 CASE WHEN w.source_task_id IS NOT NULL THEN w.approval_decision_reason END AS "decisionReason",
 fd.id AS "fulfillmentDivisionId", fd.code AS "fulfillmentDivisionCode", fd.name AS "fulfillmentDivisionName",
 ft.id AS "fulfillmentTaskId", ft.payload->>'code' AS "fulfillmentTaskCode",
 ft.payload->>'status' AS "fulfillmentTaskStatus", ft.payload->>'managerDecision' AS "fulfillmentTaskManagerDecision",
 CASE WHEN w.source_task_id IS NULL THEN NULL
   WHEN w.fulfillment_division_id IS NULL THEN 'NONE'
   WHEN ft.id IS NULL THEN 'NOT_CREATED'
   WHEN ft.payload->>'status' = 'ADMIN_CLOSED' THEN 'ADMIN_CLOSED'
   WHEN ft.payload->>'status' = 'RESOLVED' AND ft.payload->>'managerDecision' = 'CLOSED' THEN 'VERIFIED_COMPLETE'
   WHEN ft.payload->>'status' = 'RESOLVED' THEN 'AWAITING_VERIFICATION'
   ELSE 'IN_PROGRESS' END AS "fulfillmentState",
 predecessor.id AS "supersedesApprovalId", predecessor.payload->>'code' AS "supersedesApprovalCode",
 successor.id AS "supersededByApprovalId", successor.payload->>'code' AS "supersededByApprovalCode",
 (successor.id IS NOT NULL) AS "isSuperseded",
 CASE WHEN w.payload->>'kind' = 'SUGGESTION' THEN w.payload->>'expectedBenefit' END AS "expectedBenefit"
 FROM scoped w
 LEFT JOIN locations loc ON loc.id = w.report_location_id
 LEFT JOIN users reporter ON reporter.id = w.reporter_id
 LEFT JOIN tasks assigned ON w.payload->>'kind' = 'PROBLEM_REPORT' AND w.source_task_id IS NULL
   AND assigned.id = ${uuid("w.payload->>'assignedTaskId'")}
   AND assigned.source_request_id = w.id AND assigned.location_id = w.report_location_id AND assigned.fulfillment_approval_id IS NULL
 LEFT JOIN divisions ad ON ad.id = assigned.responsible_division_id
 LEFT JOIN users assignee ON assignee.id = assigned.assignee_id
 LEFT JOIN tasks parent ON parent.id = w.source_task_id AND parent.location_id = w.report_location_id
 LEFT JOIN divisions pd ON pd.id = parent.responsible_division_id
 LEFT JOIN divisions approval_div ON w.source_task_id IS NOT NULL AND approval_div.id = w.approval_division_id
 LEFT JOIN divisions fd ON w.source_task_id IS NOT NULL AND fd.id = w.fulfillment_division_id
 LEFT JOIN users actor ON w.source_task_id IS NOT NULL AND actor.id = w.approval_decided_by_id
 LEFT JOIN tasks ft ON w.source_task_id IS NOT NULL AND ft.fulfillment_approval_id = w.id
   AND ft.source_request_id = w.id AND ft.location_id = w.report_location_id
 LEFT JOIN work_requests predecessor ON predecessor.id = w.supersedes_approval_id
   AND predecessor.source_task_id = w.source_task_id AND predecessor.approval_location_id = w.report_location_id
   AND predecessor.payload->>'kind' = 'APPROVAL_REQUEST'
 LEFT JOIN work_requests successor ON successor.supersedes_approval_id = w.id
   AND successor.source_task_id = w.source_task_id AND successor.approval_location_id = w.report_location_id
   AND successor.payload->>'kind' = 'APPROVAL_REQUEST'
)`;

type DatabaseRow = Omit<
  RequestReportRow,
  "createdAt" | "updatedAt" | "assignedTaskCreatedAt" | "decisionAt"
> & {
  createdAt: Date | string;
  updatedAt: Date | string;
  assignedTaskCreatedAt: Date | string | null;
  decisionAt: Date | string | null;
};
const timestamp = (value: Date | string): string => new Date(value).toISOString();

@Injectable()
export class RequestReportingRepository {
  constructor(private readonly database: DatabaseService) {}

  async findRequests(input: {
    effectiveLocationIds: string[];
    filters: RequestReportNormalizedFilters;
    page?: number;
    pageSize?: number;
    maxRows?: number;
  }): Promise<{ items: RequestReportRow[]; total: number }> {
    const values: unknown[] = [input.effectiveLocationIds];
    const conditions: string[] = [];
    const parameter = (value: unknown): string => {
      values.push(value);
      return `$${values.length}`;
    };
    const f = input.filters;
    if (f.createdFrom)
      conditions.push(
        `"createdAt" >= (${parameter(f.createdFrom)}::date::timestamp AT TIME ZONE 'Europe/Bucharest')`,
      );
    if (f.createdTo)
      conditions.push(
        `"createdAt" < ((${parameter(f.createdTo)}::date + 1)::timestamp AT TIME ZONE 'Europe/Bucharest')`,
      );
    const equality = (column: string, value: string | null): void => {
      if (value) conditions.push(`"${column}" = ${parameter(value)}`);
    };
    equality("type", f.requestType === "ALL" ? null : f.requestType);
    equality("status", f.requestStatus === "ALL" ? null : f.requestStatus);
    equality("reporterId", f.reporterId);
    equality("sourceTaskCode", f.sourceTaskCode);
    equality(
      "approvalAuthorityType",
      f.approvalAuthorityType === "ALL" ? null : f.approvalAuthorityType,
    );
    equality("approvalDivisionId", f.approvalDivisionId);
    equality("fulfillmentDivisionId", f.fulfillmentDivisionId);
    equality("fulfillmentState", f.fulfillmentState === "ALL" ? null : f.fulfillmentState);
    if (f.approvalLinkage !== "ALL")
      conditions.push(`linked = ${parameter(f.approvalLinkage === "LINKED")}`);
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    return this.database.transaction(async (transaction) => {
      await transaction.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      const count = await transaction.query<{ total: string }>(
        `${projection} SELECT count(*) AS total FROM report ${where}`,
        values,
      );
      const total = Number(count.rows[0]?.total ?? 0);
      if (input.maxRows !== undefined && total > input.maxRows) return { items: [], total };
      const rowValues = [
        ...values,
        input.maxRows ?? input.pageSize ?? 50,
        ((input.page ?? 1) - 1) * (input.pageSize ?? 50),
      ];
      const rows = await transaction.query<DatabaseRow>(
        `${projection} SELECT * FROM report ${where} ORDER BY "createdAt" DESC, id DESC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
        rowValues,
      );
      return {
        total,
        items: rows.rows.map((row) => ({
          ...row,
          createdAt: timestamp(row.createdAt),
          updatedAt: timestamp(row.updatedAt),
          assignedTaskCreatedAt: row.assignedTaskCreatedAt
            ? timestamp(row.assignedTaskCreatedAt)
            : null,
          decisionAt: row.decisionAt ? timestamp(row.decisionAt) : null,
        })),
      };
    });
  }

  async summarize(locationIds: readonly string[], cohorts: readonly ReportCohort[], dimensions: readonly ReportDimension[],
    kind: string | null, states: readonly string[] | null, divisions: readonly string[],
    transaction: DatabaseTransaction, includeContributions = false): Promise<RequestReportAggregate[]> {
    // Reuse the canonical independent/linked location policy. Only grouping keys and
    // stable fields enter this read. Category codes are counted, never returned as text.
    const { rows } = await transaction.query<RequestReportAggregate>(`
      ${base}, ${reportCohorts("$2")}, eligible AS MATERIALIZED (
        SELECT c.cohort, w.id, w.report_location_id AS location_id,
          ${includeContributions ? "w.reporter_id AS contributor, w.updated_at >= w.created_at AND w.updated_at < c.ends AS stable," : ""} w.payload->>'kind' AS kind,
          w.payload->>'status' AS status, w.approval_division_id, w.fulfillment_division_id,
          CASE WHEN w.payload->>'categoryCode' ~ '^[A-Za-z0-9._-]{1,80}$' THEN w.payload->>'categoryCode' END AS category
        FROM scoped w JOIN cohorts c ON w.created_at >= c.starts AND w.created_at < c.ends
        WHERE ($4::text IS NULL OR w.payload->>'kind'=$4) AND ($5::text[] IS NULL OR w.payload->>'status'=ANY($5))
          AND (cardinality($6::uuid[])=0 OR w.approval_division_id=ANY($6) OR w.fulfillment_division_id=ANY($6))
      )
      SELECT c.cohort, count(e.id)::int AS total,
        count(*) FILTER (WHERE e.kind='PROBLEM_REPORT')::int AS problems,
        count(*) FILTER (WHERE e.kind='APPROVAL_REQUEST')::int AS approvals,
        count(*) FILTER (WHERE e.kind='SUGGESTION')::int AS suggestions,
        count(*) FILTER (WHERE e.id IS NOT NULL AND NOT (coalesce(e.status,'')=ANY($7::text[])))::int AS pending,
        count(*) FILTER (WHERE e.status IN ('RESOLVED','VERIFIED'))::int AS resolved,
        count(*) FILTER (WHERE e.status=ANY($8::text[]))::int AS closed,
        count(*) FILTER (WHERE e.kind='PROBLEM_REPORT' AND e.category IS NULL)::int AS "missingCategory",
        (SELECT count(*)::int FROM (
          SELECT category, location_id FROM eligible
          WHERE cohort=c.cohort AND kind='PROBLEM_REPORT' AND category IS NOT NULL
          GROUP BY category, location_id HAVING count(*)>=3
        ) recurring) AS "repeatedCategoryGroups",
        ${includeContributions ? reportContributions : ""}
        ${reportDistributions("$3", "('location',e.location_id::text), ('approval',e.approval_division_id::text), ('fulfillment',e.fulfillment_division_id::text)")}
      FROM cohorts c LEFT JOIN eligible e ON e.cohort=c.cohort
      GROUP BY c.cohort ORDER BY c.cohort`,
    [locationIds, JSON.stringify(cohorts), dimensions, kind, states, divisions, requestResolvedStates, requestClosedStates]);
    return rows;
  }

  async listReporters(locationIds: string[]): Promise<RequestReporterOption[]> {
    const result = await this.database.query<RequestReporterOption>(
      `${base}
      SELECT reporters.reporter_id AS id, COALESCE(u.display_name, 'Utilizator indisponibil') AS "displayName"
      FROM (SELECT DISTINCT reporter_id FROM scoped) reporters LEFT JOIN users u ON u.id = reporters.reporter_id
      ORDER BY lower(COALESCE(u.display_name, 'Utilizator indisponibil')), reporters.reporter_id`,
      [locationIds],
    );
    return result.rows;
  }
}
