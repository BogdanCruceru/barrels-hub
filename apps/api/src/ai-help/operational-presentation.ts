import { aiOperationalActions, type AiAttentionFacet, type AiOperationalNarrative, type AiOperationalPresentation } from "@barrels/contracts";
import { filtersBlockedPastDeadline, type OperationalFact, type OperationalRead } from "./operational-data";
import type { OperationalIntent } from "./operational-intent";
import { operationalTimezone, type OperationalPeriod } from "./operational-periods";

type Action = AiOperationalNarrative["recommendations"][number]["action"];
type Recommendation = AiOperationalPresentation["recommendations"][number];
type SupportedRecommendation = Recommendation & { fact: string };
export type NarrativeValidation = "accepted" | "envelope" | "incomplete" | "message" | "schema" |
  "unknown_fact" | "direction" | "recommendation";
const actionFacts: Record<Action, readonly string[]> = {
  prioritize_deadlines: ["overdue", "current_overdue", "due_today", "upcoming", "current_upcoming"],
  review_blocks: ["blocked", "current_blocked"],
  review_inbox: ["inbox_actions", "workload_actions"],
  check_assignments: ["unacknowledged", "current_unacknowledged"],
  review_pending: ["pending_requests", "current_pending_requests"],
  review_resolution: ["current_resolved_tasks", "resolved_tasks"],
};

function orderedReportRisks(read: OperationalRead) {
  const groups = read.analysis?.risks ?? [];
  if (new Set(groups.map(group => group.label)).size !== groups.length) return [];
  return groups.filter(group => group.overdue > 0 || group.blocked > 0)
    .sort((a, b) => b.overdue - a.overdue || b.blocked - a.blocked || a.label.localeCompare(b.label, "ro"));
}

function synthesisGroupSignals(read: OperationalRead) {
  const pressures = orderedReportRisks(read).filter(group => read.disclosure ? group.total > 0 : group.total >= 3).slice(0, 3)
    .map(({ label, overdue, blocked, total }, index) => ({
      id: "group_attention_" + index, kind: "pressure" as const, label, values: [overdue, blocked, total] as const,
    }));
  const medians = (read.analysis?.resolution ?? []).flatMap(group => {
    const { currentHours, previousHours, currentSample, currentTotal, previousSample, previousTotal, label } = group;
    if (currentHours === null || previousHours === null || currentSample < 3 || previousSample < 3) return [];
    const delta = Math.round(currentHours * 100) - Math.round(previousHours * 100);
    return [{ label, delta, values: [currentHours, previousHours, currentSample, currentTotal, previousSample, previousTotal] as const }];
  }).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 3)
    .map(({ label, delta, values }, index) => ({
      id: "group_resolution_" + index, kind: "resolution" as const, label, values,
      direction: (delta < 0 ? "decrease" : delta > 0 ? "increase" : "unchanged") as "decrease" | "increase" | "unchanged",
    }));
  return [...pressures, ...medians].filter(signal => signal.values.every(value => Number.isFinite(value) && value >= 0));
}

