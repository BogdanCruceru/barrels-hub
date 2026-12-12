export type ReportCohort = { from: string; until: string; observedUntil?: string };
export type ReportDimension = "location" | "division" | "approval" | "fulfillment";

export interface ReportAggregate {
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
