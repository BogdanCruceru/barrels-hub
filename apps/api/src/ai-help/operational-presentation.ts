import { aiOperationalActions, type AiOperationalNarrative, type AiOperationalPresentation } from "@barrels/contracts";
import { filtersBlockedPastDeadline, type OperationalFact, type OperationalRead } from "./operational-data";
import type { OperationalIntent } from "./operational-intent";

type Action = AiOperationalNarrative["recommendations"][number]["action"];
export type NarrativeValidation = "accepted" | "envelope" | "incomplete" | "message" | "schema" |
  "unknown_fact" | "direction" | "recommendation";
const actionFacts: Record<Action, readonly string[]> = {
  prioritize_deadlines: ["overdue", "current_overdue", "due_today", "upcoming", "current_upcoming"],
  review_blocks: ["blocked", "current_blocked"],
  review_inbox: ["inbox_actions", "workload_actions"],
  check_assignments: ["unacknowledged", "current_unacknowledged"],
  review_pending: ["pending_requests", "current_pending_requests"],
};

export function narrativeEvidence(read: OperationalRead) {
  const facts = read.result.facts.filter(fact => fact.value !== null);
  const groups = (read.breakdowns ?? []).slice(0, 4).flatMap((set, index) => set.groups.slice(0, 8)
    .map((group, rank) => ({ id: "group_" + index + "_" + rank, subject: set.subject, dimension: set.dimension,
      count: group.count, ...(group.prior === undefined ? {} : { prior: group.prior }) })));
  const positive = new Set(facts.filter(fact => fact.value! > 0).map(fact => fact.id));
  const factIds = new Set(facts.map(fact => fact.id));
  const observations = new Set([...factIds, ...groups.map(group => group.id)]);
  const directions = Object.entries(read.directions).filter(([id]) => factIds.has(id));
  const actions = aiOperationalActions.map(action => ({ action, facts: actionFacts[action].filter(id => positive.has(id)) }))
    .filter(option => option.facts.length);
  return { facts, groups, observations, directions, actions };
}

export function operationalNarrativeReason(narrative: AiOperationalNarrative, read: OperationalRead): NarrativeValidation {
  const evidence = narrativeEvidence(read);
  if (!narrative.observations.every(id => evidence.observations.has(id)) ||
      !narrative.interpretations.every(item => evidence.observations.has(item.fact))) return "unknown_fact";
  const directions = new Map(evidence.directions);
  if (!narrative.interpretations.every(item => directions.get(item.fact) === item.direction)) return "direction";
  const actions = new Map(evidence.actions.map(item => [item.action, item.facts]));
  if (!narrative.recommendations.every(item => item.facts.every(id => actions.get(item.action)?.includes(id)))) return "recommendation";
  return "accepted";
}

const format = new Intl.NumberFormat("ro-RO", { maximumFractionDigits: 2 });
const numeric = (value: number) => format.format(value);
function amount(value: number, singular: string, plural: string) {
  return numeric(value) + " " + (value === 1 ? singular : plural);
}
const is = (id: string, kind: string) => id.replace(/^current_/, "") === kind;

function requestWords(read: OperationalRead, unresolved = false): [string, string] {
  switch (read.result.filters.requestKind) {
    case "PROBLEM_REPORT": return unresolved ? ["sesizare nerezolvată", "sesizări nerezolvate"] : ["sesizare", "sesizări"];
    case "APPROVAL_REQUEST": return unresolved ? ["aprobare în așteptare", "aprobări în așteptare"] : ["aprobare", "aprobări"];
    case "SUGGESTION": return unresolved ? ["sugestie în lucru", "sugestii în lucru"] : ["sugestie", "sugestii"];
    default: return unresolved ? ["cerere nerezolvată", "cereri nerezolvate"] : ["cerere", "cereri"];
  }
}