export function narrativeEvidence(read: OperationalRead) {
  const facts = read.result.facts.filter(fact => fact.value !== null);
  const groups = (read.breakdowns ?? []).slice(0, 4).flatMap((set, index) => set.groups.slice(0, 8)
    .map((group, rank) => ({ id: "group_" + index + "_" + rank, subject: set.subject, dimension: set.dimension,
      label: group.label, count: group.count, ...(group.prior === undefined ? {} : { prior: group.prior }) })));
  const positive = new Set(facts.filter(fact => fact.value! > 0).map(fact => fact.id));
  const factIds = new Set(facts.map(fact => fact.id));
  const signals = synthesisGroupSignals(read);
  const observations = new Set([...factIds, ...groups.map(group => group.id), ...signals.map(signal => signal.id)]);
  const directions = Object.entries(read.directions).filter(([id]) => factIds.has(id));
  for (const signal of signals) {
    if (signal.kind === "resolution") directions.push([signal.id, signal.direction]);
  }
  const actions = aiOperationalActions.filter(action => read.disclosure || action !== "review_resolution").map(action => ({
    action,
    facts: [...actionFacts[action].filter(id => positive.has(id)), ...signals.flatMap(signal =>
      signal.kind === "pressure" && (action === "prioritize_deadlines" && signal.values[0] > 0 ||
        action === "review_blocks" && signal.values[1] > 0) ? [signal.id] : [])],
  })).filter(option => option.facts.length);
  return { facts, groups, signals, observations, directions, actions };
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

const periodDate = new Intl.DateTimeFormat("ro-RO", { dateStyle: "medium", timeZone: operationalTimezone });
const periodDateTime = new Intl.DateTimeFormat("ro-RO", { dateStyle: "medium", timeStyle: "short", timeZone: operationalTimezone });

function periodRange(period: OperationalPeriod) {
  const beginning = periodDate.format(new Date(period.from));
  const ending = period.observedUntil ? periodDateTime.format(new Date(period.observedUntil))
    : periodDate.format(new Date(Date.parse(period.until) - 1));
  return beginning + " – " + ending;
}

// The tables keep the full names. Narrative conclusions have a smaller wire limit.
const groupLabel = (label: string) => label.length > 60 ? label.slice(0, 43) + "…" + label.slice(-16) : label;

function compareGroups(read: OperationalRead, intent: OperationalIntent) {
  const { filters, periods } = read.result;
  const dimension = filters.group;
  if (intent.ranking || filters.view !== "report" || (dimension !== "location" && dimension !== "division") ||
      !(intent.comparing || intent.elaborate || intent.contextualAnalysis || filters.compareWith)) return;
  const sets = read.breakdowns?.filter(set => set.dimension === dimension) ?? [];
  if (!sets.length) return;
  const summaries = sets.flatMap(set => {
    const ordered = [...set.groups].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "ro"));
    const high = ordered[0], low = ordered.at(-1);
    if (!high || !low || ordered.length < 2 || new Set(ordered.map(group => group.label)).size !== ordered.length) return [];
    const words = set.subject === "requests" ? requestWords(read, isUnresolved(read)) : taskWords(read);
    const delta = high.count - low.count;
    const total = ordered.reduce((sum, group) => sum + group.count, 0);
    const scope = !set.complete || ordered.length > 2 ? "Dintre grupurile afișate, " : "";
    const highLabel = groupLabel(high.label);
    const lowLabel = groupLabel(low.label);
    if (highLabel === lowLabel) return [];
    const text = scope + highLabel + " are " + amount(high.count, ...words) + ", iar " + lowLabel + " are " +
      amount(low.count, ...words) + (delta ? ". Diferența este de " + amount(delta, ...words) + "." : ". Volumele sunt egale.");
    const proportion = set.complete && total > 0
      ? highLabel + " concentrează " + numeric(100 * high.count / total) + "% din " + words[1] + " din selecție."
      : undefined;
    return [{ text, highLabel, lowLabel, words, delta, proportion }];
  });
  const primary = summaries[0];
  const groups = dimension === "location" ? "locații" : "divizii";
  return {
    text: primary?.text ?? "Comparația are nevoie de cel puțin două " + groups + " distincte în selecția autorizată.",
    conclusions: [...summaries.slice(1).map(item => item.text.length <= 280 ? item.text :
      "Pentru " + item.words[1] + ", diferența între " + item.highLabel + " și " + item.lowLabel +
      " este de " + numeric(item.delta) + ". Valorile sunt în tabel."),
      ...(periods.length === 1 ? ["Intervalul analizat este " + periodRange(periods[0]!) + "."] : [])],
    proportions: summaries.flatMap(item => item.proportion ? [item.proportion] : []),
    recommendation: primary?.delta ? {
      text: "Compară distribuția pe stări pentru " + primary.highLabel + " și " + primary.lowLabel +
        " în același interval. Volumul diferă cu " + amount(primary.delta, ...primary.words) + ".",
    } : undefined,
  };
}

type ManagerialAnswer = {
  text: string;
  basisFact?: string;
  conclusions: string[];
  recommendations?: AiOperationalPresentation["recommendations"];
  metrics?: string[];
};

function priorityByGroup(read: OperationalRead): ManagerialAnswer | undefined {
  const groups = read.analysis?.attention;
  if (!groups) return;
  const [first] = groups;
  if (!first) return {
    text: "În taskurile active vizibile nu apar termene trecute, blocaje sau scadențe rămase azi pentru această selecție.",
    conclusions: ["Evaluarea performanței cere și date despre rezultate, termene și perioada observată."],
  };
  const top = groups.filter(group => group.pastDue === first.pastDue && group.blocked === first.blocked && group.dueToday === first.dueToday);
  const names = top.slice(0, 3).map(group => groupLabel(group.label)).join(", ");
  const others = top.length > 3 ? " și încă " + numeric(top.length - 3) : "";
  const signals = [
    first.pastDue && amount(first.pastDue, "task cu termen trecut", "taskuri cu termen trecut"),
    first.blocked && amount(first.blocked, "blocaj", "blocaje"),
    first.dueToday && amount(first.dueToday, "scadență rămasă azi", "scadențe rămase azi"),
  ].filter(Boolean).join(", ");
  const next = first.pastDue ? "Verifică termenul trecut cel mai vechi și confirmă următoarea actualizare."
    : first.blocked ? "Verifică primul blocaj și stabilește ce decizie sau informație ar permite reluarea."
      : "Confirmă stadiul pentru scadența cea mai apropiată.";
  return {
    text: top.length === 1 ? "Aș începe cu " + names + ". În taskurile vizibile apar " + signals + "."
      : names + others + " au aceeași prioritate, fiecare cu " + signals + ".",
    conclusions: ["Ordinea semnalelor este termen trecut, apoi blocaj și scadență astăzi. Un task poate avea mai multe semnale."],
    recommendations: top.length === 1 ? [{ text: next, reference: first.reference }] : [],
  };
}

