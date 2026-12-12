import {
  taskStatuses, workRequestStatuses, type AiOperationalFilters, type AiOperationalNarrative,
  type AiOperationalResult, type AuthPrincipal, type TaskReportNormalizedFilters, type TaskStatus,
} from "@barrels/contracts";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { AuthorizationService } from "../authorization/authorization.service";
import { DatabaseService } from "../database/database.service";
import { readTaskFilterCatalog } from "../work-requests/task-filter-options.repository";
import {
  closedCohortWritersDrained, requestClosedStates, requestResolvedStates, type ReportAggregate, type ReportDimension,
  type RequestReportAggregate, type TaskReportAggregate,
} from "../reporting/report-analytics";
import { ReportingService } from "../reporting/reporting.service";
import { RequestReportingService } from "../reporting/request-reporting.service";
import { normalizeHelpText } from "./help-guides";
import {
  finishOperationalRead, metric, operationalLabel, OperationalReadError, type OperationalAnalysis, type OperationalBreakdown, type OperationalFact,
} from "./operational-data";
import { equivalentOperationalPeriods, operationalPeriods, operationalTimezone } from "./operational-periods";
import { AI_HELP_HOSTED_OPERATIONAL_EVIDENCE, type HostedOperationalEvidence } from "./hosted-operational-evidence";

type Table = AiOperationalResult["tables"][number];
const activeTaskStates: TaskStatus[] = ["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED"];
const same = (value: string, expected: string) => normalizeHelpText(value.trim()) === normalizeHelpText(expected.trim());

function selection<T>(options: readonly T[], name: string | null, identify: (item: T) => string[]) {
  if (!name) return null;
  const candidates = options.filter(option => identify(option).some(value => same(value, name)));
  if (candidates.length !== 1) throw new OperationalReadError("unavailable");
  return candidates[0]!;
}

@Injectable()
export class OperationalReporting {
  constructor(
    private readonly database: DatabaseService,
    private readonly authorization: AuthorizationService,
    private readonly tasks: ReportingService,
    private readonly requests: RequestReportingService,
    @Optional() @Inject(AI_HELP_HOSTED_OPERATIONAL_EVIDENCE) private readonly hostedEvidence?: HostedOperationalEvidence,
  ) {}

