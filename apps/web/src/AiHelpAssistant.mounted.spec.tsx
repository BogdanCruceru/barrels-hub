// @vitest-environment jsdom
import { useState } from "react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aiHelpGeneralGuides, type AiHelpPreferences, type AiHelpReply, type AiHelpSavedSummary, type AiOperationalFilters } from "@barrels/contracts";
import { AiHelpAssistant } from "./AiHelpAssistant";
import { askAiHelp, deleteAiHelpSaved, getAiHelpCatalog, listAiHelpSaved, openAiHelpSaved, putAiHelpPreferences, putAiHelpSaved, revalidateAiHelp, setAiHelpFeedback } from "./api";
import { advanceTimers, dispatchClick, dispatchEventInAct, enableReactActEnvironment, mountReact, runInAct } from "./test/mounted-react";

vi.mock("./api", async importOriginal => ({
  ...await importOriginal<typeof import("./api")>(),
  askAiHelp: vi.fn(),
  getAiHelpCatalog: vi.fn(),
  revalidateAiHelp: vi.fn(),
  setAiHelpFeedback: vi.fn(),
  listAiHelpSaved: vi.fn(),
  openAiHelpSaved: vi.fn(),
  putAiHelpSaved: vi.fn(),
  putAiHelpPreferences: vi.fn(),
  deleteAiHelpSaved: vi.fn(),
}));

function fixture(initialDraft = "") {
  function Screen() {
    const [account, setAccount] = useState<string | null>("first");
    const [draft, setDraft] = useState(initialDraft);
    return <>
      <header>{account && <AiHelpAssistant key={account} token={account} accountId={account} />}</header>
      <input aria-label="Ciornă locală" value={draft} onChange={event => setDraft(event.target.value)} />
      <button type="button" onClick={() => setAccount("second")}>Schimbă contul</button>
      <button type="button" onClick={() => setAccount(null)}>Deconectare</button>
    </>;
  }
  const router = createMemoryRouter([{ path: "*", Component: Screen }], { initialEntries: ["/requests?view=trimise"] });
  return router;
}

const catalog = (enabled: boolean) => ({
  screen: "requests" as const, generationEnabled: enabled, version: "ro-test", contextVersion: "a".repeat(64),
  suggestions: [aiHelpGeneralGuides[0]!], guides: [...aiHelpGeneralGuides],
});