function measuredTrend(read: OperationalRead, intent: OperationalIntent): ManagerialAnswer {
  const measured = (read.analysis?.resolution ?? []).flatMap(group => {
    if (group.currentSample < 3 || group.previousSample < 3 || group.currentHours === null || group.previousHours === null) return [];
    return [{ ...group, delta: Math.round(group.currentHours * 100) - Math.round(group.previousHours * 100) }];
  });
  const direction = intent.trendDirection;
  const ranked = measured.filter(group => direction === "improved" ? group.delta < 0 : direction === "worsened" ? group.delta > 0 : group.delta !== 0)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const top = ranked[0];
  const evidence = "Comparația măsoară orele dintre creare și rezolvare pentru taskurile finalizate în fiecare interval. Sunt necesare cel puțin trei măsurători în fiecare grup și perioadă.";
  if (!top) return {
    text: measured.length ? "În grupurile măsurabile, mediana timpului de rezolvare nu arată schimbarea căutată."
      : "Datele comparabile sunt insuficiente pentru a stabili o schimbare a timpului median de rezolvare pe grupuri.",
    conclusions: [evidence],
  };
  const similar = ranked.filter(group => group.delta === top.delta);
  const text = groupLabel(top.label) + (similar.length > 1 ? " și alte " + numeric(similar.length - 1) + " grupuri au aceeași schimbare. Acolo, mediana" :
    " are cea mai mare " + (top.delta < 0 ? "scădere" : "creștere") + " a medianei dintre grupurile măsurabile afișate. Mediana") +
    " a trecut de la " + numeric(top.previousHours!) + " h la " + numeric(top.currentHours!) + " h.";
  return {
    text,
    conclusions: ["Eșantionul pentru " + groupLabel(top.label) + " include " + top.currentSample + " din " + top.currentTotal +
      " taskuri în intervalul mai recent și " + top.previousSample + " din " + top.previousTotal + " în cel anterior.", evidence],
  };
}

function selectionSource(read: OperationalRead) {
  return read.result.filters.view === "report" ? " din raport." : " din selecție.";
}

function reportFollowUp(read: OperationalRead, facts: ReadonlyMap<string, OperationalFact>, intent: OperationalIntent): ManagerialAnswer | undefined {
  if (intent.goal !== "recommend" && intent.goal !== "prioritize" && !(intent.goal === "explain" && intent.contextualAnalysis && !intent.elaborate)) return;
  if (intent.goal === "explain" && intent.previousGoal === "compare") {
    const comparison = compareGroups(read, intent);
    if (comparison) return {
      text: comparison.proportions.length ? comparison.proportions.join(" ") :
        "Comparația folosește volumele din aceleași filtre. " + comparison.text,
      conclusions: ["Volumele arată distribuția activității. Cauzele și performanța cer date despre termene și stări."],
    };
    const recent = facts.get("current_tasks")?.value;
    const earlier = facts.get("previous_tasks")?.value;
    if (typeof recent === "number" && typeof earlier === "number") return {
      text: "Am comparat " + amount(recent, "task", "taskuri") + " din perioada selectată cu " +
        amount(earlier, "task", "taskuri") + " din perioada de referință. Cohortele folosesc data creării.",
      conclusions: [],
    };
    return;
  }
  const risks = orderedReportRisks(read);
  const first = risks[0];
  if (first) {
    const ties = risks.filter(group => group.overdue === first.overdue && group.blocked === first.blocked);
    const group = groupLabel(first.label);
    const names = ties.slice(0, 2).map(item => groupLabel(item.label)).join(", ");
    const more = ties.length > 2 ? " și încă " + numeric(ties.length - 2) : "";
    const affected = [
      first.overdue > 0 ? amount(first.overdue, "task cu termen depășit", "taskuri cu termen depășit") : "",
      first.blocked > 0 ? amount(first.blocked, "task blocat", "taskuri blocate") : "",
    ].filter(Boolean).join(" și ");
    const why = first.overdue ? "Termenele depășite stabilesc prima prioritate" : "Blocajele stabilesc prima prioritate";
    const base = ties.length === 1 ? group + " are " + affected + ", din " + amount(first.total, "task", "taskuri") + selectionSource(read)
      : names + more + " au aceeași prioritate, fiecare cu " + affected + ".";
    const scope = read.breakdowns?.some(item => item.subject === "tasks" && item.dimension === read.result.filters.group && item.complete)
      ? "" : " dintre grupurile afișate";
    const next = first.overdue ? "Ia termenul depășit cel mai vechi și confirmă cu executantul data următoarei livrări sau actualizări."
      : "Cere pentru primul blocaj decizia necesară sau dependența de rezolvat și stabilește un termen de revenire.";
    const nextGroup = risks.find(item => !ties.includes(item));
    const crossCheck = nextGroup ? "În " + groupLabel(nextGroup.label) + ", aceeași selecție arată " +
      amount(nextGroup.overdue, "task cu termen depășit", "taskuri cu termen depășit") + " și " +
      amount(nextGroup.blocked, "blocaj", "blocaje") + " din " + amount(nextGroup.total, "task", "taskuri") + "." : undefined;
    return {
      ...(intent.goal === "recommend" ? { basisFact: synthesisGroupSignals(read)
        .find(signal => signal.kind === "pressure" && signal.label === first.label)?.id } : {}),
      text: intent.goal === "explain" ? base + " " + why + scope + ". La egalitate, contează blocajele."
        : intent.goal === "recommend" ? "Aș începe cu " + (ties.length === 1 ? group : names + more) + scope + ". " + next
          : base + " Aici aș verifica prima dată situația" + scope + ".",
      conclusions: intent.goal === "recommend" ? [base] : intent.goal === "explain" && crossCheck ? [crossCheck] : [],
      recommendations: intent.goal === "prioritize" ? [{ text: next }] : [],
    };
  }
  const candidates = [
    ["current_overdue", "task cu termen depășit", "taskuri cu termen depășit", "Verifică cel mai vechi termen din selecția raportului și stabilește cu executantul o dată de actualizare."],
    ["current_blocked", "task blocat", "taskuri blocate", "Cere pentru fiecare blocaj decizia necesară sau dependența de rezolvat înainte de a realoca lucrări."],
    ["current_pending_requests", "cerere nerezolvată", "cereri nerezolvate", "Începe trierea cu cea mai veche cerere deschisă și confirmă persoana care o va prelua."],
  ] as const;
  const signals = candidates.flatMap(([id, singular, plural, action]) => {
    const value = facts.get(id)?.value;
    return value && value > 0 ? [{ id, label: amount(value, singular, plural), action }] : [];
  });
  if (!signals.length) return {
    text: "Din indicatorii disponibili nu reiese o urgență. Poți verifica starea lucrărilor și ponderea lor pe grup înainte de a stabili o intervenție.",
    conclusions: [],
  };
  const basis = signals.map(signal => signal.label).join(" și ");
  const [firstAction, ...nextActions] = signals;
  return { ...(intent.goal === "recommend" ? { basisFact: firstAction!.id } : {}),
    text: intent.goal === "recommend" ? firstAction!.action
    : intent.goal === "explain" ? "Ordinea intervenției vine din starea lucrărilor. Raportul arată " + basis + "."
      : "Începe cu " + firstAction!.label + ". Raportul arată " + basis + ".",
    conclusions: intent.goal === "recommend" ? ["Propunerea se bazează pe " + basis + selectionSource(read)] : [],
    metrics: signals.map(signal => signal.id),
    recommendations: intent.goal === "explain" ? [] : (intent.goal === "recommend" ? nextActions : signals).map(signal => ({ text: signal.action })) };
}

