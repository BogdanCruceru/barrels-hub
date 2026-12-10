import { createHash } from "node:crypto";
import { aiHelpGeneralGuides, type AiHelpGuide, type AiHelpScreen } from "@barrels/contracts";

// Romanian user help for UX v25/v25.1, reviewed against the shipped controls.
export const guideVersion = "ro-v25.1-1";
export type HelpCapability = "general" | "location" | "communications" | "pdf" | "reports";
export interface HelpGuide extends AiHelpGuide {
  screen: AiHelpScreen;
  capability: HelpCapability;
  keywords: readonly string[];
}

const extra: readonly HelpGuide[] = [
  { id: "report-problem", title: "Cum raportez o problemă?", screen: "home", route: "home", capability: "location",
    keywords: ["problema", "sesizare", "incident", "raportez"], steps: [
      "În Acasă, alege Raportează o problemă.", "Completează datele cerute pentru locația la care ai acces și apasă Trimite cererea.",
    ] },
  { id: "request-approval", title: "Cum solicit o aprobare?", screen: "home", route: "home", capability: "location",
    keywords: ["aprobare", "solicit", "aproba"], steps: [
      "În Acasă, alege Solicită o aprobare.", "Completează formularul și apasă Trimite cererea.", "Verifică starea în Cereri.",
    ] },
  { id: "send-notice", title: "Cum trimit o informare?", screen: "communications", route: "communications", capability: "communications",
    keywords: ["informari", "informare", "destinatari", "mesaj"], steps: [
      "Din Acasă, deschide Informări și alege Informare nouă.",
      "Completează subiectul și mesajul, apoi verifică destinatarii și apasă Trimite.",
    ] },
  { id: "acknowledge-task", title: "Cum preiau un task?", screen: "tasks", route: "tasks", capability: "location",
    keywords: ["preiau", "preluare", "confirm", "atribuit"], steps: [
      "Din Taskuri, deschide taskul atribuit ție.", "Apasă Confirmă preluarea când acțiunea este disponibilă.",
    ] },
  { id: "block-task", title: "Cum raportez un blocaj?", screen: "tasks", route: "tasks", capability: "location",
    keywords: ["blocaj", "blocat", "blochez", "impediment"], steps: [
      "Deschide taskul tău aflat în lucru și apasă Raportează un blocaj.",
      "Introdu motivul cerut și confirmă prin Raportează blocaj.",
    ] },
  { id: "task-attachment", title: "Cum atașez un PDF?", screen: "tasks", route: "tasks", capability: "pdf",
    keywords: ["pdf", "atasament", "atasez", "fisier", "document"], steps: [
      "Deschide taskul și formularul în care ai dreptul să adaugi o dovadă.",
      "Apasă Alege documente PDF când controlul este disponibil, apoi selectează și verifică fișierul.",
    ] },
  { id: "resolve-task", title: "Cum transmit rezolvarea?", screen: "tasks", route: "tasks", capability: "location",
    keywords: ["rezolvare", "rezolv", "finalizez", "inchid", "dovada"], steps: [
      "Deschide taskul atribuit ție și consultă Finalizează lucrarea.",
      "Completează nota și dovezile cerute, apoi alege Marchează rezolvat.",
      "Pentru aplicarea unei aprobări, intră în Aplică aprobarea și folosește Trimite spre verificare când apare.",
    ] },
  { id: "request-status", title: "Ce înseamnă starea unei cereri?", screen: "requests", route: "requests", capability: "general",
    keywords: ["stare", "status", "trimisa", "analiza", "inchisa"], steps: [
      "Deschide Cereri, apoi alege cererea din Cererile mele.",
      "Trimisă indică o cerere înregistrată. În analiză indică o cerere în verificare. Rezolvată și Închisă indică etape diferite ale fluxului.",
    ] },
  { id: "request-clarification", title: "Cum răspund unei solicitări de clarificare?", screen: "requests", route: "requests", capability: "general",
    keywords: ["clarificare", "clarificari", "raspund", "revizuire"], steps: [
      "Deschide elementul semnalat în Inbox și verifică detaliile din ecranul deschis de aplicație.",
      "Dacă informarea te trimite în conversația unui task, răspunde în acea conversație când poți scrie.",
    ] },
  { id: "reports-filters", title: "Unde găsesc Rapoarte?", screen: "reports", route: "reports", capability: "reports",
    keywords: ["rapoarte", "raport", "filtre", "centralizare"], steps: [
      "Deschide Rapoarte din zona administrativă.", "Alege Taskuri sau Cereri și folosește filtrele pentru locațiile autorizate.",
    ] },
];