describe("native help panel", () => {
  let restoreAct: () => void;
  const dialogMethods = ["show", "showModal", "close"] as const;
  const originalMethods = dialogMethods.map(name => Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, name));
  beforeEach(() => {
    restoreAct = enableReactActEnvironment();
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    for (const name of dialogMethods) {
      Object.defineProperty(HTMLDialogElement.prototype, name, { configurable: true, value: vi.fn(function (this: HTMLDialogElement) {
        this.open = name !== "close";
      }) });
    }
    vi.mocked(getAiHelpCatalog).mockImplementation(async () => catalog(true));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    dialogMethods.forEach((name, index) => {
      const original = originalMethods[index];
      if (original) Object.defineProperty(HTMLDialogElement.prototype, name, original);
      else Reflect.deleteProperty(HTMLDialogElement.prototype, name);
    });
    restoreAct();
  });

  it("applies saved preferences to answers, overrides both formats for one turn, and resets explicitly", async () => {
    let saved: AiHelpPreferences | null = null;
    const source = aiHelpGeneralGuides[0]!;
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)", addEventListener() {}, removeEventListener() {},
    }));
    vi.mocked(getAiHelpCatalog).mockImplementation(async (_token, screen) => ({
      ...catalog(true), screen, personalization: { preferences: saved, suggestions: ["Ce cereri am trimis?"] },
    }));
    vi.mocked(putAiHelpPreferences).mockImplementation(async (_token, _id, preferences) => {
      saved = preferences;
      return { preferences: saved };
    });
    vi.mocked(askAiHelp).mockImplementation(async (_token, sent) => ({
      requestId: sent.requestId, status: "answered", text: "Deschide lista de cereri.", sources: [source],
    }));
    const router = fixture();
    const ui = await mountReact(<RouterProvider router={router} />);
    try {
      await dispatchClick(ui.container.querySelector(".ai-help-trigger")!);
      expect(askAiHelp).not.toHaveBeenCalled();
      expect(vi.mocked(getAiHelpCatalog).mock.lastCall?.at(-1)).toBe(true);
      const settings = ui.container.querySelector<HTMLDetailsElement>(".ai-help-preferences")!;
      const [detail, style] = settings.querySelectorAll("select");
      expect(detail!.value).toBe("balanced");
      expect(style!.value).toBe("conversational");
      await dispatchClick(settings.querySelector("summary")!);
      const select = async (control: HTMLSelectElement, value: string) => {
        control.value = value;
        await dispatchEventInAct(control, new Event("change", { bubbles: true }));
      };
      await select(detail!, "short");
      await select(style!, "managerial");
      expect(putAiHelpPreferences).not.toHaveBeenCalled();
      await dispatchEventInAct(settings.querySelector("form")!, new Event("submit", { bubbles: true, cancelable: true }));
      expect(putAiHelpPreferences).toHaveBeenLastCalledWith("first", "first", {
        detail: "short", style: "managerial", practicalRecommendations: true, adaptedSuggestions: true,
      }, expect.any(AbortSignal));
      expect(settings.textContent).toContain("Preferințele au fost salvate.");
      expect(askAiHelp).not.toHaveBeenCalled();
      expect(ui.container.querySelector(".ai-help-suggestion")?.textContent).toBe("Ce cereri am trimis?");

      const ask = async (question: string) => {
        const input = ui.container.querySelector("textarea")!;
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, question);
        await dispatchEventInAct(input, new Event("input", { bubbles: true }));
        await dispatchEventInAct(input.form!, new Event("submit", { bubbles: true, cancelable: true }));
        return ui.container.querySelector<HTMLDivElement>(".ai-help-history article:last-child .ai-help-answer")!;
      };
      const first = await ask("Cum consult cererile?");
      expect(first.querySelector("h3")?.textContent).toBe("Sinteză managerială");
      expect(first.querySelector("details")?.open).toBe(false);
      const second = await ask("Răspunde în format structurat și în detaliu: Cum consult cererile?");
      expect(second.querySelector("h3")?.textContent).toBe("Răspuns structurat");
      expect(second.querySelector("details")?.open).toBe(true);
      expect(second.textContent).toContain(source.title);
      expect(vi.mocked(askAiHelp).mock.lastCall?.at(-1)).toBe(true);
      expect(putAiHelpPreferences).toHaveBeenCalledTimes(1);
      const third = await ask("Cum consult din nou?");
      expect(third.querySelector("h3")?.textContent).toBe("Sinteză managerială");

      await dispatchClick(settings.querySelector('button[type="button"]')!);
      expect(putAiHelpPreferences).toHaveBeenLastCalledWith("first", "first", null, expect.any(AbortSignal));
      expect(settings.textContent).toContain("Preferințele au fost resetate.");
      expect((await ask("Unde găsesc cererile?")).querySelector(".ai-help-answer-heading")).toBeNull();
      expect(askAiHelp).toHaveBeenCalledTimes(4);
    } finally { await ui.unmount(); router.dispose(); }
  });

  it("does not apply an unsaved preference or a late save to another account", async () => {
    const first = { detail: "short", style: "structured", practicalRecommendations: false, adaptedSuggestions: false } as const;
    vi.mocked(getAiHelpCatalog).mockImplementation(async token => ({
      ...catalog(true), personalization: { preferences: token === "first" ? first : null, suggestions: ["Sugestie adaptată"] },
    }));
    let finish: (value: { preferences: AiHelpPreferences | null }) => void = () => undefined;
    vi.mocked(putAiHelpPreferences).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const router = fixture();
    const ui = await mountReact(<RouterProvider router={router} />);
    try {
      await dispatchClick(ui.container.querySelector(".ai-help-trigger")!);
      expect(ui.container.querySelector(".ai-help-suggestion")?.textContent).toBe(aiHelpGeneralGuides[0]!.title);
      expect(ui.container.textContent).not.toContain("Sugestie adaptată");
      const settings = ui.container.querySelector(".ai-help-preferences")!;
      await dispatchClick(settings.querySelector("summary")!);
      await dispatchClick(settings.querySelectorAll('input[type="checkbox"]')[1]!);
      expect(ui.container.textContent).not.toContain("Sugestie adaptată");
      await dispatchEventInAct(settings.querySelector("form")!, new Event("submit", { bubbles: true, cancelable: true }));
      const [, , pendingUpdate, signal] = vi.mocked(putAiHelpPreferences).mock.lastCall!;
      expect(pendingUpdate?.adaptedSuggestions).toBe(true);
      const switcher = [...ui.container.querySelectorAll("button")].find(button => button.textContent === "Schimbă contul")!;
      await dispatchClick(switcher);
      expect(signal.aborted).toBe(true);
      await runInAct(() => finish({ preferences: pendingUpdate }));
      await dispatchClick(ui.container.querySelector(".ai-help-trigger")!);
      expect(ui.container.querySelector("select")?.value).toBe("balanced");
      expect(ui.container.textContent).not.toContain("Preferințele au fost salvate.");
      expect(ui.container.textContent).not.toContain("Sugestie adaptată");
      expect(askAiHelp).not.toHaveBeenCalled();
    } finally { await ui.unmount(); router.dispose(); }
  });

  it("leaves the application mounted and returns focus and route on close", async () => {
    const router = fixture();
    const mounted = await mountReact(<RouterProvider router={router} />);
    try {
      const button = mounted.container.querySelector<HTMLButtonElement>(".ai-help-trigger")!;
      const input = mounted.container.querySelector<HTMLInputElement>("input")!;
      input.value = "Text înainte de asistent";
      const key = router.state.location.key;
      await dispatchClick(button);
      expect(mounted.container.querySelector("dialog")?.open).toBe(true);
      expect(mounted.container.textContent).toContain("Unde urmăresc cererile trimise?");
      await dispatchClick(mounted.container.querySelector(".ai-help-close")!);
      expect(mounted.container.querySelector("dialog")?.open).toBe(false);
      expect(mounted.container.querySelector("input")).toBe(input);
      expect(input.value).toBe("Text înainte de asistent");
      expect(router.state.location).toMatchObject({ pathname: "/requests", search: "?view=trimise", key });
      expect(document.activeElement).toBe(button);
    } finally { await mounted.unmount(); router.dispose(); }
  });

  it("uses the mobile modal, closes on a native back request and retains static guides while disabled", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    vi.mocked(getAiHelpCatalog).mockResolvedValue(catalog(false));
    const router = fixture();
    const mounted = await mountReact(<RouterProvider router={router} />);
    try {
      await dispatchClick(mounted.container.querySelector(".ai-help-trigger")!);
      expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledTimes(1);
      expect(mounted.container.querySelector("dialog form")).toBeNull();
      expect(mounted.container.querySelector("dialog a")?.getAttribute("href")).toBe("/requests");
      const panel = mounted.container.querySelector("dialog")!;
      await dispatchEventInAct(panel, new Event("cancel", { cancelable: true }));
      expect(panel.open).toBe(false);
      expect(router.state.location.pathname).toBe("/requests");
      expect(askAiHelp).not.toHaveBeenCalled();
    } finally { await mounted.unmount(); router.dispose(); }
  });

  it("does not display an old reply after switching sessions and keeps a stable id for a double tap", async () => {
    const router = fixture();
    const mounted = await mountReact(<RouterProvider router={router} />);
    let respond: (value: Awaited<ReturnType<typeof askAiHelp>>) => void = () => undefined;
    vi.mocked(askAiHelp).mockImplementation(() => new Promise(resolve => { respond = resolve; }));
    try {
      await dispatchClick(mounted.container.querySelector(".ai-help-trigger")!);
      await dispatchClick(mounted.container.querySelector(".ai-help-suggestion")!);
      const form = mounted.container.querySelector("dialog form")!;
      await dispatchEventInAct(form, new Event("submit", { bubbles: true, cancelable: true }));
      await dispatchEventInAct(form, new Event("submit", { bubbles: true, cancelable: true }));
      expect(askAiHelp).toHaveBeenCalledTimes(1);
      const [, sent, signal] = vi.mocked(askAiHelp).mock.calls[0]!;
      const switcher = [...mounted.container.querySelectorAll("button")].find(button => button.textContent === "Schimbă contul")!;
      await dispatchClick(switcher);
      expect(signal.aborted).toBe(true);
      respond({ requestId: sent.requestId, status: "answered", text: "Răspuns al primului utilizator", sources: [] });
      await dispatchClick(mounted.container.querySelector(".ai-help-trigger")!);
      expect(mounted.container.textContent).not.toContain("Răspuns al primului utilizator");
    } finally { await mounted.unmount(); router.dispose(); }
  });

  it("reloads help for the new section with the same conversation and drops it on logout", async () => {
    const router = fixture("Ciornă păstrată la navigare");
    vi.mocked(getAiHelpCatalog).mockImplementation(async (_token, screen) => ({ ...catalog(true), screen }));
    let lateReply: ((value: Awaited<ReturnType<typeof askAiHelp>>) => void) | undefined;
    vi.mocked(askAiHelp)
      .mockImplementationOnce(async (_token, sent) => ({
        requestId: sent.requestId, status: "answered", text: "Răspuns păstrat între secțiuni", sources: [],
      }))
      .mockImplementationOnce(() => new Promise(resolve => { lateReply = resolve; }));
    const mounted = await mountReact(<RouterProvider router={router} />);
    try {
      await dispatchClick(mounted.container.querySelector(".ai-help-trigger")!);
      await dispatchClick(mounted.container.querySelector(".ai-help-suggestion")!);
      await dispatchEventInAct(mounted.container.querySelector("dialog form")!, new Event("submit", { bubbles: true, cancelable: true }));
      const panel = mounted.container.querySelector("dialog")!;
      const draft = mounted.container.querySelector<HTMLInputElement>("input")!;
      await vi.waitFor(() => expect(panel.textContent).toContain("Răspuns păstrat între secțiuni"));
      await runInAct(() => router.navigate("/tasks?view=mine"));
      expect(vi.mocked(getAiHelpCatalog).mock.lastCall?.[1]).toBe("tasks");
      expect(panel.textContent).toContain("Răspuns păstrat între secțiuni");
      expect(mounted.container.querySelector("input")).toBe(draft);
      expect(draft.value).toBe("Ciornă păstrată la navigare");
      await dispatchClick(panel.querySelector(".ai-help-suggestions summary")!);
      await dispatchClick(panel.querySelector(".ai-help-suggestion")!);
      await dispatchEventInAct(panel.querySelector("form")!, new Event("submit", { bubbles: true, cancelable: true }));
      const [, sent, signal] = vi.mocked(askAiHelp).mock.calls[1]!;
      expect(sent.screen).toBe("tasks");
      expect(sent.previousQuestions).toHaveLength(1);
      const logout = [...mounted.container.querySelectorAll("button")].find(button => button.textContent === "Deconectare")!;
      await dispatchClick(logout);
      expect(signal.aborted).toBe(true);
      expect(mounted.container.querySelector("dialog")).toBeNull();
      lateReply?.({ requestId: sent.requestId, status: "answered", text: "Răspuns întârziat după deconectare", sources: [] });
      const login = [...mounted.container.querySelectorAll("button")].find(button => button.textContent === "Schimbă contul")!;
      await dispatchClick(login);
      await dispatchClick(mounted.container.querySelector(".ai-help-trigger")!);
      expect(mounted.container.textContent).not.toContain("Răspuns păstrat între secțiuni");
      expect(mounted.container.textContent).not.toContain("Răspuns întârziat după deconectare");
    } finally { await mounted.unmount(); router.dispose(); }
  });

  it("preserves operational filters across a turn and switches context to the latest guide", async () => {
    const router = fixture();
    const filters: AiOperationalFilters = { view: "tasks", state: "blocked", withinState: null, period: null,
      from: null, to: null, location: null, division: null, assignee: "me", requestKind: null, subject: null,
      group: null, compare: null, reportDomain: null, compareWith: null, reset: false };
    vi.mocked(getAiHelpCatalog).mockImplementation(async () => ({
      ...catalog(true), operational: { reports: false }, operationalObjectives: true,
    }));
    vi.mocked(askAiHelp)
      .mockImplementationOnce(async (_token, sent) => ({
        requestId: sent.requestId, status: "answered", text: "Fapte verificate", sources: [],
        operationalObjective: { goal: "recommend" },
        result: { title: "Taskuri", asOf: "2026-12-10T09:00:00.000Z", timezone: "Europe/Bucharest", filters,
          periods: [], locations: [], facts: [], tables: [], sources: ["tasks"], limits: [] },
      }))
      .mockImplementation(async (_token, sent) => ({ requestId: sent.requestId, status: "answered",
        text: "Ghid verificat", sources: [aiHelpGeneralGuides[0]!] }));
    const mounted = await mountReact(<RouterProvider router={router} />);
    try {
      await dispatchClick(mounted.container.querySelector(".ai-help-trigger")!);
      for (let turn = 0; turn < 3; turn++) {
        const panel = mounted.container.querySelector("dialog")!;
        if (turn === 1) await dispatchClick(panel.querySelector(".ai-help-suggestions summary")!);
        await dispatchClick(panel.querySelector(".ai-help-suggestion")!);
        await dispatchEventInAct(panel.querySelector("form")!, new Event("submit", { bubbles: true, cancelable: true }));
      }
      const calls = vi.mocked(askAiHelp).mock.calls;
      expect(calls.map(call => call[1].operational)).toEqual([true, true, true]);
      expect(calls.map(call => call[1].operationalObjective)).toEqual([null, { goal: "recommend" }, null]);
      expect(calls[1]?.[1].operationalContext).toEqual(filters);
      expect(calls[1]?.[1].operationalPreviousQuestion).toEqual(calls[0]?.[1].question);
      expect(calls[2]?.[1].operationalContext).toBeUndefined();
      expect(calls[2]?.[1].operationalPreviousQuestion).toBeUndefined();
      expect(calls[2]?.[1].previousQuestions).toHaveLength(1);
    } finally { await mounted.unmount(); router.dispose(); }
  });

  it("reformulează exact analiza reverificată și răspunde la parafraze fără o nouă generare", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    const proof = "a".repeat(64) + "." + "b".repeat(64);
    const asOf = "2026-12-12T10:00:00.000Z";
    const text = "În aria consultată apar 3 taskuri cu termenul depășit, 1 task blocat, 2 taskuri nepreluate și o cerere în Inbox.";
    const filters: AiOperationalFilters = { view: "attention", state: null, withinState: null, period: null,
      from: null, to: null, location: null, division: null, assignee: null, requestKind: null, subject: null, group: null,
      compare: null, reportDomain: null, compareWith: null, reset: false };
    const preferences = { detail: "balanced", style: "managerial", practicalRecommendations: false, adaptedSuggestions: true } as const;
    vi.mocked(getAiHelpCatalog).mockImplementation(async () => ({ ...catalog(true), operational: { reports: false },
      revalidation: true, operationalSelections: true, personalization: { preferences, suggestions: [] } }));
    vi.mocked(revalidateAiHelp).mockImplementation(async (_token, { results }) => ({ visible: results.map(item => item.id) }));
    vi.mocked(askAiHelp).mockImplementation(async (_token, sent) => ({
      requestId: sent.requestId, status: "answered", text, sources: [], operationalProof: proof,
      result: { title: "Priorități", asOf, timezone: "Europe/Bucharest", filters, periods: [], locations: [], tables: [],
        facts: [{ id: "attention_tasks", label: "Taskuri distincte", value: 5, unit: "count" },
          { id: "overdue", label: "Termene depășite", value: 3, unit: "count" }],
        sources: ["tasks"], limits: ["Semnalele se pot suprapune."],
        presentation: { detail: "point", conclusions: ["Am verificat starea și termenele."],
          metrics: ["overdue"], recommendations: [{ text: "Confirmă următoarea actualizare." }] } },
    }));
    const router = fixture();
    const ui = await mountReact(<RouterProvider router={router} />);
    try {
      await dispatchClick(ui.container.querySelector(".ai-help-trigger")!);
      const send = async (question: string) => {
        const input = ui.container.querySelector<HTMLTextAreaElement>(".ai-help-compose textarea")!;
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, question);
        await dispatchEventInAct(input, new Event("input", { bubbles: true }));
        await dispatchEventInAct(input.form!, new Event("submit", { bubbles: true, cancelable: true }));
      };
      const answer = () => ui.container.querySelector(".ai-help-answer")!;
      const lead = () => answer().querySelector(".ai-help-answer-direct")!.textContent ?? "";
      await send("Ce situații necesită atenția mea?");
      const requestId = vi.mocked(askAiHelp).mock.lastCall![1].requestId;
      expect(lead()).toBe(text);
      expect(answer().textContent).not.toContain("Confirmă următoarea actualizare.");
      await send("Prezintă-mi aceleași informații pe scurt.");
      expect(lead()).toBe("5 taskuri distincte necesită atenție.");
      expect(answer().textContent).toContain(text);
      expect(answer().querySelector(".ai-help-result-sources a")?.getAttribute("href")).toBe("/tasks");
      expect(answer().textContent).toContain("Semnalele se pot suprapune.");
      expect(vi.mocked(revalidateAiHelp).mock.lastCall![1].results).toEqual([{ id: requestId, filters, asOf,
        proof, periodAsOf: undefined, selection: undefined, checkedAt: undefined }]);
      await send("Rezumă răspunsul anterior.");
      expect(lead().length).toBeLessThan(text.length / 2);
      await send("Explică-mi mai detaliat.");
      expect(lead()).toBe(text);
      expect([...answer().querySelectorAll<HTMLDetailsElement>("details")].filter(item => item.open)).toHaveLength(2);
      expect(answer().textContent).toContain("Am verificat starea și termenele.");
      await send("Spune-mi doar concluzia.");
      expect(answer().querySelector("summary")?.textContent).toBe("Sinteza completă");
      expect([...answer().querySelectorAll("summary")].some(item => item.textContent === "Datele analizei")).toBe(true);
      await send("Formulează mai simplu.");
      expect(answer().querySelector("h3")).toBeNull();
      await send("Prezintă aceste informații într-un tabel.");
      expect(answer().querySelector("table")?.textContent).toContain("Termene depășite3");
      await send("Ce îmi recomanzi concret?");
      expect(answer().textContent).toContain("Confirmă următoarea actualizare.");
      expect(ui.container.querySelectorAll(".ai-help-history article")).toHaveLength(1);
      expect(askAiHelp).toHaveBeenCalledTimes(1);
      expect(putAiHelpPreferences).not.toHaveBeenCalled();

      vi.mocked(revalidateAiHelp).mockResolvedValueOnce({ visible: [] });
      await send("Rezumă răspunsul anterior.");
      expect(answer()).toBeNull();
      expect(ui.container.textContent).toContain("Răspunsul a fost ascuns");
      expect(askAiHelp).toHaveBeenCalledTimes(1);
    } finally { await ui.unmount(); router.dispose(); }
  });

  it("revalidates semantic turns before a local summary, negotiates deeper explanations, and excludes them from saved history", async () => {
    const receipt = "syntheticReceipt." + "b".repeat(64);
    const proof = "a".repeat(64) + "." + "b".repeat(64);
    const asOf = "2026-12-13T10:00:00.000Z";
    const filters: AiOperationalFilters = { view: "tasks", state: "overdue", withinState: null, period: null,
      from: null, to: null, location: null, division: null, assignee: null, requestKind: null, subject: null, group: null,
      compare: null, reportDomain: null, compareWith: null, reset: false };
    let negotiated = true;
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    vi.mocked(getAiHelpCatalog).mockImplementation(async () => ({
      ...catalog(true), operational: { reports: false }, revalidation: true,
      ...(negotiated ? { semantic: true as const } : {}), savedConversations: true,
    }));
    vi.mocked(revalidateAiHelp).mockImplementation(async (_token, { results }) => ({ visible: results.map(item => item.id) }));
    vi.mocked(askAiHelp).mockImplementation(async (_token, sent) => sent.semantic ? {
      requestId: sent.requestId, status: "answered", sources: [], operationalProof: proof, semanticReceipt: receipt,
      text: "Rezumat verificat.\n\nFapt — Detaliu operațional sintetic.",
      result: { title: "Analiză", asOf, timezone: "Europe/Bucharest", filters, periods: [], locations: [], tables: [],
        facts: [{ id: "overdue", label: "Termene depășite", value: 4, unit: "count" }], sources: ["tasks"], limits: [] },
    } : { requestId: sent.requestId, status: "guide", sources: [], text: "Ghid disponibil." });
    const router = fixture();
    const ui = await mountReact(<RouterProvider router={router} />);
    try {
      await dispatchClick(ui.container.querySelector(".ai-help-trigger")!);
      async function send(question: string) {
        const input = ui.container.querySelector<HTMLTextAreaElement>(".ai-help-compose textarea")!;
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, question);
        await dispatchEventInAct(input, new Event("input", { bubbles: true }));
        await dispatchEventInAct(input.form!, new Event("submit", { bubbles: true, cancelable: true }));
      }
      await send("Care dintre lucrări cere atenție imediată?");
      expect(vi.mocked(askAiHelp).mock.lastCall?.[1]).toMatchObject({ semantic: true, revalidation: true });
      const requestId = vi.mocked(askAiHelp).mock.lastCall![1].requestId;
      await send("Prezintă-mi aceleași informații pe scurt.");
      expect(askAiHelp).toHaveBeenCalledTimes(1);
      expect(vi.mocked(revalidateAiHelp).mock.lastCall?.[1].results[0]).toMatchObject({ id: requestId, semanticReceipt: receipt, proof });
      expect(ui.container.querySelector(".ai-help-answer > .ai-help-markdown")?.textContent).toBe("Rezumat verificat.");
      expect(ui.container.querySelector(".ai-help-answer details")?.textContent).toContain("Detaliu operațional sintetic.");

      await send("Explică-mi mai detaliat.");
      expect(askAiHelp).toHaveBeenCalledTimes(2);
      expect(vi.mocked(askAiHelp).mock.lastCall?.[1]).toMatchObject({ semantic: true, semanticPrevious: receipt });
      await dispatchClick(ui.container.querySelector('[aria-label="Salvează conversația"]')!);
      const save = ui.container.querySelector<HTMLFormElement>("form.ai-help-saved-panel")!;
      expect(save.textContent).toContain("Analizele AI noi rămân temporare.");
      expect(save.querySelector<HTMLButtonElement>('[type="submit"]')?.disabled).toBe(true);
      expect(putAiHelpSaved).not.toHaveBeenCalled();
      await dispatchClick([...save.querySelectorAll("button")].find(button => button.textContent === "Anulează")!);

      negotiated = false;
      await dispatchEventInAct(window, new Event("focus"));
      expect(ui.container.textContent).not.toContain("Rezumat verificat.");
      await send("Cum deschid lista de taskuri?");
      expect(vi.mocked(askAiHelp).mock.lastCall?.[1]).not.toHaveProperty("semantic");
      expect(vi.mocked(askAiHelp).mock.lastCall?.[1]).not.toHaveProperty("semanticPrevious");
    } finally { await ui.unmount(); router.dispose(); }
  });

  it("protects unsaved drafts and turns, saves only the confirmed selection and reopens without generating", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    const discard = vi.spyOn(window, "confirm").mockReturnValue(false);
    const router = fixture();
    const filters: AiOperationalFilters = { view: "tasks", state: null, withinState: null, period: null, from: null, to: null,
      location: null, division: null, assignee: null, requestKind: null, subject: null, group: null, compare: null,
      reportDomain: null, compareWith: null, reset: false };
    const result: NonNullable<AiHelpReply["result"]> = { title: "Taskuri", asOf: "2026-12-10T09:00:00.000Z",
      timezone: "Europe/Bucharest", filters, periods: [], locations: [], facts: [], tables: [], sources: ["tasks"], limits: [] };
    const proof = "a".repeat(64) + "." + "b".repeat(64);
    let supported = true;
    vi.mocked(getAiHelpCatalog).mockImplementation(async () => ({ ...catalog(true), operational: { reports: false },
      revalidation: true, operationalSelections: true, ...(supported ? { savedConversations: true } as const : {}) }));
    vi.mocked(askAiHelp).mockImplementation(async (_token, sent) => ({ requestId: sent.requestId, status: "answered",
      text: "Analiză sintetică", sources: [], result, operationalProof: proof, savedCapsule: "v1.receipt" }));
    vi.mocked(askAiHelp).mockImplementationOnce(async (_token, sent) => ({ requestId: sent.requestId, status: "guide",
      text: "Îndrumare temporară", sources: [aiHelpGeneralGuides[0]!] }));
    const items: AiHelpSavedSummary[] = [];
    vi.mocked(putAiHelpSaved).mockImplementation(async (_token, id, input) => {
      const item = { id, title: input.title, revision: input.revision + 1, updatedAt: "2026-12-12T08:30:00.000Z",
        expiresAt: "2027-03-12T08:30:00.000Z", expired: false };
      const old = items.findIndex(entry => entry.id === id);
      if (old < 0) items.push(item); else items[old] = item;
      return item;
    });
    vi.mocked(listAiHelpSaved).mockImplementation(async () => [...items]);
    vi.mocked(openAiHelpSaved).mockImplementation(async (_token, id) => ({ item: items.find(entry => entry.id === id)!,
      turns: [{ question: "Taskuri și termene", reply: { requestId: crypto.randomUUID(), status: "answered", text: "Analiză redeschisă",
        sources: [], result, operationalProof: proof, operationalCheckedAt: "2026-12-12T10:00:00.000Z",
        operationalSelections: ["selection." + "a".repeat(64)], savedCapsule: "v1.reopened" } }],
      withheld: { access: 0, changed: 1, unverified: 0 } }));
    vi.mocked(deleteAiHelpSaved).mockResolvedValue(undefined);
    const mounted = await mountReact(<RouterProvider router={router} />);
    try {
      await dispatchClick(mounted.container.querySelector(".ai-help-trigger")!);
      const panel = mounted.container.querySelector("dialog")!;
      const button = (name: string) => [...panel.querySelectorAll("button")].find(node => node.textContent === name ||
        node.getAttribute("aria-label") === name)!;
      const textarea = panel.querySelector<HTMLTextAreaElement>(".ai-help-compose textarea")!;
      const writeDraft = async (value: string) => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, value);
        await dispatchEventInAct(textarea, new Event("input", { bubbles: true }));
      };
      const toolbar = panel.querySelector(".ai-help-heading .ai-help-saved-toolbar")!;
      expect([...toolbar.querySelectorAll("button")].map(node => node.title)).toEqual([
        "Conversație nouă", "Salvează conversația", "Conversații salvate",
      ]);
      expect(toolbar.querySelectorAll("button svg")).toHaveLength(3);
      await dispatchClick(button("Conversație nouă"));
      expect(discard).not.toHaveBeenCalled();
      await writeDraft("Întrebare netrimisă");
      await dispatchClick(button("Conversație nouă"));
      expect(textarea.value).toBe("Întrebare netrimisă");
      expect(discard).toHaveBeenLastCalledWith("Renunți la conținutul nesalvat al conversației?");
      discard.mockReturnValueOnce(true);
      await dispatchClick(button("Conversație nouă"));
      expect(textarea.value).toBe("");
      expect(askAiHelp).not.toHaveBeenCalled();

      const send = async () => {
        const summary = panel.querySelector(".ai-help-suggestions summary") as HTMLElement | null;
        if (summary && !summary.parentElement?.hasAttribute("open")) await dispatchClick(summary);
        await dispatchClick(panel.querySelector(".ai-help-suggestion")!);
        await dispatchEventInAct(panel.querySelector(".ai-help-compose")!, new Event("submit", { bubbles: true, cancelable: true }));
      };
      await send();
      await send();
      expect(putAiHelpSaved).not.toHaveBeenCalled();
      await dispatchClick(button("Salvează conversația"));
      expect(panel.textContent).toContain("Poți salva 1 schimb din 2 afișate.");
      expect(panel.querySelector(".ai-help-saved-turns label")?.textContent).toContain("Analiza taskurilor și termenelor");
      expect(panel.querySelector(".ai-help-saved-turns label")?.textContent).not.toContain("Analiză sintetică");
      expect(putAiHelpSaved).not.toHaveBeenCalled();
      await dispatchEventInAct(panel.querySelector("form.ai-help-saved-panel")!, new Event("submit", { bubbles: true, cancelable: true }));
      expect(vi.mocked(putAiHelpSaved).mock.calls[0]?.[2]).toEqual({ revision: 0, title: "Analiză", capsules: ["v1.receipt"] });
      expect(button("Actualizează salvarea existentă").querySelector("svg")).not.toBeNull();
      await dispatchClick(button("Conversație nouă"));
      expect(panel.textContent).toContain("Îndrumare temporară");
      expect(panel.querySelectorAll(".ai-help-history article")).toHaveLength(2);
      discard.mockReturnValueOnce(true);
      await dispatchClick(button("Conversație nouă"));
      expect(panel.textContent).not.toContain("Îndrumare temporară");
      await send();
      await dispatchClick(button("Salvează conversația"));
      await dispatchEventInAct(panel.querySelector("form.ai-help-saved-panel")!, new Event("submit", { bubbles: true, cancelable: true }));
      expect(new Set(vi.mocked(putAiHelpSaved).mock.calls.map(call => call[1])).size).toBe(2);
      await dispatchClick(button("Actualizează salvarea existentă"));
      await dispatchEventInAct(panel.querySelector("form.ai-help-saved-panel")!, new Event("submit", { bubbles: true, cancelable: true }));
      expect(vi.mocked(putAiHelpSaved).mock.lastCall?.slice(1, 3)).toEqual([
        items[1]!.id, { revision: 1, title: "Analiză", capsules: ["v1.receipt"] },
      ]);
      await writeDraft("Nu vreau să pierd această întrebare");
      await dispatchClick(button("Conversații salvate"));
      expect(panel.querySelector<HTMLTimeElement>(".ai-help-saved-list time")?.dateTime).toBe("2026-12-12T08:30:00.000Z");
      await dispatchClick(button("Deschide Analiză"));
      expect(openAiHelpSaved).not.toHaveBeenCalled();
      expect(textarea.value).toBe("Nu vreau să pierd această întrebare");
      expect(discard).toHaveBeenCalledTimes(5);
      await dispatchClick(button("Conversații salvate"));
      await writeDraft("");
      await dispatchClick(button("Conversații salvate"));
      await dispatchClick(button("Redenumește Analiză"));
      const name = panel.querySelector("form.ai-help-saved-panel select") as HTMLSelectElement;
      name.value = "Urmărire";
      await dispatchEventInAct(name, new Event("change", { bubbles: true }));
      await dispatchEventInAct(panel.querySelector("form.ai-help-saved-panel")!, new Event("submit", { bubbles: true, cancelable: true }));
      expect(vi.mocked(putAiHelpSaved).mock.lastCall?.[2]).toEqual({ revision: 1, title: "Urmărire" });
      await dispatchClick(button("Deschide Urmărire"));
      expect(openAiHelpSaved).toHaveBeenCalledTimes(1);
      expect(discard).toHaveBeenCalledTimes(5);
      expect(panel.textContent).toContain("Analiză redeschisă");
      expect(panel.textContent).toContain("Analiză din");
      expect(panel.textContent).toContain("1 cu date schimbate");
      expect(askAiHelp).toHaveBeenCalledTimes(3);
      await send();
      expect(vi.mocked(askAiHelp).mock.lastCall?.[1].operationalSelections).toEqual({ current: [], previous: [] });
      expect(vi.mocked(askAiHelp).mock.lastCall?.[1].operationalContext).toBeUndefined();
      await dispatchClick(button("Conversații salvate"));
      await dispatchClick(button("Șterge Urmărire"));
      expect(deleteAiHelpSaved).not.toHaveBeenCalled();
      await dispatchClick(button("Confirmă ștergerea"));
      expect(vi.mocked(deleteAiHelpSaved).mock.lastCall?.slice(1, 3)).toEqual([items[0]!.id, 2]);
      supported = false;
      vi.mocked(revalidateAiHelp).mockResolvedValueOnce({ visible: [vi.mocked(askAiHelp).mock.lastCall![1].requestId] });
      await dispatchEventInAct(window, new Event("focus"));
      expect(panel.textContent).not.toContain("Analiză redeschisă");
      expect(panel.querySelector(".ai-help-saved-toolbar")).toBeNull();
    } finally { await mounted.unmount(); router.dispose(); }
  });

  it("carries signed selections in memory and withdraws incompatible replies after API rollback", async () => {
    const router = fixture();
    const filters: AiOperationalFilters = { view: "tasks", state: null, withinState: null, period: null,
      from: null, to: null, location: null, division: null, assignee: null, requestKind: null, subject: null,
      group: null, compare: null, reportDomain: null, compareWith: null, reset: false };
    const receipts = ["older." + "a".repeat(64), "latest." + "b".repeat(64)];
    const proof = "a".repeat(64) + "." + "b".repeat(64);
    let compatible = true;
    vi.mocked(getAiHelpCatalog).mockImplementation(async () => ({ ...catalog(true), operational: { reports: false },
      revalidation: true, ...(compatible ? {
        operationalSelections: true as const, personalization: { preferences: {
          detail: "balanced" as const, style: "conversational" as const, practicalRecommendations: true, adaptedSuggestions: true,
        }, suggestions: ["Ce cereri îmi revin?"] },
      } : {}) }));
    let round = 0;
    vi.mocked(askAiHelp).mockImplementation(async (_token, sent) => {
      const index = round++;
      return { requestId: sent.requestId, status: "answered", text: ["Priorități inițiale", "Citire clasică", "Comparație semnată"][index] ?? "Ghid",
        sources: [], operationalProof: proof, operationalSelections: [receipts[index === 1 ? 1 : 0]!],
        ...(index === 2 ? { operationalSelection: receipts[0] } : {}),
        result: { title: "Taskuri", asOf: "2026-12-10T09:00:00.000Z", timezone: "Europe/Bucharest",
          filters: index === 0 ? { ...filters, view: "attention", attentionFacets: ["overdue"] } : filters,
          periods: [], locations: [], facts: [], tables: [], sources: ["tasks"], limits: [] } };
    });
    const mounted = await mountReact(<RouterProvider router={router} />);
    try {
      await dispatchClick(mounted.container.querySelector(".ai-help-trigger")!);
      const panel = mounted.container.querySelector("dialog")!;
      for (let turn = 0; turn < 3; turn++) {
        if (turn === 1) await dispatchClick(panel.querySelector(".ai-help-suggestions summary")!);
        const suggestion = panel.querySelector(".ai-help-suggestion")!;
        expect(suggestion.textContent).toBe(turn === 0 ? "Ce cereri îmi revin?" : "Care dintre acestea sunt blocate?");
        await dispatchClick(suggestion);
        await dispatchEventInAct(panel.querySelector(".ai-help-compose")!, new Event("submit", { bubbles: true, cancelable: true }));
      }
      const sent = vi.mocked(askAiHelp).mock.calls.map(call => call[1]);
      expect(sent.map(item => item.operationalSelections)).toEqual([
        { current: [], previous: [] }, { current: [receipts[0]], previous: [] },
        { current: [receipts[1]], previous: [receipts[0]] },
      ]);
      vi.mocked(revalidateAiHelp).mockResolvedValueOnce({ visible: sent.map(item => item.requestId) });
      await dispatchEventInAct(window, new Event("focus"));
      expect(vi.mocked(revalidateAiHelp).mock.lastCall?.[1].results[2]?.selection).toBe(receipts[0]);
      compatible = false;
      vi.mocked(revalidateAiHelp).mockResolvedValueOnce({ visible: [sent[1]!.requestId] });
      await dispatchEventInAct(window, new Event("focus"));
      expect(vi.mocked(revalidateAiHelp).mock.lastCall?.[1].results.map(item => item.id)).toEqual([sent[1]!.requestId]);
      expect(panel.textContent).toContain("Citire clasică");
      expect(panel.textContent).not.toContain("Comparație semnată");
      expect(panel.textContent).not.toContain("Priorități inițiale");
      expect(panel.querySelector(".ai-help-preferences")).toBeNull();
      expect(panel.querySelector(".ai-help-guides")?.textContent).not.toContain("Care dintre acestea sunt blocate?");
    } finally { await mounted.unmount(); router.dispose(); }
  });

  it("withdraws only inaccessible replies on focus and reopening while a reveal is active", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
    const router = fixture("Ciornă păstrată");
    const filters: AiOperationalFilters = { view: "request", state: null, withinState: null, period: null,
      from: null, to: null, location: null, division: null, assignee: null, requestKind: null, subject: "P3-R01",
      group: null, compare: null, reportDomain: null, compareWith: null, reset: false };
    vi.mocked(getAiHelpCatalog).mockImplementation(async () => ({ ...catalog(true), operational: { reports: false }, revalidation: true }));
    const tokens = ["a".repeat(64) + "." + "b".repeat(64), "c".repeat(64) + "." + "d".repeat(64)];
    let count = 0;
    vi.mocked(askAiHelp).mockImplementation(async (_token, sent) => {
      const first = count++ === 0;
      return { requestId: sent.requestId, status: "answered", text: first ? "Rezultatul rămas autorizat." :
        "Rezultat retras. " + "Text în afișare progresivă. ".repeat(20), sources: [],
        operationalProof: tokens[first ? 0 : 1], result: { title: "Cerere", asOf: "2026-12-10T09:00:00.000Z",
          timezone: "Europe/Bucharest", filters: { ...filters, subject: first ? "P3-R01" : "P3-R02" },
          periods: [], locations: [], facts: [], tables: [], sources: ["requests"], limits: [] } };
    });
    const mounted = await mountReact(<RouterProvider router={router} />);
    try {
      const panelTrigger = mounted.container.querySelector(".ai-help-trigger")!;
      await dispatchClick(panelTrigger);
      const panel = mounted.container.querySelector("dialog")!;
      for (let turn = 0; turn < 2; turn++) {
        if (turn) await dispatchClick(panel.querySelector(".ai-help-suggestions summary")!);
        await dispatchClick(panel.querySelector(".ai-help-suggestion")!);
        await dispatchEventInAct(panel.querySelector("form")!, new Event("submit", { bubbles: true, cancelable: true }));
      }
      expect(panel.querySelector(".ai-help-answer[aria-busy=true]")?.textContent).toContain("Rezultat retras");
      const first = vi.mocked(askAiHelp).mock.calls[0]![1].requestId;
      vi.mocked(revalidateAiHelp).mockResolvedValueOnce({ visible: [first] });
      await dispatchEventInAct(window, new Event("focus"));
      expect(panel.textContent).toContain("Rezultatul rămas autorizat.");
      expect(panel.textContent).not.toContain("Rezultat retras");
      await advanceTimers(3_000);
      expect(panel.textContent).not.toContain("Text în afișare progresivă.");
      await dispatchClick(panel.querySelector(".ai-help-close")!);
      vi.mocked(revalidateAiHelp).mockResolvedValueOnce({ visible: [] });
      await dispatchClick(panelTrigger);
      expect(panel.textContent).not.toContain("Rezultatul rămas autorizat.");
      expect(vi.mocked(revalidateAiHelp).mock.calls[1]?.[1].results.map(item => item.proof)).toEqual([tokens[0]]);
      expect(mounted.container.querySelector("input")?.value).toBe("Ciornă păstrată");
      expect(askAiHelp).toHaveBeenCalledTimes(2);
    } finally { await mounted.unmount(); router.dispose(); }
  });

  it("preserves verified replies through 90 seconds, focus, expansion, and reopening", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance"] });
    const router = fixture();
    const filters: AiOperationalFilters = { view: "attention", state: null, withinState: null, period: "today",
      from: null, to: null, location: null, division: null, assignee: null, requestKind: null, subject: null,
      group: null, compare: null, reportDomain: null, compareWith: null, reset: false };
    const asOf = "2026-12-11T12:15:00.000Z";
    const proof = "a".repeat(64) + "." + "b".repeat(64);
    vi.mocked(getAiHelpCatalog).mockImplementation(async () => ({ ...catalog(true), operational: { reports: false }, revalidation: true }));
    vi.mocked(revalidateAiHelp).mockImplementation(async (_token, { results }) => ({ visible: results.map(item => item.id) }));
    vi.mocked(askAiHelp).mockImplementation(async (_token, sent) => ({
      requestId: sent.requestId, status: "answered", text: "Răspuns validat pentru tură. " + "Explicație verificată. ".repeat(45),
      sources: [], operationalProof: proof, result: { title: "Priorități", asOf, timezone: "Europe/Bucharest", filters,
        periods: [], locations: [], facts: [], tables: [], sources: ["tasks"], limits: [] },
    }));
    const mounted = await mountReact(<RouterProvider router={router} />);
    try {
      const trigger = mounted.container.querySelector(".ai-help-trigger")!;
      const submit = async () => {
        await dispatchClick(mounted.container.querySelector(".ai-help-suggestion")!);
        await dispatchEventInAct(mounted.container.querySelector("dialog form")!, new Event("submit", { bubbles: true, cancelable: true }));
      };
      await dispatchClick(trigger);
      await submit();
      const panel = mounted.container.querySelector("dialog")!;
      const answer = () => panel.querySelector(".ai-help-answer");
      expect(answer()?.textContent).toContain("Răspuns validat pentru tură.");
      expect(answer()?.getAttribute("aria-busy")).toBe("true");
      await advanceTimers(1_280);
      expect(answer()?.getAttribute("aria-busy")).toBeNull();
      for (const ms of [28_720, 30_000, 30_000]) {
        await advanceTimers(ms);
        expect(answer()?.textContent).toContain("Răspuns validat pentru tură.");
      }
      expect(revalidateAiHelp).toHaveBeenCalledTimes(3);
      await dispatchEventInAct(window, new Event("focus"));
      await dispatchClick(panel.querySelector(".ai-help-expand")!);
      await dispatchClick(panel.querySelector(".ai-help-expand")!);
      expect(answer()).not.toBeNull();

      // A hanging check hides results at the deadline, even when the network promise never settles.
      vi.mocked(revalidateAiHelp).mockImplementationOnce(async () => new Promise(() => {}));
      await dispatchEventInAct(window, new Event("focus"));
      await advanceTimers(8_000);
      expect(answer()).toBeNull();
      expect(panel.textContent).toContain("ascunsă până când accesul poate fi verificat");
      await dispatchEventInAct(window, new Event("focus"));
      expect(answer()?.textContent).toContain("Răspuns validat pentru tură.");

      vi.mocked(revalidateAiHelp).mockRejectedValueOnce(new Error("synthetic interruption"));
      await dispatchEventInAct(window, new Event("focus"));
      expect(answer()).toBeNull();
      await dispatchClick(panel.querySelector(".ai-help-close")!);
      await dispatchClick(trigger);
      expect(answer()?.textContent).toContain("Răspuns validat pentru tură.");
      await dispatchClick(panel.querySelector(".ai-help-suggestions summary")!);
      await submit();
      expect(vi.mocked(askAiHelp).mock.calls[1]?.[1].operationalContext).toEqual(filters);
      expect(panel.querySelectorAll(".ai-help-answer")).toHaveLength(2);
      await dispatchClick([...mounted.container.querySelectorAll("button")].find(button => button.textContent === "Schimbă contul")!);
      expect(mounted.container.querySelector(".ai-help-answer")).toBeNull();
    } finally { await mounted.unmount(); router.dispose(); }
  });

  it("renders a short reply immediately and keeps an accessible composer name", async () => {
    const router = fixture();
    vi.mocked(askAiHelp).mockImplementationOnce(async (_token, sent) => ({
      requestId: sent.requestId, status: "answered", text: "Răspuns scurt.", sources: [],
    }));
    const mounted = await mountReact(<RouterProvider router={router} />);
    try {
      await dispatchClick(mounted.container.querySelector(".ai-help-trigger")!);
      const input = mounted.container.querySelector("textarea")!;
      expect(input.placeholder).toBe("Cu ce te pot ajuta?");
      expect(input.labels?.[0]?.textContent).toBe("Întrebarea ta");
      expect(input.labels?.[0]?.classList.contains("sr-only")).toBe(true);
      await dispatchClick(mounted.container.querySelector(".ai-help-suggestion")!);
      await dispatchEventInAct(mounted.container.querySelector("dialog form")!, new Event("submit", { bubbles: true, cancelable: true }));
      expect(mounted.container.querySelector(".ai-help-answer")?.textContent).toBe("Răspuns scurt.");
      expect(mounted.container.querySelector("[aria-busy=true]")).toBeNull();
      expect(askAiHelp).toHaveBeenCalledTimes(1);
    } finally { await mounted.unmount(); router.dispose(); }
  });

  it("reveals the validated answer over time and lets keyboard focus skip to the full answer", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
    const router = fixture();
    const text = "## Rezumat sintetic\n" + "Consultă **indicatorii verificați** și apoi citește concluziile. ".repeat(18) + "Final confirmat.";
    vi.mocked(askAiHelp).mockImplementationOnce(async (_token, sent) => ({
      requestId: sent.requestId, status: "answered", text, sources: [aiHelpGeneralGuides[0]!],
    }));
    const mounted = await mountReact(<RouterProvider router={router} />);
    try {
      await dispatchClick(mounted.container.querySelector(".ai-help-trigger")!);
      await dispatchClick(mounted.container.querySelector(".ai-help-suggestion")!);
      await dispatchEventInAct(mounted.container.querySelector("dialog form")!, new Event("submit", { bubbles: true, cancelable: true }));
      const reply = mounted.container.querySelector(".ai-help-answer")!;
      expect(reply.getAttribute("aria-busy")).toBe("true");
      expect(reply.querySelector("h3")?.textContent).toBe("Rezumat sintetic");
      expect(reply.textContent).not.toContain("Final confirmat.");
      expect(reply.querySelector(".ai-help-sources")).toBeNull();
      const shown = reply.textContent!.length;
      await advanceTimers(320);
      expect(reply.textContent!.length).toBeGreaterThan(shown);
      expect(reply.querySelector("strong")?.textContent).toContain("indicatorii");
      expect(reply.textContent).not.toMatch(/\*\*|##/);
      const complete = mounted.container.querySelector<HTMLButtonElement>(".ai-help-show-complete")!;
      complete.focus();
      await dispatchClick(complete);
      expect(reply.hasAttribute("aria-busy")).toBe(false);
      expect(reply.textContent).toContain("Final confirmat.");
      expect(reply.querySelector(".ai-help-sources")).not.toBeNull();
      expect(document.activeElement).toBe(mounted.container.querySelector("textarea"));
      expect(askAiHelp).toHaveBeenCalledTimes(1);
    } finally { await mounted.unmount(); router.dispose(); }
  });

  it("changes the scroll position only for a new question and the voluntary jump", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
    const router = fixture();
    const text = "Răspuns autorizat pentru testarea derulării. ".repeat(22) + "Finalul verificat.";
    vi.mocked(askAiHelp).mockImplementationOnce(async (_token, sent) => ({
      requestId: sent.requestId, status: "answered", text, sources: [],
    }));
    const mounted = await mountReact(<RouterProvider router={router} />);
    try {
      await dispatchClick(mounted.container.querySelector(".ai-help-trigger")!);
      const view = mounted.container.querySelector<HTMLDivElement>(".ai-help-content")!;
      const writes: number[] = [];
      let offset = 0;
      Object.defineProperties(view, {
        scrollTop: { get: () => offset, set: (value: number) => { writes.push(value); offset = Math.min(value, 900); } },
        scrollHeight: { value: 1200 },
        clientHeight: { value: 300 },
      });
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
        if (this === view) return new DOMRect(0, 0, 300, 300);
        if (this.classList.contains("ai-help-question")) return new DOMRect(0, 648 - offset, 300, 36);
        if (this.parentElement?.classList.contains("ai-help-reply-space")) return new DOMRect(0, 684 - offset, 300, 330);
        return new DOMRect();
      });

      await dispatchClick(mounted.container.querySelector(".ai-help-suggestion")!);
      await dispatchEventInAct(mounted.container.querySelector("dialog form")!, new Event("submit", { bubbles: true, cancelable: true }));
      expect(writes).toEqual([640]);
      await advanceTimers(320);
      expect(writes).toEqual([640]);

      const jump = mounted.container.querySelector<HTMLButtonElement>(".ai-help-jump-end")!;
      expect(jump.getAttribute("aria-label")).toBe("Mergi la finalul conversației");
      jump.focus();
      await dispatchClick(jump);
      expect(writes).toEqual([640, 1200]);
      expect(document.activeElement).toBe(view);
      expect(mounted.container.querySelector(".ai-help-jump-end")).toBeNull();

      await advanceTimers(2400);
      expect(writes).toEqual([640, 1200]);
      expect(mounted.container.querySelector(".ai-help-answer")?.textContent).toBe(text);
      expect(askAiHelp).toHaveBeenCalledTimes(1);
    } finally { await mounted.unmount(); router.dispose(); }
  });

  it("shows a verified answer at once for reduced motion", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)", addEventListener() {}, removeEventListener() {},
    }));
    const router = fixture();
    const text = "Conținut autorizat pentru afișare imediată. ".repeat(12) + "Final complet.";
    vi.mocked(askAiHelp).mockImplementationOnce(async (_token, sent) => ({
      requestId: sent.requestId, status: "answered", text, sources: [],
    }));
    const mounted = await mountReact(<RouterProvider router={router} />);
    try {
      await dispatchClick(mounted.container.querySelector(".ai-help-trigger")!);
      await dispatchClick(mounted.container.querySelector(".ai-help-suggestion")!);
      await dispatchEventInAct(mounted.container.querySelector("dialog form")!, new Event("submit", { bubbles: true, cancelable: true }));
      expect(mounted.container.querySelector(".ai-help-answer")?.textContent).toBe(text);
      expect(mounted.container.querySelector(".ai-help-show-complete")).toBeNull();
      expect(mounted.container.querySelector("[aria-busy=true]")).toBeNull();
    } finally { await mounted.unmount(); router.dispose(); }
  });

  it.each(["Închide asistentul", "Deconectare", "Schimbă contul"])(
    "cleans up the active reveal after %s", async action => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
      const router = fixture();
      const text = "Răspunsul primului cont este deja validat. ".repeat(24) + "Final al primului cont.";
      vi.mocked(askAiHelp).mockImplementationOnce(async (_token, sent) => ({
        requestId: sent.requestId, status: "answered", text, sources: [],
      }));
      const mounted = await mountReact(<RouterProvider router={router} />);
      try {
        await dispatchClick(mounted.container.querySelector(".ai-help-trigger")!);
        await dispatchClick(mounted.container.querySelector(".ai-help-suggestion")!);
        await dispatchEventInAct(mounted.container.querySelector("dialog form")!, new Event("submit", { bubbles: true, cancelable: true }));
        expect(mounted.container.querySelector(".ai-help-answer")?.getAttribute("aria-busy")).toBe("true");
        const button = [...mounted.container.querySelectorAll("button")].find(item =>
          (item.getAttribute("aria-label") ?? item.textContent) === action)!;
        await dispatchClick(button);
        expect(mounted.container.querySelector(".ai-help-answer")).toBeNull();
        if (action === "Deconectare") {
          await dispatchClick([...mounted.container.querySelectorAll("button")].find(item => item.textContent === "Schimbă contul")!);
        }
        await dispatchClick(mounted.container.querySelector(".ai-help-trigger")!);
        expect(mounted.container.querySelector(".ai-help-show-complete")).toBeNull();
        await advanceTimers(2400);
        if (action === "Închide asistentul") {
          expect(mounted.container.querySelector(".ai-help-answer")?.textContent).toBe(text);
        } else {
          expect(mounted.container.querySelector(".ai-help-answer")).toBeNull();
          expect(mounted.container.textContent).not.toContain("Final al primului cont.");
        }
        expect(askAiHelp).toHaveBeenCalledTimes(1);
      } finally { await mounted.unmount(); router.dispose(); }
    },
  );

  it("previews only eligible conversation fragments and reports denied clipboard writes without false success", async () => {
    const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    vi.mocked(getAiHelpCatalog).mockImplementation(async () => ({ ...catalog(true), features: { copy: true } }));
    const router = fixture();
    const mounted = await mountReact(<RouterProvider router={router} />);
    const button = (text: string) => Array.from(mounted.container.querySelectorAll("button")).find(item => item.textContent === text)!;
    const submit = async () => {
      await dispatchClick(mounted.container.querySelector(".ai-help-suggestion")!);
      await dispatchEventInAct(mounted.container.querySelector("dialog form")!, new Event("submit", { bubbles: true, cancelable: true }));
    };
    vi.mocked(askAiHelp).mockImplementationOnce(async (_token, sent) => ({
      requestId: sent.requestId, status: "answered", text: "Ghid sintetic", sources: [], copyText: "Text eligibil 1",
    })).mockImplementationOnce(async (_token, sent) => ({
      requestId: sent.requestId, status: "answered", text: "Al doilea ghid", sources: [], copyText: "Text eligibil 2",
    })).mockImplementationOnce(async (_token, sent) => ({
      requestId: sent.requestId, status: "answered", text: "Rezultat confidențial", sources: [],
    }));
    try {
      await dispatchClick(mounted.container.querySelector(".ai-help-trigger")!);
      await submit();
      await submit();
      await dispatchClick(button("Copiază părțile eligibile"));
      expect(mounted.container.querySelector<HTMLTextAreaElement>(".ai-help-copy-preview textarea")?.value)
        .toBe("Text eligibil 1\n\nText eligibil 2");
      expect(mounted.container.querySelector(".ai-help-copy-preview label")?.textContent).toBe("Fragmentele eligibile ale conversației");
      expect(writeText).not.toHaveBeenCalled();
      await dispatchClick(button("Copiază fragmentul"));
      expect(writeText).toHaveBeenLastCalledWith("Text eligibil 1");
      await dispatchClick(button("Copiază selecția"));
      expect(writeText).toHaveBeenLastCalledWith("Text eligibil 1\n\nText eligibil 2");
      await dispatchClick(button("Închide"));
      await submit();
      expect(new Set(vi.mocked(askAiHelp).mock.calls.map(call => call[1].requestId)).size).toBe(3);
      await dispatchClick(button("Copiază părțile eligibile"));
      expect(mounted.container.querySelector(".ai-help-copy-preview label")?.textContent).toContain("Selecție parțială");
      expect(mounted.container.querySelector<HTMLTextAreaElement>(".ai-help-copy-preview textarea")?.value).not.toContain("Rezultat confidențial");
      writeText.mockRejectedValueOnce(new Error("synthetic clipboard denied"));
      await dispatchClick(button("Copiază selecția"));
      const selection = mounted.container.querySelector(".ai-help-copy-preview")!.closest(".ai-help-copy")!;
      expect(selection.textContent).toContain("Clipboardul nu este disponibil");
      expect(selection.textContent).not.toContain("Textul eligibil a fost copiat");
      await dispatchClick(button("Schimbă contul"));
      expect(mounted.container.querySelector(".ai-help-copy-preview")).toBeNull();
    } finally {
      if (original) Object.defineProperty(navigator, "clipboard", original);
      else Reflect.deleteProperty(navigator, "clipboard");
      await mounted.unmount();
      router.dispose();
    }
  });

  it("reconciles an unconfirmed vote and keeps its revision for change and withdrawal", async () => {
    vi.mocked(getAiHelpCatalog).mockImplementation(async () => ({ ...catalog(true), features: { quality: true } }));
    const id = "90000000-0000-4000-8000-000000000001";
    vi.mocked(askAiHelp).mockImplementationOnce(async (_token, input) => ({
      requestId: input.requestId, status: "answered", text: "Răspuns sintetic", sources: [], feedbackId: id,
    }));
    vi.mocked(setAiHelpFeedback).mockRejectedValueOnce(new Error("synthetic response lost"))
      .mockResolvedValueOnce({ vote: "negative", reason: null, revision: 1, applied: true })
      .mockResolvedValueOnce({ vote: "negative", reason: "slow", revision: 2, applied: true })
      .mockResolvedValueOnce({ vote: null, reason: null, revision: 3, applied: true });
    const router = fixture();
    const mounted = await mountReact(<RouterProvider router={router} />);
    try {
      await dispatchClick(mounted.container.querySelector(".ai-help-trigger")!);
      await dispatchClick(mounted.container.querySelector(".ai-help-suggestion")!);
      await dispatchEventInAct(mounted.container.querySelector("dialog form")!, new Event("submit", { bubbles: true, cancelable: true }));
      const down = () => mounted.container.querySelector("button[aria-label='Răspuns neutil']")!;
      await dispatchClick(down());
      expect(mounted.container.textContent).toContain("Rezultatul nu a putut fi confirmat");
      await dispatchClick(Array.from(mounted.container.querySelectorAll("button")).find(item => item.textContent === "Verifică evaluarea")!);
      expect(vi.mocked(setAiHelpFeedback).mock.calls[0]?.[2]).toEqual({ vote: "negative", reason: null, revision: 0 });
      expect(vi.mocked(setAiHelpFeedback).mock.calls[1]?.[2]).toEqual(vi.mocked(setAiHelpFeedback).mock.calls[0]?.[2]);
      expect(down().getAttribute("aria-pressed")).toBe("true");
      const reason = mounted.container.querySelector<HTMLSelectElement>(".ai-help-feedback select")!;
      reason.value = "slow";
      await dispatchEventInAct(reason, new Event("change", { bubbles: true }));
      expect(vi.mocked(setAiHelpFeedback).mock.calls[2]?.[2]).toEqual({ vote: "negative", reason: "slow", revision: 1 });
      await dispatchClick(mounted.container.querySelector(".ai-help-close")!);
      await dispatchClick(mounted.container.querySelector(".ai-help-trigger")!);
      expect(down().getAttribute("aria-pressed")).toBe("true");
      await dispatchClick(down());
      expect(vi.mocked(setAiHelpFeedback).mock.calls[3]?.[2]).toEqual({ vote: null, reason: null, revision: 2 });
      expect(down().getAttribute("aria-pressed")).toBe("false");
      expect(mounted.container.querySelector(".ai-help-feedback select")).toBeNull();
    } finally { await mounted.unmount(); router.dispose(); }
  });

  it("cancels the browser wait and discards a late reply without resubmitting", async () => {
    const router = fixture();
    const mounted = await mountReact(<RouterProvider router={router} />);
    let respond: (value: Awaited<ReturnType<typeof askAiHelp>>) => void = () => undefined;
    vi.mocked(askAiHelp).mockImplementation(() => new Promise(resolve => { respond = resolve; }));
    try {
      await dispatchClick(mounted.container.querySelector(".ai-help-trigger")!);
      await dispatchClick(mounted.container.querySelector(".ai-help-suggestion")!);
      await dispatchEventInAct(mounted.container.querySelector("dialog form")!, new Event("submit", { bubbles: true, cancelable: true }));
      const form = mounted.container.querySelector("dialog form")!;
      expect(form.querySelector<HTMLButtonElement>("button[type=submit]")?.disabled).toBe(true);
      await dispatchClick(form.querySelector("button[aria-label='Oprește așteptarea']")!);
      const [, sent, signal] = vi.mocked(askAiHelp).mock.calls[0]!;
      expect(signal.aborted).toBe(true);
      respond({ requestId: sent.requestId, status: "answered", text: "Răspuns întârziat", sources: [] });
      await Promise.resolve();
      expect(mounted.container.textContent).toContain("poate fi facturată");
      expect(mounted.container.textContent).not.toContain("Răspuns întârziat");
      expect(askAiHelp).toHaveBeenCalledTimes(1);
    } finally { await mounted.unmount(); router.dispose(); }
  });
});