function selectedGroupFindings(read: OperationalRead, narrative?: AiOperationalNarrative) {
  if (!narrative) return [];
  const signals = new Map(synthesisGroupSignals(read).map(item => [item.id, item]));
  const prioritized = new Set([...narrative.observations, ...narrative.interpretations.map(item => item.fact)]);
  return [...prioritized].flatMap<{ kind: "pressure" | "resolution"; text: string }>(id => {
    const signal = signals.get(id);
    if (!signal) return [];
    const label = groupLabel(signal.label);
    if (signal.kind === "pressure") {
      const [overdue, blocked, total] = signal.values;
      return [{ kind: signal.kind, text: label + " are " + amount(overdue, "task cu termen depășit", "taskuri cu termen depășit") +
        " și " + amount(blocked, "blocaj", "blocaje") + " din " + amount(total, "task", "taskuri") + selectionSource(read) }];
    }
    const [current, previous, currentSample, currentTotal, previousSample, previousTotal] = signal.values;
    return [{ kind: signal.kind, text: label + " · mediana a fost " + numeric(current) + " h față de " + numeric(previous) +
      " h, pe " + currentSample + " din " + currentTotal + " și, respectiv, " + previousSample + " din " + previousTotal + " taskuri." }];
  }).slice(0, 2);
}

function taskDetailConclusion(task: NonNullable<OperationalRead["taskDetails"]>[number]) {
  const due = task.due === "—" ? "Termen indisponibil" : "Termen " + task.due;
  return "Executant " + task.assignee + ". " + due + (task.delay === "—" ? "." : ". Întârziere " + task.delay + ".");
}

const evidenceLabels: Record<string, [string, string]> = {
  overdue: ["task cu termen depășit", "taskuri cu termen depășit"],
  blocked: ["task blocat", "taskuri blocate"],
  due_today: ["scadență rămasă astăzi", "scadențe rămase astăzi"],
  upcoming: ["task cu termen prezent sau viitor", "taskuri cu termen prezent sau viitor"],
  unacknowledged: ["task nepreluat", "taskuri nepreluate"],
  pending_requests: ["cerere nerezolvată", "cereri nerezolvate"],
  outstanding: ["task restant", "taskuri restante"],
  resolved_tasks: ["task rezolvat", "taskuri rezolvate"],
  inbox_actions: ["acțiune în Inbox", "acțiuni în Inbox"],
  workload_actions: ["semnal Workload", "semnale Workload"],
};

