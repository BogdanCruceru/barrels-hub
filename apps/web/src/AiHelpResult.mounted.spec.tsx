// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { aiHelpReplySchema, type AiOperationalResult } from "@barrels/contracts";
import { describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { AiHelpMarkdown, AiHelpResult, aiHelpResultDestination, aiHelpShortLead } from "./AiHelpResult";
import { dispatchClick, mountReact } from "./test/mounted-react";

const id = "a1f00300-0000-4000-8000-000000080001";
const result: AiOperationalResult = {
  title: "Raport operațional", asOf: "2026-12-09T22:00:00.000Z", timezone: "Europe/Bucharest",
  filters: { view: "report", state: null, withinState: null, period: "this_month", from: null, to: null,
    location: "Nord", division: null, assignee: null, requestKind: null, subject: null, group: "location",
    compare: true, reportDomain: "tasks", compareWith: null, reset: false },
  periods: [{ label: "Perioada selectată", from: "2026-11-30T22:00:00.000Z", until: "2026-12-09T22:00:00.000Z" }],
  locations: ["Nord"], facts: [{ id: "blocked", label: "Taskuri blocate", value: 1, unit: "count" },
    { id: "resolution_hours", label: "Durată mediană", value: 72, unit: "hours", sample: 1 }],
  tables: [{ title: "Taskuri pe stări", columns: ["Cod", "Stare"],
    rows: [{ cells: ["P3-T01", "BLOCKED"], destination: { route: "tasks", id } }] }],
  sources: ["reports"], limits: ["Bază comparabilă."],
  narrative: { observations: ["blocked"], interpretations: [], recommendations: [{ action: "review_blocks", facts: ["blocked"] }] },
};

describe("AI help result presentation", () => {
  it("changes the presentation without losing conclusions, authorized links or limitations", async () => {
    const presented = { ...result, presentation: { detail: "report" as const, conclusions: ["Am verificat concluzia."],
      recommendations: [{ text: "Acțiune opțională." }, { text: "Consultă elementul sursă.", reference: {
        label: "Deschide taskul", destination: { route: "tasks" as const, id },
      } }], metrics: ["blocked"] } };
    const view = (detail: "short" | "detailed", style: "managerial" | "structured", explicitAdvice = false) =>
      <MemoryRouter><AiHelpResult result={presented} format={{ detail, style, practicalRecommendations: false }}
        explicitAdvice={explicitAdvice} location={{ pathname: "/", key: "local", hash: "", search: "", state: null }}
        onNavigate={() => undefined} /></MemoryRouter>;
    const ui = await mountReact(view("short", "managerial"));
    try {
      const headings = () => [...ui.container.querySelectorAll("h4")].map(heading => heading.textContent);
      expect(headings()).toEqual(["Elemente sursă", "Indicatori", "Surse", "Limite"]);
      expect(ui.container.querySelector("details:has(summary)")?.textContent).toContain("Explicația concluziei");
      expect(ui.container.textContent).toContain("Am verificat concluzia.");
      expect(ui.container.textContent).not.toContain("Acțiune opțională.");
      expect(ui.container.querySelector(".ai-help-recommendation-link")?.getAttribute("href")).toBe("/tasks?taskId=" + id);
      expect(ui.container.querySelector(".ai-help-result-sources a")?.getAttribute("href")).toBe("/admin/reports");
      const limit = [...ui.container.querySelectorAll("li")].find(item => item.textContent === "Bază comparabilă.");
      expect(limit?.closest("details")).toBeNull();
      const tables = [...ui.container.querySelectorAll("summary")].find(item => item.textContent === "Tabelele analizei");
      expect(tables?.closest("details")?.open).toBe(false);
      await ui.rerender(view("detailed", "structured", true));
      expect(headings()).toEqual(["Indicatori", "Concluzii", "Recomandări", "Surse"]);
      expect(ui.container.querySelector<HTMLDetailsElement>("details:has(table)")?.open).toBe(true);
      expect(ui.container.textContent).toContain("Acțiune opțională.");
      expect(ui.container.textContent).toContain("Bază comparabilă.");
      expect(ui.container.textContent).toContain("Durată mediană");
    } finally { await ui.unmount(); }
  });

  it("keeps the two distinct signals for the same task while shortening the primary text", () => {
    const attention = { ...result, filters: { ...result.filters, view: "attention" as const, group: null },
      facts: ["attention_tasks", "overdue", "unacknowledged"].map(id => ({ id, label: id, value: 1, unit: "count" as const })) };
    const text = "Un singur task are termenul depășit și așteaptă preluarea.";
    const lead = aiHelpShortLead(text, attention);
    expect(lead).toBe("Un task este întârziat și nepreluat.");
    expect(lead.length).toBeLessThan(text.length * 0.7);
  });

  it("uses safe Markdown elements without interpreting links or HTML", async () => {
    const ui = await mountReact(<AiHelpMarkdown text={"## Titlu\nText **accentuat**.\n- Primul\n- Al doilea\n1. Pas\n2. Următorul\n\n<script>local</script> [link](https://example.test)"} />);
    try {
      expect(ui.container.querySelector("h3")?.textContent).toBe("Titlu");
      expect(ui.container.querySelector("strong")?.textContent).toBe("accentuat");
      expect(ui.container.querySelectorAll("ul li")).toHaveLength(2);
      expect(ui.container.querySelectorAll("ol li")).toHaveLength(2);
      expect(ui.container.querySelectorAll("script, a")).toHaveLength(0);
      expect(ui.container.textContent).toContain("<script>local</script>");
    } finally { await ui.unmount(); }
  });

  it("reveals Markdown in its semantic elements without a partial numeric value", async () => {
    const text = "## Raport\nAu fost **1234 cazuri verificate**.\n- Continuă cu lista.";
    const ui = await mountReact(<AiHelpMarkdown text={text} characters={16} />);
    try {
      expect(ui.container.querySelector("h3")?.textContent).toBe("Raport");
      expect(ui.container.querySelector("p")?.textContent).toBe("Au fost ");
      expect(ui.container.querySelector("strong")).toBeNull();
      expect(ui.container.querySelector("ul")).toBeNull();
      await ui.rerender(<AiHelpMarkdown text={text} characters={26} />);
      expect(ui.container.querySelector("strong")?.textContent).toBe("1234 cazuri ");
      expect(ui.container.textContent).not.toMatch(/\*\*|##/);
      await ui.rerender(<AiHelpMarkdown text={text} />);
      expect(ui.container.querySelector("ul li")?.textContent).toBe("Continuă cu lista.");
    } finally { await ui.unmount(); }
  });

  it("offers a useful narrative prefix before adding authorized links and report blocks", async () => {
    const presented = { ...result, presentation: { detail: "report" as const, conclusions: ["În Nord sunt 4 sesizări."],
      recommendations: [{ text: "Verifică sesizările din Nord.", reference: {
        label: "Deschide taskul", destination: { route: "tasks" as const, id },
      } }], metrics: ["blocked"] } };
    const render = (characters?: number) => <MemoryRouter><AiHelpResult result={presented} narrativeCharacters={characters}
      location={{ pathname: "/", key: "local", hash: "", search: "", state: null }} onNavigate={() => undefined} /></MemoryRouter>;
    const ui = await mountReact(render(presented.presentation.conclusions[0]!.length + 10));
    try {
      expect(ui.container.textContent).toContain("În Nord sunt 4 sesizări.");
      expect(ui.container.querySelector("ol li")?.textContent?.trim()).toBe("Verifică");
      expect(ui.container.querySelector("a, table, dl")).toBeNull();
      await ui.rerender(render());
      expect(ui.container.querySelector("ol .ai-help-recommendation-link")?.getAttribute("href")).toBe("/tasks?taskId=" + id);
      expect(ui.container.querySelector("table")).not.toBeNull();
      expect(ui.container.querySelector("dl")).not.toBeNull();
    } finally { await ui.unmount(); }
  });

  it("shows grouped priority signals in a short answer without losing the recommendation link", async () => {
    const priority = { ...result, filters: { ...result.filters, view: "attention" as const, compare: null, reportDomain: null },
      sources: ["tasks" as const], presentation: { detail: "point" as const, conclusions: [], recommendations: [{
        text: "Confirmă următoarea actualizare.", reference: { label: "Deschide taskul", destination: { route: "tasks" as const, id } },
      }], metrics: [] },
      tables: [{ title: "Semnale de atenție", columns: ["Locație", "Termen trecut", "Blocaje"], rows: [{ cells: ["Nord", "4", "2"] }] }] };
    const ui = await mountReact(<MemoryRouter><AiHelpResult result={priority}
      location={{ pathname: "/", key: "local", hash: "", search: "", state: null }} onNavigate={() => undefined} /></MemoryRouter>);
    try {
      expect(ui.container.querySelector("caption")?.textContent).toBe("Semnale de atenție");
      expect(ui.container.querySelector(".ai-help-recommendation-link")?.textContent).toBe("Deschide taskul");
    } finally { await ui.unmount(); }
  });

  it("uses separate semantic list items for inline bullets", async () => {
    const ui = await mountReact(<AiHelpMarkdown text={"Priorități • Verifică blocajele • Confirmă termenele\n\nAcțiuni: - Deschide Inbox - Revizuiește cererile"} />);
    try {
      expect([...ui.container.querySelectorAll("ul li")].map(item => item.textContent))
        .toEqual(["Verifică blocajele", "Confirmă termenele", "Deschide Inbox", "Revizuiește cererile"]);
      expect(ui.container.querySelector("p")?.textContent).toBe("Priorități");
    } finally { await ui.unmount(); }
  });

  it("puts conclusions and verified actions before details and reveals zero rows only on demand", async () => {
    const presented = { ...result, presentation: { detail: "report" as const, conclusions: ["Concluzie verificată."],
      recommendations: [{ text: "Verifică blocajul.", reference: { label: "P3-T01 · Nord", destination: { route: "tasks" as const, id } } }],
      metrics: ["blocked"] }, tables: [{ title: "Distribuție pe stări", columns: ["Stare", "Perioada selectată", "Perioada de comparație"],
        rows: [{ cells: ["BLOCKED", "1", "0"] }, { cells: ["IN_PROGRESS", "0", "0"] }, { cells: ["ASSIGNED", "0", "2"] }] }] };
    const ui = await mountReact(<MemoryRouter><AiHelpResult result={presented}
      location={{ pathname: "/", key: "local", hash: "", search: "", state: null }} onNavigate={() => undefined} /></MemoryRouter>);
    try {
      expect([...ui.container.querySelectorAll("h4")].map(heading => heading.textContent))
        .toEqual(["Concluzii", "Recomandări", "Indicatori", "Surse"]);
      expect(ui.container.querySelector("details:has(table)")?.hasAttribute("open")).toBe(false);
      expect(ui.container.querySelectorAll("tbody tr")).toHaveLength(2);
      expect(ui.container.querySelector("li a")?.getAttribute("href")).toBe("/tasks?taskId=" + id);
      await dispatchClick(ui.container.querySelector<HTMLButtonElement>(".ai-help-table-controls")!);
      expect(ui.container.querySelectorAll("tbody tr")).toHaveLength(3);
      await dispatchClick(ui.container.querySelector<HTMLButtonElement>(".ai-help-table-controls")!);
      expect(ui.container.querySelectorAll("tbody tr")).toHaveLength(2);
    } finally { await ui.unmount(); }
  });

  it("shows both inclusive civil periods and their partial observation in Europe/Bucharest", async () => {
    const comparative: AiOperationalResult = { ...result, asOf: "2026-12-10T15:00:00.000Z",
      periods: [
        { label: "Perioada selectată", from: "2026-11-10T22:00:00.000Z", until: "2026-12-10T22:00:00.000Z",
          observedUntil: "2026-12-10T15:00:00.000Z" },
        { label: "Perioada de comparație", from: "2026-10-11T21:00:00.000Z", until: "2026-11-10T22:00:00.000Z",
          observedUntil: "2026-11-10T15:00:00.000Z" },
      ] };
    const ui = await mountReact(<MemoryRouter><AiHelpResult result={comparative}
      location={{ pathname: "/", key: "local", hash: "", search: "", state: null }} onNavigate={() => undefined} /></MemoryRouter>);
    try {
      const current = ui.container.querySelector(".ai-help-periods li:first-child")?.textContent;
      const prior = ui.container.querySelector(".ai-help-periods li:last-child")?.textContent;
      expect(current).toMatch(/Perioada selectată 11 nov\. 2026 – 10 dec\. 2026 · date până la .*17:00/);
      expect(prior).toMatch(/Perioada de comparație 12 oct\. 2026 – 10 nov\. 2026 · date până la .*17:00/);
      expect(ui.container.querySelector(".ai-help-result-context")?.textContent).toMatch(/17:00 · Europe\/Bucharest/);
    } finally { await ui.unmount(); }
  });

  it("renders evidence in semantic tables and links only into the verified application routes", async () => {
    const ui = await mountReact(<MemoryRouter><AiHelpResult result={result}
      location={{ pathname: "/", key: "local", hash: "", search: "", state: null }} onNavigate={() => undefined} /></MemoryRouter>);
    try {
      expect(ui.container.querySelector("caption")?.textContent).toBe("Taskuri pe stări");
      expect(ui.container.querySelector("dd")?.textContent).toBe("1");
      expect(ui.container.textContent).toContain("72 h");
      expect(ui.container.textContent).toContain("Eșantion 1");
      expect(ui.container.textContent).toContain("Recomandări");
      expect(ui.container.querySelector("tbody a")?.getAttribute("href")).toBe("/tasks?taskId=" + id);
      expect(ui.container.querySelector(".ai-help-result-sources a")?.getAttribute("href")).toBe("/admin/reports");
      expect(aiHelpResultDestination("inbox","//example.test")).toBe("/inbox");
      expect(aiHelpResultDestination("reports",id)).toBe("/admin/reports");
    } finally { await ui.unmount(); }
  });
});

describe.skipIf(!process.env.BH_BLOCK1_FINAL_UI_DIR)("exact validated Windows and Linux fixture responses in the Web UI", () => {
  it.each(["win32", "linux"])("renders the report and guide returned through %s", async platform => {
    const json = JSON.parse(readFileSync(join(process.env.BH_BLOCK1_FINAL_UI_DIR!, platform + "-comparative.json"), "utf8"));
    const report = aiHelpReplySchema.parse(json.report);
    const guide = aiHelpReplySchema.parse(json.guide);
    expect([report.status, guide.status]).toEqual(["answered", "answered"]);
    expect(report.result?.narrative?.interpretations).toContainEqual({ fact: "delta_tasks", direction: "increase" });
    const ui = await mountReact(<MemoryRouter><AiHelpMarkdown text={guide.text} /><AiHelpResult result={report.result!}
      location={{ pathname: "/", key: "local", hash: "", search: "", state: null }} onNavigate={() => undefined} /></MemoryRouter>);
    try {
      expect(ui.container.textContent).toContain(guide.text);
      expect(ui.container.textContent).toMatch(/crescut|diferenț|față/i);
      expect(ui.container.querySelector("table")).not.toBeNull();
      expect(ui.container.textContent).toContain("Locația A");
      expect(ui.container.textContent).not.toContain("BLOCK1_PRIVATE_SYNTHETIC");
      expect(ui.container.textContent).not.toContain("rs_block1_fixture");
    } finally { await ui.unmount(); }
  });
});
