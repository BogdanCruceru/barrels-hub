import { createHash } from "node:crypto";
import { aiOperationalFiltersSchema, type AiOperationalFilters, type AiOperationalResult, type AuthPrincipal,
  type TaskDto } from "@barrels/contracts";
import { Injectable, NotFoundException } from "@nestjs/common";
import { TaskTimelineService } from "../work-requests/task-timeline.service";
import { WorkRequestsRepository } from "../work-requests/work-requests.repository";
import { WorkRequestsService } from "../work-requests/work-requests.service";
import { metric, OperationalData, OperationalReadError, taskOperationalFlags, type OperationalTaskSelection } from "./operational-data";
import { OperationalReporting } from "./operational-reporting";

type Table = AiOperationalResult["tables"][number];
type Route = AiOperationalResult["sources"][number];
export type SemanticTarget = { route: "tasks" | "requests"; id: string };
export type SemanticDetail = "details" | "history" | "conversation";
export type SemanticPlan =
  | { kind: "read"; asOf: string; filters: AiOperationalFilters; exclude?: string[]; selection?: OperationalTaskSelection }
  | { kind: "details"; asOf: string; targets: SemanticTarget[]; detail: SemanticDetail; taskCode?: string };

export type SemanticRow = {
  ref: string; title: string; fields: Record<string, unknown>; target?: SemanticTarget;
};
export type SemanticEvidence = {
  plan: SemanticPlan; proof: string; result: AiOperationalResult; rows: SemanticRow[]; locations: string[];
  selections: OperationalTaskSelection[];
  projectionRows?: SemanticRow[];
};