  async read(principal: AuthPrincipal, filters: AiOperationalFilters, asOf: Date, periodAsOf = asOf) {
    this.authorization.assertCanAccessReports(principal);
    if (filters.subject || filters.withinState) throw new OperationalReadError("unsupported");
    const effectiveFilters = { ...filters, period: !filters.period || filters.period === "any" ? "last_30_days" as const : filters.period };
    const periods = operationalPeriods(effectiveFilters, periodAsOf);
    if (!periods?.length) throw new OperationalReadError("unsupported");
    const needsContributions = this.hostedEvidence?.needsOperationalCohort(effectiveFilters, periods, asOf) === true &&
      await closedCohortWritersDrained(this.database, periods[0]!.until);
    return this.database.transaction(async tx => {
      await tx.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      await tx.query("SET LOCAL statement_timeout = '4s'");
      const actor = (await tx.query<{ roles: AuthPrincipal["roles"]; location_ids: string[] }>(
        "SELECT roles,location_ids FROM users WHERE id=$1 AND active", [principal.userId],
      )).rows[0];
      if (!actor || !actor.roles.includes("EXECUTIVE_MANAGER") ||
          JSON.stringify([...actor.location_ids].sort()) !== JSON.stringify([...principal.locationIds].sort())) {
        throw new OperationalReadError("unavailable");
      }
      const catalog = await readTaskFilterCatalog(tx, principal.userId);
      const effectiveLocations = catalog.locations.filter(location => actor.location_ids.includes(location.id));
      const [location, division] = [
        selection(effectiveLocations, filters.location, item => [item.id, item.name]),
        selection(catalog.divisions, filters.division, item => [item.id, item.name]),
      ];
      if (filters.compareWith && !(filters.group === "location" && location || filters.group === "division" && division)) {
        throw new OperationalReadError("unsupported");
      }
      const otherLocation = filters.group === "location" ? selection(effectiveLocations, filters.compareWith, item => [item.id, item.name]) : null;
      const otherDivision = filters.group === "division" ? selection(catalog.divisions, filters.compareWith, item => [item.id, item.name]) : null;
      if (otherLocation && location?.id === otherLocation.id || otherDivision && division?.id === otherDivision.id) {
        throw new OperationalReadError("unsupported");
      }
      const scopedLocations = location ? [location, ...(otherLocation ? [otherLocation] : [])] : effectiveLocations;
      const locationIds = scopedLocations.map(item => item.id);
      const divisionIds = division ? [division.id, ...(otherDivision ? [otherDivision.id] : [])] : [];
      if (divisionIds.length && locationIds.length) {
        const { rows } = await tx.query<{ division_id: string }>(
          "SELECT DISTINCT division_id FROM location_divisions WHERE active AND location_id=ANY($1::uuid[]) AND division_id=ANY($2::uuid[])",
          [locationIds, divisionIds],
        );
        if (rows.length !== divisionIds.length) throw new OperationalReadError("unavailable");
      }
      const domain = filters.reportDomain ?? "both";
      if (domain === "requests" && filters.state && ["overdue", "blocked", "unacknowledged", "upcoming"].includes(filters.state)) {
        throw new OperationalReadError("unsupported");
      }
      const attention = filters.state === "upcoming" || filters.state === "unacknowledged" ? filters.state : null;
      if (filters.assignee && domain !== "tasks") throw new OperationalReadError("unsupported");
      const assignee = filters.assignee === "me" ? principal.userId : filters.assignee && locationIds.length ?
        selection(await this.tasks.listAssigneesForAssistant(principal, locationIds, tx), filters.assignee,
          item => [item.id, item.name])?.id ?? null : null;
      if (filters.assignee && !assignee) throw new OperationalReadError("unavailable");
      const where: TaskReportNormalizedFilters = {
        assigneeId: assignee, blocked: "ALL", codePrefix: null, dateField: "createdAt",
        from: null, locationIds, overdue: filters.state === "overdue" ? "OVERDUE" : "ALL",
        responsibleDivisionId: null, statuses: taskScope(filters.state), to: null,
      };
      const dimensions: ReportDimension[] = filters.group === "location" ? ["location"] : filters.group === "division" ? ["division"] : [];
      const requestDimensions: ReportDimension[] = filters.group === "division" ? ["approval", "fulfillment"] : dimensions;
      // An empty filtered catalog never means all locations. Canonical services
      // resolve a supplied empty filter to the actor's access, so skip them here.
      const empty = !locationIds.length;
      const includeContributions = !empty && needsContributions;
      const taskRows = domain === "requests" || empty ? [] :
        await this.tasks.summarizeForAssistant(principal, where, asOf.toISOString(), periods, dimensions, divisionIds, attention, tx, includeContributions);
      const requestRows = domain === "tasks" || empty ? [] :
        await this.requests.summarizeForAssistant(principal, locationIds, periods, requestDimensions,
          filters.requestKind === "all" ? null : filters.requestKind, requestScope(filters.state), divisionIds, tx, includeContributions);

      const result: AiOperationalResult = {
        title: domain === "tasks" ? "Raport operațional · Taskuri" : domain === "requests" ? "Raport operațional · Cereri" : "Raport operațional",
        asOf: asOf.toISOString(), timezone: operationalTimezone, filters: effectiveFilters, periods, periodAsOf: periodAsOf.toISOString(),
        locations: scopedLocations.slice(0, 20).map(item => operationalLabel(item.name)), sources: ["reports"],
        facts: [], tables: [], limits: [
          "Cohortele folosesc data creării. Stările și termenele sunt cele observabile la momentul raportului.",
        ],
      };
      if (empty) {
        result.limits.push("Contul nu are locații active autorizate pentru raport.");
        return finishOperationalRead(result, []);
      }
      const directions: Record<string, AiOperationalNarrative["interpretations"][number]["direction"]> = {};
      if (taskRows.length) {
        result.facts.push(...taskRows.flatMap((row, i) => taskMetrics(row, i)));
        result.tables.push(distributionTable(taskRows, "Taskuri pe stări", taskStatuses));
        result.limits.push("Restant include blocajele. Termen depășit exclude blocajele și cere un termen strict anterior momentului de referință.");
        result.limits.push("Durata mediană măsoară orele calendaristice dintre creare și rezolvare. Eșantioanele mici nu susțin o tendință.");
      }
      if (requestRows.length) {
        result.facts.push(...requestRows.flatMap((row, i) => requestMetrics(row, i)));
        result.tables.push(distributionTable(requestRows, "Cereri pe stări", workRequestStatuses));
        result.limits.push("Cereri nerezolvate sunt cele fără stare terminală. Rezolvat și închis sunt indicatori separați.");
      }
      const breakdowns: OperationalBreakdown[] = [];
      let analysis: OperationalAnalysis | undefined;
      const comparable = periods.length === 2 && equivalentOperationalPeriods(periods[0]!, periods[1]!);
      if (dimensions.length) {
        const names = new Map([...catalog.locations, ...catalog.divisions].map(item => [item.id, operationalLabel(item.name)]));
        const scopedLabels = new Map(scopedLocations.map(item => [item.id, operationalLabel(item.name)]));
        const include = (rows: ReportAggregate[], label: string, subject: OperationalBreakdown["subject"],
          grouping: ReportDimension[]) => {
          if (!rows.length) return;
          const grouped = groupBreakdowns(rows, subject, names, scopedLabels, grouping);
          breakdowns.push(...grouped);
          result.tables.push(groupTable(rows, label, grouped));
        };
        include(taskRows, "Taskuri pe grupuri", "tasks", dimensions);
        include(requestRows, "Cereri pe grupuri", "requests", requestDimensions);
        const labels = dimensions[0] === "location" ? scopedLabels
          : new Map(catalog.divisions.map(item => [item.id, operationalLabel(item.name)]));
        if (taskRows[0]) {
          const risks = taskRows[0].groups.flatMap(group => {
            const label = labels.get(group.key);
            return label && group.overdue !== undefined && group.blocked !== undefined && group.dimension === dimensions[0]
              ? [{ label, total: group.total, overdue: group.overdue, blocked: group.blocked }] : [];
          });
          analysis = { risks };
        }
        if (comparable && taskRows[0] && taskRows[1]) {
          const previousGroups = new Map(taskRows[1].groups.map(group => [group.key, group]));
          const resolution = taskRows[0].groups.flatMap(group => {
            const previous = previousGroups.get(group.key);
            const label = labels.get(group.key);
            if (!label || group.dimension !== dimensions[0] || group.measured === undefined || !previous) return [];
            return [{ label, currentHours: group.resolutionHours ?? null, currentSample: group.measured, currentTotal: group.total,
              previousHours: previous.resolutionHours ?? null, previousSample: previous.measured ?? 0, previousTotal: previous.total }];
          });
          analysis = { ...analysis, resolution };
        }
        result.limits.push("Se afișează maximum 10 grupuri pe dimensiune. Totalurile folosesc toate rândurile eligibile.");
      }
      if (divisionIds.length && requestRows.length) result.limits.push("Filtrul de divizie la Cereri folosește dimensiunile de aprobare sau de îndeplinire. O cerere este numărată o singură dată în total.");
      if (periods.length === 2) {
        if (comparable) {
          if (taskRows[0] && taskRows[1]) {
            comparison(result.facts, directions, "tasks", "Taskuri", taskRows[0].total, taskRows[1].total);
            comparison(result.facts, directions, "resolution", "Durată de rezolvare", taskRows[0].resolutionHours, taskRows[1].resolutionHours,
              "hours", taskRows[0].measured, taskRows[1].measured);
          }
          if (requestRows[0] && requestRows[1]) comparison(result.facts, directions, "requests", "Cereri", requestRows[0].total, requestRows[1].total);
          result.limits.push("Intervalele păstrează același număr de zile locale. Când ziua curentă este parțială, comparația folosește o limită echivalentă.");
        } else {
          result.limits.push("Intervalele observate au durate locale diferite. Totalurile sunt descriptive. Diferențele, procentele și tendințele sunt indisponibile.");
        }
      }
      // Only server-scoped metadata from the same authorized snapshot is passed to the projection.
      const strip = ({ contributions: _private, ...row }: ReportAggregate) => row;
      const read = finishOperationalRead(result, [locationIds, divisionIds, assignee,
        taskRows.map(strip), requestRows.map(strip)], directions, breakdowns, undefined, undefined, analysis);
      if (!includeContributions) return read;
      return this.hostedEvidence?.admitOperationalRead(read, [
        { subject: "tasks", complete: true, cohorts: taskRows.map(row => row.contributions) },
        { subject: "requests", complete: true, cohorts: requestRows.map(row => row.contributions) },
      ]) ?? read;
    });
  }
}

