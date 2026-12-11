import type { AiHelpQuestion } from "@barrels/contracts";
import { normalizeHelpText } from "./help-guides";

export function selectorWords(value: string) {
  return normalizeHelpText(value).match(/[a-z0-9]+/g) ?? [];
}

export function operationalRequestReferences(question: string) {
  return [...new Set((question.match(/\b(?:P3-R\d{2,8}|[a-z]{2,6}-\d{2,8}(?:-\d{1,8})?)\b/gi) ?? [])
    .map(value => value.toUpperCase()))];
}

const relativePeriods = [
  ["last_90_days", /\bultim\w* 90(?: (?:de )?zile\b|(?= (?:si|sau|fata|versus|vs)|$))/g],
  ["last_30_days", /\b(?:ultima luna\b|ultim\w* 30(?: (?:de )?zile\b|(?= (?:si|sau|fata|versus|vs)|$)))/g],
  ["last_7_days", /\bultim\w* 7(?: (?:de )?zile\b|(?= (?:si|sau|fata|versus|vs)|$))/g],
  ["this_month", /\bluna (?:aceasta|asta|curenta)\b/g],
  ["previous_month", /\bluna (?:trecuta|precedenta|anterioara)\b/g],
  ["this_week", /\bsaptamana (?:aceasta|asta|curenta)\b/g],
  ["last_week", /\bsaptamana (?:trecuta|precedenta|anterioara)\b/g],
  ["next_week", /\bsaptamana (?:viitoare|urmatoare)\b/g],
  ["today", /\b(?:astazi|azi)\b/g],
] as const;
type RelativePeriod = (typeof relativePeriods)[number][0];
const namedMonth = "ianuarie|februarie|martie|aprilie|mai|iunie|iulie|august|septembrie|octombrie|noiembrie|decembrie";

function calendarSelection(question: string, text: string, previousComparison: boolean) {
  const relative = new Set<RelativePeriod>();
  const rest = relativePeriods.reduce((value, [period, phrase]) => value.replace(phrase, () => {
    relative.add(period);
    return " ";
  }), text);
  const usesIso = /\b\d{4}-\d{2}-\d{2}\b/.test(question);
  const leadingCalendar = rest.trim().replace(/^(?:(?:dar|si|iar|doar|numai|pentru|in|din|pe|la|o|un) +)+/, "");
  const otherCalendar = /^(?:luna|saptamana|anul|trimestrul|semestrul)\b/.test(leadingCalendar) ||
    /\b(?:in|din|la|pentru|pe) +(?:(?:o|un) +)?(?:luna|saptamana|anul|trimestrul|semestrul)\b/.test(rest) ||
    /\b(?:ieri|maine|alaltaieri|poimaine|ultim\w* +\d+|urmato(?:r|ar)\w* +\d+)\b/.test(rest) ||
    /\b(?:ultim\w*|urmator\w*|urmatoar\w*|precedent\w*|anterior\w*|prim\w*|acum) +(?:(?:un|o|doua|doi|trei|patru|cinci|sase|sapte|opt|noua|zece|\d+) +)?(?:zi|zile|saptaman\w*|luna|luni|an|ani|trimestr\w*|semestr\w*)\b/.test(rest) ||
    /\b(?:luna|saptamana|anul|trimestrul|semestrul) +(?:viito(?:r|ar)\w*|urmato(?:r|ar)\w*|alt\w*|precedent\w*|anterior\w*|trecut\w*|acest\w*|curent\w*|asta|\d+|i{1,3}|iv)\b/.test(rest) ||
    new RegExp(`\\b(?:luna |(?:in|din|pentru|pe) (?:perioada )?)(?:${namedMonth})\\b(?! +(?:multe|multi|mare|mari|mic|mici|putine|putini|mult|bine|de)\\b)`).test(rest) ||
    new RegExp(`\\b(?:${namedMonth}) +20\\d{2}\\b|\\b(?:pe|din|pana la|data de) +\\d{1,2} +(?:${namedMonth})\\b`).test(rest) ||
    !usesIso && /\b(?:intre +\d+|(?:data de|in perioada) +\d+|(?:in|din|pentru) +20\d{2})\b/.test(rest) ||
    !previousComparison && /\b(?:perioada|intervalul) +(?:precedent\w*|anterior\w*|trecut\w*)\b/.test(rest);
  if (otherCalendar || usesIso && relative.size) return { period: null, newPeriod: true, unresolvedPeriod: true, calendarPair: false, stateText: rest };
  if (usesIso) return { period: null, newPeriod: true, unresolvedPeriod: false, calendarPair: false, stateText: rest };

  const comparing = /\b(?:compar\w*|fata de|versus|vs)\b/.test(text);
  // The earlier cohort has the same local duration as the selected one.
  const rollingMonthPair = relative.has("last_30_days") &&
    /\bultima luna (?:cu|fata de|versus|vs|si) luna (?:precedenta|anterioara|trecuta)\b/.test(text);
  const monthlyPair = relative.has("previous_month") && (relative.has("this_month") || rollingMonthPair);
  const weeklyPair = relative.has("this_week") && relative.has("last_week");
  const calendarPair = comparing && relative.size === 2 && (monthlyPair || weeklyPair);
  if (calendarPair) relative.delete(monthlyPair ? "previous_month" : "last_week");
  return { period: relative.size === 1 ? [...relative][0]! : null,
    newPeriod: relative.size > 0, unresolvedPeriod: relative.size > 1, calendarPair, stateText: rest };
}


