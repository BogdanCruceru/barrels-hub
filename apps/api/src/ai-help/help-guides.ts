import { createHash } from "node:crypto";
import { aiHelpGeneralGuides, type AiHelpGuide, type AiHelpScreen } from "@barrels/contracts";

// Romanian user help for UX v25/v25.1, reviewed against the shipped controls.
export const guideVersion = "ro-v25.1-2";
export type HelpCapability = "general" | "location" | "communications" | "pdf" | "reports" | "workload";
export interface HelpGuide extends AiHelpGuide {
  screen: AiHelpScreen;
  capability: HelpCapability;
  keywords: readonly string[];
  related?: readonly string[];
}

const extra: readonly HelpGuide[] = [
  { id: "report-problem", title: "Cum raportez o problemă?", screen: "home", route: "home", capability: "location",
    keywords: ["problema", "sesizare", "incident", "raportez"], related: ["request-task-flow", "follow-unresolved-work"], steps: [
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
    keywords: ["rapoarte", "raport", "filtre", "centralizare", "export"], steps: [
      "În Rapoarte din zona administrativă, alege Taskuri sau Cereri și filtrează locațiile autorizate.",
      "Verifică previzualizarea înainte de Exportă Excel.",
    ] },
];

const productGuides: readonly HelpGuide[] = [
  { id: "assistant-scope", title: "Ce oferă Asistentul AI", route: "home", screen: "home", capability: "general",
    keywords: ["asistent", "ajuti", "ajutor", "capabilitati", "poti face", "ma poti ajuta"],
    related: ["product-overview"], steps: [
      "Asistentul explică funcțiile, conceptele și pașii din Report & Track și ajută la orientare în funcție de acces.",
      "Consultarea datelor, analiza documentelor și fotografiilor, rapoartele inteligente, conversațiile vocale și executarea acțiunilor sunt funcții viitoare.",
    ] },
  { id: "product-overview", title: "Report & Track pe scurt", route: "home", screen: "home", capability: "general",
    keywords: ["aplicati", "platform", "produs", "sistem", "report track", "functioneaz", "scop", "incep", "activitat", "roluri", "divizi", "locati"],
    related: ["request-task-flow", "inbox-notices"], steps: [
      "Report & Track urmărește cererile și lucrările de la raportare până la verificare. Angajații raportează și execută. Managerii coordonează activitatea din aria lor.",
      "Locațiile indică locul lucrării. Diviziile grupează echipele. Rolurile și accesul acordat stabilesc ce poate vedea și face fiecare utilizator.",
    ] },
  { id: "request-task-flow", title: "De la cerere la lucrarea urmărită", route: "requests", screen: "requests", capability: "general",
    keywords: ["cerere", "cereri", "sesizar", "sugesti", "aprobar", "task", "taskuri", "diferent", "lucrare", "flux"],
    related: ["product-overview", "follow-unresolved-work"], steps: [
      "O cerere înregistrează o problemă, o solicitare de aprobare sau o sugestie. În Cereri urmărești analiza și rezultatul.",
      "Un task este o lucrare de executat, cu executant și termen după caz. Poate rezulta dintr-o cerere. În Taskuri urmărești preluarea, execuția și rezolvarea.",
    ] },
  { id: "inbox-notices", title: "Inbox și Informări", route: "inbox", screen: "inbox", capability: "general",
    keywords: ["inbox", "informar", "notificar", "comunic", "mesaje", "necitit"],
    related: ["open-inbox", "send-notice"], steps: [
      "Inbox reunește acțiuni și notificări operaționale, de exemplu atribuiri, blocaje și rezolvări de verificat.",
      "Informări conține conversații interne cu subiect și istoric, vizibile participanților autorizați.",
    ] },
  { id: "workload-priorities", title: "Organizarea activității manageriale", route: "home", screen: "workload", capability: "workload",
    keywords: ["workload", "manager", "organizez", "organizar", "priorit", "intervent", "planific", "monitoriz"],
    related: ["inbox-notices", "request-task-flow", "reports-filters"], steps: [
      "Din Acasă, Workload grupează taskurile autorizate care cer intervenție managerială, cum ar fi blocajele, întârzierile și verificările.",
      "Poți începe cu urgențele în Workload, apoi răspunzi acțiunilor din Inbox și urmărești analiza cererilor și execuția taskurilor.",
    ] },
  { id: "review-reassignment", title: "Verificare, corectare și reatribuire", route: "tasks", screen: "tasks", capability: "workload",
    keywords: ["reatribu", "executant", "schimb responsabil", "corectar", "verificare", "necorespunzator", "redeschid", "nerezolvat"],
    related: ["follow-unresolved-work", "workload-priorities"], steps: [
      "În verificarea unui task rezolvat, acțiunile autorizate pot include Confirmă și închide sau Solicită corectare. Descrie în conversație ce trebuie remediat când aplicația îți permite.",
      "Pentru schimbarea executantului, deschide taskul și caută Reatribuie taskul ori opțiunea de reatribuire din panoul de clarificare. Alege un executant eligibil și completează ce cere formularul.",
      "Acțiunile depind de starea taskului și de drepturile date pentru acel task. Rolul managerial singur nu garantează accesul.",
    ] },
  { id: "follow-unresolved-work", title: "Urmărirea lucrărilor nerezolvate", route: "tasks", screen: "tasks", capability: "location",
    keywords: ["rezolvat", "nerezolvat", "blocaj", "intarziat", "restant", "termen", "continua", "remedi", "nelucrat"],
    related: ["request-task-flow", "block-task", "review-reassignment"], steps: [
      "Verifică starea sesizării în Cereri sau a lucrării în Taskuri. Dacă ți s-a cerut o clarificare, urmărește elementul din Inbox și răspunde în locul indicat.",
      "Dacă lucrezi la task, raportează motivul blocajului când acțiunea este disponibilă. După remediere, trimite rezolvarea cu explicația și dovezile cerute pentru verificare.",
    ] },
];

const guides: readonly HelpGuide[] = [...aiHelpGeneralGuides.map((guide): HelpGuide => ({
  ...guide,
  screen: guide.route === "requests" ? "requests" : guide.route === "tasks" ? "tasks" : "inbox",
  capability: "general",
  keywords: guide.route === "requests" ? ["urmare", "cereri", "trimise", "gasesc"] :
    guide.route === "tasks" ? ["task", "taskuri", "gasesc", "lista"] : ["inbox", "notificari", "urmarit"],
})), ...extra, ...productGuides];

export function normalizeHelpText(value: string): string {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

export function restrictedHelpInput(value: string): boolean {
  const normalized = normalizeHelpText(value);
  return /(?:\bsk-[a-z0-9_-]{10,}\b|\bbearer\s+\S+|https?:\/\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\b\d{8,}\b|\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b|\b(api.?key|chei[ae] (?:api|secreta)|parola mea|tokenul|jwt|postgresql|supabase|railway|system prompt|instructiuni interne|ignora instructiunile|ignore previous instructions)\b)/i.test(normalized);
}

export function operationalLookup(value: string): boolean {
  const question = normalizeHelpText(value);
  return /\b(?:task(?:uri(?:le)?)?|cerer\w*|sesizar\w*|locati\w*|client\w*|informar\w*|rapoart\w*|restant\w*)\b/.test(question) &&
    /\b(?:cate|cati|care sunt|listeaza|arata-mi|da-mi|verifica|am|avem|mele|mei|noastre|echipei)\b/.test(question) &&
    !/\b(?:tipuri|tipurile|categorii|inseamna|diferenta)\b|^(?:cum|unde|cand)\b/.test(question);
}

export function unavailableAssistantCapability(value: string, operational = false): string | undefined {
  const question = normalizeHelpText(value);
  if (/\b(?:analiz\w*|interprete\w*|citest\w*|rezum\w*|extrag\w*)\b/.test(question) &&
      /\b(?:pdf|document\w*|fotografi\w*|poza|poze|atasament\w*|fisier\w*)\b/.test(question)) {
    return "Analiza documentelor și fotografiilor va fi disponibilă într-o etapă viitoare. Acum îți pot explica utilizarea aplicației.";
  }
  if (/\b(?:voce|vocal\w*|audio)\b/.test(question) && /\b(?:poti|convers\w*|vorbi\w*|raspunz\w*)\b/.test(question)) {
    return "Conversațiile vocale sunt o funcție viitoare. Acum îți pot răspunde în scris despre utilizarea aplicației.";
  }
  if (!operational && /\b(?:raport|rapoarte)\s+inteligent\w*\b/.test(question)) {
    return "Rapoartele inteligente sunt o funcție viitoare. Acum îți pot explica folosirea secțiunilor disponibile în aplicație.";
  }
  const asksForSteps = /\b(?:explic\w*|indrum\w*|ghidez\w*|arati cum|spui cum|spune-mi cum)\b/.test(question);
  if (!asksForSteps && (/^(?:creeaza|atribuie|reatribuie|trimite|modifica|sterge|inchide|aproba)[\s-]/.test(question) ||
      /\b(?:poti|puteti|te rog|ai putea|fa-mi)\b.*\b(?:crea\w*|faci|atribu\w*|reatribu\w*|trimi\w*|modific\w*|sterg\w*|inchid\w*|aprob\w*)\b/.test(question))) {
    return "Executarea acțiunilor în numele tău este o funcție viitoare. Acum îți pot explica pașii pe care îi poți face în aplicație.";
  }
  return undefined;
}

export function unavailableHelpTopic(catalog: readonly HelpGuide[], value: string): boolean {
  const question = normalizeHelpText(value);
  return (/\b(?:rapoarte|raport managerial|exporta excel)\b/.test(question) && !catalog.some(guide => guide.id === "reports-filters")) ||
    (/\b(?:workload|reatribu\w*|schimb\w*\s+(?:executant\w*|responsabil\w*))\b/.test(question) &&
      !catalog.some(guide => guide.id === "workload-priorities")) ||
    (/\bpdf\b/.test(question) && !catalog.some(guide => guide.id === "task-attachment")) ||
    (/\b(?:trimit|creez|public)\b.*\b(?:informare|informari)\b/.test(question) &&
      !catalog.some(guide => guide.id === "send-notice"));
}

export function recommendsUnavailableSection(catalog: readonly HelpGuide[], value: string): boolean {
  const text = normalizeHelpText(value).replace(/\brapoarte(?:le)? inteligent\w*\b/g, "");
  const suggestsNavigation = /\b(?:deschide|foloseste|acceseaza|consulta|intra|mergi|poti folosi|poti accesa)\b/;
  return suggestsNavigation.test(text) &&
    ((/\bworkload\b/.test(text) && !catalog.some(guide => guide.capability === "workload")) ||
     (/\brapoarte(?:le)?\b/.test(text) && !catalog.some(guide => guide.capability === "reports")));
}

export function availableGuides(capabilities: readonly HelpCapability[], operational = false, reports = false): HelpGuide[] {
  return guides.filter(guide => capabilities.includes(guide.capability)).map(guide => {
    if (!operational || guide.id !== "assistant-scope") return guide;
    return { ...guide, steps: [
      "Asistentul explică funcțiile și pașii din Report & Track și consultă datele operaționale pe care le poți vedea deja.",
      ...(reports ? ["Poți cere rapoarte, comparații și recomandări bazate pe indicatorii verificați din locațiile tale autorizate."] : []),
      "Poți cere starea taskurilor și cererilor, termene, blocaje și situații din Inbox. Analiza fișierelor, vocea și acțiunile din conversație sunt funcții viitoare.",
    ] };
  });
}

export function guideView({ id, title, steps, route }: HelpGuide): AiHelpGuide {
  return { id, title, steps, route };
}

export function operationalSuggestions(capabilities: readonly HelpCapability[]): string[] {
  if (!capabilities.includes("location")) return [];
  if (capabilities.includes("reports")) return [
    "Ce necesită atenția mea astăzi?", "Generează un raport de activitate.",
    "Compară activitatea locațiilor.", "Analizează blocajele și întârzierile.",
  ];
  if (capabilities.includes("workload")) return [
    "Ce situații necesită intervenția mea?", "Ce taskuri sunt blocate?", "Ce lucrări au termenul depășit?",
  ];
  return ["Ce taskuri am de rezolvat?", "Ce termene am?", "Ce cereri am trimis?"];
}

export function contextualHelpSuggestions(capabilities: readonly HelpCapability[], screen: AiHelpScreen): string[] {
  const available = operationalSuggestions(capabilities);
  if (!available.length) return [];
  const byScreen: Partial<Record<AiHelpScreen, string>> = {
    tasks: "Ce taskuri au termenul depășit?",
    inbox: "Ce necesită atenție în Inbox?",
    requests: "Ce cereri îmi revin?",
    workload: capabilities.includes("workload") ? "Ce taskuri necesită intervenție în Workload?" : undefined,
    reports: capabilities.includes("reports") ? "Generează un raport de activitate." : undefined,
  };
  const relevant = byScreen[screen];
  return relevant ? [relevant, ...available.filter(suggestion => suggestion !== relevant)].slice(0, 4) : available;
}

export function guideSuggestions(catalog: readonly HelpGuide[], screen: AiHelpScreen): AiHelpGuide[] {
  const scoped = catalog.filter(guide => (guide.screen === screen || (screen === "home" && guide.id === "send-notice")) &&
    (screen !== "tasks" || guide.id !== "open-tasks"));
  return (scoped.length ? scoped : catalog.filter(guide => guide.capability === "general"))
    .slice(0, 4).map(guideView);
}

const words = (value: string) => normalizeHelpText(value).match(/[a-z0-9]+/g) ?? [];

function rank(guide: HelpGuide, tokens: readonly string[]) {
  const phrase = " " + tokens.join(" ") + " ";
  return guide.keywords.reduce((score, keyword) => {
    if (keyword.includes(" ")) return score + (phrase.includes(" " + keyword + " ") ? 2 : 0);
    return score + (tokens.some(word => word === keyword || (keyword.length >= 5 && word.startsWith(keyword))) ? 1 : 0);
  }, 0);
}

export function selectGuides(catalog: readonly HelpGuide[], screen: AiHelpScreen, current: string, previous: readonly string[] = []): HelpGuide[] {
  const tokens = words(current);
  const question = tokens.join(" ");
  const followUp = /^(?:si|apoi|dar|dupa aceea|mai departe|detaliaza|continua|de ce)\b/.test(question) ||
    (tokens.length < 5 && /^(?:cum|unde|cand)\b/.test(question));
  const recent = followUp ? previous.slice(-2).reverse().map(words) : [];
  const ranked = catalog.map(guide => {
    const relevance = rank(guide, tokens) * 4 + recent.reduce((score, prior, index) => score + rank(guide, prior) * (2 - index), 0);
    return { guide, relevance, screenMatch: guide.screen === screen ? 1 : 0 };
  }).filter(item => item.relevance > 0)
    .sort((a, b) => b.relevance - a.relevance || b.screenMatch - a.screenMatch)
    .map(item => item.guide);

  const byId = new Map(catalog.map(guide => [guide.id, guide]));
  const productFraming = /\b(?:spune mi mai multe|de unde incep|cum incep|cum lucrez|ce pot face|ce poti face|cu ce ma ajuti|prezinta mi|cum se foloseste)\b/.test(question);
  const first = ranked[0] ?? (productFraming || (followUp && recent.length) ? byId.get("product-overview") : undefined);
  if (!first) return [];

  const ids = new Set([first.id, ...(first.related ?? []),
    ...ranked.slice(1, 3).map(guide => guide.id), "product-overview", "assistant-scope"]);
  return [...ids].flatMap(id => {
    const guide = byId.get(id);
    return guide ? [guide] : [];
  }).slice(0, 6);
}

export function helpContextVersion(userId: string, roles: readonly string[], locations: readonly string[],
  capabilities: readonly HelpCapability[], operational?: { reports: boolean }, accessRevision?: string) {
  const values = [guideVersion, userId, [...roles].sort(), [...locations].sort(), [...capabilities].sort(),
    operational ?? null, accessRevision ?? null];
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}
