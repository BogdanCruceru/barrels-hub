import type { AiHelpQuestion } from "@barrels/contracts";
import { normalizeHelpText } from "./help-guides";

export function operationalIntent(input: AiHelpQuestion) {
  const text = normalizeHelpText(input.question);
  const advise = /\b(?:recoman(?:d|z)\w*|prioriti\w*|atenti\w*|intervent\w*|ce sa fac|ce pot face)\b/.test(text);
  const specific = /\b(?:task\w*|lucrar\w*|cerer\w*|sesizar\w*|aprobar\w*|locati\w*|divizi\w*|inbox|workload|raport\w*)\b/.test(text);
  const attention = advise && (!specific || /\b(?:sinteza|situatia generala|activitatea operationala)\b/.test(text));
  const newPeriod = /\b(?:ultim\w*\s+\d+|luna aceasta|luna curenta|saptamana aceasta|intre\s+\d+|pe data de)\b/.test(text);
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