function observedEvidence(read: OperationalRead, facts: ReadonlyMap<string, OperationalFact>, basis?: string): ManagerialAnswer {
  const view = read.result.filters.view;
  const total = facts.get("total")?.value;
  const supported = [...facts].flatMap(([id, fact]) => {
    const indicator = id.replace(/^current_/, "");
    const label = evidenceLabels[indicator];
    return label && typeof fact.value === "number" && fact.value > 0
      ? [{ id, text: amount(fact.value, ...label) }] : [];
  });
  const primary = supported.find(item => item.id === basis) ?? supported[0];
  const secondary = supported.filter(item => item.id !== primary?.id).slice(0, 2);
  const [period] = read.result.periods;
  const time = period ? "În intervalul " + periodRange(period) : "În selecția recitită";
  if (!primary) return {
    text: time + ", indicatorii disponibili nu susțin o recomandare punctuală. O intervenție cere un semnal verificabil, cum ar fi o întârziere sau un blocaj.",
    conclusions: [], recommendations: [],
  };
  const totalText = typeof total === "number" && (view === "tasks" || view === "workload" || view === "requests")
    ? " din " + amount(total, ...(view === "requests" ? requestWords(read) : taskWords(read))) : "";
  const conclusions = secondary.length ? ["Mai apar " + secondary.map(item => item.text).join(" și ") +
    ". Indicatorii se pot suprapune când privesc același task."] : [];
  const reference = read.references?.[primary.id];
  if (reference) {
    const detail = read.taskDetails?.find(item => item.id === reference.destination.id);
    if (detail) conclusions.push(taskDetailConclusion(detail));
  }
  return {
    text: time + ", baza verificabilă este " + primary.text + totalText + ".",
    conclusions,
    recommendations: reference ? [{ text: "Consultă elementul sursă.", reference }] : [],
  };
}

function selectedComparison(read: OperationalRead, narrative: AiOperationalNarrative | undefined): string | undefined {
  if (!narrative || !read.disclosure) return;
  const direction = narrative.interpretations.find(item => item.fact === "delta_tasks" || item.fact === "delta_requests");
  if (!direction) return;
  const isTasks = direction.fact === "delta_tasks";
  const subject = isTasks ? "tasks" : "requests";
  const words = isTasks ? taskWords(read) : requestWords(read);
  const current = read.result.facts.find(fact => fact.id === "current_" + subject)?.value;
  const prior = read.result.facts.find(fact => fact.id === "previous_" + subject)?.value;
  if (typeof current !== "number" || typeof prior !== "number") return;
  return "Volumul " + (direction.direction === "increase" ? "a crescut" : "a scăzut") + " de la " +
    amount(prior, ...words) + " la " + amount(current, ...words) + " în intervalele comparate.";
}

const renderedAdvice = ({ text, reference }: SupportedRecommendation): Recommendation => ({ text, ...(reference ? { reference } : {}) });

const attentionTerms: Record<AiAttentionFacet, [string, string, string]> = {
  overdue: ["task cu termenul depășit", "taskuri cu termenul depășit", "termenele depășite"],
  blocked: ["task blocat", "taskuri blocate", "blocajele"],
  unacknowledged: ["task nepreluat", "taskuri nepreluate", "taskurile nepreluate"],
  requests: ["cerere sau decizie de verificat în Inbox", "cereri sau decizii de verificat în Inbox", "cererile și deciziile din Inbox"],
};

function focusedAttention(read: OperationalRead, facets: AiAttentionFacet[]) {
  const { result } = read;
  const facts = new Map(result.facts.map(fact => [fact.id, fact]));
  const summary: string[] = [];
  const unavailable: string[] = [];
  const metrics: string[] = [];
  for (const facet of facets) {
    const id = facet === "requests" ? "request_actions" : facet;
    const value = facts.get(id)?.value;
    const [singular, plural, label] = attentionTerms[facet];
    if (typeof value === "number") summary.push(amount(value, singular, plural));
    else unavailable.push(label);
    if (facts.has(id)) metrics.push(id);
  }
  const distinct = facts.get("attention_tasks")?.value;
  const grouping = priorityByGroup(read);
  const sameTask = distinct === 1 && facts.get("overdue")?.value === 1 && facts.get("unacknowledged")?.value === 1;
  const inbox = facts.get("request_actions")?.value ?? 0;
  const finding = sameTask ? "Un singur task are termenul depășit și așteaptă preluarea." +
      (inbox > 0 ? " În Inbox apar " + amount(inbox, attentionTerms.requests[0], attentionTerms.requests[1]) + "." : "")
    : summary.length ? "În aria consultată apar " + summary.join(", ") + "." : "";
  const text = [grouping?.text, finding, unavailable.length ? "Nu am putut verifica " + unavailable.join(", ") + "." : ""]
    .filter(Boolean).join(" ");
  const recommendations: Recommendation[] = sameTask ? [{
    text: "Confirmă preluarea și stabilește când primești următoarea actualizare.",
    reference: read.references?.overdue,
  }] : presentRecommendations(read, facts, undefined).map(renderedAdvice);
  if ((facts.get("request_actions")?.value ?? 0) > 0) recommendations.push({
    text: "Verifică ce decizie sau acțiune îți revine pentru fiecare cerere din Inbox.",
    reference: { label: "Deschide Inbox", destination: { route: "inbox" } },
  });
  const presentation: AiOperationalPresentation = { detail: "point", metrics,
    recommendations: (!sameTask && grouping?.recommendations?.length ? [...grouping.recommendations, ...recommendations] : recommendations).slice(0, 4), conclusions: sameTask ? ["Confirmarea preluării clarifică de la cine poți primi o estimare de finalizare."]
      : typeof distinct === "number" && distinct > 0 ? ["Semnalele cerute privesc " + amount(distinct, "task distinct", "taskuri distincte") + "."] : [] };
  return { text, tables: result.tables, presentation, basisFact: undefined };
}

