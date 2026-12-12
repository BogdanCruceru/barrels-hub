import type { DatabaseTransaction } from "../database/database.service";

export type ReportCohort = { from: string; until: string; observedUntil?: string };
export type ReportDimension = "location" | "division" | "approval" | "fulfillment";

// Private shape used only by the operational assistant. No source text or names.
export interface OperationalContribution {
  contributor: string;
  location: string;
  status: string;
}

export interface ReportAggregate {
  contributions?: OperationalContribution[] | null;
  cohort: number;
  total: number;
  statuses: Record<string, number>;
  groups: Array<{ dimension: ReportDimension; key: string; total: number; overdue?: number; blocked?: number;
    measured?: number; resolutionHours?: number | null }>;
}

export interface TaskReportAggregate extends ReportAggregate {
  outstanding: number;
  overdue: number;
  blocked: number;
  unacknowledged: number;
  upcoming: number;
  resolved: number;
  closed: number;
  missingDue: number;
  missingResolution: number;
  measured: number;
  resolutionHours: number | null;
}

export interface RequestReportAggregate extends ReportAggregate {
  problems: number;
  approvals: number;
  suggestions: number;
  pending: number;
  resolved: number;
  closed: number;
  missingCategory: number;
  repeatedCategoryGroups: number;
}

export const requestResolvedStates = ["RESOLVED", "VERIFIED", "CLOSED", "APPROVED", "REJECTED", "ACCEPTED", "IMPLEMENTED", "CANCELLED"];
export const requestClosedStates = ["CLOSED", "APPROVED", "REJECTED", "ACCEPTED", "IMPLEMENTED", "CANCELLED"];

export function reportCohorts(parameter: string) {
  return `cohorts AS (
    SELECT (ordinality - 1)::int AS cohort, (period->>'from')::timestamptz AS starts, coalesce(period->>'observedUntil', period->>'until')::timestamptz AS ends
    FROM jsonb_array_elements(${parameter}::jsonb) WITH ORDINALITY AS input(period, ordinality)
  )`;
}

// Check the writer horizon before taking the data snapshot. A role without
// visibility, or a prepared transaction of unknown age, fails closed.
export async function closedCohortWritersDrained(database: DatabaseTransaction, end: string) {
  try {
    const { rows } = await database.query<{ drained: boolean }>(`SELECT
      pg_has_role(current_user, 'pg_read_all_stats', 'MEMBER')
      AND NOT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname=current_database()
        AND backend_type='client backend' AND pid<>pg_backend_pid() AND (state IS NULL OR xact_start < $1::timestamptz))
      AND NOT EXISTS (SELECT 1 FROM pg_prepared_xacts WHERE database=current_database()) AS drained`, [end]);
    return rows[0]?.drained === true;
  } catch {
    return false;
  }
}

// A post-close write invalidates the entire cell. It must never create a new
// population by dropping the modified row before aggregating.
export const reportContributions = `CASE WHEN count(e.id) <= 1000
    AND coalesce(bool_and(e.stable IS TRUE) FILTER (WHERE e.id IS NOT NULL), true)
    THEN coalesce(jsonb_agg(jsonb_build_object('contributor',e.contributor,'location',e.location_id,'status',e.status)
      ORDER BY e.id) FILTER (WHERE e.id IS NOT NULL),'[]'::jsonb)
    END AS contributions,`;

// Both repositories scope rows first. These projections use the same materialized
// cohort as the summary and limit only the optional grouping display.
export function reportDistributions(dimensions: string, values: string, taskIndicators?: "signals" | "comparison") {
  const signals = taskIndicators ? `,
      count(*) FILTER (WHERE e.overdue)::int AS overdue,
      count(*) FILTER (WHERE e.status='BLOCKED')::int AS blocked` : "";
  const measured = taskIndicators === "comparison" ? `,
      count(e.duration) FILTER (WHERE e.resolved_in_cohort)::int AS measured,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY e.duration) FILTER (WHERE e.resolved_in_cohort) AS resolution_hours` : "";
  const signalFields = taskIndicators ? ", 'overdue',coalesce(t.overdue,0),'blocked',coalesce(t.blocked,0)" : "";
  const measuredFields = taskIndicators === "comparison" ? ", 'measured',coalesce(t.measured,0),'resolutionHours',t.resolution_hours" : "";
  return `COALESCE((SELECT jsonb_object_agg(status, total) FROM (
    SELECT COALESCE(status, 'UNKNOWN') AS status, count(*)::int AS total
    FROM eligible WHERE cohort=c.cohort GROUP BY COALESCE(status, 'UNKNOWN')
  ) s), '{}'::jsonb) AS statuses,
  COALESCE((WITH totals AS (
    SELECT cohort, dimension, COALESCE(key, 'unassigned') AS key, count(*)::int AS total${signals}${measured}
    FROM eligible e CROSS JOIN LATERAL (VALUES ${values}) AS d(dimension,key)
    WHERE d.dimension = ANY(${dimensions}::text[])
    GROUP BY cohort, dimension, COALESCE(key, 'unassigned')
  ), ranked AS (
    SELECT dimension, key, row_number() OVER (PARTITION BY dimension ORDER BY sum(total) DESC, key) AS position
    FROM totals GROUP BY dimension,key
  ) SELECT jsonb_agg(jsonb_build_object('dimension',r.dimension,'key',r.key,'total',coalesce(t.total,0)${signalFields}${measuredFields}) ORDER BY r.dimension,r.position)
    FROM ranked r LEFT JOIN totals t ON t.dimension=r.dimension AND t.key=r.key AND t.cohort=c.cohort
    WHERE r.position<=10), '[]'::jsonb) AS groups`;
}