function taskScope(state: AiOperationalFilters["state"]): TaskStatus[] {
  switch (state) {
    case "outstanding": case "unresolved": return activeTaskStates;
    case "blocked": return ["BLOCKED"];
    case "unacknowledged": return ["ASSIGNED"];
    case "closed": return ["ADMIN_CLOSED"];
    case "resolved": return ["RESOLVED"];

    default: return [];
  }
}

function requestScope(state: AiOperationalFilters["state"]): readonly string[] | null {
  switch (state) {
    case "outstanding": case "unresolved": return workRequestStatuses.filter(value => !requestResolvedStates.includes(value));
    case "closed": return requestClosedStates;
    case "resolved": return ["RESOLVED", "VERIFIED"];
    case "overdue": case "blocked": case "unacknowledged": case "upcoming": return [];
    default: return null;
  }
}

function taskMetrics(row: TaskReportAggregate, position: number): OperationalFact[] {
  const prefix = position ? "previous_" : "current_";
  const suffix = position ? " (comparație)" : "";
  const count = (id: string, label: string, value: number) => metric(prefix + id, label + suffix, value);
  return [
    count("tasks", "Taskuri", row.total), count("outstanding", "Taskuri restante", row.outstanding), count("overdue", "Termene depășite", row.overdue),
    count("blocked", "Taskuri blocate", row.blocked), count("unacknowledged", "Taskuri nepreluate", row.unacknowledged),
    count("upcoming", "Taskuri active cu termen prezent sau viitor", row.upcoming), count("resolved_tasks", "Taskuri rezolvate", row.resolved),
    count("closed_tasks", "Taskuri închise administrativ", row.closed), count("missing_due", "Taskuri fără termen", row.missingDue),
    count("missing_resolution", "Marcaje de rezolvare lipsă sau invalide", row.missingResolution),
    metric(prefix + "resolution_hours", "Durată mediană de rezolvare" + suffix, row.resolutionHours, "hours", row.measured),
  ];
}