function taskWords(read: OperationalRead): [string, string] {
  if (filtersBlockedPastDeadline(read.result.filters)) return ["task blocat cu termen depășit", "taskuri blocate cu termen depășit"];
  switch (read.result.filters.state) {
    case "blocked": return ["task blocat", "taskuri blocate"];
    case "overdue": return ["task cu termen depășit", "taskuri cu termen depășit"];
    case "unacknowledged": return ["task nepreluat", "taskuri nepreluate"];
    case "upcoming": return ["task cu termen următor", "taskuri cu termene următoare"];
    case "outstanding": case "unresolved": return ["task restant", "taskuri restante"];
    case "resolved": return ["task rezolvat", "taskuri rezolvate"];
    case "closed": return ["task închis", "taskuri închise"];
    default: return ["task", "taskuri"];
  }
}

function isUnresolved(read: OperationalRead) {
  return ["unresolved", "outstanding"].includes(read.result.filters.state ?? "");
}

function rankAnswer(read: OperationalRead, intent: OperationalIntent) {
  if (!intent.ranking) return;
  const relevant = read.breakdowns?.filter(set => !intent.rankingDimension || set.dimension === intent.rankingDimension) ?? [];
  const subject = /\b(?:sesizar\w*|probleme|cerer\w*|aprobar\w*)\b/.test(intent.text) ? "requests"
    : /\b(?:task\w*|lucrar\w*)\b/.test(intent.text) ? "tasks" : null;
  const set = subject ? relevant.find(item => item.subject === subject) : relevant.length === 1 ? relevant[0] : undefined;
  if (!set?.complete || !set.groups.length || new Set(set.groups.map(group => group.label)).size !== set.groups.length) return;
  const select = intent.ranking === "highest" ? Math.max : Math.min;
  const value = select(...set.groups.map(group => group.count));
  const total = set.groups.reduce((sum, group) => sum + group.count, 0);
  const words = set.subject === "requests" ? requestWords(read, isUnresolved(read)) : taskWords(read);
  if (!total) return { text: "În selecția ta apar " + amount(0, ...words) + ".", conclusions: [] };
  const top = set.groups.filter(group => group.count === value);
  const ordered = [...set.groups].sort((a, b) => intent.ranking === "highest" ? b.count - a.count : a.count - b.count);
  const first = top[0]!;
  const other = ordered.find(group => group.count !== value);
  if (top.length > 1) {
    const labels = top.slice(0, 3).map(group => group.label).join(", ");
    const more = top.length > 3 ? " și încă " + numeric(top.length - 3) : "";
    return { text: labels + more + " sunt la egalitate, cu " + amount(value, ...words) + " fiecare.", conclusions: [] };
  }
  const extreme = intent.ranking === "highest" ? "cele mai multe" : "cele mai puține";
  const text = first.label + " are " + extreme + " " + words[1] + ", cu " + numeric(value) + " din " + numeric(total) + ".";
  const conclusions = [];
  if (other) conclusions.push("Pentru " + other.label + ", selecția conține " + amount(other.count, ...words) + ".");
  if (value > 0 && /\b(?:pondere|procent\w*|proporti\w*)\b/.test(intent.text)) {
    conclusions.push("Ponderea pentru " + first.label + " este " + numeric(100 * value / total) + "%.");
  }
  return { text, conclusions };
}

const requestStatus: Record<string, string> = {
  NEW: "nouă", ASSIGNED: "atribuită", AWAITING_TRIAGE: "în așteptarea trierii", IN_REVIEW: "în analiză",
  IN_PROGRESS: "în lucru", CLOSED: "închisă", RESOLVED: "rezolvată", APPROVED: "aprobată", REJECTED: "respinsă", SUBMITTED: "trimisă",
  VERIFIED: "verificată", REOPENED: "redeschisă", ACCEPTED: "acceptată", IMPLEMENTED: "implementată", CANCELLED: "anulată",
};

