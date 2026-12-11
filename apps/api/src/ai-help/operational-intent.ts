import type { AiHelpQuestion } from "@barrels/contracts";
import { normalizeHelpText } from "./help-guides";

export function operationalIntent(input: AiHelpQuestion) {
  const text = normalizeHelpText(input.question);
  const advise = /\b(?:recoman(?:d|z)\w*|prioriti\w*|atenti\w*|intervent\w*|ce sa fac|ce pot face)\b/.test(text);
  const specific = /\b(?:task\w*|lucrar\w*|cerer\w*|sesizar\w*|aprobar\w*|locati\w*|divizi\w*|inbox|workload|raport\w*)\b/.test(text);
  const attention = advise && (!specific || /\b(?:sinteza|situatia generala|activitatea operationala)\b/.test(text));
  const newPeriod = /\b(?:ultim\w*\s+\d+|luna aceasta|luna curenta|saptamana aceasta|saptamana curenta|luna trecuta|luna precedenta|saptamana trecuta|saptamana precedenta|saptamana viitoare|saptamana urmatoare|intre\s+\d+|pe data de)\b/.test(text) ||
    /\b(?:ianuarie|februarie|martie|aprilie|mai|iunie|iulie|august|septembrie|octombrie|noiembrie|decembrie)\s+20\d{2}\b/.test(text) ||
    /\b(?:in|din|pentru|pe) (?:luna |perioada )?(?:ianuarie|februarie|martie|aprilie|mai(?!\s+(?:multe|multi|mare|mari|mic|mici|putine|putini|mult|bine|de)\b)|iunie|iulie|august|septembrie|octombrie|noiembrie|decembrie|20\d{2})\b/.test(text) ||
    /\b(?:trimestrul|semestrul|anul) (?:acesta|curent|trecut|precedent|viitor|20\d{2}|[1-4]|i{1,3}|iv)\b/.test(text);
  const comparePrior = !newPeriod && /\b(?:compara|comparati\w*|comparatie)\b.*\b(?:perioada precedenta|perioada anterioara|intervalul precedent|intervalul anterior)\b/.test(text);
  const intersects = /\b(?:dintre (?:ele|acestea|(?:taskurile|cele) blocate)|din cele de mai sus)\b/.test(text);
  const pastDeadline = /\btermen(?:ul|e|ele)? (?:este |sunt )?depasit\w*\b/.test(text);
  const fresh = attention || /\b(?:in general|de la zero|alta intrebare|schimba subiectul|renunta la selectia)\b/.test(text);
  const continuation = !!input.operationalContext && !fresh && (comparePrior || intersects ||
    /^(?:dar|si|iar|aceleasi|numai|doar|din ce|extinde|restrange|pastreaza|fara)\b/.test(text) ||
    /\b(?:aceste rezultate|aceleasi filtre|selectia anterioara|rezultatele de mai sus)\b/.test(text));
  const ranking = /\b(?:cel\w* mai multe|cel\w* mai multi|cel\w* mai mare|primul loc|predomina|topul)\b/.test(text) ? "highest"
    : /\b(?:cel\w* mai putine|cel\w* mai putini|cel\w* mai mic)\b/.test(text) ? "lowest" : null;
  const rankingDimension = /\blocati\w*\b/.test(text) ? "location" : /\bdivizi\w*\b/.test(text) ? "division" : null;
  const detailed = !ranking && /\b(?:raport\w*|compar\w*|tabel\w*|distribut\w*|evoluti\w*|detali\w*)\b/.test(text);
  return { text, advise, attention, continuation, intersects, pastDeadline, newPeriod, comparePrior, ranking, rankingDimension, detailed } as const;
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
  const state = /\bbloc\w*\b/.test(text) ? "blocked" : intent.pastDeadline || /\bintarzi\w*\b/.test(text) ? "overdue"
    : /\b(?:neprelu\w*|neconfirm\w*)\b/.test(text) ? "unacknowledged"
    : /\b(?:viitor\w*|urmatoar\w*|apropiat\w*)\b/.test(text) ? "upcoming"
    : /\b(?:inchis\w*|finalizat\w*)\b/.test(text) ? "closed"
    : /\brezolvat\w*\b/.test(text) ? "resolved"
    : /\b(?:nerezolvat\w*|restant\w*|deschis\w*|asteptare)\b/.test(text) ? "outstanding" : null;
  const period = /\bultim\w* 90\b/.test(text) ? "last_90_days"
    : /\bultim\w* 30\b/.test(text) ? "last_30_days"
    : /\bultim\w* 7\b/.test(text) ? "last_7_days"
    : /\b(?:luna aceasta|luna curenta)\b/.test(text) ? "this_month"
    : /\b(?:luna trecuta|luna precedenta)\b/.test(text) ? "previous_month"
    : /\bsaptamana (?:aceasta|curenta)\b/.test(text) ? "this_week"
    : /\bsaptamana (?:trecuta|precedenta)\b/.test(text) ? "last_week"
    : /\bsaptamana (?:viitoare|urmatoare)\b/.test(text) ? "next_week"
    : /\b(?:azi|astazi)\b/.test(text) ? "today" : null;
  return { topic, state, period, advise: intent.advise, comparison: intent.comparePrior || /\b(?:compar\w*|fata de|versus|vs)\b/.test(text),
    continuation: intent.continuation, intersection: intent.intersects, pastDeadline: intent.pastDeadline,
    ranking: intent.ranking, group: intent.rankingDimension, detail: intent.detailed,
    personal: /\b(?:mie|mele|mei|ale mele|imi revin|imi sunt atribuit\w*|mai am de|restant\w* am)\b/.test(text),
    problems: /\b(?:sesizar\w*|problem\w*)\b/.test(text), screen: input.screen,
  } as const;
}
