import { aiOperationalActions, type AiOperationalNarrative, type AiOperationalPresentation } from "@barrels/contracts";
import { filtersBlockedPastDeadline, type OperationalFact, type OperationalRead } from "./operational-data";
import type { OperationalIntent } from "./operational-intent";
import { operationalTimezone, type OperationalPeriod } from "./operational-periods";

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
    const scope = !set.complete ? "Dintre grupurile afișate, " : ordered.length > 2 ? "Între extreme, " : "";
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

function reportFollowUp(facts: ReadonlyMap<string, OperationalFact>, intent: OperationalIntent): ManagerialAnswer | undefined {
  if (intent.goal !== "recommend" && intent.goal !== "prioritize" && !(intent.goal === "explain" && intent.contextualAnalysis && !intent.elaborate)) return;
  const candidates = [
    ["current_overdue", "task cu termen depășit", "taskuri cu termen depășit", "Verifică cel mai vechi termen din selecția raportului și stabilește cu executantul o dată de actualizare."],
    ["current_blocked", "task blocat", "taskuri blocate", "Cere pentru fiecare blocaj decizia necesară sau dependența de rezolvat înainte de a realoca lucrări."],
    ["current_pending_requests", "cerere nerezolvată", "cereri nerezolvate", "Începe trierea cu cea mai veche cerere deschisă și confirmă persoana care o va prelua."],
  ] as const;
  const signals = candidates.flatMap(([id, singular, plural, action]) => {
    const value = facts.get(id)?.value;
    return value && value > 0 ? [{ id, label: amount(value, singular, plural), action }] : [];
  });
  const conclusions = ["Indicatorii descriu starea observată a elementelor create în perioada selectată."];
  if (!signals.length) return {
    text: "Raportul consultat nu identifică termene depășite, blocaje sau cereri nerezolvate pentru indicatorii disponibili.",
    conclusions: [...conclusions, "Diferențele de volum pot orienta verificarea distribuției pe stări."],
  };
  const text = "În selecția raportului apar " + signals.map(signal => signal.label).join(", ") + ".";
  return { text, conclusions, metrics: signals.map(signal => signal.id),
    recommendations: intent.goal === "explain" ? [] : signals.map(signal => ({ text: signal.action })) };
}

function taskDetailConclusion(task: NonNullable<OperationalRead["taskDetails"]>[number]) {
  const due = task.due === "—" ? "Termen indisponibil" : "Termen " + task.due;
  return "Executant " + task.assignee + ". " + due + (task.delay === "—" ? "." : ". Întârziere " + task.delay + ".");
}

export function presentOperational(read: OperationalRead, intent: OperationalIntent, narrative?: AiOperationalNarrative) {
  const { result } = read;
  const facts = new Map(result.facts.map(fact => [fact.id, fact]));
  const value = (id: string) => facts.get(id)?.value;
  const view = result.filters.view;
  const ranked = rankAnswer(read, intent);
  const spatial = compareGroups(read, intent);
  const detailed = view === "report" && (intent.detailed || intent.elaborate ||
    !intent.ranking && (result.periods.length === 2 || result.filters.compareWith));
  const [proportion, ...otherProportions] = spatial?.proportions ?? [];
  const analysis = intent.goal === "trend" && view === "report" ? measuredTrend(read, intent)
    : view === "attention" && !intent.elaborate ? priorityByGroup(read)
      : view === "report" ? reportFollowUp(facts, intent) : undefined;
  const conclusions = [...(analysis?.conclusions ?? []), ...(ranked?.conclusions ?? []),
    ...(intent.elaborate ? otherProportions : spatial?.conclusions ?? [])];
  const metrics = new Set<string>(analysis?.metrics);
  let text = analysis?.text ?? ranked?.text ?? (intent.elaborate ? proportion : spatial?.text) ?? "";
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

  const recommendations = analysis?.recommendations ?? (intent.advise || !intent.elaborate && (detailed || view === "attention" || view === "workload")
    ? presentRecommendations(read, facts, narrative) : []);
  if (spatial?.recommendation && !intent.elaborate && (!analysis || intent.advise && !recommendations.length)) recommendations.unshift(spatial.recommendation);
  const presentation: AiOperationalPresentation = {
    detail: detailed || intent.elaborate ? "report" : "point", conclusions: conclusions.slice(0, 4),
    recommendations: recommendations.slice(0, 4), metrics: [...metrics].slice(0, 6),
  };
  const tables = view === "attention" && !intent.elaborate
    ? read.analysis?.attention?.length ? result.tables.slice(0, 1) : [] : result.tables;
  return { text, presentation, tables };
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
  const mentioned = new Set<string>();
  return selected.flatMap(action => {
    const available = options.find(option => option.action === action)?.facts ?? [];
    const matching = modelChoice.get(action)?.find(id => available.includes(id));
    const id = urgent.includes(action) ? available[0] : matching ?? available[0];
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
      return [{ text: actionText + due + late, reference }];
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
    }
    return [{ text, ...(reference ? { reference } : {}) }];
  }).slice(0, 4);
}