export function presentOperational(read: OperationalRead, intent: OperationalIntent, narrative?: AiOperationalNarrative) {
  const { result } = read;
  const facts = new Map(result.facts.map(fact => [fact.id, fact]));
  const value = (id: string) => facts.get(id)?.value;
  const view = result.filters.view;
  const ranked = rankAnswer(read, intent);
  const detailed = view === "report" && (intent.detailed || !intent.ranking && (result.periods.length === 2 || result.filters.compareWith));
  const conclusions = [...(ranked?.conclusions ?? [])];
  const metrics = new Set<string>();
  let text = ranked?.text ?? "";
  if (!text && !result.facts.length) text = "Selecția nu conține date operaționale pentru contul curent.";
  if (!text && view === "attention") {
    const urgent = [["overdue", ["lucrare cu termen depășit", "lucrări cu termen depășit"]],
      ["blocked", ["task blocat", "taskuri blocate"]], ["due_today", ["termen rămas astăzi", "termene rămase astăzi"]],
      ["inbox_actions", ["situație care necesită acțiune în Inbox", "situații care necesită acțiune în Inbox"]],
      ["pending_requests", ["cerere nerezolvată", "cereri nerezolvate"]]] as const;
    const items = urgent.flatMap(([id, words]) => (value(id) ?? 0) > 0 ? [amount(value(id)!, words[0], words[1])] : []);
    text = items.length ? "În aria ta, merită verificate astăzi " + items.slice(0, 3).join(", ").replace(/, (?=[^,]+$)/, " și ") + "."
      : "În aria ta nu apar termene depășite, blocaje, termene rămase azi sau situații deschise în selecția consultată.";
    if ((value("workload_actions") ?? 0) > 0) conclusions.push("Workload semnalează " + amount(value("workload_actions")!, "task distinct", "taskuri distincte") + ".");
    if (items.length > 3) for (const [id] of urgent) if ((value(id) ?? 0) > 0) metrics.add(id);
  }
  if (!text && view === "report") {
    const items = [["tasks", taskWords(read)], ["requests", requestWords(read, isUnresolved(read))]] as const;
    const totals = (prefix: string) => items.flatMap(([id, words]) => value(prefix + id) === undefined ? [] :
      [amount(value(prefix + id) ?? 0, ...words)]);
    const current = totals("current_");
    const previous = totals("previous_");
    text = current.length ? "În perioada selectată apar " + current.join(" și ") + (previous.length ?
      ". În perioada de comparație apar " + previous.join(" și ") + "." : ".") : "Selecția nu conține indicatori de raport.";
    if (detailed) for (const [id] of items) {
      if (facts.has("current_" + id)) metrics.add("current_" + id);
      if (facts.has("previous_" + id)) metrics.add("previous_" + id);
    }
    if (previous.length && detailed) {
      for (const id of ["tasks", "requests", "resolution"]) {
        const delta = value("delta_" + id);
        const percent = value("percent_" + id);
        if (typeof delta !== "number") continue;
        const label = id === "tasks" ? "Taskuri" : id === "requests" ? "Cereri" : "Durata mediană";
        conclusions.push(label + " · diferență " + (delta > 0 ? "+" : "") + numeric(delta) +
          (id === "resolution" ? " h" : "") + (typeof percent === "number" ? " (" + numeric(percent) + "%)" : "") + ".");
      }
    }
  }
  if (!text) {
    if (view === "inbox") text = "În Inbox ai " + amount(value("inbox_actions") ?? 0, "situație care necesită acțiune", "situații care necesită acțiune") +
      " și " + amount(value("inbox_unread") ?? 0, "informare necitită", "informări necitite") + ".";
    else if (view === "scopes") text = "Poți consulta " + amount(value("locations") ?? 0, "locație", "locații") + " în aria ta.";
    else if (filtersBlockedPastDeadline(result.filters)) {
      const total = value("total") ?? 0;
      text = total === 0 ? "Niciun task blocat din selecția ta nu are termenul depășit."
        : "Dintre taskurile blocate, " + (total === 1 ? "unul are" : numeric(total) + " au") + " și termenul depășit.";
    } else if (view === "request") {
      const row = result.tables[0]?.rows[0];
      const status = row?.cells[2];
      text = row && status ? "Cererea " + row.cells[0] + " este " +
        (Object.hasOwn(requestStatus, status) ? requestStatus[status] : "în starea „" + status + "”") + "." : "Cererea nu este disponibilă în selecția ta.";
    } else {
      const words: [string, string] = view === "tasks" || view === "workload" ? taskWords(read)
        : view === "decisions" ? ["aprobare care îți revine", "aprobări care îți revin"] : requestWords(read, isUnresolved(read));
      text = (view === "workload" ? "Workload semnalează " : "În selecția ta apar ") + amount(value("total") ?? 0, ...words) +
        (view === "workload" ? " care necesită atenție." : ".");
    }
  }
  if (intent.ranking && !ranked && result.facts.length) {
    conclusions.push("Grupurile disponibile nu permit stabilirea unui clasament pentru întreaga selecție.");
  }
  if (detailed) {
    for (const id of narrative?.observations ?? []) if (facts.has(id)) metrics.add(id);
    if (Object.values(read.directions).includes("insufficient")) conclusions.push("Eșantionul disponibil nu susține o concluzie de tendință.");
  }

  const recommendations = (intent.advise || detailed || view === "attention" || view === "workload")
    ? presentRecommendations(read, facts, narrative) : [];
  const presentation: AiOperationalPresentation = {
    detail: detailed ? "report" : "point", conclusions: conclusions.slice(0, 4), recommendations,
    metrics: [...metrics].slice(0, 6),
  };
  return { text, presentation };
}