function presentTaskSelection(read: OperationalRead, intent: OperationalIntent,
  criteria: readonly Exclude<AiAttentionFacet, "requests">[], duration: boolean) {
  const tasks = read.taskDetails ?? [];
  const overdue = tasks.find(task => task.delay !== "—");
  const comparison = "Am verificat " + amount(tasks.length, "task", "taskuri") + " din selecția anterioară.";
  if (duration && tasks.length === 1) {
    const task = tasks[0]!;
    const name = "„" + task.title + "” (" + task.code + ")";
    const text = task.delay === "—" ? name + " nu figurează acum ca task activ cu termenul depășit."
      : name + " are o întârziere de " + task.delay + " la momentul consultării.";
    const presentation: AiOperationalPresentation = { detail: "point", conclusions: [], recommendations: [], metrics: [] };
    return { text, presentation, tables: read.result.tables, basisFact: undefined };
  }
  if (intent.goal === "consult") {
    const signals = criteria.map(facet => {
      const [singular, plural] = attentionTerms[facet];
      const value = facet === "overdue" ? tasks.filter(task => task.delay !== "—").length
        : read.result.facts.find(fact => fact.id === facet)?.value ?? 0;
      return amount(value, singular, plural);
    });
    const text = comparison + (signals.length ? " În listă apar " + signals.join(", ") + "." : " Poți vedea starea și termenul fiecărui task în tabel.");
    const presentation: AiOperationalPresentation = { detail: "point", conclusions: [], recommendations: [], metrics: ["total"] };
    return { text, presentation, tables: read.result.tables, basisFact: undefined };
  }
  const text = overdue ? (intent.goal === "recommend" ? "Verifică întâi „" : "Aș verifica mai întâi „") + overdue.title + "” (" + overdue.code + "). Are termenul cel mai vechi dintre taskurile active restante din selecție și o întârziere de " + overdue.delay + "."
    : comparison + " În datele actuale, niciunul dintre taskurile active din listă nu are termenul depășit.";
  const recommendations: Recommendation[] = overdue ? [{
    text: overdue.status === "BLOCKED" ? "Verifică ce este necesar pentru deblocare." : "Verifică stadiul și impactul înainte de a decide ordinea intervenției.",
    reference: { label: "Deschide taskul", destination: { route: "tasks", id: overdue.id } },
  }] : [];
  const conclusions = [
    ...(overdue && tasks.length > 1 ? [comparison] : []),
    "Pot compara termenele, starea și întârzierile. Urgența operațională depinde și de impact și de dependențe, pe care această citire nu le stabilește.",
  ];
  const presentation: AiOperationalPresentation = { detail: "point", conclusions, recommendations, metrics: ["total"] };
  return { text, presentation, tables: read.result.tables, basisFact: undefined };
}