export function operationalIntent(input: AiHelpQuestion) {
  const text = normalizeHelpText(input.question);
  const words = selectorWords(input.question).join(" ");
  const elaboration = /^(?:(?:dar|si|iar) +)?(?:(?:poti )?detalia(?:za)?|(?:poti )?da mai multe detalii|arata(?: mi)? detaliile|mai multe detalii)(?:$| (?:in|intr|din|la|pentru|despre|luna|saptamana|de|ce|cum|care|doar|numai)\b)/.exec(words);
  const elaborate = !!input.operationalContext && !!elaboration;
  const contextualPrompt = elaborate || !!input.operationalContext &&
    /^(?:(?:dar|si|iar) +)?care sunt prioritatile(?:$| (?:in|intr|din|la|pentru|luna|saptamana|de)\b)/.test(words);
  const advise = /\b(?:recoman(?:d|z)\w*|prioriti\w*|atenti\w*|intervent\w*|ce sa fac|ce pot face)\b/.test(text);
  const specific = /\b(?:task\w*|lucrar\w*|cerer\w*|sesizar\w*|aprobar\w*|locati\w*|divizi\w*|inbox|workload|raport\w*)\b/.test(text);
  const attention = advise && !contextualPrompt && (!specific || /\b(?:sinteza|situatia generala|activitatea operationala)\b/.test(text));
  const previousComparison = /\b(?:compara|comparati\w*|comparatie)\b.*\b(?:perioada precedenta|perioada anterioara|intervalul precedent|intervalul anterior)\b/.test(words);
  const calendar = calendarSelection(input.question, words, previousComparison);
  const comparePrior = !calendar.newPeriod && previousComparison;
  const intersects = /\b(?:dintre (?:ele|acestea|(?:taskurile|cele) blocate)|din cele de mai sus)\b/.test(text);
  const pastDeadline = /\btermen(?:ul|e|ele)? (?:este |sunt )?depasit\w*\b/.test(text);
  const fresh = attention || /\b(?:in general|de la zero|alta intrebare|schimba subiectul|renunta la selectia)\b/.test(text);
  const continuation = !!input.operationalContext && !fresh && (contextualPrompt || comparePrior || intersects ||
    /^(?:dar|si|iar|aceleasi|numai|doar|din|in|intr|la|pentru|extinde|restrange|pastreaza|fara|cu exceptia|mai putin)\b/.test(words) ||
    /\b(?:aceste rezultate|aceleasi filtre|selectia anterioara|rezultatele de mai sus)\b/.test(text));
  const ranking = /\b(?:cel\w* mai multe|cel\w* mai multi|cel\w* mai mare|primul loc|predomina|topul)\b/.test(text) ? "highest"
    : /\b(?:cel\w* mai putine|cel\w* mai putini|cel\w* mai mic)\b/.test(text) ? "lowest" : null;
  const rankingDimension = /\blocati\w*\b/.test(text) ? "location" : /\bdivizi\w*\b/.test(text) ? "division" : null;
  const comparing = /\b(?:compar\w*|fata de|versus|vs)\b/.test(text);
  const comparisonDimension = comparing ? rankingDimension : null;
  const priorLength = words.match(/\b(?:cu|fata de|versus|vs) (?:cele )?(\d+) (?:de )?zile (?:anterioare|precedente)\b/)?.[1];
  const equivalentPriorLength = priorLength !== undefined && calendar.period === "last_" + priorLength + "_days";
  const temporalComparison = calendar.calendarPair || previousComparison || equivalentPriorLength;
  const unresolvedPeriod = calendar.unresolvedPeriod || priorLength !== undefined && !equivalentPriorLength;
  const detailed = !ranking && /\b(?:raport\w*|compar\w*|tabel\w*|distribut\w*|evoluti\w*|detali\w*)\b/.test(text);
  return { text, advise, attention, continuation, contextualPrompt, elaborate: elaborate && continuation,
    bareElaboration: elaborate && continuation && elaboration?.[0] === words, intersects, pastDeadline,
    ...calendar, unresolvedPeriod, comparePrior, comparing, comparisonDimension, temporalComparison, ranking, rankingDimension, detailed } as const;
}

