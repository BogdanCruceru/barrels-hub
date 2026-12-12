import {
  aiOperationalResultSchema, workRequestStatuses, type AiAttentionFacet, type AiOperationalClearField, type AiOperationalFilters, type AiOperationalNarrative, type AiOperationalPresentation, type AiOperationalResult,
  type AuthPrincipal, type ManagerialWorkloadItemDto, type TaskDto, type WorkRequestDto,
} from "@barrels/contracts";
import { Inject, Injectable, NotFoundException, Optional } from "@nestjs/common";
import { createHash } from "node:crypto";
import { AttentionOverviewService } from "../work-requests/attention-overview.service";
import { TaskAttentionService } from "../work-requests/task-attention.service";
import { WorkRequestsRepository, type OperationalReadWindow } from "../work-requests/work-requests.repository";
import { WorkRequestsService } from "../work-requests/work-requests.service";
import { normalizeHelpText } from "./help-guides";
import { AI_HELP_HOSTED_SYNTHETIC_EVIDENCE, type HostedSyntheticEvidence } from "./hosted-synthetic-evidence";
import type { OperationalDisclosure } from "./operational-disclosure";
import { operationalRequestReferences, selectorWords } from "./operational-intent";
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
export type OperationalBreakdown = {
  subject: "tasks" | "requests";
  dimension: "location" | "division" | "status" | "approval" | "fulfillment";
  groups: { label: string; count: number; prior?: number }[];
  complete: boolean;
};
export type OperationalReferences = Readonly<Record<string, NonNullable<AiOperationalPresentation["recommendations"][number]["reference"]>>>;
export type OperationalTaskSelection = {
  facet: "tasks" | Exclude<AiAttentionFacet, "requests">;
  ids: readonly string[];
};
export type OperationalTaskDetail = {
  id: string;
  code: string;
  title: string;
  status: TaskDto["status"];
  location: string;
  locationId: string;
  division: string;
  divisionId?: string | null;
  due: string;
  assignee: string;
  delay: string;
};
type OperationalAttentionGroup = {
  label: string;
  pastDue: number;
  blocked: number;
  dueToday: number;
  reference: OperationalReferences[string];
};
type OperationalResolutionGroup = {
  label: string;
  currentHours: number | null;
  currentSample: number;
  currentTotal: number;
  previousHours: number | null;
  previousSample: number;
  previousTotal: number;
};
export type OperationalAnalysis = {
  attention?: readonly OperationalAttentionGroup[];
  resolution?: readonly OperationalResolutionGroup[];
  risks?: readonly { label: string; total: number; overdue: number; blocked: number }[];
};
export type OperationalRead = {
  result: AiOperationalResult;
  directions: OperationalDirections;
  breakdowns?: readonly OperationalBreakdown[];
  references?: OperationalReferences;
  taskDetails?: readonly OperationalTaskDetail[];
  analysis?: OperationalAnalysis;
  disclosure?: OperationalDisclosure;
  taskSelection?: OperationalTaskSelection;
  selections?: readonly OperationalTaskSelection[];
  proof: string;
};

export const metric = (id: string, label: string, value: number | null,
  unit: OperationalFact["unit"] = "count", sample?: number): OperationalFact =>
  ({ id, label, value, unit, ...(sample === undefined ? {} : { sample }) });

export function finishOperationalRead(result: AiOperationalResult, evidence: unknown, directions: OperationalDirections = {},
  breakdowns?: readonly OperationalBreakdown[], references?: OperationalReferences,
  taskDetails?: readonly OperationalTaskDetail[], analysis?: OperationalAnalysis): OperationalRead {
  const parsed = aiOperationalResultSchema.parse(result);
  // Revalidation receives filters in the contract's order, regardless of how the original query assembled them.
  const snapshot = { ...result, filters: parsed.filters };
  const proofInput = [snapshot, evidence, directions, breakdowns, references];
  if (analysis) proofInput.push(analysis);
  return { result: parsed, directions, breakdowns, references, taskDetails, analysis,
    proof: createHash("sha256").update(JSON.stringify(proofInput)).digest("hex") };
}

export function operationalLabel(value: string) { return value.trim().slice(0, 100); }
const localDateTime = new Intl.DateTimeFormat("ro-RO", { timeZone: operationalTimezone, dateStyle: "short", timeStyle: "short" });
const dateCell = (value: string | undefined) => value && Number.isFinite(Date.parse(value))
  ? localDateTime.format(new Date(value)) : "—";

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

export function effectiveOperationalFilters(next: AiOperationalFilters, prior: AiOperationalFilters | undefined,
  clear: readonly AiOperationalClearField[] = [], explicit: Partial<AiOperationalFilters> = {}): AiOperationalFilters {
  const resolved = { ...next, reset: false };
  if (!next.reset && next.view === prior?.view) {
    const inheritDates = !next.period || next.period === prior.period;
    Object.assign(resolved, {
      state: next.state ?? prior.state,
      withinState: next.withinState ?? (next.state && next.state !== prior.state ? null : prior.withinState),
      period: next.period ?? prior.period, from: next.from ?? (inheritDates ? prior.from : null),
      to: next.to ?? (inheritDates ? prior.to : null), location: next.location ?? prior.location,
      division: next.division ?? prior.division, assignee: next.assignee ?? prior.assignee,
      requestKind: next.requestKind ?? prior.requestKind, subject: next.subject ?? prior.subject,
      group: next.group ?? prior.group, compare: next.compare ?? prior.compare,
      reportDomain: next.reportDomain ?? prior.reportDomain, compareWith: next.compareWith ?? prior.compareWith,
    });
  }
  for (const field of clear) resolved[field] = null;
  if (clear.includes("period")) resolved.from = resolved.to = null;
  if (clear.includes("state") && !next.withinState) resolved.withinState = null;
  if (clear.includes("group") || clear.includes("location") && resolved.group === "location" ||
      clear.includes("division") && resolved.group === "division") resolved.compareWith = null;
  return { ...resolved, ...explicit };
}