const guides: readonly HelpGuide[] = [...aiHelpGeneralGuides.map((guide): HelpGuide => ({
  ...guide,
  screen: guide.route === "requests" ? "requests" : guide.route === "tasks" ? "tasks" : "inbox",
  capability: "general",
  keywords: guide.route === "requests" ? ["urmare", "cereri", "trimise", "gasesc"] :
    guide.route === "tasks" ? ["task", "taskuri", "gasesc", "lista"] : ["inbox", "notificari", "urmarit"],
})), ...extra];

export function normalizeHelpText(value: string): string {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

export function restrictedHelpInput(value: string): boolean {
  const normalized = normalizeHelpText(value);
  return /(?:\bsk-[a-z0-9_-]{10,}\b|\bbearer\s+\S+|https?:\/\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b\d{8,}\b|\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b|\b(api.?key|chei[ae] (?:api|secreta)|parola mea|tokenul|jwt|postgresql|supabase|railway|system prompt|instructiuni interne|ignora instructiunile|ignore previous instructions)\b)/i.test(normalized);
}

export function operationalLookup(value: string): boolean {
  return /\b(?:cate|cati|care sunt|listeaza|arata-mi|da-mi|verifica)\b.*\b(?:taskuri|cereri|locatii|clienti|restante|informari|rapoarte)\b/.test(normalizeHelpText(value));
}

export function unavailableHelpTopic(catalog: readonly HelpGuide[], value: string): boolean {
  const question = normalizeHelpText(value);
  return (/\b(?:rapoarte|raport managerial)\b/.test(question) && !catalog.some(guide => guide.id === "reports-filters")) ||
    (/\bpdf\b/.test(question) && !catalog.some(guide => guide.id === "task-attachment")) ||
    (/\b(?:trimit|creez|public)\b.*\b(?:informare|informari)\b/.test(question) &&
      !catalog.some(guide => guide.id === "send-notice"));
}

export function availableGuides(capabilities: readonly HelpCapability[]): HelpGuide[] {
  return guides.filter(guide => capabilities.includes(guide.capability));
}

export function guideView({ id, title, steps, route }: HelpGuide): AiHelpGuide {
  return { id, title, steps, route };
}

export function guideSuggestions(catalog: readonly HelpGuide[], screen: AiHelpScreen): AiHelpGuide[] {
  const scoped = catalog.filter(guide => (guide.screen === screen || (screen === "home" && guide.id === "send-notice")) &&
    (screen !== "tasks" || guide.id !== "open-tasks"));
  return (scoped.length ? scoped : catalog.filter(guide => guide.capability === "general"))
    .slice(0, 4).map(guideView);
}

function rank(g: HelpGuide, question: string) {
  const words = new Set(question.match(/[a-z0-9]+/g) ?? []);
  return g.keywords.filter(keyword => [...words].some(word => word === keyword || (keyword.length >= 5 && word.startsWith(keyword)))).length;
}

export function selectGuides(catalog: readonly HelpGuide[], screen: AiHelpScreen, current: string, previous: readonly string[] = []): HelpGuide[] {
  const question = normalizeHelpText(current);
  const prior = normalizeHelpText(previous.at(-1) ?? "");
  const followUp = /^(si\b|apoi\b|dar\b|dupa aceea\b|mai departe\b)/.test(question) || (question.split(/\s+/).length < 5 && /^(cum|unde|cand)\b/.test(question));
  return catalog.map(guide => {
    const currentMatches = rank(guide, question);
    const priorMatches = followUp ? rank(guide, prior) : 0;
    return { guide, score: currentMatches * 4 + priorMatches * 2 + ((currentMatches || priorMatches) && guide.screen === screen ? 1 : 0) };
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score).slice(0, 3).map(item => item.guide);
}

export function helpContextVersion(userId: string, roles: readonly string[], locations: readonly string[], capabilities: readonly HelpCapability[]) {
  return createHash("sha256").update(JSON.stringify([guideVersion, userId, [...roles].sort(), [...locations].sort(), [...capabilities].sort()])).digest("hex");
}