function presentRecommendations(read: OperationalRead, facts: ReadonlyMap<string, OperationalFact>,
  narrative: AiOperationalNarrative | undefined): AiOperationalPresentation["recommendations"] {
  const order: readonly Action[] = ["prioritize_deadlines", "review_blocks", "review_inbox", "check_assignments", "review_pending"];
  const options = narrativeEvidence(read).actions;
  const modelChoice = new Map(narrative?.recommendations.map(item => [item.action, item.facts]) ?? []);
  const attention = read.result.filters.view === "attention";
  const urgent = attention ? order.filter(action =>
    action === "prioritize_deadlines" && (facts.get("overdue")?.value ?? 0) > 0 ||
    action === "review_blocks" && (facts.get("blocked")?.value ?? 0) > 0) : [];
  const selected = [...new Set([...urgent, ...modelChoice.keys(), ...order])];
  return selected.flatMap(action => {
    const available = options.find(option => option.action === action)?.facts ?? [];
    const matching = modelChoice.get(action)?.find(id => available.includes(id));
    const id = urgent.includes(action) ? available[0] : matching ?? available[0];
    const value = id ? facts.get(id)?.value : null;
    if (!id || !value) return [];
    const reference = read.references?.[id];
    let text: string;
    switch (action) {
      case "prioritize_deadlines":
        text = is(id, "overdue") ? "Verifică " + amount(value, "lucrare cu termen depășit", "lucrări cu termen depășit") +
          ". Începe cu termenul cel mai vechi și confirmă stadiul și următoarea actualizare."
          : is(id, "due_today") ? "Confirmă stadiul pentru " + amount(value, "termen rămas astăzi", "termene rămase astăzi") +
            ". Ia mai întâi termenul cel mai apropiat."
            : "Verifică " + amount(value, "task cu termen următor", "taskuri cu termene următoare") + ". Ia mai întâi termenul cel mai apropiat.";
        break;
      case "review_blocks":
        text = "Deschide " + amount(value, "task blocat", "taskuri blocate") +
          ". Verifică ce informație sau decizie lipsește înainte să schimbi prioritățile.";
        break;
      case "review_inbox":
        text = is(id, "workload_actions") ?
          "Parcurge " + amount(value, "semnal din Workload", "semnale din Workload") + ". Verifică ce acțiuni îți revin înainte să treci la lucrările următoare."
          : "Parcurge " + amount(value, "situație din Inbox", "situații din Inbox") + " care cer o acțiune. Verifică întâi deciziile de care depind lucrările în curs.";
        break;
      case "check_assignments":
        text = "Verifică " + amount(value, "task nepreluat", "taskuri nepreluate") + ". Confirmă preluarea cu persoana căreia îi revine lucrarea.";
        break;
      case "review_pending":
        text = "Revizuiește " + amount(value, "cerere nerezolvată", "cereri nerezolvate") +
          ". Începe cu cea mai veche din selecție și verifică dacă are nevoie de triere sau de o decizie.";
        break;
    }
    return [{ text, ...(reference ? { reference } : {}) }];
  }).slice(0, 4);
}