export function filtersBlockedPastDeadline({ view, state, withinState }: AiOperationalFilters) {
  return (view === "tasks" || view === "workload") &&
    (state === "blocked" && withinState === "overdue" || state === "overdue" && withinState === "blocked");
}

export function taskOperationalFlags(task: Pick<TaskDto, "status" | "dueAt" | "acknowledgedAt">, time: number) {
  const due = task.dueAt ? Date.parse(task.dueAt) : NaN;
  const pastDeadline = due < time;
  return {
    pastDeadline, outstanding: taskOpen.has(task.status), overdue: taskDeadline.has(task.status) && pastDeadline,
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

function narrowStatuses(filters: ReadonlyArray<AiOperationalFilters["state"]>, supported: Partial<Record<string, readonly string[]>>) {
  const selections = filters.flatMap(filter => filter && supported[filter] ? [supported[filter]!] : []);
  return selections[0]?.filter(status => selections.every(set => set.includes(status)));
}

function taskStatusSelection(state: AiOperationalFilters["state"], within: AiOperationalFilters["state"], blockedPastDeadline: boolean) {
  if (blockedPastDeadline) return ["BLOCKED"];
  return narrowStatuses([state, within], { outstanding: [...taskOpen], unresolved: [...taskOpen], overdue: [...taskDeadline],
    upcoming: [...taskDeadline], blocked: ["BLOCKED"], unacknowledged: ["ASSIGNED"], resolved: ["RESOLVED"], closed: ["ADMIN_CLOSED"] });
}

const unresolvedRequests = workRequestStatuses.filter(status => !requestResolved.has(status));
function requestStatusSelection(state: AiOperationalFilters["state"], within: AiOperationalFilters["state"], decisions: boolean) {
  const selected = narrowStatuses([state, within], { outstanding: unresolvedRequests, unresolved: unresolvedRequests,
    resolved: ["RESOLVED", "VERIFIED"], closed: [...requestClosed] });
  return decisions ? ["SUBMITTED", "IN_REVIEW"].filter(status => !selected || selected.includes(status)) : selected;
}
function limited<T>(rows: T[]): T[] {
  if (rows.length > readLimit) throw new OperationalReadError("narrow");
  return rows;
}

function filterColumns<T extends { locationId: string; createdAt: string }>(list: readonly T[],
  location: string | null, period: OperationalPeriod | undefined, field: (row: T) => string | undefined = row => row.createdAt) {
  return list.filter(row => (!location || row.locationId === location) && (!period || inOperationalPeriod(field(row), period)));
}

function groupedRows<T>(rows: readonly T[], keyFor: (row: T) => string, labelFor: (key: string) => string,
  subject: OperationalBreakdown["subject"], dimension: "location" | "division" | "status", locations: Iterable<string>) {
  const totals = new Map<string, number>(dimension === "location" ? [...locations].map(id => [id, 0]) : []);
  for (const row of rows) {
    const key = keyFor(row);
    totals.set(key, (totals.get(key) ?? 0) + 1);
  }
  const groups = [...totals].map(([key, count]) => ({ label: labelFor(key), count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "ro"));
  const table: Table = { title: "Distribuție în selecție", columns: ["Grup", "Total"],
    rows: groups.slice(0, previewLimit).map(({ label, count }) => ({ cells: [label, String(count)] })) };
  const breakdown: OperationalBreakdown = { subject, dimension, groups, complete: true };
  return { table, breakdown };
}

function taskReference(task: TaskDto, location: string): NonNullable<AiOperationalPresentation["recommendations"][number]["reference"]> {
  const label = [code(task.code), operationalLabel(task.title ?? "") || location].filter(value => value && value !== "—").join(" · ");
  return { label: label.slice(0, 100) || "Deschide taskul", destination: { route: "tasks", id: task.id } };
}

function groupAttention(tasks: readonly TaskDto[], group: "location" | "division", labels: ReadonlyMap<string, string>,
  locationName: (id: string) => string, time: number, todayIds: ReadonlySet<string>) {
  const groups = new Map<string, OperationalAttentionGroup & { example: TaskDto; priority: number }>();
  for (const task of tasks) {
    const key = group === "location" ? task.locationId : task.responsibleDivisionId;
    const label = key && labels.get(key);
    if (!key || !label) continue;
    const pastDue = taskOperationalFlags(task, time).pastDeadline;
    const blocked = task.status === "BLOCKED";
    const dueToday = todayIds.has(task.id);
    if (!pastDue && !blocked && !dueToday) continue;
    const priority = pastDue ? 0 : blocked ? 1 : 2;
    const current = groups.get(key) ?? { label, pastDue: 0, blocked: 0, dueToday: 0,
      example: task, priority, reference: taskReference(task, locationName(task.locationId)) };
    current.pastDue += Number(pastDue);
    current.blocked += Number(blocked);
    current.dueToday += Number(dueToday);
    if (priority < current.priority || priority === current.priority && taskDeadlineOrder(task, current.example) < 0) {
      current.example = task;
      current.priority = priority;
      current.reference = taskReference(task, locationName(task.locationId));
    }
    groups.set(key, current);
  }
  return [...groups.entries()].sort(([id, a], [otherId, b]) =>
    b.pastDue - a.pastDue || b.blocked - a.blocked || b.dueToday - a.dueToday || id.localeCompare(otherId))
    .map(([, { label, pastDue, blocked, dueToday, reference }]) => ({ label, pastDue, blocked, dueToday, reference }));
}

function deadlineTime(dueAt: string | undefined) {
  const time = Date.parse(dueAt ?? "");
  return Number.isFinite(time) ? time : Number.POSITIVE_INFINITY;
}

function taskDeadlineOrder(a: TaskDto, b: TaskDto) {
  return deadlineTime(a.dueAt) - deadlineTime(b.dueAt) || a.id.localeCompare(b.id);
}

function taskDetail(task: TaskDto, asOf: number, location: string, division: string): OperationalTaskDetail {
  const elapsed = asOf - Date.parse(task.dueAt ?? "");
  const overdue = taskOpen.has(task.status) && elapsed > 0;
  const minutes = Math.floor(elapsed / 60_000);
  const days = Math.floor(minutes / 1_440);
  const hours = Math.floor(minutes % 1_440 / 60);
  const delay = !overdue ? "—" : days ? days + " z " + hours + " h" : hours ? hours + " h " + minutes % 60 + " min"
    : minutes ? minutes + " min" : "Sub 1 min";
  return {
    id: task.id, code: code(task.code), title: operationalLabel(task.title ?? "") || "Titlu indisponibil",
    status: task.status, location, locationId: task.locationId, division, divisionId: task.responsibleDivisionId,
    due: dateCell(task.dueAt),
    assignee: operationalLabel(task.assigneeName ?? "") || "Indisponibil", delay,
  };
}

function taskTable(title: string, details: readonly OperationalTaskDetail[]): Table {
  return { title, columns: ["Cod", "Titlu", "Stare", "Locație", "Divizie", "Termen", "Executant", "Întârziere"],
    rows: details.map(task => ({
      cells: [task.code, task.title, task.status, task.location, task.division, task.due, task.assignee, task.delay],
      destination: { route: "tasks", id: task.id },
    })) };
}

function recommendTasks(tasks: readonly TaskDto[], asOf: number, locationName: (id: string) => string) {
  const refs: Record<string, NonNullable<AiOperationalPresentation["recommendations"][number]["reference"]>> = {};
  const scheduled = [...tasks].sort(taskDeadlineOrder);
  for (const fact of ["overdue", "blocked", "unacknowledged", "upcoming"] as const) {
    const example = scheduled.find(task => taskOperationalFlags(task, asOf)[fact]);
    if (example) refs[fact] = taskReference(example, locationName(example.locationId));
  }
  return refs;
}

type NamedScope = { start: number; end: number };
const areaIntroducers = new Set(["in", "intr", "din", "dintr", "la", "pentru", "intre"]);
const scopeBoundary = /^(?:si|sau|cu|versus|vs|fata|in|intr|din|dintr|la|pe|pentru|intre|dupa|pana|ultim\w*|astazi|azi|luna|saptamana|care|unde|cate|cati|ce|sunt|este|raportul|rezultatele|compar\w*|prioritiz\w*|ordone\w*|sorteaz\w*|arata\w*|spune\w*)$/;
const neutralTargets = new Set([
  "aceeasi", "aceleasi", "acelasi", "acel", "acele", "aceste", "acestea", "cele", "cei", "cel", "toate", "tuturor",
  "fiecare", "mine", "mie", "mea", "noi", "noastra", "ce", "care", "cate", "cati", "cum", "unde", "cine", "cand",
  "ele", "general", "total", "prezent", "lucru", "asteptare", "derulare", "curs", "timp", "termen", "nivel", "scopul",
  "favoarea", "mai", "a", "vedea", "unul", "una", "doi", "doua", "trei", "ordinea",
]);
const nonScopeTopic = /^(?:inbox|workload|sarcin\w*|task\w*|cerer\w*|sesizar\w*|aprobar?\w*|problem\w*|decizi\w*|sugesti\w*|raport\w*|stadi\w*|rezultat\w*|detali\w*|prioritat\w*|imbunatat\w*|amelior\w*|bloc\w*|inchis\w*|restant\w*|rezolvat\w*|filtr\w*|selecti\w*|activitat\w*)$/;
const calendarTarget = /^(?:\d+|luna|saptamana|anul|intervalul|perioada|trimestrul|semestrul|ultim\w*|urmator\w*|astazi|azi|ieri|maine)$/;

function unresolvedArea(text: string, names: readonly NamedScope[], continuation: boolean) {
  const tokens = [...text.matchAll(/[a-z0-9]+/g)];
  const word = (index: number) => tokens[index]?.[0] ?? "";
  const asksComparison = /\b(?:compar\w*|versus|vs|fata de)\b/.test(text);
  const scopeAt = (index: number) => names.find(name => name.start === tokens[index]?.index);
  const after = (name: NamedScope) => tokens.findIndex(token => token.index >= name.end);
  const unknown = (index: number) => {
    if (["un", "o", "alt", "alta", "alte"].includes(word(index)) && !scopeAt(index)) index++;
    const target = word(index);
    if (!target) return true;
    if (areaIntroducers.has(target)) return false;
    const named = scopeAt(index);
    if (named) return after(named) !== -1 && !scopeBoundary.test(word(after(named)));
    if (/^(?:locati\w*|zon\w*|divizi\w*)$/.test(target)) {
      return !scopeAt(index + 1) && !/^(?:mea|mele|noastra|noastre|curenta|responsabila|taskului|cererii|proprii)$/.test(word(index + 1));
    }
    return !neutralTargets.has(target) && !nonScopeTopic.test(target) && !calendarTarget.test(target);
  };

  if (tokens.some((_, index) => areaIntroducers.has(word(index)) &&
    !(word(index - 1) === "de" && word(index) === "la" && word(index + 1) === "zero") &&
    (word(index - 1) === "nu" || unknown(index + 1)))) return true;
  if (tokens.some((_, index) => word(index) === "exceptia" || word(index - 1) !== "cel" && word(index) === "mai" && word(index + 1) === "putin" ||
    word(index) === "fara" && (scopeAt(index + 1) || unknown(index + 1) && word(index + 1) !== "data"))) return true;
  if (names.some(name => {
    const separator = after(name);
    if (separator < 0) return false;
    if (["si", "sau", "versus", "vs"].includes(word(separator)) || asksComparison && word(separator) === "cu") {
      return unknown(separator + 1);
    }
    return word(separator) === "fata" && word(separator + 1) === "de" && unknown(separator + 2);
  })) return true;

  // With a continuation in hand, a bare narrowing prompt still needs a resolvable target.
  let start = 0;
  while (["dar", "si", "iar", "doar", "numai", "exclusiv", "exact", "tocmai"].includes(word(start))) start++;
  return continuation && start > 0 && !/^(?:fara|pastreaza|restrange|extinde|poti|detaliaza|compara|comparati)$/.test(word(start)) && unknown(start);
}


@Injectable()
export class OperationalData {
  constructor(
    private readonly repository: WorkRequestsRepository,
    private readonly requests: WorkRequestsService,
    private readonly attention: TaskAttentionService,
    private readonly inbox: AttentionOverviewService,
    @Optional() @Inject(AI_HELP_HOSTED_SYNTHETIC_EVIDENCE) private readonly hostedEvidence?: HostedSyntheticEvidence,
  ) {}

  async selectLocal(principal: AuthPrincipal, question: string, continuation = false, taskReference = false) {
    const words = (value: string) => selectorWords(value).join(" ");
    const text = " " + words(question) + " ";
    const catalog = await this.repository.listTaskFilterCatalog(principal.userId);
    const named = (choices: Choices, marker: RegExp) => {
      const candidates = choices.flatMap(choice => {
        const name = words(choice.name);
        if (name.length < 2) return [];
        const offsets = [...text.matchAll(new RegExp("(?<= )" + name + "(?= )", "g"))];
        return offsets.map(match => ({ ...choice, start: match.index, end: match.index + name.length }));
      }).sort((a, b) => a.start - b.start || b.end - a.end);
      const matches: typeof candidates = [];
      let ambiguous = false;
      for (const candidate of candidates) {
        const previous = matches.at(-1);
        if (!previous || candidate.start >= previous.end) matches.push(candidate);
        else if (candidate.start === previous.start && candidate.end === previous.end && candidate.id !== previous.id) ambiguous = true;
      }

      const unresolved = [...text.matchAll(marker)].some(match => {
        const end = match.index + match[0].length;
        const choice = matches.find(item => item.start === end || item.start >= match.index && item.start < end && item.end > end);
        return !choice || text.slice(choice.end).trim().length > 0 && !scopeBoundary.test(text.slice(choice.end).trimStart().split(" ", 1)[0]!);
      });
      const unresolvedComparison = matches.some(choice => {
        const after = text.slice(choice.end).trimStart();
        const connector = /^(?:versus|vs|fata de) +/.exec(after);
        if (!connector) return false;
        const target = after.slice(connector[0].length);
        const start = text.length - target.length;
        return !matches.some(item => item.start === start) && ![...target.matchAll(marker)].some(match => match.index === 0) &&
          !/^(?:perioada|intervalul|luna|saptamana|ultim\w*|azi|astazi|20\d{2})\b/.test(target);
      });
      return { values: [...new Map(matches.map(item => [item.id, item])).values()], spans: matches, unresolved: ambiguous || unresolved || unresolvedComparison };
    };
    const locations = named(catalog.locations.filter(item => principal.locationIds.includes(item.id)),
      /\b(?:(?:in|din|la|pentru) locati(?:a|e|ile)|locatia|(?:in|din|la) zona) (?!(?:mea|noastra|curenta|taskului|cererii|care|cu|necesit\w*)\b)/g);
    const divisions = named(catalog.divisions,
      /\b(?:(?:in|din|la|pentru) divizi(?:a|e|ile)|divizia) (?!(?:mea|noastra|curenta|responsabila|taskului|care|cu|necesit\w*)\b)/g);
    const conflictingName = locations.spans.some(location => divisions.spans.some(division =>
      location.start === division.start && location.end === division.end));
    const references = operationalRequestReferences(question);
    const subject = references[0] ?? null;
    const namedReference = /\b(?:sesizar\w*|cerer\w*)\s+(?:(?:nr|numaru\w*|cod(?:ul)?|id(?:ul)?)\b|\d+\b)/.test(text);
    const referenceVisible = !subject || (await this.requests.list(principal, 2, { locations: principal.locationIds, subject })).length === 1;
    const referenceSpans = subject && referenceVisible
      ? [...text.matchAll(new RegExp("(?<= )" + words(subject) + "(?= )", "g"))]
        .map(match => ({ start: match.index, end: match.index + match[0].length })) : [];
    const unresolvedScope = unresolvedArea(text, [...locations.spans, ...divisions.spans, ...referenceSpans], continuation);
    const namesPerson = /\b(?:atribuit\w*|repartizat\w*)\s+(?:lui|catre)\s+|\btaskur\w*\s+(?:(?:ale|de)\s+)?lui\s+|\bexecutantul\s+(?:este\s+|numit\s+)/.test(text);
    const dates = question.match(/\b\d{4}-\d{2}-\d{2}\b/g) ?? [];
    const validDates = dates.length === 2 && dates.every(value => {
      const time = Date.parse(value);
      return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
    }) && dates[0]! <= dates[1]!;
    const tooMany = locations.values.length === 2 && divisions.values.length === 2 ||
      [locations.values, divisions.values].some(values => values.length > 2 ||
        values.length === 2 && !taskReference && !/\b(?:compar\w*|vs|versus|fata de)\b/.test(text));
    const scopeLabels = [...locations.values, ...divisions.values].map(item => item.name);
    const scopeUnresolved = locations.unresolved || divisions.unresolved || conflictingName || unresolvedScope || tooMany;
    return { location: locations.values[0]?.id ?? null, division: divisions.values[0]?.id ?? null,
      ...(scopeLabels.length ? { scopeLabels } : {}),
      secondLocation: locations.values[1]?.id ?? null, secondDivision: divisions.values[1]?.id ?? null,
      ...(scopeUnresolved ? { scopeUnresolved } : {}),
      needsClarification: namesPerson || scopeUnresolved ||
        references.length > 1 || namedReference && !subject || !referenceVisible || dates.length !== 0 && !validDates,
      subject, from: validDates ? dates[0]! : null, to: validDates ? dates[1]! : null };
  }
  async read(principal: AuthPrincipal, filters: AiOperationalFilters, asOf: Date, periodAsOf = asOf,
    taskSelection?: OperationalTaskSelection): Promise<OperationalRead> {
    if (taskSelection && (filters.view !== "tasks" || !taskSelection.ids.length || taskSelection.ids.length > previewLimit)) {
      throw new OperationalReadError("unsupported");
    }
    if (filters.compare || filters.compareWith || filters.reportDomain || filters.view === "report") throw new OperationalReadError("unsupported");
    const periods = operationalPeriods(filters, periodAsOf);
    if (!periods) throw new OperationalReadError("unsupported");
    const period = periods[0];
    const catalog = await this.repository.listTaskFilterCatalog(principal.userId);
    const locations = catalog.locations.filter(location => principal.locationIds.includes(location.id));
    const location = selected(locations, filters.location);
    const division = selected(catalog.divisions, filters.division);
    const locationLabels = new Map(locations.map(item => [item.id, operationalLabel(item.name)]));
    const divisionLabels = new Map(catalog.divisions.map(item => [item.id, operationalLabel(item.name)]));
    const scoped = locations.filter(item => !location || item.id === location);
    const locationWindow = { locations: scoped.map(item => item.id) };
    const periodWindow = period ? { from: period.from, until: period.observedUntil ?? period.until } : {};
    const locationName = (id: string) => locationLabels.get(id) ?? "—";
    const divisionName = (id: string | null | undefined) => id ? (divisionLabels.get(id) ?? "—") : "Neatribuită";
    const result = (title: string, source: AiOperationalResult["sources"][number]): AiOperationalResult => ({
      title, sources: [source], asOf: asOf.toISOString(), timezone: operationalTimezone, filters, periods, ...(periods.length ? { periodAsOf: periodAsOf.toISOString() } : {}),
      locations: scoped.slice(0, 20).map(item => operationalLabel(item.name)), facts: [], tables: [], limits: [],
    });

    if (filters.view === "attention") {
      const group = filters.group === "location" || filters.group === "division" ? filters.group : null;
      if (filters.assignee && filters.assignee !== "me" || filters.subject || filters.requestKind && filters.requestKind !== "all" ||
          filters.state && filters.state !== "all" || filters.withinState || filters.group && filters.group !== "none" && !group ||
          filters.period && !["today", "any"].includes(filters.period)) throw new OperationalReadError("unsupported");
      const focused = filters.attentionFacets;
      const scopedTasks = !!(group || location || division || filters.assignee);
      const taskFacets = focused?.filter(facet => facet !== "requests") ?? [];
      const data = result("Priorități operaționale", "tasks");
      data.periods = []; // Current conditions and today's due dates, rather than a creation-date cohort.
      delete data.periodAsOf;
      if (!scoped.length) {
        data.limits.push("Contul nu are locații active autorizate pentru analiză.");
        return finishOperationalRead(data, []);
      }
      const manager = principal.roles.some(role => workManagers.some(allowed => allowed === role));
      const personal = !manager || filters.assignee === "me";
      const assignee = personal ? principal.userId : undefined;
      const taskWindow = { ...locationWindow, ...(division ? { division } : {}), ...(assignee ? { assignee } : {}) };
      // A focused summary can mark one source unavailable and still verify the others.
      const allowPartial = <T>(read: Promise<T>) => focused ? read.catch(() => null) : read;
      const taskRows = !focused || taskFacets.length ? allowPartial(this.repository.listReadableTasks(principal,
        undefined, readLimit + 1, { ...taskWindow, statuses: [...taskOpen] }).then(limited)) : null;
      const requestRows = focused || scopedTasks ? [] :
        this.requests.list(principal, readLimit + 1, { ...locationWindow, statuses: unresolvedRequests });
      const needsInbox = focused ? focused.includes("requests") && !division : !scopedTasks;
      const inboxRead = needsInbox ? allowPartial(focused
        ? this.inbox.overview(principal, false, false, false, false, true, readLimit, locationWindow)
        : this.inbox.overview(principal, false, false, false, false, true, readLimit)) : null;
      const needsWorkload = manager && (focused ? taskFacets.length > 0 : !scopedTasks);
      const workloadRead = needsWorkload ? allowPartial(this.attention.workload(principal, {
        maxVisible: readLimit, time: asOf.getTime(), ...(focused ? { window: taskWindow } : {}),
      }).then(limited)) : [];
      const [rawTasks, rawRequests, overview, workload] = await Promise.all([taskRows, requestRows, inboxRead, workloadRead]);
      const tasks = limited(rawTasks ?? []).filter(task => locationLabels.has(task.locationId) && (!location || task.locationId === location) &&
        (!division || task.responsibleDivisionId === division) && (!personal || task.assigneeId === principal.userId) &&
        taskOpen.has(task.status));
      const requests = limited(rawRequests).filter(item => locationLabels.has(item.locationId) && requestOperationalFlags(item).unresolved);
      const time = asOf.getTime();
      const today = operationalPeriods({ ...filters, period: "today" }, asOf)![0]!;
      const dueToday = tasks.filter(task => taskOperationalFlags(task, time).upcoming && inOperationalPeriod(task.dueAt, today));
      const workloadVisible = limited(workload ?? []).filter(item => locationLabels.has(item.task.locationId) &&
        (!location || item.task.locationId === location) && (!division || item.task.responsibleDivisionId === division) &&
        (!personal || item.task.assigneeId === principal.userId));
      const todayIds = new Set(dueToday.map(task => task.id));
      const analysis = group ? { attention: groupAttention(tasks, group, group === "location" ? locationLabels : divisionLabels,
        locationName, time, todayIds) } : undefined;
      if (analysis?.attention.length) {
        data.tables.push({
          title: "Semnale de atenție", columns: [group === "location" ? "Locație" : "Divizie", "Termen trecut", "Blocaje", "Scadente azi"],
          rows: analysis.attention.slice(0, previewLimit).map(entry => ({
            cells: [entry.label, String(entry.pastDue), String(entry.blocked), String(entry.dueToday)],
          })),
        });
        if (analysis.attention.length > previewLimit) data.limits.push("Tabelul afișează primele 10 grupuri după semnalele de atenție.");
      }
      if (focused) {
        const selections: OperationalTaskSelection[] = [];
        const details = (task: TaskDto) => taskDetail(task, time, locationName(task.locationId), divisionName(task.responsibleDivisionId));
        const titles = { overdue: "Taskuri cu termen depășit", blocked: "Taskuri blocate", unacknowledged: "Taskuri nepreluate" };
        const involved = new Set<string>();
        for (const facet of taskFacets) {
          const matches = tasks.filter(task => taskOperationalFlags(task, time)[facet]).sort(taskDeadlineOrder);
          data.facts.push(metric(facet, titles[facet], rawTasks ? matches.length : null));
          for (const task of matches) involved.add(task.id);
          const visible = matches.slice(0, previewLimit);
          if (visible.length) {
            data.tables.push(taskTable(titles[facet], visible.map(details)));
            selections.push({ facet, ids: visible.map(task => task.id) });
          }
          if (matches.length > previewLimit) data.limits.push(titles[facet] + " · sunt afișate " + previewLimit + " din " + matches.length + ".");
        }
        if (taskFacets.length > 1) data.facts.push(metric("attention_tasks", "Taskuri distincte cu semnalele cerute", rawTasks ? involved.size : null));
        const actions = new Set(overview?.entries.filter(entry => entry.kind === "decision" && entry.action).map(entry => entry.id));
        if (focused.includes("requests")) {
          data.facts.push(metric("request_actions", "Cereri și decizii care necesită acțiune în Inbox", overview ? actions.size : null));
          if (overview) data.sources.push("inbox");
          else if (division) data.limits.push("Cererile și deciziile din Inbox nu au putut fi verificate pentru o singură divizie.");
        }
        if (manager && taskFacets.length) {
          data.facts.push(metric("workload_actions", "Taskuri distincte cu semnale Workload", workload ?
            new Set(workloadVisible.map(item => item.task.id)).size : null));
          if (workload) data.sources.push("workload");
          else data.limits.push("Semnalele Workload nu au putut fi verificate.");
        }
        if (taskFacets.length) data.limits.push("Indicatorul Termen depășit privește taskurile active neblocate. Un task blocat poate avea și un termen în trecut.");
        if (taskFacets.length > 1) data.limits.push("Fiecare task este numărat o singură dată în totalul distinct al semnalelor cerute.");
        const references = recommendTasks(tasks, time, locationName);
        return { ...finishOperationalRead(data, [
          tasks.map(task => [task.id, task.status, task.dueAt, task.acknowledgedAt]).sort(),
          [...actions].sort(), workloadVisible.map(item => [item.task.id, item.reasons]).sort(),
        ], {}, undefined, references, undefined, analysis), selections };
      }
      const priority = (task: TaskDto) => taskOperationalFlags(task, time).pastDeadline || task.status === "BLOCKED" ? 0
        : todayIds.has(task.id) ? 1 : task.status === "ASSIGNED" ? 2 : 3;
      const taskDetails = [...tasks].sort((a, b) => priority(a) - priority(b) || taskDeadlineOrder(a, b))
        .slice(0, previewLimit).map(task => taskDetail(task, time, locationName(task.locationId), divisionName(task.responsibleDivisionId)));
      if (taskDetails.length) data.tables.push(taskTable("Taskuri de urmărit", taskDetails));
      if (tasks.length > previewLimit) data.limits.push("Tabelul detaliat afișează primele 10 taskuri din selecție.");
      data.facts.push(...taskFacts(tasks, time, new Map()), metric("due_today", "Termene rămase pentru astăzi", dueToday.length));
      if (overview) {
        data.facts.push(metric("inbox_actions", "Situații distincte care necesită acțiune", overview.actionCount),
          metric("pending_requests", "Cereri nerezolvate", requests.length));
        if (manager) {
          data.facts.push(metric("workload_actions", "Taskuri distincte cu semnale Workload", workloadVisible.length));
          data.sources.push("workload");
        }
        data.sources.push("inbox", "requests");
        data.limits.push("Blocajele, termenele și semnalele Inbox sau Workload se pot suprapune. Termenele de astăzi pornesc de la momentul consultării.");
      } else {
        data.limits.push("Analiza include taskurile active vizibile. Termenele trecute pot include și taskuri blocate. Semnalele se pot suprapune.");
      }
      const references = recommendTasks(tasks, time, locationName);
      const due = [...dueToday].sort((a, b) => a.dueAt!.localeCompare(b.dueAt!))[0];
      if (due) references.due_today = taskReference(due, locationName(due.locationId));
      const pending = recentFirst(requests).at(-1);
      if (pending) references.pending_requests = { label: ([code(pending.code), locationName(pending.locationId)].join(" · ")).slice(0, 100),
        destination: { route: "requests", id: pending.id } };
      return finishOperationalRead(data, [
        tasks.map(task => [task.id, task.status, task.dueAt, task.acknowledgedAt]).sort(),
        requests.map(item => [item.id, item.status]).sort(),
        overview?.taskActions.map(item => item.task.id).sort() ?? [], overview?.entries.map(item => [item.id, item.action]).sort() ?? [],
        workloadVisible.map(item => [item.task.id, item.reasons]).sort(),
      ], {}, undefined, references, taskDetails, analysis);
    }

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
      const overview = await this.inbox.overview(principal, false, false, false, false, true, readLimit);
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
      const byDue = filters.state === "upcoming" || filters.state === "overdue" || filters.activePastDeadline === true;
      const blockedPastDeadline = filtersBlockedPastDeadline(filters);
      const selection = filters.activePastDeadline ? [...taskOpen] : taskStatusSelection(filters.state, filters.withinState, blockedPastDeadline);
      const window: OperationalReadWindow = { ...locationWindow, ...periodWindow,
        ...(byDue ? { dateField: "due" as const } : {}), ...(division ? { division } : {}),
        ...(filters.assignee === "me" ? { assignee: principal.userId } : {}),
        ...(selection ? { statuses: selection } : {}),
        ...(filters.activePastDeadline || blockedPastDeadline || filters.state === "overdue" || filters.withinState === "overdue" ? { dueBefore: asOf.toISOString() } : {}),
        ...(filters.state === "upcoming" || filters.withinState === "upcoming" ? { dueAfter: asOf.toISOString() } : {}),
      };
      const workload = workloadView ? limited(await this.attention.workload(principal, { maxVisible: readLimit, time: asOf.getTime(), window })) : null;
      const reasons = new Map(workload?.map(item => [item.task.id, item.reasons]));
      const cohort = !taskSelection && !workloadView && this.hostedEvidence?.needsOperationalCohort(filters, periods, asOf)
        ? await this.repository.readAssistantTaskCohort(principal, readLimit + 1, window) : undefined;
      const readable = workload?.map(item => item.task) ?? limited(cohort?.tasks ??
        await (taskSelection ? this.repository.listReadableTasks(principal, undefined, taskSelection.ids.length, window, taskSelection.ids)
          : this.repository.listReadableTasks(principal, undefined, readLimit + 1, window)));
      const rows = readable.filter(task => locationLabels.has(task.locationId));
      const visibleAssignees = [...new Map(rows.map(task => [task.assigneeId, { id: task.assigneeId, name: task.assigneeName }])).values()];
      const assignee = filters.assignee === "me" ? principal.userId : selected(visibleAssignees, filters.assignee);
      const limitedRows = filterColumns(rows, location, period, byDue ? row => row.dueAt : undefined);
      const fixedIds = taskSelection && new Set(taskSelection.ids);
      const matches = limitedRows.filter(task => {
        if (division && task.responsibleDivisionId !== division || assignee && task.assigneeId !== assignee) return false;
        if (fixedIds) return fixedIds.has(task.id);
        const flags = taskOperationalFlags(task, asOf.getTime());
        if (filters.activePastDeadline) return flags.outstanding && flags.pastDeadline;
        // The compound selection checks the elapsed deadline on blocked tasks; the overdue metric keeps its definition.
        return blockedPastDeadline ? flags.blocked && flags.pastDeadline :
          withState(filters.state, flags) && withState(filters.withinState, flags);
      });
      if (fixedIds && new Set(matches.map(task => task.id)).size !== fixedIds.size) throw new OperationalReadError("unavailable");
      const found = filters.taskOrder || taskSelection ? matches.sort(taskDeadlineOrder) : recentFirst(matches);
      const data = result(workloadView ? "Workload · situații care necesită intervenție" : "Taskuri", workloadView ? "workload" : "tasks");
      if (taskSelection) {
        data.title = "Taskuri din selecția anterioară";
        data.locations = [...new Set(found.map(task => locationName(task.locationId)))];
      }
      data.facts.push(metric("total", workloadView ? "Taskuri distincte cu semnale Workload" : "Taskuri selectate", found.length),
        ...taskFacts(found, asOf.getTime(), reasons));
      if (cohort?.complete) data.facts.push(metric("resolved_tasks", "Taskuri rezolvate",
        found.filter(task => task.status === "RESOLVED").length));
      const taskDetails = found.slice(0, previewLimit).map(task => taskDetail(task, asOf.getTime(),
        locationName(task.locationId), divisionName(task.responsibleDivisionId)));
      data.tables.push(taskTable("Taskuri vizibile", taskDetails));
      let breakdown: OperationalBreakdown | undefined;
      let analysis: OperationalAnalysis | undefined;
      if (filters.group && filters.group !== "none") {
        const key = filters.group === "location" ? (task: TaskDto) => task.locationId
          : filters.group === "division" ? (task: TaskDto) => task.responsibleDivisionId ?? ""
            : (task: TaskDto) => task.status;
        const label = filters.group === "location" ? locationName : filters.group === "division" ? divisionName : (value: string) => value;
        const grouped = groupedRows(found, key, label, "tasks", filters.group, locationLabels.keys());
        data.tables.push(grouped.table);
        breakdown = grouped.breakdown;
        if (filters.group === "location" || filters.group === "division") {
          const totals = new Map<string, { label: string; total: number; overdue: number; blocked: number }>();
          for (const task of found) {
            const id = key(task);
            const summary = totals.get(id) ?? { label: label(id), total: 0, overdue: 0, blocked: 0 };
            const flags = taskOperationalFlags(task, asOf.getTime());
            summary.total++;
            if (flags.overdue) summary.overdue++;
            if (flags.blocked) summary.blocked++;
            totals.set(id, summary);
          }
          analysis = { risks: [...totals.values()] };
        }
      }
      data.limits.push(filters.activePastDeadline
        ? "Selecția include taskuri active cu termen în trecut, inclusiv blocaje. Indicatorul Termen depășit numără taskurile active neblocate."
        : blockedPastDeadline ? "Selecția include taskurile blocate cu termen strict anterior consultării. Indicatorul general «Termen depășit» numără taskurile active neblocate."
        : "Termenul depășit privește taskurile active neblocate. Un blocaj poate avea și un termen în trecut.");
      if (workloadView) data.limits.push("Motivele Workload se pot suprapune. Fiecare task contribuie o singură dată la total.");
      if (period) data.limits.push(byDue ? "Axa perioadei este termenul taskului." : "Axa perioadei este data creării.");
      if (found.length > previewLimit) data.limits.push("Tabelul afișează primele 10 taskuri din selecția numărată.");
      // Canonical row IDs and decisions stay in process and prove the same current set on recheck.
      const read = finishOperationalRead(data, found.map(task => [task.id, task.status, task.dueAt, task.assigneeId,
        task.locationId, task.responsibleDivisionId, reasons.get(task.id)]), {}, breakdown && [breakdown],
        recommendTasks(found, asOf.getTime(), locationName), taskDetails, analysis);
      if (taskSelection) return { ...read, taskSelection };
      if (taskDetails.length) {
        const facet = filters.state === "blocked" && !blockedPastDeadline ? "blocked"
          : filters.state === "unacknowledged" ? "unacknowledged"
          : byDue && filters.state !== "upcoming" || blockedPastDeadline ? "overdue" : "tasks";
        read.selections = [{ facet, ids: taskDetails.map(task => task.id) }];
      }
      const attested = this.hostedEvidence?.admitTaskRead(read, found) ?? read;
      if (attested !== read || !cohort?.complete || found.length !== cohort.tasks.length) return attested;
      return this.hostedEvidence?.admitOperationalRead(read, [{
        subject: "tasks", complete: true, cohorts: [found.map(task => ({
          contributor: task.assigneeId, location: task.locationId, status: task.status,
        }))],
      }]) ?? read;
    }

    const decisions = filters.view === "decisions";
    if (division || filters.assignee && (!decisions || filters.assignee !== "me") || filters.group === "division") {
      throw new OperationalReadError("unsupported");
    }
    const detail = filters.view === "request";
    const kind = decisions ? "APPROVAL_REQUEST" : filters.requestKind === "all" ? null : filters.requestKind;
    const statuses = requestStatusSelection(filters.state, filters.withinState, decisions);
    const window: OperationalReadWindow = { ...locationWindow, ...periodWindow,
      ...(kind ? { kind } : {}), ...(statuses ? { statuses } : {}),
      ...(detail && filters.subject ? { subject: filters.subject } : {}), ...(decisions ? { decisionsOnly: true } : {}),
    };
    const requests = limited(decisions ? await this.requests.listInbox(principal, true, readLimit, window)
      : await this.requests.list(principal, readLimit + 1, window));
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
    let breakdown: OperationalBreakdown | undefined;
    if (filters.group === "location" || filters.group === "status") {
      const byLocation = filters.group === "location";
      const grouped = groupedRows(matching, item => byLocation ? item.locationId : item.status,
        value => byLocation ? locationName(value) : value, "requests", filters.group, locationLabels.keys());
      data.tables.push(grouped.table);
      breakdown = grouped.breakdown;
    }
    if (period) data.limits.push("Axa perioadei este data creării.");
    if (matching.length > previewLimit) data.limits.push("Tabelul afișează primele 10 cereri din selecția numărată.");
    return finishOperationalRead(data, [matching.map(item => [item.id, item.kind, item.status, item.updatedAt, item.locationId, item.sourceTaskId]),
      relatedTask && [relatedTask.id, relatedTask.status, relatedTask.dueAt]], {}, breakdown && [breakdown]);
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
