import {
  aiOperationalResultSchema, type AiOperationalFilters, type AiOperationalNarrative, type AiOperationalResult,
  type AuthPrincipal, type ManagerialWorkloadItemDto, type TaskDto, type WorkRequestDto,
} from "@barrels/contracts";
import { Injectable, NotFoundException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { AttentionOverviewService } from "../work-requests/attention-overview.service";
import { TaskAttentionService } from "../work-requests/task-attention.service";
import { WorkRequestsRepository } from "../work-requests/work-requests.repository";
import { WorkRequestsService } from "../work-requests/work-requests.service";
import { normalizeHelpText } from "./help-guides";
import { inOperationalPeriod, operationalPeriods, operationalTimezone, type OperationalPeriod } from "./operational-periods";

const readLimit = 1_000;
const previewLimit = 10;
const workManagers = ["EXECUTIVE_MANAGER", "LOCATION_MANAGER", "DIVISION_MANAGER"] as const;
const taskOpen = new Set(["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED"]);
const taskDeadline = new Set(["ASSIGNED", "ACKNOWLEDGED", "IN_PROGRESS"]);
const requestResolved = new Set(["RESOLVED", "VERIFIED", "CLOSED", "APPROVED", "REJECTED", "ACCEPTED", "IMPLEMENTED", "CANCELLED"]);
const requestClosed = new Set(["CLOSED", "APPROVED", "REJECTED", "ACCEPTED", "IMPLEMENTED", "CANCELLED"]);

export const operationalError = {
  unavailable: "Filtrul sau elementul nu este disponibil în contextul tău. Poți alege un filtru pe care îl vezi în aplicație.",
  narrow: "Restrânge citirea la o perioadă sau un filtru mai precis. Nu pot calcula un total complet pentru această selecție.",
  unsupported: "Combinația solicitată nu este disponibilă. Poți cere o singură citire cu filtrele disponibile în secțiunea respectivă.",
} as const;

export class OperationalReadError extends Error {
  constructor(readonly reason: keyof typeof operationalError) { super(reason); }
}

export type OperationalFact = AiOperationalResult["facts"][number];
type Table = AiOperationalResult["tables"][number];
type Choices = readonly { id: string; name: string }[];
export type OperationalDirections = Readonly<Record<string, AiOperationalNarrative["interpretations"][number]["direction"]>>;
export type OperationalRead = { result: AiOperationalResult; directions: OperationalDirections; proof: string };

export const metric = (id: string, label: string, value: number | null,
  unit: OperationalFact["unit"] = "count", sample?: number): OperationalFact =>
  ({ id, label, value, unit, ...(sample === undefined ? {} : { sample }) });

export function finishOperationalRead(result: AiOperationalResult, evidence: unknown, directions: OperationalDirections = {}): OperationalRead {
  return { result: aiOperationalResultSchema.parse(result), directions,
    proof: createHash("sha256").update(JSON.stringify([result, evidence, directions])).digest("hex") };
}

export function operationalLabel(value: string) { return value.trim().slice(0, 100); }
const dateCell = (value: string | undefined) => value && Number.isFinite(Date.parse(value))
  ? new Intl.DateTimeFormat("ro-RO", { timeZone: operationalTimezone, dateStyle: "short", timeStyle: "short" }).format(new Date(value)) : "—";

const matches = (left: string, right: string) => normalizeHelpText(left.trim()) === normalizeHelpText(right.trim());
const selected = (list: Choices, selector: string | null) => {
  if (selector === null) return null;
  const candidates = list.filter(choice => matches(choice.id, selector) || matches(choice.name, selector));
  if (candidates.length !== 1) throw new OperationalReadError("unavailable");
  return candidates[0]!.id;
};
const code = (value: string) => /^[\w.-]{1,60}$/.test(value) ? value : "—";
const recentFirst = <T extends { createdAt: string; id: string }>(rows: readonly T[]) =>
  [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));

export function effectiveOperationalFilters(next: AiOperationalFilters, prior: AiOperationalFilters | undefined): AiOperationalFilters {
  if (next.reset || next.view !== prior?.view) return { ...next, reset: false };
  const inheritDates = !next.period || next.period === prior.period;
  return { ...next, state: next.state ?? prior.state,
    withinState: next.withinState ?? (next.state && next.state !== prior.state ? null : prior.withinState),
    period: next.period ?? prior.period, from: next.from ?? (inheritDates ? prior.from : null),
    to: next.to ?? (inheritDates ? prior.to : null), location: next.location ?? prior.location,
    division: next.division ?? prior.division, assignee: next.assignee ?? prior.assignee,
    requestKind: next.requestKind ?? prior.requestKind, subject: next.subject ?? prior.subject,
    group: next.group ?? prior.group, compare: next.compare ?? prior.compare,
    reportDomain: next.reportDomain ?? prior.reportDomain, compareWith: next.compareWith ?? prior.compareWith,
  };
}