function requestMetrics(row: RequestReportAggregate, position: number): OperationalFact[] {
  const prefix = position ? "previous_" : "current_";
  const suffix = position ? " (comparație)" : "";
  const count = (id: string, label: string, value: number) => metric(prefix + id, label + suffix, value);
  return [
    count("requests", "Cereri", row.total), count("problems", "Sesizări", row.problems),
    count("approvals", "Aprobări", row.approvals), count("suggestions", "Sugestii", row.suggestions),
    count("pending_requests", "Cereri nerezolvate", row.pending), count("resolved_requests", "Cereri rezolvate", row.resolved),
    count("closed_requests", "Cereri închise", row.closed), count("missing_category", "Sesizări fără categorie validă", row.missingCategory),
    count("recurring", "Perechi categorie–locație cu cel puțin trei sesizări", row.repeatedCategoryGroups),
  ];
}

function comparison(facts: OperationalFact[], directions: Record<string, AiOperationalNarrative["interpretations"][number]["direction"]>,
  id: string, label: string, current: number | null, previous: number | null, unit: "count" | "hours" = "count",
  currentSample = current ?? 0, priorSample = previous ?? 0) {
  const delta = current === null || previous === null ? null : current - previous;
  facts.push(metric("delta_" + id, label + " · diferență", delta, unit),
    metric("percent_" + id, label + " · variație procentuală", delta !== null && previous && previous > 0 ? 100 * delta / previous : null, "percent"));
  directions["delta_" + id] = delta === null || currentSample < 3 || priorSample < 3 ? "insufficient"
    : delta > 0 ? "increase" : delta < 0 ? "decrease" : "unchanged";
}