export function presentOperational(read: OperationalRead, intent: OperationalIntent, narrative?: AiOperationalNarrative,
  trustedFact?: string, criteria: readonly Exclude<AiAttentionFacet, "requests">[] = [], duration = false) {
  const { result } = read;
  if (read.taskSelection) return presentTaskSelection(read, intent, criteria, duration);
  if (result.filters.attentionFacets) return focusedAttention(read, result.filters.attentionFacets);
  if (result.filters.activePastDeadline || result.filters.taskOrder) {
    const count = result.facts.find(fact => fact.id === "total")?.value ?? 0;
    const blocked = filtersBlockedPastDeadline(result.filters);
    const text = count === 0 ? "Nu apar taskuri" + (blocked ? " blocate" : " active") + " cu termenul depășit în aria consultată."
      : "În aria consultată apar " + amount(count, blocked ? "task blocat" : "task activ", blocked ? "taskuri blocate" : "taskuri active") + " cu termenul depășit." +
        (result.filters.taskOrder ? " Tabelul începe cu termenul depășit de cel mai mult timp." : "");
    const presentation: AiOperationalPresentation = { detail: "point", conclusions: [], recommendations: [], metrics: ["total"] };
    return { text, presentation, tables: result.tables, basisFact: undefined };
  }
  const facts = new Map(result.facts.map(fact => [fact.id, fact]));
  const value = (id: string) => facts.get(id)?.value;
  const view = result.filters.view;
  const ranked = rankAnswer(read, intent);
  const spatial = compareGroups(read, intent);
  const detailed = view === "report" && (intent.detailed || intent.elaborate ||
    !intent.ranking && (result.periods.length === 2 || result.filters.compareWith));
  const [proportion, ...otherProportions] = spatial?.proportions ?? [];
  const explanation = intent.justification || intent.contextualAnalysis && intent.goal === "explain" && !intent.elaborate;
  const wantsActions = explanation || intent.advise || detailed || view === "attention" || view === "workload";
  const decisions = wantsActions ? presentRecommendations(read, facts, narrative) : [];
  const groupAnswer = view === "report" || (view === "tasks" && read.analysis?.risks) ? reportFollowUp(read, facts, intent) : undefined;
  const citedGroup = explanation && trustedFact
    ? selectedGroupFindings(read, { observations: [trustedFact], interpretations: [], recommendations: [] })[0] : undefined;
  const citedAnswer = citedGroup
    ? { text: citedGroup.text, conclusions: [], recommendations: [] } : explanation && trustedFact && facts.has(trustedFact)
      ? observedEvidence(read, facts, trustedFact) : undefined;
  const analysis = citedAnswer ?? (explanation && intent.previousGoal === "trend" && view === "report" ? measuredTrend(read, intent)
    : explanation && !groupAnswer ? observedEvidence(read, facts, decisions[0]?.fact)
      : intent.goal === "trend" && view === "report" ? measuredTrend(read, intent)
        : view === "attention" && !intent.elaborate ? priorityByGroup(read) : groupAnswer);
  const modelFindings = selectedGroupFindings(read, narrative);
  const modelComparison = intent.goal === "compare" ? selectedComparison(read, narrative) : undefined;
  const modelActions = narrative && intent.goal === "recommend" ? presentRecommendations(read, facts, narrative, true) : [];
  const useLocalLead = !narrative && intent.goal === "recommend" && !analysis && !ranked && !spatial;
  const [leadAction, ...otherActions] = useLocalLead ? decisions : modelActions;
  const hasModelRisk = !!leadAction && modelFindings.some(finding => finding.kind === "pressure");
  const contrast = !analysis && spatial && !intent.elaborate && !modelFindings.length ? orderedReportRisks(read)[0] : undefined;
  const localFindings = contrast ? ["Pentru intervenție, " + groupLabel(contrast.label) + " are " +
    amount(contrast.overdue, "task cu termen depășit", "taskuri cu termen depășit") + " și " +
    amount(contrast.blocked, "blocaj", "blocaje") + " din " + amount(contrast.total, "task", "taskuri") + selectionSource(read)] : [];
  const conclusions = [...(hasModelRisk ? [] : analysis?.conclusions ?? []), ...modelFindings.map(finding => finding.text),
    ...localFindings, ...(ranked?.conclusions ?? []), ...(intent.elaborate ? otherProportions :
      modelComparison ? ["Comparația privește volumele din selecția autorizată. Termenele și blocajele se interpretează separat."] : spatial?.conclusions ?? [])];
  const metrics = new Set<string>(analysis?.metrics);
  const leadText = leadAction && (useLocalLead || !leadAction.reference) ? leadAction.text : undefined;
  let text = leadText ?? modelComparison ?? analysis?.text ?? ranked?.text ?? (intent.elaborate ? proportion : spatial?.text) ?? "";
  if (!text && !result.facts.length) text = "Selecția nu conține date operaționale pentru contul curent.";
  if (!text && (intent.elaborate || intent.contextualAnalysis && intent.goal === "explain")) {
    const example = read.taskDetails?.[0];
    if (example) {
      text = "Detaliile selecției încep cu „" + example.title + "” (" + example.code + "). Tabelul arată statusul și termenele taskurilor.";
      conclusions.push(taskDetailConclusion(example));
      for (const id of ["blocked", "due_today", "unacknowledged"]) if ((value(id) ?? 0) > 0) metrics.add(id);
    } else if (view === "report") {
      const resolved = value("current_resolved_tasks");
      const pending = value("current_pending_requests");
      if (resolved !== undefined || pending !== undefined) {
        const breakdown = [
          ...(typeof resolved === "number" ? [amount(resolved, "task rezolvat", "taskuri rezolvate")] : []),
          ...(typeof pending === "number" ? [amount(pending, "cerere nerezolvată", "cereri nerezolvate")] : []),
        ];
        text = "În detalierea perioadei selectate apar " + breakdown.join(" și ") + ". Tabelele descompun selecția pe stări.";
        for (const id of ["current_resolved_tasks", "current_outstanding", "current_pending_requests"]) if (facts.has(id)) metrics.add(id);
      }
    } else if (view === "requests" || view === "decisions") {
      const pending = value("pending_requests");
      if (typeof pending === "number") {
        text = "Din selecția consultată sunt încă nerezolvate " + amount(pending, "cerere", "cereri") + ". Tabelul arată tipul și starea fiecărei cereri afișate.";
      }
    }
  }
  if (!text && view === "requests" && intent.goal === "prioritize" && result.filters.requestKind === "PROBLEM_REPORT") {
    const pending = value("pending_requests") ?? 0;
    text = pending ? "Ai " + amount(pending, "sesizare deschisă", "sesizări deschise") +
      ". Începe cu cele care opresc lucrul sau afectează un termen. Poți verifica stadiul și vechimea în tabel."
      : "În aria consultată nu apar sesizări deschise.";
    if (pending) conclusions.push("Numărul și vechimea orientează trierea. Impactul se verifică în fiecare sesizare.");
  }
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
  if (view === "report" && result.facts.length) {
    const items = [["tasks", taskWords(read)], ["requests", requestWords(read, isUnresolved(read))]] as const;
    const totals = (prefix: string) => items.flatMap(([id, words]) => value(prefix + id) === undefined ? [] :
      [amount(value(prefix + id) ?? 0, ...words)]);
    const current = totals("current_");
    const previous = totals("previous_");
    const [selectedPeriod, comparedPeriod] = result.periods;
    if (!text) {
      const selectedLabel = selectedPeriod ? "În intervalul " + periodRange(selectedPeriod) : "În perioada selectată";
      const comparedLabel = comparedPeriod ? "În intervalul " + periodRange(comparedPeriod) : "În perioada de comparație";
      text = current.length ? selectedLabel + " apar " + current.join(" și ") + (previous.length ?
        ". " + comparedLabel + " apar " + previous.join(" și ") + "." : ".") : "Selecția nu conține indicatori de raport.";
    } else if (selectedPeriod && comparedPeriod) {
      conclusions.push("Intervalele comparate sunt " + periodRange(selectedPeriod) + " și " + periodRange(comparedPeriod) + ".");
    } else if ((analysis || leadAction) && selectedPeriod && !spatial) {
      conclusions.push("Raportul acoperă " + periodRange(selectedPeriod) + ".");
    }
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

  const recommendations = leadAction
    ? [...(leadAction.reference ? [useLocalLead ? { text: "Consultă elementul sursă.", reference: leadAction.reference }
      : renderedAdvice(leadAction)] : []), ...otherActions.map(renderedAdvice)]
    : analysis?.recommendations ?? (intent.advise || !intent.elaborate && (detailed || view === "attention" || view === "workload")
      ? decisions.map(renderedAdvice) : []);
  if (!leadAction && spatial?.recommendation && !intent.elaborate && (!analysis || intent.advise && !recommendations.length)) {
    recommendations.unshift(spatial.recommendation);
  }
  const presentation: AiOperationalPresentation = {
    detail: detailed || intent.elaborate ? "report" : "point", conclusions: conclusions.slice(0, 4),
    recommendations: recommendations.slice(0, 4), metrics: [...metrics].slice(0, 6),
  };
  const tables = view === "attention" && !intent.elaborate
    ? read.analysis?.attention?.length ? result.tables.slice(0, 1) : [] : result.tables;
  const basisFact = intent.goal === "recommend" ? leadAction?.fact ?? analysis?.basisFact : trustedFact;
  return { text, presentation, tables, basisFact };
}

function presentRecommendations(read: OperationalRead, facts: ReadonlyMap<string, OperationalFact>,
  narrative: AiOperationalNarrative | undefined, onlySelected = false): SupportedRecommendation[] {
  const order: readonly Action[] = ["prioritize_deadlines", "review_blocks", "review_inbox", "check_assignments", "review_pending",
    "review_resolution"];
  const options = narrativeEvidence(read).actions;
  const modelChoice = new Map(narrative?.recommendations.map(item => [item.action, item.facts]) ?? []);
  const groupSignals = new Map(synthesisGroupSignals(read).map(signal => [signal.id, signal]));
  const attention = read.result.filters.view === "attention";
  const urgent = attention ? order.filter(action =>
    action === "prioritize_deadlines" && (facts.get("overdue")?.value ?? 0) > 0 ||
    action === "review_blocks" && (facts.get("blocked")?.value ?? 0) > 0) : [];
  const selected = onlySelected ? [...modelChoice.keys()] : [...new Set([...urgent, ...modelChoice.keys(), ...order])];
  const mentioned = new Set<string>();
  return selected.flatMap(action => {
    const available = options.find(option => option.action === action)?.facts ?? [];
    const cited = modelChoice.get(action)?.filter(id => available.includes(id)) ?? [];
    const matching = cited.find(id => groupSignals.has(id)) ?? cited[0];
    if (onlySelected && !matching) return [];
    const id = !onlySelected && urgent.includes(action) ? available[0] : matching ?? available[0];
    const group = matching ? groupSignals.get(matching) : undefined;
    if (group?.kind === "pressure" && (action === "prioritize_deadlines" || action === "review_blocks")) {
      const label = groupLabel(group.label);
      const [overdue, blocked] = group.values;
      return [{ fact: matching!, text: action === "prioritize_deadlines"
        ? "În " + label + ", confirmă termenul următoarei livrări pentru " + amount(overdue, "task întârziat", "taskuri întârziate") + ". Începe cu termenul cel mai vechi."
        : "În " + label + ", cere o decizie sau o dată de revenire pentru " + amount(blocked, "blocaj", "blocaje") + "." }];
    }
    const value = id ? facts.get(id)?.value : null;
    if (!id || !value) return [];
    const reference = read.references?.[id];
    const target = reference?.destination.id;
    if (target && mentioned.has(target)) return [];
    if (target) mentioned.add(target);
    const task = reference?.destination.route === "tasks" ? read.taskDetails?.find(item => item.id === target) : undefined;
    if (task) {
      const owner = task.assignee === "Indisponibil" ? "cu executantul" : "cu " + task.assignee;
      const due = task.due === "—" ? "" : " Termenul este " + task.due + ".";
      const late = task.delay === "—" ? "" : " Întârziere " + task.delay + ".";
      const actionText = action === "review_blocks" ? "Clarifică " + owner + " ce deblochează taskul."
        : action === "check_assignments" ? "Confirmă preluarea " + owner + "."
        : "Confirmă " + owner + " ce se poate livra și când vine următoarea actualizare.";
      return [{ fact: id, text: actionText + due + late, reference }];
    }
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
      case "review_resolution":
        text = "Revizuiește rezultatele celor " + amount(value, "task rezolvat", "taskuri rezolvate") +
          ". Folosește exemplele verificate pentru a stabili ce merită repetat în perioada următoare.";
        break;
    }
    return [{ fact: id, text, ...(reference ? { reference } : {}) }];
  }).slice(0, 4);
}