export function taskOperationalFlags(task: Pick<TaskDto, "status" | "dueAt" | "acknowledgedAt">, time: number) {
  const due = task.dueAt ? Date.parse(task.dueAt) : NaN;
  return {
    outstanding: taskOpen.has(task.status), overdue: taskDeadline.has(task.status) && due < time,
    blocked: task.status === "BLOCKED", unacknowledged: task.status === "ASSIGNED" && !task.acknowledgedAt,
    upcoming: taskDeadline.has(task.status) && due >= time, unresolved: taskOpen.has(task.status),
    resolved: task.status === "RESOLVED", closed: task.status === "ADMIN_CLOSED",
  };
}

function requestOperationalFlags(request: WorkRequestDto) {
  return {
    unresolved: !requestResolved.has(request.status), outstanding: !requestResolved.has(request.status),
    resolved: request.status === "RESOLVED" || request.status === "VERIFIED",
    closed: requestClosed.has(request.status),
  };
}

function withState(state: AiOperationalFilters["state"], flags: Partial<Record<NonNullable<AiOperationalFilters["state"]>, boolean>>) {
  return state === null || state === "all" || flags[state] === true;
}

function limited<T>(rows: T[]): T[] {
  if (rows.length > readLimit) throw new OperationalReadError("narrow");
  return rows;
}

function filterColumns<T extends { locationId: string; createdAt: string }>(list: readonly T[],
  location: string | null, period: OperationalPeriod | undefined, field: (row: T) => string | undefined = row => row.createdAt) {
  return list.filter(row => (!location || row.locationId === location) && (!period || inOperationalPeriod(field(row), period)));
}