const tableColumns = (key: string, rows: readonly ReportAggregate[]) => rows.length === 2
  ? [key, "Perioada selectată", "Perioada de comparație"] : [key, "Perioada selectată"];

function distributionTable(rows: readonly ReportAggregate[], title: string, statuses: readonly string[]): Table {
  const hasUnknown = rows.some(row => Object.keys(row.statuses).some(status => !statuses.includes(status)));
  const entries = statuses.map(status => ({ cells: [status, ...rows.map(row => String(row.statuses[status] ?? 0))] }));
  if (hasUnknown) entries.push({ cells: ["Stare necunoscută", ...rows.map(row =>
    String(Object.entries(row.statuses).filter(([status]) => !statuses.includes(status)).reduce((count, [, value]) => count + value, 0)))] });
  return { title, columns: tableColumns("Stare", rows), rows: entries };
}

function groupBreakdowns(rows: readonly ReportAggregate[], subject: OperationalBreakdown["subject"],
  names: ReadonlyMap<string, string>, locations: ReadonlyMap<string, string>, dimensions: readonly ReportDimension[]): OperationalBreakdown[] {
  return dimensions.map(dimension => {
    const counts = rows.map(row => new Map(row.groups.filter(item => item.dimension === dimension).map(group => [group.key, group.total])));
    const selected = counts[0]!;
    const prior = counts[1];
    const complete = rows.every((row, i) => [...counts[i]!.values()].reduce((sum, count) => sum + count, 0) === row.total);
    const keys = new Set([...selected.keys(), ...(prior?.keys() ?? [])]);
    if (dimension === "location" && complete) for (const key of locations.keys()) keys.add(key);
    const values = [...keys].map(key => ({
      label: key === "unassigned" ? "Neatribuită" : names.get(key) ?? "Etichetă indisponibilă",
      count: selected.get(key) ?? 0, ...(prior ? { prior: prior.get(key) ?? 0 } : {}),
    })).sort((a, b) => b.count + (b.prior ?? 0) - a.count - (a.prior ?? 0) || a.label.localeCompare(b.label, "ro"));
    return { subject, dimension, groups: values.slice(0, 10), complete: complete && values.length <= 10 };
  });
}

function groupTable(rows: readonly ReportAggregate[], title: string, breakdowns: readonly OperationalBreakdown[]): Table {
  const dimensionLabels: Record<ReportDimension, string> = {
    location: "Locație", division: "Divizie responsabilă", approval: "Divizie de aprobare", fulfillment: "Divizie de îndeplinire",
  };
  return {
    title, columns: ["Dimensiune", ...tableColumns("Grup", rows)],
    rows: breakdowns.flatMap(breakdown => breakdown.groups.map(group => ({
      cells: [dimensionLabels[breakdown.dimension as ReportDimension], group.label, String(group.count),
        ...(group.prior === undefined ? [] : [String(group.prior)])],
    }))),
  };
}
