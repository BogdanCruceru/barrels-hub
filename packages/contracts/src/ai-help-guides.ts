import type { AiHelpGuide } from "./ai-help";

export const aiHelpGeneralGuides: readonly AiHelpGuide[] = [
  { id: "open-requests", title: "Unde urmăresc cererile trimise?", route: "requests", steps: [
    "Deschide Cereri din navigarea principală.", "Alege cererea și verifică starea din detalii.",
  ] },
  { id: "open-tasks", title: "Unde găsesc taskurile?", route: "tasks", steps: [
    "Deschide Taskuri din navigarea principală.", "Alege un task vizibil pentru a-i vedea detaliile.",
  ] },
  { id: "open-inbox", title: "Unde văd ce am de urmărit?", route: "inbox", steps: [
    "Deschide Inbox din navigarea principală.", "Alege elementul de urmărit pentru a continua în aplicație.",
  ] },
];
