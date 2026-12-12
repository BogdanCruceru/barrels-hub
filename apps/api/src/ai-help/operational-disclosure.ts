import type { AiOperationalFilters } from "@barrels/contracts";
import { requestResolvedStates, type OperationalContribution } from "../reporting/report-analytics";
import type { OperationalRead } from "./operational-data";
import { civilDay, operationalPeriods, type OperationalPeriod } from "./operational-periods";

type Subject = "tasks" | "requests";
export type Range = readonly [number, number];
type Cohort = readonly OperationalContribution[];
export interface DisclosureSource {
  subject: Subject;
  complete: boolean;
  cohorts: readonly (Cohort | null | undefined)[];
}

export interface OperationalDisclosure {
  facts: Readonly<Record<string, Range>>;
}

const countEdges = [0, 5, 10, 20, 50, 100, 200, 500, 1001];
const closeSettlementMs = 86_400_000;

function closedMonth(period: OperationalPeriod, asOf: Date) {
  if (period.observedUntil || Date.parse(period.until) + closeSettlementMs > asOf.getTime()) return false;
  const from = civilDay(new Date(period.from));
  const until = civilDay(new Date(period.until));
  if (!from.endsWith("-01") || !until.endsWith("-01") || from >= until) return false;
  const last = civilDay(new Date(Date.parse(period.until) - 1));
  if (last.slice(0, 7) !== from.slice(0, 7)) return false;
  const exact = operationalPeriods({ view: "report", period: "custom", from, to: last, compare: false }, asOf)?.[0];
  return exact?.from === period.from && exact.until === period.until;
}

export function operationalCohortAllowed(filters: AiOperationalFilters, periods: readonly OperationalPeriod[], asOf: Date) {
  return (filters.view === "report" || filters.view === "tasks") &&
    (!filters.group || filters.group === "none") &&
    !filters.assignee && !filters.subject && !filters.division && !filters.compareWith && !filters.withinState &&
    (!filters.state || filters.state === "all") && (!filters.requestKind || filters.requestKind === "all") &&
    periods.length > 0 && periods.length <= 2 && periods.every(period => closedMonth(period, asOf)) &&
    (periods.length === 1 || Date.parse(periods[1]!.until) <= Date.parse(periods[0]!.from));
}

/** The one public bucket must also cover the count after removing any one contributor. */
function countBand(rows: Cohort): Range | undefined {
  if (!rows.length) return [0, countEdges[1]! - 1];
  const people = new Map<string, number>();
  for (const { contributor } of rows) {
    if (!contributor) return;
    people.set(contributor, (people.get(contributor) ?? 0) + 1);
  }
  if (people.size < 2) return;
  const upper = countEdges.findIndex(edge => edge > rows.length);
  if (upper < 1) return;
  const lower = countEdges[upper - 1]!;
  if (rows.length - Math.max(...people.values()) < lower) return;
  return [lower, countEdges[upper]! - 1];
}

const indicators: Record<Subject, { id: string; matches: (row: OperationalContribution) => boolean }> = {
  tasks: { id: "resolved_tasks", matches: row => row.status === "RESOLVED" },
  requests: { id: "pending_requests", matches: row => !requestResolvedStates.includes(row.status) },
};

export function operationalDisclosure(read: OperationalRead, inputs: readonly DisclosureSource[]): OperationalDisclosure | undefined {
  const { filters, periods, facts, asOf } = read.result;
  if (!operationalCohortAllowed(filters, periods, new Date(asOf))) return;

  const bands: Record<string, Range> = {};
  const existing = new Set(facts.map(fact => fact.id));
  const put = (id: string, band?: Range) => {
    if (band && existing.has(id)) bands[id] = band;
  };
  let substantive = false;
  for (const { subject, complete, cohorts } of inputs) {
    if (!complete || cohorts.length !== periods.length || !cohorts.every((rows): rows is Cohort => !!rows)) continue;
    // The publication grain is a whole location by closed creation month.
    // Whole-scope totals are eligible only if they equal that single cell.
    if (new Set(cohorts.flatMap(rows => rows.map(row => row.location))).size !== 1) continue;

    const report = filters.view === "report";
    const prefixes = report ? ["current_", "previous_"] : [""];
    for (const [index, rows] of cohorts.entries()) {
      if (!rows.length) continue;
      const prefix = prefixes[index]!;
      const total = report ? prefix + subject : "total";
      const { id, matches } = indicators[subject];
      const cell = rows.filter(matches);
      const band = cell.length ? countBand(cell) : undefined;
      if (!band || !existing.has(prefix + id)) continue;
      put(prefix + id, band);
      if (countBand(rows.filter(row => !matches(row)))) put(total, countBand(rows));
      substantive = true;
    }
    const a = bands["current_" + subject];
    const b = bands["previous_" + subject];
    if (a && b && (a[0] > b[1] || b[0] > a[1])) put("delta_" + subject, [a[0] - b[1], a[1] - b[0]]);
  }
  return substantive ? { facts: bands } : undefined;
}