function groupTable<T>(rows: readonly T[], label: (row: T) => string, title: string): Table {
  const groups = new Map<string, number>();
  for (const row of rows) {
    const key = label(row);
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  return { title, columns: ["Grup", "Total"], rows: [...groups]
    .sort(([a], [b]) => a.localeCompare(b, "ro")).slice(0, previewLimit).map(([key, count]) => ({ cells: [key, String(count)] })) };
}

@Injectable()
export class OperationalData {
  constructor(
    private readonly repository: WorkRequestsRepository,
    private readonly requests: WorkRequestsService,
    private readonly attention: TaskAttentionService,
    private readonly inbox: AttentionOverviewService,
  ) {}

  async read(principal: AuthPrincipal, filters: AiOperationalFilters, asOf: Date): Promise<OperationalRead> {
    if (filters.compare || filters.compareWith || filters.reportDomain || filters.view === "report") throw new OperationalReadError("unsupported");
    const periods = operationalPeriods(filters, asOf);
    if (!periods) throw new OperationalReadError("unsupported");
    const period = periods[0];
    const catalog = await this.repository.listTaskFilterCatalog(principal.userId);
    const locations = catalog.locations.filter(location => principal.locationIds.includes(location.id));
    const location = selected(locations, filters.location);
    const division = selected(catalog.divisions, filters.division);
    const locationLabels = new Map(locations.map(item => [item.id, operationalLabel(item.name)]));
    const divisionLabels = new Map(catalog.divisions.map(item => [item.id, operationalLabel(item.name)]));
    const scoped = locations.filter(item => !location || item.id === location);
    const locationName = (id: string) => locationLabels.get(id) ?? "—";
    const divisionName = (id: string | null | undefined) => id ? (divisionLabels.get(id) ?? "—") : "Neatribuită";
    const result = (title: string, source: AiOperationalResult["sources"][number]): AiOperationalResult => ({
      title, sources: [source], asOf: asOf.toISOString(), timezone: operationalTimezone, filters, periods,
      locations: scoped.slice(0, 20).map(item => operationalLabel(item.name)), facts: [], tables: [], limits: [],
    });

    if (filters.view === "scopes") {
      if (period || filters.assignee || filters.subject) throw new OperationalReadError("unsupported");
      const data = result("Locații și divizii disponibile în filtrele Taskuri", "tasks");
      const divisions = catalog.divisions.filter(item => !division || item.id === division);
      data.facts.push(metric("locations", "Locații accesibile", scoped.length), metric("divisions", "Opțiuni de divizie", divisions.length));
      data.tables.push({ title: "Locații", columns: ["Locație"], rows: scoped.slice(0, previewLimit).map(item => ({ cells: [operationalLabel(item.name)] })) },
        { title: "Divizii", columns: ["Divizie"], rows: divisions.slice(0, previewLimit).map(item => ({ cells: [operationalLabel(item.name)] })) });
      data.limits.push("Opțiunile de divizie pot proveni din apartenență sau din arie managerială. Accesul la taskuri se verifică separat.");
      if (location) data.limits.push("Catalogul de divizii acoperă toate locațiile accesibile. El nu validează o pereche locație–divizie.");
      return finishOperationalRead(data, [scoped.map(item => item.id), divisions.map(item => item.id)]);
    }

    if (filters.view === "inbox") {
      const inboxState = filters.state === null || ["all", "outstanding", "unresolved"].includes(filters.state);
      if (location || division || period || filters.assignee && filters.assignee !== "me" || filters.subject || !inboxState) {
        throw new OperationalReadError("unsupported");
      }
      const overview = await this.inbox.overview(principal, false, false, false, false, readLimit);
      const data = result("Inbox", "inbox");
      data.facts.push(metric("inbox_actions", "Situații distincte care necesită acțiune", overview.actionCount),
        metric("inbox_unread", "Informări necitite", overview.unreadInformationCount));
      data.limits.push("Actele de consultare păstrează starea de citire. Conținutul conversațiilor rămâne în aplicație.");
      return finishOperationalRead(data, [overview.taskActions.map(item => item.task.id).sort(),
        overview.entries.map(item => [item.id, item.taskId, item.kind, item.action, item.read]).sort()]);
    }

    if (filters.view === "tasks" || filters.view === "workload") {
      if (filters.subject || filters.requestKind && filters.requestKind !== "all") throw new OperationalReadError("unsupported");
      const workloadView = filters.view === "workload";
      if (workloadView && !principal.roles.some(role => workManagers.some(manager => manager === role))) {
        throw new OperationalReadError("unavailable");
      }
      const workload = workloadView ? limited(await this.attention.workload(principal, { maxVisible: readLimit, time: asOf.getTime() })) : null;
      const reasons = new Map(workload?.map(item => [item.task.id, item.reasons]));
      const readable = workload?.map(item => item.task) ?? limited(await this.repository.listReadableTasks(principal, undefined, readLimit + 1));
      const rows = readable.filter(task => locationLabels.has(task.locationId));
      const visibleAssignees = [...new Map(rows.map(task => [task.assigneeId, { id: task.assigneeId, name: task.assigneeName }])).values()];
      const assignee = filters.assignee === "me" ? principal.userId : selected(visibleAssignees, filters.assignee);
      const byDue = filters.state === "upcoming" || filters.state === "overdue";
      const flags = (task: TaskDto) => taskOperationalFlags(task, asOf.getTime());
      const limitedRows = filterColumns(rows, location, period, byDue ? row => row.dueAt : undefined);
      const found = recentFirst(limitedRows.filter(task => (!division || task.responsibleDivisionId === division) &&
        (!assignee || task.assigneeId === assignee) && withState(filters.state, flags(task)) && withState(filters.withinState, flags(task))));
      const data = result(workloadView ? "Workload · situații care necesită intervenție" : "Taskuri", workloadView ? "workload" : "tasks");
      data.facts.push(metric("total", workloadView ? "Taskuri distincte cu semnale Workload" : "Taskuri selectate", found.length),
        ...taskFacts(found, asOf.getTime(), reasons));
      data.tables.push({ title: "Taskuri vizibile", columns: ["Cod", "Stare", "Locație", "Divizie", "Termen"],
        rows: found.slice(0, previewLimit).map(task => ({ cells: [code(task.code), task.status,
          locationName(task.locationId), divisionName(task.responsibleDivisionId), dateCell(task.dueAt)],
          destination: { route: "tasks", id: task.id },
        })) });
      if (filters.group && filters.group !== "none") {
        const label = filters.group === "location" ? (task: TaskDto) => locationName(task.locationId)
          : filters.group === "division" ? (task: TaskDto) => divisionName(task.responsibleDivisionId)
            : (task: TaskDto) => task.status;
        data.tables.push(groupTable(found, label, "Distribuție în selecție"));
      }
      data.limits.push("Termenul depășit privește taskurile active neblocate. Un blocaj poate avea și un termen în trecut.");
      if (workloadView) data.limits.push("Motivele Workload se pot suprapune. Fiecare task contribuie o singură dată la total.");
      if (period) data.limits.push(byDue ? "Axa perioadei este termenul taskului." : "Axa perioadei este data creării.");
      if (found.length > previewLimit) data.limits.push("Tabelul afișează primele 10 taskuri din selecția numărată.");
      // Canonical row IDs and decisions stay in process and prove the same current set on recheck.
      return finishOperationalRead(data, found.map(task => [task.id, task.status, task.dueAt, task.assigneeId,
        task.locationId, task.responsibleDivisionId, reasons.get(task.id)]));
    }

    const decisions = filters.view === "decisions";
    if (division || filters.assignee && (!decisions || filters.assignee !== "me") || filters.group === "division") {
      throw new OperationalReadError("unsupported");
    }
    const detail = filters.view === "request";
    const requests = limited(decisions ? await this.requests.listInbox(principal, readLimit) : await this.requests.list(principal, readLimit + 1));
    const accessible = filterColumns(requests.filter(item => locationLabels.has(item.locationId)), location, period);
    let matching = recentFirst(accessible.filter(item =>
      (!decisions || (item.kind === "APPROVAL_REQUEST" && item.reporterId !== principal.userId && ["SUBMITTED", "IN_REVIEW"].includes(item.status))) &&
      (!filters.requestKind || filters.requestKind === "all" || item.kind === filters.requestKind) &&
      withState(filters.state, requestOperationalFlags(item)) && withState(filters.withinState, requestOperationalFlags(item))));
    let relatedTask: TaskDto | undefined;
    if (detail) {
      if (!filters.subject) throw new OperationalReadError("unavailable");
      const subject = filters.subject;
      matching = matching.filter(item => matches(item.id, subject) || matches(item.code, subject));
      if (matching.length !== 1) throw new OperationalReadError("unavailable");
      try {
        const request = await this.requests.get(matching[0]!.id, principal);
        if (request.assignedTaskId) {
          relatedTask = await this.repository.withReadableTaskSnapshot(request.assignedTaskId, principal,
            async task => task.sourceRequestId === request.id ? task : undefined).catch(error => {
              if (error instanceof NotFoundException) return undefined;
              throw error;
            });
        }
      } catch (error) {
        if (error instanceof NotFoundException) throw new OperationalReadError("unavailable");
        throw error;
      }
    } else if (filters.subject) throw new OperationalReadError("unsupported");
    const data = result(decisions ? "Aprobări care îți revin" : detail ? "Starea cererii" : "Cereri", decisions ? "inbox" : "requests");
    data.facts.push(metric("total", "Cereri selectate", matching.length),
      metric("pending_requests", "Cereri nerezolvate", matching.filter(item => !requestResolved.has(item.status)).length));
    if (detail) {
      const row = matching[0]!;
      data.facts.push(metric("request_status", "Cerere aflată în lucru", Number(!requestResolved.has(row.status))));
    }
    data.tables.push({ title: "Cereri vizibile", columns: ["Cod", "Tip", "Stare", "Locație", "Creată", "Actualizată"],
      rows: matching.slice(0, previewLimit).map(item => ({ cells: [code(item.code), item.kind, item.status,
        locationName(item.locationId), dateCell(item.createdAt), dateCell(item.updatedAt)], destination: { route: decisions ? "inbox" : "requests", id: item.id } })) });
    if (relatedTask) data.tables.push({ title: "Task asociat", columns: ["Cod", "Stare", "Termen"],
      rows: [{ cells: [code(relatedTask.code), relatedTask.status, dateCell(relatedTask.dueAt)],
        destination: { route: "tasks", id: relatedTask.id } }] });
    if (filters.group === "location" || filters.group === "status") {
      data.tables.push(groupTable(matching, filters.group === "location" ? item => locationName(item.locationId) : item => item.status,
        "Distribuție în selecție"));
    }
    if (period) data.limits.push("Axa perioadei este data creării.");
    if (matching.length > previewLimit) data.limits.push("Tabelul afișează primele 10 cereri din selecția numărată.");
    return finishOperationalRead(data, [matching.map(item => [item.id, item.kind, item.status, item.updatedAt, item.locationId, item.sourceTaskId]),
      relatedTask && [relatedTask.id, relatedTask.status, relatedTask.dueAt]]);
  }
}

function taskFacts(rows: readonly TaskDto[], asOf: number, reasons: ReadonlyMap<string, ManagerialWorkloadItemDto["reasons"]>) {
  const counts = (key: keyof ReturnType<typeof taskOperationalFlags>) => rows.filter(task => taskOperationalFlags(task, asOf)[key]).length;
  return [
    metric("outstanding", "Taskuri restante", counts("outstanding")), metric("overdue", "Termen depășit", counts("overdue")),
    metric("blocked", "Taskuri blocate", counts("blocked")), metric("unacknowledged", "Taskuri nepreluate", counts("unacknowledged")),
    metric("upcoming", "Taskuri active cu termen prezent sau viitor", counts("upcoming")),
    ...(reasons.size ? [
      metric("workload_verification", "De verificat", rows.filter(task => reasons.get(task.id)?.includes("verification")).length),
      metric("workload_review", "De revizuit", rows.filter(task => reasons.get(task.id)?.includes("review")).length),
    ] : []),
  ];
}