const labelledSecret = /\b(?:parol[aă]|password|passphrase|pin|otp|api[ _-]?key|cheie[ _-]?(?:secret[aă]|api)|access[ _-]?token|token|secret)["']?[ \t]*(?:(?:este|is)\b[ \t]*|[:=][ \t]*)(?:"(?:\\.|[^"\\\r\n])*(?:"|$)|'(?:\\.|[^'\\\r\n])*(?:'|$)|[^\s,;]+)/gim;

// Data-plane filtering. Ordinary titles, names, dates, and technical terminology remain useful.
export function semanticText(value: string | null | undefined, limit: number): string {
  return (value ?? "")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u206f]/g, "")
    .replace(/https?:\/\/\S+|\b(?:postgresql?|mysql|redis|amqps?|mongodb(?:\+srv)?)\s*:\s*\/\/\S+/gi, "[adresă omisă]")
    .replace(/-----BEGIN [^-]+-----[\s\S]*?(?:-----END [^-]+-----|$)/gi, "[secret omis]")
    .replace(/\b[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\b/gi, "[identificator omis]")
    .replace(labelledSecret, "[secret omis]")
    .replace(/\b(?:PIN|OTP)\s+\d{3,12}\b/gi, "[secret omis]")
    .replace(/\b(?:parol[aă]|password|passphrase|api[ _-]?key|cheie[ _-]?(?:secret[aă]|api)|access[ _-]?token|token)\s+(?=[^\s,;]*[\d_+=/!@#.$%&*?-])[^\s,;]{4,}/giu, "[secret omis]")
    .replace(/\b(?:sk-[a-z0-9_-]{8,}|(?:AKIA|ASIA)[A-Z0-9]{16}|gh[pousr]_[a-z0-9]{12,}|eyJ[a-z0-9_-]+\.[a-z0-9_-]+\.[a-z0-9_-]+)\b/gi, "[secret omis]")
    .replace(/\bbearer\s+\S+/gi, "[secret omis]")
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b[1-8]\d{12}\b|(?:\+40|0040|0)[ .-]?7(?:[ .-]?\d){8}\b/gi, "[date de contact omise]")
    .replace(/[^\r\n.!?]*(?:\b(?:diagnostic(?:ul)? medical|date medicale|dosar medical|afecțiune medicală|sarcin[aă] medical[aă]|orientare sexual[aă]|date biometrice|apartenen[tț][aă] sindical[aă]))(?!\p{L})[^\r\n.!?]*/giu, "[segment sensibil omis]")
    .replace(/\s+/g, " ").trim().slice(0, limit);
}

const visibleLimit = 10;
const safeCode = (value: string) => /^[A-Za-z0-9-]{1,60}$/.test(value) && semanticText(value, 60) === value ? value : "";
const safeDate = (value?: string) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : undefined;
const targetFor = (view: AiOperationalFilters["view"], destination?: Table["rows"][number]["destination"]): SemanticTarget | undefined => {
  const route = destination?.route === "inbox" && view === "decisions" ? "requests" : destination?.route;
  return destination?.id && (route === "tasks" || route === "requests") ? { route, id: destination.id } : undefined;
};

export function semanticFilters(value: Partial<AiOperationalFilters>) {
  return aiOperationalFiltersSchema.parse({
    view: "tasks", state: null, withinState: null, period: null, from: null, to: null, location: null, division: null,
    assignee: null, requestKind: null, subject: null, group: null, compare: null, reportDomain: null, compareWith: null,
    reset: false, ...value,
  });
}

function taskFields(task: TaskDto, asOf: Date) {
  const ms = asOf.getTime() - Date.parse(task.dueAt ?? "");
  const overdueMinutes = taskOperationalFlags(task, asOf.getTime()).outstanding && ms > 0 ? Math.floor(ms / 60_000) : null;
  return {
    code: safeCode(task.code), title: semanticText(task.title, 100), status: task.status,
    location: semanticText(task.locationName, 100), division: semanticText(task.responsibleDivisionName, 100),
    responsible: semanticText(task.assigneeName, 100), dueAt: safeDate(task.dueAt),
    overdueMinutes, overdueHours: overdueMinutes === null ? null : Math.floor(overdueMinutes / 60),
    blockReason: semanticText(task.blockReason, 160), resolution: semanticText(task.resolutionNotes, 160),
    verification: semanticText(task.verificationNote, 130),
  };
}

function safeTable(table: Table): Table {
  return {
    ...table,
    title: semanticText(table.title, 120),
    columns: table.columns.map(label => semanticText(label, 80)),
    rows: table.rows.slice(0, visibleLimit).map(row => ({ ...row, cells: row.cells.map(cell => semanticText(cell, 240) || "—") })),
  };
}

function groupPatterns(tasks: readonly TaskDto[]) {
  // IDs are for equality in the backend. The wire sees only the approved label and the exact tally.
  const share = (key: (task: TaskDto) => string, name: (task: TaskDto) => string) => {
    const groups = new Map<string, { label: string; count: number }>();
    for (const task of tasks) {
      const id = key(task);
      const group = groups.get(id) ?? { label: name(task), count: 0 };
      group.count++;
      groups.set(id, group);
    }
    return [...groups.values()];
  };
  return {
    total: tasks.length,
    assignees: share(task => task.assigneeId, task => semanticText(task.assigneeName, 100)),
    divisions: share(task => task.responsibleDivisionId ?? "", task => semanticText(task.responsibleDivisionName ?? "Neatribuită", 100)),
    states: share(task => task.status, task => task.status),
    locations: share(task => task.locationId, task => semanticText(task.locationName, 100)),
  };
}

@Injectable()
export class SemanticReads {
  constructor(private readonly data: OperationalData, private readonly reporting: OperationalReporting,
    private readonly repository: WorkRequestsRepository, private readonly requests: WorkRequestsService,
    private readonly timeline: TaskTimelineService) {}

  async read(principal: AuthPrincipal, plan: SemanticPlan, reports: boolean): Promise<SemanticEvidence> {
    const asOf = new Date(plan.asOf);
    if (plan.kind === "details") return this.details(principal, plan, asOf);
    const actor = plan.exclude?.length
      ? { ...principal, locationIds: principal.locationIds.filter(id => !plan.exclude!.includes(id)) } : principal;
    if (plan.filters.view === "scopes" && plan.filters.subject === "assignable_people") return this.people(actor, plan);
    if (plan.filters.view === "report" && !reports) throw new OperationalReadError("unavailable");
    const read = plan.filters.view === "report" ? await this.reporting.read(actor, plan.filters, asOf)
      : await this.data.read(actor, plan.filters, asOf, asOf, plan.selection);
    const result = {
      ...read.result,
      locations: read.result.locations.map(label => semanticText(label, 100)),
      periods: read.result.periods.map(period => ({ ...period, label: semanticText(period.label, 80) })),
      facts: read.result.facts.filter(fact => fact.id !== "inbox_unread").map(fact => ({ ...fact, label: semanticText(fact.label, 140) })),
      limits: read.result.limits.map(label => semanticText(label, 240)),
      tables: read.result.tables.map(safeTable),
    };
    const totalRows = result.tables.reduce((total, table) => total + table.rows.length, 0);
    if (totalRows > visibleLimit && result.limits.length < 12) result.limits.push("Contextul GPT include cel mult 10 rânduri din această citire.");
    const displayedRows = result.tables.flatMap(table => table.rows.map(row => ({ table, row }))).slice(0, visibleLimit);
    const mapped = displayedRows.flatMap(({ row }) => {
      const target = targetFor(result.filters.view, row.destination);
      return target ? [target] : [];
    });
    const ids = [...new Set(mapped.filter(target => target.route === "tasks").map(target => target.id))];
    const tasks = ids.length ? await this.repository.listReadableTasks(actor, undefined, ids.length,
      { locations: actor.locationIds }, ids) : [];
    if (tasks.length !== ids.length || tasks.some(task => !actor.locationIds.includes(task.locationId))) throw new OperationalReadError("unavailable");
    const taskById = new Map(tasks.map(task => [task.id, task]));
    const rows: SemanticRow[] = displayedRows.map(({ table, row }, i) => {
      const target = targetFor(result.filters.view, row.destination);
      const task = target?.route === "tasks" ? taskById.get(target.id) : undefined;
      const fields = task ? { ...taskFields(task, asOf), description: semanticText(task.description, 170),
        table: table.title, delay: row.cells[7] } : { table: table.title, columns: table.columns, cells: row.cells };
      return { ref: "R" + (i + 1), title: task ? semanticText(task.title, 100) : row.cells[0]!, fields, target };
    });
    if (tasks.length) {
      rows.push({ ref: "G", title: "Distribuția exactă a rândurilor prezentate", fields: groupPatterns(tasks) });
    }
    const locations = [...new Set(tasks.map(task => task.locationId).concat(
      actor.locationIds.length === 1 ? actor.locationIds : [],
    ))].sort();
    const selections: OperationalTaskSelection[] = [];
    const include = (facet: OperationalTaskSelection["facet"], selected: TaskDto[], fact: string) => {
      if (selected.length && result.facts.find(item => item.id === fact)?.value === selected.length) {
        selections.push({ facet, ids: selected.map(task => task.id).sort() });
      }
    };
    include("tasks", tasks, plan.filters.view === "attention" ? "outstanding" : "total");
    for (const facet of ["overdue", "blocked", "unacknowledged"] as const) {
      include(facet, tasks.filter(task => taskOperationalFlags(task, asOf.getTime())[facet]), facet);
    }
    const evidence = this.finish(plan, result, rows, locations, selections, read.proof);
    if (!plan.filters.group || plan.filters.group === "none" || !read.breakdowns?.length) return evidence;

    // Canonical groups cover the authorized selection, even when individual results are only previews.
    // Keep individual references stable for receipts and tool follow-ups.
    const groups = read.breakdowns.flatMap(breakdown => breakdown.groups.map(group => ({ breakdown, group })));
    const aggregates = groups.slice(0, visibleLimit).map(({ breakdown, group }, i) => {
      const title = semanticText(group.label, 100);
      return {
        ref: "G" + (i + 1), title,
        fields: { subject: breakdown.subject, dimension: breakdown.dimension, group: title, count: group.count,
          previousCount: group.prior, complete: breakdown.complete && groups.length <= visibleLimit },
      };
    });
    return { ...evidence, projectionRows: [...aggregates, ...rows.filter(row => row.target)].slice(0, visibleLimit) };
  }

  private async people(principal: AuthPrincipal, plan: Extract<SemanticPlan, { kind: "read" }>) {
    const { filters, asOf } = plan;
    if (!filters.location || filters.division || filters.state || filters.assignee || filters.group || filters.period || filters.from || filters.to) {
      throw new OperationalReadError("unsupported");
    }
    const label = filters.location.toLocaleLowerCase("ro-RO");
    const catalog = await this.repository.listTaskFilterCatalog(principal.userId);
    const locations = catalog.locations.filter(location => principal.locationIds.includes(location.id) &&
      location.name.trim().toLocaleLowerCase("ro-RO") === label);
    if (locations.length !== 1) throw new OperationalReadError("unavailable");
    const location = locations[0]!;
    const people = await this.requests.listAssignableUsers(location.id, principal);
    const visible = [...people].sort((a, b) => a.displayName.localeCompare(b.displayName, "ro") || a.id.localeCompare(b.id))
      .slice(0, visibleLimit);
    const rows = visible.map((person, i) => {
      const name = semanticText(person.displayName, 100) || "Nume indisponibil";
      return { ref: "R" + (i + 1), title: name, fields: { name, roles: [...person.roles].sort() } };
    });
    const limits = ["Eligibilitatea pentru atribuire și rolurile contului nu confirmă o arie managerială."];
    if (people.length > visibleLimit) limits.push("Sunt afișate primele 10 persoane din această locație.");
    const result: AiOperationalResult = {
      title: "Persoane eligibile pentru atribuire", asOf, timezone: "Europe/Bucharest", filters, periods: [],
      locations: [semanticText(location.name, 100)], sources: ["tasks"], limits,
      facts: [metric("assignable_people", "Persoane eligibile", people.length)],
      tables: [{ title: "Opțiuni de atribuire", columns: ["Persoană", "Roluri active"],
        rows: rows.map(row => ({ cells: [row.title, row.fields.roles.join(", ")] })) }],
    };
    const peopleProof = createHash("sha256").update(JSON.stringify(visible.map(person => person.id))).digest("hex");
    return this.finish(plan, result, rows, [location.id], [], peopleProof);
  }

  private async details(principal: AuthPrincipal, plan: Extract<SemanticPlan, { kind: "details" }>, asOf: Date) {
    const rows: SemanticRow[] = [];
    const tableRows: Table["rows"] = [];
    const locations: string[] = [];
    let targets = plan.targets;
    if (plan.taskCode) {
      const matches = await this.repository.listReadableTasks(principal, undefined, 2, { locations: principal.locationIds, subject: plan.taskCode });
      if (matches.length !== 1) throw new OperationalReadError("unavailable");
      targets = [{ route: "tasks", id: matches[0]!.id }];
    }
    const sources = [...new Set<Route>(targets.map(target => target.route))];
    for (const [i, target] of targets.entries()) {
      if (target.route === "requests") {
        const request = await this.requests.get(target.id, principal);
        if (!principal.locationIds.includes(request.locationId)) throw new OperationalReadError("unavailable");
        const title = semanticText(request.title, 100) || "Cerere";
        const fields = {
          code: safeCode(request.code), title, status: request.status, kind: request.kind, createdAt: safeDate(request.createdAt),
          description: semanticText(request.description, 350), decision: semanticText(request.decisionComment, 230),
          reopenReason: semanticText(request.reopenReason, 160),
        };
        rows.push({ ref: "R" + (i + 1), title, target, fields });
        tableRows.push({ cells: [fields.code, title, fields.status, "—", "—"], destination: target });
        locations.push(request.locationId);
      } else {
        const task = await this.repository.withReadableTaskSnapshot(target.id, principal, async item => item);
        if (!principal.locationIds.includes(task.locationId)) throw new OperationalReadError("unavailable");
        const title = semanticText(task.title, 100) || "Task";
        const fields: Record<string, unknown> = {
          ...taskFields(task, asOf), description: semanticText(task.description, 350),
          resolvedAt: safeDate(task.resolvedAt), reopenedAt: safeDate(task.reopenedAt),
          reopenReason: semanticText(task.reopenReason, 140), closureReason: semanticText(task.closureReason, 140),
        };
        if (plan.detail !== "details") {
          try {
            const timeline = await this.timeline.read(task.id, principal, true);
            const wantsChat = plan.detail === "conversation";
            if (wantsChat && timeline.access !== "conversation") throw new OperationalReadError("unavailable");
            fields.history = timeline.entries.filter(entry => wantsChat || entry.kind !== "MESSAGE").slice(-4).map(entry => ({
              type: entry.kind, at: safeDate(entry.at), author: semanticText(entry.authorName, 100),
              text: semanticText(entry.text, 150), reassignedTo: semanticText(entry.reassignedToName, 100),
            }));
            fields.historyHasMore = timeline.hasMore || timeline.entries.length > 4;
          } catch (error) {
            if (!(error instanceof NotFoundException)) throw error;
            if (plan.detail === "conversation") throw new OperationalReadError("unavailable");
            // Operational history remains available when the unified timeline is disabled.
            fields.history = (await this.requests.listTaskOperationalHistory(task.id, principal)).slice(-4).map(entry => ({
              type: entry.action, at: safeDate(entry.createdAt), author: semanticText(entry.actorName, 100),
              text: semanticText(entry.instructionText, 150), reassignedTo: semanticText(entry.reassignedToName, 100),
            }));
          }
        }
        rows.push({ ref: "R" + (i + 1), title, target, fields });
        tableRows.push({ cells: [safeCode(task.code), title, task.status, semanticText(task.assigneeName, 100),
          safeDate(task.dueAt) ?? "—"], destination: target });
        locations.push(task.locationId);
      }
    }
    const result: AiOperationalResult = {
      title: "Detalii operaționale verificate", sources, timezone: "Europe/Bucharest", asOf: plan.asOf,
      filters: semanticFilters({ view: sources[0] === "requests" ? "requests" : "tasks" }),
      periods: [], locations: [], facts: [], limits: [],
      tables: [{ title: "Elemente consultate", columns: ["Cod", "Titlu", "Stare", "Executant", "Termen"], rows: tableRows }],
    };
    return this.finish(plan, result, rows, [...new Set(locations)].sort());
  }

  private finish(plan: SemanticPlan, result: AiOperationalResult, rows: SemanticRow[], locations: string[],
    selections: OperationalTaskSelection[] = [], canonical?: string) {
    const proof = createHash("sha256").update(JSON.stringify([canonical, result, rows, locations, selections])).digest("hex");
    return { plan, proof, result, rows, locations, selections };
  }
}