export type OperationalIntent = ReturnType<typeof operationalIntent>;

// These are the only question-derived fields allowed across the provider boundary.
export function operationalHints(input: AiHelpQuestion) {
  const intent = operationalIntent(input);
  const text = intent.text;
  const topic = intent.attention ? "attention"
    : /\b(?:raport\w*|distribut\w*|evoluti\w*|compara\w*)\b/.test(text) ? "report"
    : /\b(?:aprobar\w*|decizi\w*)\b/.test(text) ? "decisions"
    : /\b(?:inbox|notificar\w*)\b/.test(text) ? "inbox"
    : /\b(?:workload|incarcarea)\b/.test(text) ? "workload"
    : /\b(?:sesizar\w*|cerer\w*|sugestii|probleme)\b/.test(text) ? "requests"
    : /\b(?:task\w*|lucrar\w*|activitat\w*|termen\w*|blocaj\w*)\b/.test(text) ? "tasks"
    : /\b(?:locati\w*|divizi\w*|aria)\b/.test(text) ? "scopes" : null;
  const state = /\bbloc\w*\b/.test(intent.stateText) ? "blocked" : intent.pastDeadline || /\bintarzi\w*\b/.test(intent.stateText) ? "overdue"
    : /\b(?:neprelu\w*|neconfirm\w*)\b/.test(intent.stateText) ? "unacknowledged"
    : /\b(?:viitor\w*|urmatoar\w*|apropiat\w*)\b/.test(intent.stateText) ? "upcoming"
    : /\b(?:inchis\w*|finalizat\w*)\b/.test(intent.stateText) ? "closed"
    : /\brezolvat\w*\b/.test(intent.stateText) ? "resolved"
    : /\b(?:nerezolvat\w*|restant\w*|deschis\w*|asteptare)\b/.test(intent.stateText) ? "outstanding" : null;
  return { topic, state, period: intent.period, advise: intent.advise,
    comparison: intent.temporalComparison || intent.comparing && !intent.comparisonDimension,
    continuation: intent.continuation, intersection: intent.intersects, pastDeadline: intent.pastDeadline,
    ranking: intent.ranking, group: intent.rankingDimension, detail: intent.detailed,
    personal: /\b(?:mie|mele|mei|ale mele|imi revin|imi sunt atribuit\w*|mai am de|restant\w* am)\b/.test(text),
    problems: /\b(?:sesizar\w*|problem\w*)\b/.test(text), screen: input.screen,
  } as const;
}
