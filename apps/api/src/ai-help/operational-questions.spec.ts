import { randomUUID } from "node:crypto";
import { aiHelpReplySchema, type AiHelpQuestion, type AiOperationalFilters, type AuthPrincipal, type TaskDto } from "@barrels/contracts";
import { describe, expect, it, vi } from "vitest";
import { HelpTransportError, operationalCountBody, type OperationalTransport } from "./help-bridge";
import type { HelpBudget } from "./help-budget";
import { configuredHelpProfile } from "./help-provider";
import { effectiveOperationalFilters, finishOperationalRead, metric, OperationalReadError, taskOperationalFlags, type OperationalData } from "./operational-data";
import { civilDay, equivalentOperationalPeriods, inOperationalPeriod, operationalPeriods } from "./operational-periods";
import { operationalReservation, routingInputLimit } from "./operational-limits";
import { isOperationalQuestion, readRoute, routingPayload, synthesisPayload } from "./operational-provider";
import { OperationalQuestions } from "./operational-questions";
import { operationalHints, operationalIntent } from "./operational-intent";
import { presentOperational } from "./operational-presentation";
import type { OperationalReporting } from "./operational-reporting";

const profile = configuredHelpProfile({})!;
const filters: AiOperationalFilters = {
  view: "tasks", state: "outstanding", withinState: null, period: null, from: null, to: null, location: null,
  division: null, assignee: "me", requestKind: null, subject: null, group: null, compare: null, reportDomain: null, compareWith: null, reset: true,
};
const reason = { type: "reasoning", id: "rs_abc", encrypted_content: "test-encrypted-item", summary: [] };
const call = (change: object = {}) => ({ type: "function_call", name: "read_operational", call_id: "call_abc",
  arguments: JSON.stringify(filters), ...change });
const envelope = (items: unknown[]) => ({ http: 200, requestReference: "req_SYNTHETIC_ABC",
  body: { model: profile.model, service_tier: "default", status: "completed", output: items,
    usage: { input_tokens: 300, output_tokens: 128, output_tokens_details: { reasoning_tokens: 82 }, total_tokens: 428 } } });
const result = finishOperationalRead({
  title: "Taskuri", asOf: "2026-12-10T00:00:00.000Z", timezone: "Europe/Bucharest", filters, periods: [], locations: ["Nord sintetic"],
  facts: [metric("blocked", "Taskuri blocate", 1), metric("overdue", "Termene depășite", 0)],
  tables: [{ title: "Titlu local", columns: ["Titlu", "Executant"],
    rows: [{ cells: ["LOCAL_ONLY_SYNTHETIC_TEXT", "LOCAL_ONLY_SYNTHETIC_ASSIGNEE"] }] }],
  sources: ["tasks"], limits: [],
}, "nonce");
const observation = (message: object = { observations: [1], interpretations: [], recommendations: [{ action: "review_blocks", facts: [1] }] }) =>
  envelope([{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(message) }] }]);

function setup(reports = false, routingOnly = false, evidence: { has(read: typeof result): boolean } | null = { has: () => true }) {
  const principal: AuthPrincipal = { userId: randomUUID(), displayName: "A", roles: ["STAFF"], locationIds: [randomUUID()] };
  const ctx = { version: "a".repeat(64), userId: principal.userId, reports,
    current: vi.fn<() => Promise<AuthPrincipal | null>>().mockResolvedValue(principal) };
  const enabled = vi.fn<HelpBudget["enabled"]>().mockResolvedValue(true);
  const budget = {
    enabled,
    admitDispatch: vi.fn<HelpBudget["admitDispatch"]>(async (_id, _user, _profile, _step, allowed) =>
      !await enabled(profile) ? "disabled" : await allowed() ? "admitted" : "access_changed"),
    cancelUndispatched: vi.fn<HelpBudget["cancelUndispatched"]>().mockResolvedValue(undefined),
    reserve: vi.fn<HelpBudget["reserve"]>().mockResolvedValue("reserved"),
    claimOperationalStep: vi.fn<HelpBudget["claimOperationalStep"]>().mockResolvedValue(true),
    recordOperationalStep: vi.fn<HelpBudget["recordOperationalStep"]>().mockResolvedValue(undefined),
    settleOperational: vi.fn<HelpBudget["settleOperational"]>().mockResolvedValue(undefined),
  };
  const transport = {
    countOperational: vi.fn<(payload: Record<string, unknown>, synthesis: boolean) => ReturnType<OperationalTransport["countOperational"]>>().mockResolvedValue({ http: 200, body: { input_tokens: 300 } }),
    operational: vi.fn<(payload: Record<string, unknown>, synthesis: boolean, timeout: number) => ReturnType<OperationalTransport["operational"]>>().mockResolvedValueOnce(envelope([reason, call()])).mockResolvedValue(observation()),
  };
  const reader = { read: vi.fn<OperationalData["read"]>().mockResolvedValue(result),
    selectLocal: vi.fn<OperationalData["selectLocal"]>().mockResolvedValue({ location: null, division: null,
      secondLocation: null, secondDivision: null, subject: null, from: null, to: null, needsClarification: false }) };
  const reporting = { read: vi.fn<OperationalReporting["read"]>().mockResolvedValue(result) };
  const beforeReady = vi.fn<(synthesis: boolean) => Promise<void>>().mockResolvedValue(undefined);
  const simulated: OperationalTransport = {
    routingOnly,
    countOperational: async (payload, synthesis, guard) => {
      await beforeReady(synthesis);
      await guard();
      return transport.countOperational(operationalCountBody(payload), synthesis);
    },
    operational: async (payload, synthesis, timeout, guard) => {
      await beforeReady(synthesis);
      await guard();
      return transport.operational(payload, synthesis, timeout);
    },
  };
  const engine = new OperationalQuestions(budget as unknown as HelpBudget, simulated,
    reader as unknown as OperationalData, reporting as unknown as OperationalReporting, evidence ?? undefined);
  const input: AiHelpQuestion = { requestId: randomUUID(), contextVersion: ctx.version, question: "Ce taskuri restante am?", screen: "tasks", operational: true };
  return { principal, ctx, budget, beforeReady, transport, reader, reporting, engine, input, ask: () => engine.ask(input, ctx, profile) };
}

describe("Phase 3A stateless operational turn", () => {
  it("reserves the complete bounded flow and keeps row text and routing output local", async () => {
    const test = setup();
    expect(operationalReservation).toBe(116_200_000);
    const reply = await test.ask();
    expect(reply).toMatchObject({ status: "answered", result: { narrative: { observations: ["blocked"] } } });
    expect(test.budget.reserve).toHaveBeenCalledWith(test.ctx.userId, test.input.requestId, profile, true);
    expect(test.budget.claimOperationalStep.mock.calls.map(args => args[2])).toEqual(["route_count", "route", "synthesis_count", "synthesis"]);
    expect(test.transport.countOperational).toHaveBeenCalledTimes(2);
    expect(test.transport.operational).toHaveBeenCalledTimes(2);
    const [stageOne] = test.transport.operational.mock.calls[0]!;
    expect(stageOne).toMatchObject({ store: false, parallel_tool_calls: false, reasoning: { effort: "high" },
      max_output_tokens: 1024, tools: [{ name: "read_operational" }] });
    const [stageTwo] = test.transport.operational.mock.calls[1]!;
    expect(stageTwo).toMatchObject({ store: false, tool_choice: "none", max_output_tokens: 4096,
      input: expect.any(String) });
    const wire = JSON.stringify(stageTwo);
    expect(wire).not.toContain(reason.encrypted_content);
    expect(wire).not.toContain(call().call_id);
    expect(wire).not.toContain("LOCAL_ONLY_SYNTHETIC_TEXT");
    for (const payload of [stageOne, stageTwo, ...test.transport.countOperational.mock.calls.map(([payload]) => payload)]) {
      expect(JSON.stringify(payload)).not.toContain("LOCAL_ONLY_SYNTHETIC_ASSIGNEE");
    }
    expect(reply.result?.tables[0]?.rows[0]?.cells).toContain("LOCAL_ONLY_SYNTHETIC_ASSIGNEE");
    expect(wire).not.toContain(test.principal.locationIds[0]);
    expect(wire).not.toContain("Nord sintetic");
    expect(wire).not.toContain(test.principal.userId);
  });

  it.each(["budget", "busy", "duplicate", "disabled"] as const)("makes no dispatch after %s", async status => {
    const test = setup();
    test.budget.reserve.mockResolvedValue(status);
    expect((await test.ask()).status).toBe(status);
    expect(test.transport.countOperational).not.toHaveBeenCalled();
    expect(test.reader.read).not.toHaveBeenCalled();
  });

  it("keeps an overlapping turn from dispatching while the first turn has its reserved slot", async () => {
    const test = setup();
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    test.transport.countOperational.mockImplementationOnce(async () => {
      await pending;
      return { http: 200, body: { input_tokens: 300 } };
    });
    test.budget.reserve.mockResolvedValueOnce("reserved").mockResolvedValueOnce("busy");
    const first = test.ask();
    await vi.waitFor(() => expect(test.transport.countOperational).toHaveBeenCalledTimes(1));
    expect((await test.engine.ask({ ...test.input, requestId: randomUUID() }, test.ctx, profile)).status).toBe("busy");
    expect(test.transport.countOperational).toHaveBeenCalledTimes(1);
    release();
    expect((await first).status).toBe("answered");
  });

  it("never dispatches the count when access changes while the worker waits on its ledger claim", async () => {
    const test = setup();
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    test.budget.claimOperationalStep.mockImplementationOnce(async () => { await wait; return true; });
    const pending = test.ask();
    await vi.waitFor(() => expect(test.budget.claimOperationalStep).toHaveBeenCalledTimes(1));
    test.ctx.current.mockResolvedValue(null);
    release();
    expect((await pending).status).toBe("access_changed");
    expect(test.transport.countOperational).not.toHaveBeenCalled();
    expect(test.budget.cancelUndispatched).toHaveBeenCalledWith(test.input.requestId, "route_count", "access_changed");
    expect(test.budget.settleOperational).toHaveBeenCalledWith(test.input.requestId, "access_changed", expect.any(Number), false);
  });

  it("stops a continuation redirected during its claim even with the same principal", async () => {
    const test = setup();
    Object.assign(test.input, { question: "Dar care este starea?", operationalContext: { ...filters, view: "request", subject: "P3-R01" } });
    test.budget.claimOperationalStep.mockImplementationOnce(async () => {
      test.reader.read.mockRejectedValue(new OperationalReadError("unavailable"));
      return true;
    });
    expect((await test.ask()).status).toBe("access_changed");
    expect(test.transport.countOperational).not.toHaveBeenCalled();
    expect(test.budget.cancelUndispatched).toHaveBeenCalledWith(test.input.requestId, "route_count", "access_changed");
  });

  it.each(["access_changed", "disabled"] as const)("rechecks %s after transport preparation before synthesis", async status => {
    const test = setup();
    test.beforeReady.mockImplementation(async synthesis => {
      if (!synthesis || test.transport.countOperational.mock.calls.length < 2) return;
      if (status === "disabled") test.budget.enabled.mockResolvedValue(false);
      else test.reader.read.mockRejectedValue(new OperationalReadError("unavailable"));
    });
    expect((await test.ask()).status).toBe(status);
    expect(test.transport.countOperational).toHaveBeenCalledTimes(2);
    expect(test.transport.operational).toHaveBeenCalledTimes(1);
    expect(test.budget.cancelUndispatched).toHaveBeenCalledWith(test.input.requestId, "synthesis", status);
    expect(test.budget.settleOperational).toHaveBeenCalledWith(test.input.requestId, status, expect.any(Number), false);
  });

  it("projects only allowed fields for all four calls", async () => {
    const test = setup();
    const markers = ["Xenia Exemplaru", "0847", "Strada Testului 42", "unusual+test@example.invalid",
      "PAROLA_SYNTHETIC_9", randomUUID(), "NOTE_WITH_PRIVATE_ROWS", "PREVIOUS_PRIVATE", "DONT_REPEAT_INSTRUCTIONS", "PRIVATE_POST"];
    test.input.question = "Care sunt taskurile mele restante? " + [0,1,2,4,6,8,9].map(index => markers[index]).join(" ");
    test.input.previousQuestions = [markers[3]!, markers[5]!, markers[7]!];
    expect((await test.ask()).status).toBe("answered");
    expect(test.transport.countOperational).toHaveBeenCalledTimes(2);
    expect(test.transport.operational).toHaveBeenCalledTimes(2);
    const wire = JSON.stringify([test.transport.countOperational.mock.calls, test.transport.operational.mock.calls]);
    for (const marker of markers) expect(wire).not.toContain(marker);
  });

  it("handles expired sessions before reserving", async () => {
    const test = setup();
    test.ctx.current.mockResolvedValue(null);
    expect((await test.ask()).status).toBe("access_changed");
    expect(test.budget.reserve).not.toHaveBeenCalled();
  });

  it("blocks formal reports for the Staff principal before aggregation or dispatch", async () => {
    const test = setup();
    test.input.question = "Pregătește un raport managerial pe ultimele 30 de zile";
    expect((await test.ask()).status).toBe("clarify");
    expect(test.reader.read).not.toHaveBeenCalled();
    expect(test.budget.reserve).not.toHaveBeenCalled();
  });

  it("does not reserve or transmit a continuation about a request that was redirected away", async () => {
    const test = setup();
    Object.assign(test.input, { question: "Dar care este starea acum?", operationalContext: {
      ...filters, view: "request", assignee: null, subject: "LOCAL_ROUTE_ONLY",
    } });
    test.reader.read.mockRejectedValue(new OperationalReadError("unavailable"));
    expect(await test.ask()).toMatchObject({ status: "access_changed", sources: [] });
    expect(test.budget.reserve).not.toHaveBeenCalled();
    expect(test.transport.countOperational).not.toHaveBeenCalled();
    expect(test.transport.operational).not.toHaveBeenCalled();
  });

  it("withholds unauthorized results after scope drift and reconciles the known first call", async () => {
    const test = setup();
    test.reader.read.mockResolvedValueOnce(result).mockResolvedValue({ ...result, proof: "scope-revoked" });
    expect(await test.ask()).toMatchObject({ status: "access_changed", sources: [] });
    expect(test.transport.operational).toHaveBeenCalledTimes(1);
    expect(test.transport.countOperational).toHaveBeenCalledTimes(1);
    expect(test.budget.settleOperational).toHaveBeenLastCalledWith(test.input.requestId, "access_changed", expect.any(Number), false);
  });

  it("withholds data if the canonical read disappears after synthesis", async () => {
    const test = setup();
    test.transport.operational.mockImplementation(async () => {
      test.reader.read.mockRejectedValue(new OperationalReadError("unavailable"));
      return observation();
    });
    const reply = await test.ask();
    expect(reply.status).toBe("access_changed");
    expect(reply.result).toBeUndefined();
    expect(test.transport.operational).toHaveBeenCalledTimes(2);
  });

  it.each([false, true])("holds the entire reservation after timeout in synthesis=%s", async (synthesis) => {
    const test = setup();
    test.transport.operational.mockReset();
    if (synthesis) test.transport.operational.mockResolvedValueOnce(envelope([reason, call()]));
    test.transport.operational.mockRejectedValueOnce(new HelpTransportError("timeout"));
    const reply = await test.ask();
    expect(reply.status).toBe(synthesis ? "incomplete" : "timeout");
    if (synthesis) {
      expect(reply.result?.facts).toEqual(result.result.facts);
      expect(reply.result?.narrative).toBeUndefined();
    }
    expect(test.transport.operational).toHaveBeenCalledTimes(synthesis ? 2 : 1);
    expect(test.budget.settleOperational).toHaveBeenLastCalledWith(test.input.requestId, "timeout", expect.any(Number), true);
  });

  it("records a known rate rejection before ending the turn", async () => {
    const test = setup();
    test.transport.countOperational.mockResolvedValueOnce({ http: 429, body: null, requestReference: "req_SYNTHETIC_QUOTA" });
    expect((await test.ask()).status).toBe("upstream_quota");
    expect(test.transport.operational).not.toHaveBeenCalled();
    expect(test.budget.recordOperationalStep).toHaveBeenCalledWith(test.input.requestId, "route_count", expect.objectContaining({ http: 429 }));
  });

  it("rejects unsupported narratives without changing verified numbers", async () => {
    const test = setup();
    test.transport.operational.mockReset().mockResolvedValueOnce(envelope([reason, call()]))
      .mockResolvedValueOnce(observation({ observations: [2], interpretations: [],
        recommendations: [{ action: "prioritize_deadlines", facts: [2] }] }));
    const reply = await test.ask();
    expect(reply.status).toBe("incomplete");
    expect(reply.result?.narrative).toBeUndefined();
    expect(reply.result?.facts).toEqual(result.result.facts);
    expect(test.budget.recordOperationalStep).toHaveBeenLastCalledWith(test.input.requestId, "synthesis",
      expect.objectContaining({ http: 200, narrativeValidation: "recommendation" }));
  });

  it.each([[2, "answered", "accepted"], [99, "incomplete", "schema"]] as const)(
    "answers the location ranking when the model selects %s", async (fact, status, validation) => {
      const test = setup();
      test.input.question = "Care dintre locațiile mele are cele mai multe probleme nerezolvate?";
      const rankedFilters = { ...filters, view: "requests", requestKind: "PROBLEM_REPORT", state: "unresolved", group: "location",
        assignee: null } as const;
      const read = finishOperationalRead({ ...result.result, filters: rankedFilters, facts: [metric("total", "Sesizări", 5)] }, [],
        {}, [{ subject: "requests", dimension: "location", complete: true, groups: [{ label: "Nord", count: 4 }, { label: "Sud", count: 1 }] }]);
      test.reader.read.mockResolvedValue(read);
      test.transport.operational.mockReset().mockResolvedValueOnce(envelope([reason, call({ arguments: JSON.stringify(rankedFilters) })]))
        .mockResolvedValueOnce(observation({ observations: [fact], interpretations: [], recommendations: [] }));

      const reply = await test.ask();
      expect(reply).toMatchObject({ status, text: "Nord are cele mai multe sesizări nerezolvate, cu 4 din 5.",
        result: { presentation: { detail: "point", conclusions: ["Pentru Sud, selecția conține 1 sesizare nerezolvată."] } } });
      expect(test.budget.recordOperationalStep).toHaveBeenLastCalledWith(test.input.requestId, "synthesis",
        expect.objectContaining({ http: 200, narrativeValidation: validation }));
      const synthesis = test.transport.operational.mock.calls[1]![0];
      expect(synthesis).toMatchObject({ text: { format: { strict: true, schema: { properties: {
        observations: { items: { type: "integer", minimum: 1 } },
      } } } } });
      const wire = JSON.stringify(synthesis);
      expect(wire).not.toContain("Nord");
      expect(wire).not.toContain("Sud");
      expect(JSON.parse(String(synthesis.input)).evidence.groups[0]).toEqual(["requests", "location", [[4]]]);
    });

  it("uses a fresh, authorized attention overview after a filtered report", async () => {
    const test = setup(true);
    test.input.question = "Ce îmi recomanzi să fac astăzi pentru a îmbunătăți activitatea operațională?";
    test.input.operationalContext = { ...filters, view: "report", location: "Nord", requestKind: "PROBLEM_REPORT" };
    const attention = { ...filters, view: "attention", period: "today", reset: false, state: null, assignee: null } as const;
    const link = { label: "P3-T01 · Nord", destination: { route: "tasks", id: test.principal.userId } } as const;
    const read = finishOperationalRead({ ...result.result, filters: attention, facts: [
      metric("overdue", "Termene depășite", 2), metric("blocked", "Blocaje", 1), metric("inbox_actions", "Acțiuni", 1),
    ] }, [], {}, undefined, { overdue: link });
    test.reader.read.mockResolvedValue(read);
    test.transport.operational.mockReset().mockResolvedValueOnce(envelope([reason, call({ arguments: JSON.stringify(attention) })]))
      .mockResolvedValueOnce(observation({ observations: [2], interpretations: [], recommendations: [{ action: "wrong", facts: [2] }] }));

    const reply = await test.ask();
    expect(reply).toMatchObject({ status: "incomplete", text: expect.stringContaining("2 lucrări cu termen depășit"),
      result: { presentation: { recommendations: [expect.objectContaining({ reference: link }), expect.anything(), expect.anything()] } } });
    expect(test.reader.read).toHaveBeenCalledWith(test.principal, attention, expect.any(Date), expect.any(Date));
    const [route, synthesis] = test.transport.operational.mock.calls.map(args => args[0]);
    expect(route).toMatchObject({ tools: [{ name: "read_operational", parameters: { properties: { view: { enum: ["attention"] } } } }] });
    expect(JSON.parse(String(route?.input))).not.toHaveProperty("previous");
    expect(JSON.stringify(synthesis)).not.toContain(link.destination.id);
    expect(JSON.stringify(synthesis)).not.toContain(link.label);
    expect(test.reporting.read).not.toHaveBeenCalled();
    expect(test.budget.claimOperationalStep).toHaveBeenCalledTimes(4);
  });

  it("pins the selected report and reference instant for a continuation comparison", async () => {
    const test = setup(true);
    const previous = { ...filters, view: "report", period: "last_30_days", location: "Nord", requestKind: "PROBLEM_REPORT",
      state: "unresolved", reportDomain: "requests", assignee: null } as const;
    const routed = { ...previous, period: "last_week", location: "Sud", clear: ["requestKind"], reset: true };
    const anchor = "2026-01-05T15:00:00.000Z";
    Object.assign(test.input, { question: "Compară rezultatele cu perioada precedentă", operationalContext: previous, operationalPeriodAsOf: anchor });
    test.transport.operational.mockReset().mockResolvedValueOnce(envelope([reason,
      call({ name: "read_report", arguments: JSON.stringify(routed) })])).mockResolvedValueOnce(observation());

    await test.ask();
    expect(test.reader.read).not.toHaveBeenCalled();
    expect(test.reporting.read).toHaveBeenCalledWith(test.principal,
      { ...previous, compare: true, reset: false }, expect.any(Date), new Date(anchor));
    expect(test.transport.operational.mock.calls[0]![0]).toMatchObject({ tools: [{ name: "read_report" }] });
  });

  it("keeps the hosted report's data, comparison and recommendations in the authorized backend", async () => {
    const test = setup(true, true);
    test.principal.roles = ["EXECUTIVE_MANAGER"];
    const previous = { ...filters, view: "report", period: "last_30_days", location: "LOCAL_PRIOR_LOCATION",
      reportDomain: "tasks", assignee: null } as const;
    const selected = { ...previous, location: "LOCAL_NEW_LOCATION", compare: true, reset: false } as const;
    const anchor = "2026-01-05T15:00:00.000Z";
    const periods = operationalPeriods(selected, new Date(anchor))!;
    const read = finishOperationalRead({ ...result.result, filters: selected, periods, locations: [selected.location],
      facts: [metric("current_tasks", "Taskuri", 63), metric("previous_tasks", "Taskuri", 20),
        metric("delta_tasks", "Diferență", 43), metric("current_overdue", "Termene depășite", 7)],
    }, "synthetic-hosted-scope", { delta_tasks: "increase" });
    Object.assign(test.input, { question: "Compară rezultatele cu perioada precedentă în LOCAL_NEW_LOCATION",
      operationalContext: previous, operationalPeriodAsOf: anchor, revalidation: true });
    const local = await test.reader.selectLocal(test.principal, "");
    test.reader.selectLocal.mockResolvedValue({ ...local, location: selected.location });
    test.reporting.read.mockResolvedValue(read);
    test.transport.operational.mockReset().mockResolvedValueOnce(envelope([reason,
      call({ name: "read_report", arguments: JSON.stringify({ ...previous, location: null, compare: true }) })]));

    const reply = await test.ask();
    expect(reply).toMatchObject({ status: "answered", result: { periods,
      facts: expect.arrayContaining([expect.objectContaining({ id: "delta_tasks", value: 43 })]),
      presentation: { conclusions: [expect.stringContaining("diferență +43")],
        recommendations: [expect.objectContaining({ text: expect.stringContaining("7 lucrări cu termen depășit") })] },
      tables: [expect.objectContaining({ rows: [expect.objectContaining({ cells: expect.arrayContaining(["LOCAL_ONLY_SYNTHETIC_TEXT"]) })] })],
    } });
    expect(test.reader.read).not.toHaveBeenCalled();
    expect(test.reporting.read).toHaveBeenCalledWith(test.principal, selected, expect.any(Date), new Date(anchor));
    expect(test.budget.claimOperationalStep.mock.calls.map(args => args[2])).toEqual(["route_count", "route"]);
    expect(test.transport.countOperational).toHaveBeenCalledOnce();
    expect(test.transport.operational).toHaveBeenCalledOnce();
    for (const [payload, synthesis] of [...test.transport.countOperational.mock.calls, ...test.transport.operational.mock.calls]) {
      expect(synthesis).toBe(false);
      const input = JSON.parse(String(payload.input));
      expect(input).toHaveProperty("signals");
      expect(input).not.toHaveProperty("evidence");
      expect(input).not.toHaveProperty("selectors");
      for (const localValue of [test.input.question, previous.location, selected.location, anchor, test.principal.userId,
        test.principal.locationIds[0], "LOCAL_ONLY_SYNTHETIC_TEXT", "current_tasks", "current_overdue"]) {
        expect(JSON.stringify(payload)).not.toContain(localValue);
      }
    }
  });

  it.each([
    "Ce recomandări ai pentru îmbunătățirea activității?",
    "Ce recomandări ai și pe ce date te bazezi?",
    "Ce ar trebui să prioritizez?",
    "De ce ai tras această concluzie?",
  ])("holds the previous comparative evidence for %s", async question => {
    const test = setup(true, true);
    test.principal.roles = ["EXECUTIVE_MANAGER"];
    const previous = { ...filters, view: "report", period: "last_30_days", location: "ARIE_LOCALA",
      division: "DIVIZIE_LOCALA", group: "location", compare: true, reportDomain: "tasks", assignee: null, reset: false } as const;
    const anchor = "2026-01-05T15:00:00.000Z";
    const periods = operationalPeriods(previous, new Date(anchor))!;
    const read = finishOperationalRead({ ...result.result, filters: previous, periods, periodAsOf: anchor,
      facts: [metric("current_tasks", "Taskuri", 241), metric("previous_tasks", "Taskuri", 311),
        metric("current_overdue", "Termene depășite", 7), metric("current_blocked", "Blocaje", 2)],
    }, "synthetic-context");
    Object.assign(test.input, { question, operationalContext: previous, operationalPeriodAsOf: anchor, revalidation: true });
    test.reporting.read.mockResolvedValue(read);
    test.transport.operational.mockReset().mockResolvedValueOnce(envelope([call({ name: "read_report", arguments: JSON.stringify({
      ...filters, view: "report", period: "last_week", group: "status", goal: "consult",
      reportDomain: "requests", clear: ["location", "division", "period", "group"], reset: true,
    }) })]));
    const reply = await test.ask();
    expect(reply).toMatchObject({ status: "answered", result: { filters: previous, periods }, operationalProof: read.proof });
    // AiHelpService adds the signature before returning the wire response.
    expect(() => aiHelpReplySchema.parse({ ...reply, operationalProof: undefined })).not.toThrow();
    const narrative = [reply.text, ...(reply.result?.presentation?.conclusions ?? [])].join(" ");
    expect(narrative).toContain("7 taskuri cu termen depășit");
    expect(narrative).toContain("2 taskuri blocate");
    expect(narrative).toContain("Intervalele comparate");
    expect(reply.result?.presentation?.recommendations).toHaveLength(
      question.startsWith("De ce") ? 0 : question.startsWith("Ce recomandări") ? 1 : 2,
    );
    expect(test.reader.read).not.toHaveBeenCalled();
    expect(test.reporting.read).toHaveBeenCalledTimes(2);
    expect(test.reporting.read).toHaveBeenCalledWith(test.principal, previous, expect.any(Date), new Date(anchor));
    expect(test.transport.countOperational).toHaveBeenCalledOnce();
    expect(test.transport.operational).toHaveBeenCalledOnce();
    for (const [payload, synthesis] of [...test.transport.countOperational.mock.calls, ...test.transport.operational.mock.calls]) {
      expect(synthesis).toBe(false);
      expect(JSON.parse(String(payload.input))).not.toHaveProperty("evidence");
      for (const value of [question, previous.location, previous.division, anchor, test.principal.userId, "current_overdue", "current_blocked"]) {
        expect(JSON.stringify(payload)).not.toContain(value);
      }
    }
  });

  it("lets a validated plan refine a consultation without giving it report access", async () => {
    const test = setup(false, true);
    test.input.question = "Care este situația taskurilor?";
    const route = { ...filters, goal: "recommend" };
    test.transport.operational.mockReset().mockResolvedValueOnce(envelope([call({ arguments: JSON.stringify(route) })]));
    const reply = await test.ask();
    expect(reply.text).toContain("1 task blocat");
    expect(reply.result?.presentation?.recommendations).toEqual([]);
    expect(reply.result?.filters).not.toHaveProperty("goal");
    expect(test.reporting.read).not.toHaveBeenCalled();
    expect(readRoute(envelope([call({ arguments: JSON.stringify({ ...filters, goal: "choose_unverified_cause" }) })]).body, false)).toBeNull();
    expect(readRoute(envelope([call({ name: "read_report", arguments: JSON.stringify({ ...route, view: "report" }) })]).body, false)).toBeNull();
  });

  it.each([null, { has: () => false }])("uses only local evidence without certification, even with a synthesis-capable transport", async evidence => {
    const test = setup(false, false, evidence);
    const reply = await test.ask();
    expect(reply).toMatchObject({ status: "answered", result: { facts: result.result.facts } });
    expect(reply.result?.narrative).toBeUndefined();
    expect(test.budget.claimOperationalStep.mock.calls.map(args => args[2])).toEqual(["route_count", "route"]);
    for (const [payload, synthesis] of [...test.transport.countOperational.mock.calls, ...test.transport.operational.mock.calls]) {
      expect(synthesis).toBe(false);
      expect(JSON.parse(String(payload.input))).not.toHaveProperty("evidence");
    }
  });

  it("uses the same certified minimized projection for counting and synthesis, keeping all labels and exact dates local", async () => {
    const previous = { ...filters, view: "report", period: "last_30_days", group: "location", compare: true, reportDomain: "tasks",
      location: null, assignee: null, state: null, reset: false } as const;
    const anchor = "2026-01-05T15:00:00.000Z";
    const periods = operationalPeriods(previous, new Date(anchor))!;
    const secretLabel = "Nume privat numai local";
    const read = finishOperationalRead({ ...result.result, filters: previous, periods, periodAsOf: anchor, locations: [secretLabel],
      facts: [metric("current_tasks", secretLabel, 31), metric("previous_tasks", secretLabel, 28), metric("delta_tasks", secretLabel, 3),
        metric("unexpected_private_code", secretLabel, 75555)],
    }, "fixture", { delta_tasks: "increase" }, [{ subject: "tasks", dimension: "location", complete: false,
      groups: [{ label: secretLabel, count: 25, prior: 22 }, { label: "Grup prea mic", count: 2, prior: 1 }] }],
    undefined, undefined, { risks: [{ label: secretLabel, overdue: 6, blocked: 2, total: 25 }, { label: "Grup prea mic", overdue: 1, blocked: 0, total: 2 }],
      resolution: [{ label: secretLabel, previousHours: 9, currentHours: 6, previousSample: 8, previousTotal: 22, currentSample: 7, currentTotal: 25 }] });
    const admitted = new WeakSet([read]);
    const test = setup(true, false, admitted);
    test.principal.roles = ["EXECUTIVE_MANAGER"];
    const previousQuestion = "Compară activitatea locațiilor, MARCAJ_QUESTION_LOCAL.";
    Object.assign(test.input, { question: "De ce?", operationalContext: previous,
      operationalPreviousQuestion: previousQuestion, operationalPeriodAsOf: anchor });
    test.reporting.read.mockResolvedValue(read);
    test.transport.operational.mockReset().mockResolvedValueOnce(envelope([call({ name: "read_report", arguments: JSON.stringify(previous) })]))
      .mockResolvedValueOnce(observation({ observations: [5, 6], interpretations: [{ fact: 6, direction: "decrease" }],
        recommendations: [{ action: "prioritize_deadlines", facts: [5] }] }));
    const answer = aiHelpReplySchema.parse(await test.ask());
    expect(answer.status).toBe("answered");
    expect(answer.text).toContain("Comparația folosește volumele");
    expect(answer.result?.narrative).toMatchObject({ observations: ["group_attention_0", "group_resolution_0"] });
    expect(answer.result?.presentation?.conclusions.join(" ")).toContain("6 taskuri cu termen depășit");
    const advice = presentOperational(read, operationalIntent({ ...test.input, question: "Ce îmi recomanzi?" }), answer.result?.narrative);
    expect(advice.text).toContain("confirmă termenul următoarei livrări pentru 6 taskuri întârziate");
    expect(advice.presentation.recommendations).toEqual([]);
    const count = test.transport.countOperational.mock.calls[1]![0];
    const generation = test.transport.operational.mock.calls[1]![0];
    expect(count.input).toBe(generation.input);
    expect(generation).toMatchObject({ store: false, service_tier: "default", reasoning: { effort: "high" } });
    expect(JSON.parse(String(count.input))).toMatchObject({ previousGoal: "compare", evidence: {
      signals: [["pressure", 6, 2, 25], ["resolution", 6, 9, 7, 25, 8, 22]],
      groups: [["tasks", "location", [[25, 22]]]],
    } });
    for (const [payload] of [...test.transport.countOperational.mock.calls, ...test.transport.operational.mock.calls]) {
      for (const value of [previousQuestion, "MARCAJ_QUESTION_LOCAL", anchor, secretLabel, "Grup prea mic", "unexpected_private_code",
        "75555", test.principal.userId, test.principal.locationIds[0], periods[0]!.from]) {
        expect(JSON.stringify(payload)).not.toContain(value);
      }
    }
  });

  it("suppresses under-sampled medians and their derived changes even on a certified synthetic comparative source", async () => {
    const test = setup(true);
    const report = { ...filters, view: "report", compare: true, period: "last_30_days" } as const;
    const periods = operationalPeriods(report, new Date("2026-12-10T00:00:00.000Z"))!;
    const read = finishOperationalRead({ ...result.result, filters: report, periods,
      facts: [metric("current_resolution_hours", "Mediană cu eșantion mic", 137, "hours", 2),
        metric("previous_resolution_hours", "Mediană anterioară", 24, "hours", 5),
        metric("delta_resolution", "Diferență", 113, "hours"), metric("percent_resolution", "Variație", 470, "percent")],
    }, [], { delta_resolution: "insufficient" });
    const local = await test.reader.selectLocal(test.principal, "");
    const payload = synthesisPayload(test.input, local, read);
    const evidence = JSON.parse(String(operationalCountBody(payload).input)).evidence;
    expect(evidence.facts).toEqual([["previous_resolution_hours", 24, "hours", 5]]);
    expect(evidence.directions).toEqual([]);
  });

  it("withholds the synthesis generation when the exact certification is revoked after counting", async () => {
    const admitted = new WeakSet([result]);
    const test = setup(false, false, admitted);
    test.transport.countOperational.mockResolvedValueOnce({ http: 200, body: { input_tokens: 300 } })
      .mockImplementationOnce(async () => { admitted.delete(result); return { http: 200, body: { input_tokens: 300 } }; });
    expect((await test.ask()).status).toBe("access_changed");
    expect(test.transport.countOperational).toHaveBeenCalledTimes(2);
    expect(test.transport.operational).toHaveBeenCalledOnce();
  });

  it("names the higher-risk group despite lower volume and separates explaining the basis from recommending an action", () => {
    const read = finishOperationalRead({ ...result.result, filters: { ...filters, view: "report", group: "location" } },
      "synthetic report", {}, undefined, undefined, undefined, { risks: [
        { label: "Sud", total: 12, overdue: 5, blocked: 3 }, { label: "Nord", total: 34, overdue: 2, blocked: 1 },
      ] });
    const askAfter = (question: string, previous: string) => presentOperational(read, operationalIntent({
      requestId: randomUUID(), screen: "home", contextVersion: "a".repeat(64), question,
      operationalContext: read.result.filters, operationalPreviousQuestion: previous,
    }));
    expect(askAfter("Care necesită cea mai mare atenție?", "Compară activitatea locațiilor").text).toMatch(/Sud.*5 taskuri.*3 taskuri.*12 taskuri/);
    expect(askAfter("Pe ce te bazezi?", "Care necesită cea mai mare atenție?").text).toContain("Termenele depășite");
    expect(askAfter("Ce ai face mai întâi?", "Compară activitatea locațiilor").text).toContain("Aici aș verifica");
    expect(askAfter("Ce îmi recomanzi?", "Care necesită cea mai mare atenție?").text).toContain("Aș începe cu Sud");
  });

  it("routes delays by division and frames unresolved reports as triage without asserting severity", async () => {
    const test = setup(false, true);
    test.input.question = "Ce divizie acumulează cele mai multe întârzieri?";
    expect(operationalHints(test.input)).toMatchObject({ topic: "tasks", group: "division", state: "overdue", ranking: "highest" });
    await test.ask();
    expect(test.reader.read).toHaveBeenCalledWith(test.principal, expect.objectContaining({ view: "tasks", group: "division", state: "overdue" }),
      expect.any(Date), expect.any(Date));

    const issues = setup(false, true);
    issues.input.question = "Care sunt principalele probleme și cum ar trebui prioritizate?";
    const selection = { ...filters, view: "requests", requestKind: "PROBLEM_REPORT", state: "outstanding", assignee: null } as const;
    issues.reader.read.mockResolvedValue(finishOperationalRead({ ...result.result, filters: selection, sources: ["requests"],
      facts: [metric("pending_requests", "Sesizări deschise", 8)] }, "synthetic issues"));
    issues.transport.operational.mockReset().mockResolvedValueOnce(envelope([call({ arguments: JSON.stringify({ ...filters, view: "requests" }) })]));
    const reply = await issues.ask();
    expect(reply.text).toMatch(/8 sesizări deschise.*opresc lucrul/);
    expect(reply.result?.presentation?.conclusions).toContain("Numărul și vechimea orientează trierea. Impactul se verifică în fiecare sesizare.");
    expect(issues.reader.read).toHaveBeenCalledWith(issues.principal,
      expect.objectContaining({ requestKind: "PROBLEM_REPORT", state: "outstanding" }), expect.any(Date), expect.any(Date));
  });

  it("renders a verified group action instead of repeating the same aggregate evidence", () => {
    const report = { ...filters, view: "report", group: "location" } as const;
    const read = finishOperationalRead({ ...result.result, filters: report, facts: [metric("current_blocked", "Blocaje", 4)] },
      "synthetic fixture", {}, undefined, undefined, undefined,
      { risks: [{ label: "Sud", total: 15, overdue: 5, blocked: 3 }, { label: "Nord", total: 28, overdue: 2, blocked: 1 }] });
    const advice = presentOperational(read, operationalIntent({
      requestId: randomUUID(), screen: "reports", contextVersion: "a".repeat(64), question: "Ce îmi recomanzi?",
      operationalContext: report,
    }), { observations: ["group_attention_0", "group_attention_1"], interpretations: [], recommendations: [
      { action: "review_blocks", facts: ["current_blocked", "group_attention_0", "group_attention_1"] },
    ] });
    expect(advice.text).toBe("În Sud, cere o decizie sau o dată de revenire pentru 3 blocaje.");
    expect(advice.presentation.conclusions).toEqual([
      "Sud are 5 taskuri cu termen depășit și 3 blocaje din 15 taskuri din raport.",
      "Nord are 2 taskuri cu termen depășit și 1 blocaj din 28 taskuri din raport.",
    ]);
    expect(advice.presentation.recommendations).toEqual([]);
  });

  it("uses the requests reader and ranks only unresolved problem reports by location", async () => {
    const test = setup(false, true);
    test.input.question = "Unde avem cele mai multe probleme nerezolvate?";
    const requested = { ...filters, view: "requests", group: "location", requestKind: "PROBLEM_REPORT", reset: false, assignee: null } as const;
    test.reader.read.mockResolvedValue(finishOperationalRead({ ...result.result, filters: requested,
      facts: [metric("total", "Selecție", 12)] }, [], {}, [{ subject: "requests", dimension: "location", complete: true,
        groups: [{ label: "Nord", count: 8 }, { label: "Sud", count: 4 }] }]));
    test.transport.operational.mockReset().mockResolvedValueOnce(envelope([call({ arguments: JSON.stringify({
      ...filters, view: "requests", state: null, group: null, requestKind: null, goal: "consult",
    }) })]));
    const reply = await test.ask();
    expect(reply).toMatchObject({ status: "answered", text: expect.stringContaining("Nord are cele mai multe sesizări nerezolvate, cu 8 din 12") });
    expect(test.reader.read).toHaveBeenCalledWith(test.principal, requested, expect.any(Date), expect.any(Date));
    expect(test.reporting.read).not.toHaveBeenCalled();
  });

  it("observes cohort measurements for trends and blocks non-Executives before routing", async () => {
    const question = "Unde s-a îmbunătățit activitatea?";
    const staff = setup(false, true);
    staff.input.question = question;
    await expect(staff.ask()).resolves.toMatchObject({ status: "clarify" });
    expect(staff.reporting.read).not.toHaveBeenCalled();
    expect(staff.transport.countOperational).not.toHaveBeenCalled();

    const test = setup(true, true);
    test.principal.roles = ["EXECUTIVE_MANAGER"];
    test.input.question = question;
    const selected = { ...filters, view: "report", group: "location", period: "last_30_days", compare: true,
      reportDomain: "tasks", state: null, assignee: null, reset: false } as const;
    const periods = operationalPeriods(selected, new Date("2026-12-10T00:00:00.000Z"))!;
    const measured = { ...result.result, filters: selected, periods, facts: [metric("current_tasks", "Taskuri", 150)] };
    const resolution = [
      { label: "Nord", currentHours: 4, previousHours: 9, currentSample: 8, previousSample: 7, currentTotal: 12, previousTotal: 11 },
      { label: "Sud", currentHours: 1, previousHours: 30, currentSample: 2, previousSample: 8, currentTotal: 60, previousTotal: 42 },
      { label: "Est", currentHours: 7, previousHours: 6, currentSample: 8, previousSample: 9, currentTotal: 78, previousTotal: 51 },
    ];
    test.reporting.read.mockResolvedValue(finishOperationalRead(measured, [], {}, undefined, undefined, undefined, { resolution }));
    test.transport.operational.mockReset().mockResolvedValueOnce(envelope([call({ name: "read_report", arguments: JSON.stringify({
      ...selected, group: null, compare: null, reportDomain: null, goal: "trend",
    }) })]));
    const reply = aiHelpReplySchema.parse(await test.ask());
    expect(reply.text).toContain("Nord");
    expect(reply.text).toContain("de la 9 h la 4 h");
    expect(reply.text).not.toMatch(/Sud|Est/);
    expect(reply.result?.presentation?.conclusions.join(" ")).toContain("8 din 12");
    expect(test.reporting.read).toHaveBeenCalledWith(test.principal, selected, expect.any(Date), expect.any(Date));
    expect(test.transport.operational).toHaveBeenCalledOnce();

    const withoutMatch = finishOperationalRead(measured, [], {}, undefined, undefined, undefined, { resolution: resolution.slice(1) });
    expect(presentOperational(withoutMatch, operationalIntent(test.input)).text).toContain("nu arată schimbarea căutată");
    const noData = finishOperationalRead(measured, []);
    expect(presentOperational(noData, operationalIntent(test.input)).text).toContain("insuficiente");
  });

  it("keeps a hosted follow-up from a report to a scoped request without sending the reference", async () => {
    const test = setup(true, true);
    test.principal.roles = ["EXECUTIVE_MANAGER"];
    const previous = { ...filters, view: "report", reportDomain: "tasks", compare: true, assignee: null } as const;
    const subject = "P3-R72345";
    Object.assign(test.input, { question: "Dar care e starea cererii " + subject + "?", operationalContext: previous });
    const local = await test.reader.selectLocal(test.principal, "");
    test.reader.selectLocal.mockResolvedValue({ ...local, subject });
    test.transport.operational.mockReset().mockResolvedValueOnce(envelope([reason,
      call({ arguments: JSON.stringify({ ...filters, view: "request", state: null, assignee: null }) })]));

    expect((await test.ask()).status).toBe("answered");
    expect(test.reader.read).toHaveBeenCalledWith(test.principal,
      expect.objectContaining({ view: "request", reportDomain: null, compare: null, subject }), expect.any(Date), expect.any(Date));
    const [payload] = test.transport.operational.mock.calls[0]!;
    expect(payload).toMatchObject({ tools: [expect.objectContaining({ name: "read_operational" })] });
    expect(String(payload.input)).not.toContain(subject);
    expect(JSON.parse(String(payload.input))).not.toHaveProperty("selectors");
    expect(test.reporting.read).not.toHaveBeenCalled();
  });

  it.each([
    ["Compară activitatea locațiilor", false],
    ["Compară activitatea pe locații din ultimele 30 de zile", false],
    ["Compară locațiile din ultimele 30 de zile cu perioada precedentă", true],
    ["Compară locațiile din ultimele 30 de zile cu cele 30 de zile anterioare", true],
  ] as const)("resolves the location axis for %s and keeps only the requested time comparison", async (question, compare) => {
    const test = setup(true, true);
    test.principal.roles = ["EXECUTIVE_MANAGER"];
    test.input.question = question;
    const routed = { ...filters, view: "report", period: "last_30_days", compare: !compare, assignee: null,
      state: null, group: null, reportDomain: "both" } as const;
    test.transport.operational.mockReset().mockResolvedValueOnce(envelope([reason,
      call({ name: "read_report", arguments: JSON.stringify(routed) })]));
    test.reporting.read.mockImplementation(async (_actor, selected, asOf, anchor) =>
      finishOperationalRead({ ...result.result, asOf: asOf.toISOString(), filters: selected,
        periods: operationalPeriods(selected, anchor ?? asOf)!, locations: ["Laborator Nord", "Laborator Sud"],
        facts: [metric("current_tasks", "Taskuri", 15), metric("current_requests", "Cereri", 9),
          ...(selected.compare ? [metric("previous_tasks", "Taskuri anterior", 10), metric("delta_tasks", "Diferență", 5)] : [])],
      }, "comparative-location-fixture", {}, [
        { subject: "tasks", dimension: "location", complete: true, groups: [
          { label: "Laborator Nord", count: 11 }, { label: "Laborator Sud", count: 4 },
        ] },
        { subject: "requests", dimension: "location", complete: true, groups: [
          { label: "Laborator Nord", count: 3 }, { label: "Laborator Sud", count: 6 },
        ] },
      ]));

    const reply = aiHelpReplySchema.parse(await test.ask());
    expect(reply).toMatchObject({ status: "answered", result: { filters: { group: "location", compare } } });
    expect(reply.text).toContain("Laborator Nord are 11 taskuri");
    expect(reply.text).toContain("Diferența este de 7 taskuri");
    expect(reply.result?.periods).toHaveLength(compare ? 2 : 1);
    expect(reply.result?.presentation?.conclusions.join(" ")).toContain("Laborator Sud are 6 cereri");
    expect(test.reader.read).not.toHaveBeenCalled();
    const [payload] = test.transport.operational.mock.calls[0]!;
    expect(String(payload.input)).not.toMatch(/Laborator Nord|Laborator Sud/);
    expect(JSON.parse(String(payload.input)).signals.group).toBe("location");
    expect(test.transport.countOperational).toHaveBeenCalledOnce();
    expect(test.transport.operational).toHaveBeenCalledOnce();
  });

  it("clears the second location when a continuation changes the comparison to divisions", async () => {
    const test = setup(true, true);
    test.principal.roles = ["EXECUTIVE_MANAGER"];
    const previous = { ...filters, view: "report", period: "last_30_days", location: "Laborator Nord",
      compareWith: "Laborator Sud", group: "location", compare: false, assignee: null } as const;
    Object.assign(test.input, { question: "Dar compară pe divizii", operationalContext: previous });
    test.transport.operational.mockReset().mockResolvedValueOnce(envelope([reason,
      call({ name: "read_report", arguments: JSON.stringify({ ...previous, compareWith: null }) })]));
    await test.ask();
    expect(test.reporting.read).toHaveBeenCalledWith(test.principal, expect.objectContaining({
      group: "division", location: "Laborator Nord", compareWith: null, compare: false,
    }), expect.any(Date), expect.any(Date));
  });

  it("keeps the managerial objective across date and scope changes and honors an explicit new objective", async () => {
    const test = setup(true, true, null);
    test.principal.roles = ["EXECUTIVE_MANAGER"];
    const report = { ...filters, view: "report", group: "location", period: "last_30_days",
      state: null, compare: false, assignee: null, reportDomain: "tasks" } as const;
    const west = randomUUID();
    test.reader.selectLocal.mockImplementation(async (_actor, question) => ({
      location: question.includes("Depoul Vest") ? west : null, division: null, secondLocation: null,
      secondDivision: null, subject: null, from: null, to: null, needsClarification: false,
      ...(question.includes("Depoul Vest") ? { scopeLabels: ["Depoul Vest"] } : {}),
    }));
    test.transport.operational.mockReset().mockResolvedValue(envelope([call({ name: "read_report", arguments: JSON.stringify(report) })]));
    test.reporting.read.mockImplementation(async (_actor, selected, asOf, anchor) => {
      const risks = [
        { label: "Depoul Est", total: 14, overdue: selected.period === "previous_month" ? 6 : 1, blocked: 1 },
        { label: "Depoul Vest", total: 10, overdue: 3, blocked: 2 },
      ].filter(group => !selected.location || group.label === "Depoul Vest");
      return finishOperationalRead({ ...result.result, asOf: asOf.toISOString(), filters: selected,
        periodAsOf: anchor?.toISOString(), periods: operationalPeriods(selected, anchor ?? asOf)!,
        facts: [metric("current_tasks", "Taskuri", risks.reduce((total, group) => total + group.total, 0))],
      }, "synthetic-objective", {}, [{ subject: "tasks", dimension: "location", complete: true,
        groups: risks.map(group => ({ label: group.label, count: group.total })),
      }], undefined, undefined, { risks });
    });
    let last: ReturnType<typeof aiHelpReplySchema.parse> | undefined;
    let lastQuestion: string | undefined;
    async function ask(question: string) {
      const reply = aiHelpReplySchema.parse(await test.engine.ask({ ...test.input, requestId: randomUUID(), question,
        operationalObjective: last?.operationalObjective ?? null, operationalContext: last?.result?.filters,
        operationalPeriodAsOf: last?.result?.periodAsOf, operationalPreviousQuestion: lastQuestion,
      }, test.ctx, profile));
      last = reply;
      lastQuestion = question;
      return reply;
    }
    await expect(ask("Compară activitatea locațiilor.")).resolves.toMatchObject({ operationalObjective: { goal: "compare" } });
    await expect(ask("Care necesită cea mai mare atenție?")).resolves.toMatchObject({
      operationalObjective: { goal: "prioritize" }, text: expect.stringContaining("Depoul Vest"),
    });
    await expect(ask("De ce?")).resolves.toMatchObject({ operationalObjective: { goal: "explain", explains: "prioritize" } });
    await expect(ask("Ce îmi recomanzi?")).resolves.toMatchObject({
      operationalObjective: { goal: "recommend" }, text: expect.stringContaining("Aș începe cu Depoul Vest"),
    });
    test.transport.operational.mockClear();
    await expect(ask("Dar pentru luna precedentă?")).resolves.toMatchObject({
      status: "answered", operationalObjective: { goal: "recommend" }, text: expect.stringContaining("Aș începe cu Depoul Est"),
      result: { filters: { period: "previous_month", group: "location" } },
    });
    await expect(ask("Și la Depoul Vest?")).resolves.toMatchObject({
      operationalObjective: { goal: "recommend" }, text: expect.stringContaining("Aș începe cu Depoul Vest"),
      result: { filters: { period: "previous_month", location: west } },
    });
    expect(test.transport.operational).not.toHaveBeenCalled();
    await expect(ask("Dar compară pe divizii")).resolves.toMatchObject({ operationalObjective: { goal: "compare" } });
    expect(test.transport.operational).toHaveBeenCalledOnce();
  });

  it("uses the last 30 local days and the preceding equivalent period for the ordinary month comparison", async () => {
    const test = setup(true, true);
    test.principal.roles = ["EXECUTIVE_MANAGER"];
    test.input.question = "Compară activitatea din ultima lună cu luna precedentă";
    const route = { ...filters, view: "report", assignee: null, state: null, period: "previous_month", compare: false } as const;
    test.transport.operational.mockReset().mockResolvedValueOnce(envelope([reason,
      call({ name: "read_report", arguments: JSON.stringify(route) })]));
    const anchor = new Date("2026-12-11T12:00:00.000Z");
    test.reporting.read.mockImplementation(async (_actor, selected) => finishOperationalRead({
      ...result.result, filters: selected, periods: operationalPeriods(selected, anchor)!,
      facts: [metric("current_tasks", "Taskuri", 8), metric("previous_tasks", "Taskuri anterior", 4), metric("delta_tasks", "Diferență", 4)],
    }, "comparative-month-fixture"));
    const reply = aiHelpReplySchema.parse(await test.ask());
    expect(reply).toMatchObject({ status: "answered", result: { filters: { period: "last_30_days", compare: true } } });
    const [current, previous] = reply.result?.periods ?? [];
    expect(current).toMatchObject({ from: "2026-11-11T22:00:00.000Z", observedUntil: "2026-12-11T12:00:00.000Z" });
    expect(previous).toMatchObject({ from: "2026-10-12T21:00:00.000Z", observedUntil: "2026-11-11T12:00:00.000Z" });
    expect(equivalentOperationalPeriods(current!, previous!)).toBe(true);
    const date = new Intl.DateTimeFormat("ro-RO", { timeZone: "Europe/Bucharest", dateStyle: "medium" });
    expect(reply.text).toContain(date.format(new Date(current!.from)));
    expect(reply.text).toContain(date.format(new Date(previous!.from)));
  });

  it("keeps the comparison in the response contract with long canonical group labels", () => {
    const test = setup(true, true);
    test.input.question = "Compară activitatea locațiilor";
    const long = ["Nord " + "A".repeat(95), "Sud " + "B".repeat(96)];
    const read = finishOperationalRead({ ...result.result,
      filters: { ...filters, view: "report", group: "location", period: "last_30_days", compare: false },
      facts: [metric("current_tasks", "Taskuri", 6), metric("current_requests", "Cereri", 10)],
    }, "long-location-fixture", {}, (["tasks", "requests"] as const).map(subject => ({
      subject, dimension: "location", complete: true, groups: [{ label: long[0]!, count: 4 }, { label: long[1]!, count: 2 }],
    })));
    const { text, presentation } = presentOperational(read, operationalIntent(test.input));
    expect(aiHelpReplySchema.safeParse({ requestId: test.input.requestId, status: "answered", text, sources: [],
      result: { ...read.result, presentation } }).success).toBe(true);
    expect(presentation.conclusions[0]).toContain("Diferența este de 2 cereri");
    const large = { ...read, breakdowns: read.breakdowns?.map(set => ({ ...set, complete: false,
      groups: [{ label: long[0]!, count: 2_147_483_647 }, { label: long[1]!, count: 1 }],
    })) };
    const largeReply = presentOperational(large, operationalIntent(test.input));
    expect(largeReply.presentation.conclusions[0]?.length).toBeLessThanOrEqual(280);
    expect(aiHelpReplySchema.safeParse({ requestId: test.input.requestId, status: "answered", text: largeReply.text,
      sources: [], result: { ...read.result, presentation: largeReply.presentation } }).success).toBe(true);
  });

  it("elaborates a grouped report with a new proportion instead of repeating its volume difference", () => {
    const test = setup(true, true);
    const read = finishOperationalRead({ ...result.result,
      filters: { ...filters, view: "report", group: "location" },
      facts: [metric("current_tasks", "Taskuri", 8)],
    }, "location-follow-up-fixture", {}, [
      { subject: "tasks", dimension: "location", complete: true, groups: [
        { label: "Nord", count: 6 }, { label: "Sud", count: 2 },
      ] },
    ]);
    const initial = presentOperational(read, operationalIntent({ ...test.input, question: "Compară activitatea locațiilor" }));
    const follow = presentOperational(read, operationalIntent({ ...test.input, question: "Poți detalia?", operationalContext: read.result.filters }));
    expect(initial.text).toContain("Diferența este de 4 taskuri");
    expect(follow.text).toContain("Nord concentrează 75%");
    expect(follow.presentation.recommendations).toEqual([]);
  });

  it("clarifies the time window before dispatch when the requested prior period has another duration", async () => {
    const test = setup(true, true);
    test.input.question = "Compară locațiile din ultimele 30 de zile cu cele 7 zile anterioare";
    expect(await test.ask()).toMatchObject({ status: "clarify", text: expect.stringContaining("Ce intervale") });
    expect(test.transport.countOperational).not.toHaveBeenCalled();
  });

  it("keeps formal location and month comparisons Executive-only", async () => {
    const test = setup(false, true);
    for (const question of ["Compară activitatea locațiilor", "Compară activitatea din ultima lună cu luna precedentă"]) {
      test.input.question = question;
      expect((await test.ask()).status).toBe("clarify");
    }
    expect(test.reporting.read).not.toHaveBeenCalled();
    expect(test.reader.read).not.toHaveBeenCalled();
    expect(test.transport.operational).not.toHaveBeenCalled();
  });

  it.each([true, false])("validates comparative synthesis after a verified conversational scope change (%s)", async valid => {
    const test = setup(true);
    const previous = { ...filters, view: "report", period: "last_30_days", location: "Nord", compare: true,
      reportDomain: "tasks", assignee: null } as const;
    const routed = { ...previous, period: "previous_month", clear: ["location", "period", "compare"], reset: true };
    const selected = { ...previous, location: "Sud", reset: false } as const;
    const anchor = "2026-01-05T15:00:00.000Z";
    const periods = operationalPeriods(selected, new Date(anchor))!;
    const read = finishOperationalRead({ ...result.result, filters: selected, periods, locations: ["Sud"],
      facts: [metric("current_tasks", "Taskuri", 6), metric("previous_tasks", "Taskuri", 3), metric("delta_tasks", "Diferență", 3)],
    }, "synthetic-comparative-scope", { delta_tasks: "increase" });
    Object.assign(test.input, { question: "Dar în Sud?", operationalContext: previous, operationalPeriodAsOf: anchor });
    test.reader.selectLocal.mockResolvedValue({ ...await test.reader.selectLocal(test.principal, ""), location: "Sud" });
    test.reporting.read.mockResolvedValue(read);
    test.transport.operational.mockReset().mockResolvedValueOnce(envelope([reason,
      call({ name: "read_report", arguments: JSON.stringify(routed) })])).mockResolvedValueOnce(observation({
      observations: [1, 2], interpretations: valid ? [{ fact: 3, direction: "increase" }] : [], recommendations: [],
    }));

    const reply = await test.ask();
    expect(reply.status).toBe(valid ? "answered" : "incomplete");
    expect(reply.result?.narrative?.interpretations).toEqual(valid ? [{ fact: "delta_tasks", direction: "increase" }] : undefined);
    expect(reply.result?.periods).toEqual(periods);
    expect(test.reporting.read).toHaveBeenCalledWith(test.principal, selected, expect.any(Date), new Date(anchor));
    expect(test.budget.reserve).toHaveBeenCalledOnce();
    expect(test.budget.claimOperationalStep).toHaveBeenCalledTimes(4);
    const count = test.transport.countOperational.mock.calls[1]![0];
    const projected = JSON.stringify([test.transport.countOperational.mock.calls, test.transport.operational.mock.calls]);
    expect(Buffer.byteLength(JSON.stringify(count))).toBeLessThanOrEqual(3744);
    expect(JSON.parse(String(count.input)).evidence.directions).toEqual([[3, "increase"]]);
    for (const local of [test.input.question, "Nord", "Sud", test.principal.userId]) expect(projected).not.toContain(local);
  });

  it("discloses low samples and refuses to rank an incomplete set", () => {
    const read = { ...result, result: { ...result.result, filters: { ...filters, view: "report" as const },
      facts: [metric("current_tasks", "Taskuri", 1), metric("previous_tasks", "Taskuri", 0)] },
      directions: { delta_resolution: "insufficient" as const } };
    expect(presentOperational(read, operationalIntent({ ...setup().input, question: "Generează un raport de activitate." }),
      { observations: [], interpretations: [], recommendations: [] }).presentation.conclusions.join()).toContain("Eșantionul");
    expect(presentOperational(read, operationalIntent({ ...setup().input, question: "Care locație are cele mai multe taskuri?" }))
      .presentation.conclusions).toContain("Grupurile disponibile nu permit stabilirea unui clasament pentru întreaga selecție.");
  });

  it.each([
    [call(), call()], [call({ name: "write_record" })], [call({ name: "read_report" })],
    [call({ arguments: JSON.stringify({ ...filters, userId: randomUUID() }) })],
    [call({ status: "incomplete" })],
  ])("rejects invalid routing output %j", (...items) => {
    expect(readRoute(envelope(items).body, false)).toBeNull();
  });
});

describe("operational filters and local calendar", () => {
  it("distinguishes plain enumeration, consultation, comparison, prioritization and explanation", () => {
    const test = setup();
    const hints = (question: string) => operationalHints({ ...test.input, question });
    expect(hints("Listează locațiile disponibile.")).toMatchObject({ goal: "enumerate", topic: "scopes" });
    expect(hints("Ce taskuri restante am?")).toMatchObject({ goal: "consult", topic: "tasks" });
    expect(hints("Compară activitatea locațiilor.")).toMatchObject({ goal: "compare", topic: "report", group: "location" });
    expect(hints("Ce ar trebui să prioritizez?")).toMatchObject({ goal: "prioritize", topic: "attention" });
    expect(operationalHints({ ...test.input, question: "De ce?", operationalContext: filters })).toMatchObject({
      goal: "explain", topic: "tasks", continuation: true,
    });
  });

  it("keeps a densely filtered analytical routing turn within the existing byte-based bound", () => {
    const test = setup(true, true);
    const previous = { ...filters, view: "report", period: "last_90_days", group: "division", compare: true,
      state: "outstanding", withinState: "overdue", reportDomain: "requests", requestKind: "PROBLEM_REPORT" } as const;
    const input = { ...test.input, question: "Și câte dintre taskurile blocate au termenul depășit?",
      operationalContext: previous };
    const payload = routingPayload(input, true, { location: "local", division: "local", subject: null, from: "2026-12-10" });
    expect(Buffer.byteLength(JSON.stringify(operationalCountBody(payload)))).toBeLessThanOrEqual(routingInputLimit - 256);
  });

  it("preserves verified filters and honors an explicit reset", () => {
    const previous = { ...filters, location: "Nord", division: "OPS" } as const;
    const change = { ...filters, state: "blocked", assignee: null, reset: false } as const;
    expect(effectiveOperationalFilters(change, previous)).toMatchObject({ location: "Nord", division: "OPS", assignee: "me", state: "blocked" });
    expect(effectiveOperationalFilters({ ...change, reset: true }, previous)).toMatchObject({ location: null, division: null });
    expect(isOperationalQuestion({ ...setup().input, question: "Dar numai cele blocate?", operationalContext: previous })).toBe(true);
    expect(routingPayload({ ...setup().input, operationalContext: previous }, false).input).not.toContain("Nord");
  });

  it.each([
    ["workload", null, "Dar dintre acestea, care au termenul depășit?"],
    ["tasks", "me", "Dar dintre cele blocate, care au termenul depășit?"],
  ] as const)("refines blocked tasks from %s even if the routing model only repeats the blocked filter", async (view, assignee, question) => {
    const test = setup();
    const previous = { ...filters, view, state: "blocked", location: "Nord", division: "OPS", assignee,
      period: "this_month", reset: false } as const;
    Object.assign(test.input, { question, operationalContext: previous });
    test.transport.operational.mockReset()
      .mockResolvedValueOnce(envelope([call({ arguments: JSON.stringify({ ...filters, state: "blocked",
        assignee: null, clear: ["location", "division", "assignee", "period"] }) })]))
      .mockResolvedValue(observation());
    const reply = await test.ask();
    expect(reply.status).toBe("answered");
    expect(test.reader.read).toHaveBeenCalledWith(test.principal, { ...previous, withinState: "overdue" },
      expect.any(Date), expect.any(Date));
  });

  it("keeps procedural Phase 2 questions in the guidance flow with an operational context attached", () => {
    const input = { ...setup().input, operationalContext: filters };
    for (const question of ["Sunt manager. Cum îmi organizez activitatea?", "Cum gestionez o problemă care nu a fost rezolvată?"]) {
      expect(isOperationalQuestion({ ...input, question })).toBe(false);
    }
    expect(isOperationalQuestion({ ...input, question: "Ce taskuri restante îmi sunt atribuite?" })).toBe(true);
  });

  it("distinguishes narrowing, widening and changing subjects", () => {
    const prior = { ...filters, state: "unresolved", view: "requests", requestKind: "PROBLEM_REPORT",
      location: "Nord", division: "OPS" } as const;
    const next = { ...prior, state: null, location: null, division: null, requestKind: null, reset: false };
    const mentions = (question: string) => operationalIntent({ ...setup().input, question, operationalContext: prior });
    expect(mentions("Dar numai cele din Sud?").continuation).toBe(true);
    expect(effectiveOperationalFilters({ ...next, location: "Sud" }, prior)).toMatchObject({
      location: "Sud", division: "OPS", requestKind: "PROBLEM_REPORT", state: "unresolved",
    });
    expect(mentions("Extinde selecția la toate locațiile, fără filtrul de stare.").continuation).toBe(true);
    expect(effectiveOperationalFilters(next, prior, ["location", "state"])).toMatchObject({
      location: null, state: null, division: "OPS", requestKind: "PROBLEM_REPORT",
    });
    expect(mentions("Ce taskuri am de rezolvat?").continuation).toBe(false);
    expect(mentions("Ce necesită atenția mea astăzi?")).toMatchObject({ continuation: false, attention: true });
    expect(mentions("Compară activitatea locațiilor în ultimele 90 de zile.").newPeriod).toBe(true);
  });

  it.each([["last_7_days", 7], ["last_30_days", 30], ["last_90_days", 90]] as const)(
    "keeps all %s when adding a comparison", (period, length) => {
      const now = new Date("2026-12-10T15:00:00.000Z");
      const selection = { ...filters, view: "report", period } as const;
      const [initial] = operationalPeriods(selection, now)!;
      const [current, previous] = operationalPeriods({ ...selection, compare: true }, now)!;
      expect(current).toEqual(initial);
      expect(current).toMatchObject({ until: "2026-12-10T22:00:00.000Z", observedUntil: now.toISOString() });
      expect(previous!.until).toBe(current!.from);
      for (const window of [current!, previous!]) {
        const civil = (value: string) => Date.parse(civilDay(new Date(value)));
        expect((civil(window.until) - civil(window.from)) / 86_400_000).toBe(length);
      }
      expect(equivalentOperationalPeriods(current!, previous!)).toBe(true);
      expect(inOperationalPeriod(now.toISOString(), current!)).toBe(false);
      expect(inOperationalPeriod("2026-12-10T14:59:59.999Z", current!)).toBe(true);
      if (length === 30) {
        expect(civilDay(new Date(current!.from))).toBe("2026-11-11");
        expect(previous).toMatchObject({ from: "2026-10-11T21:00:00.000Z", observedUntil: "2026-11-10T15:00:00.000Z" });
      }
    });

  it("crosses years and leap months with inclusive civil dates", () => {
    const selection = { ...filters, view: "report", period: "last_7_days", compare: true } as const;
    const [current, previous] = operationalPeriods(selection, new Date("2027-01-02T09:00:00Z"))!;
    expect(current).toMatchObject({ from: "2026-12-26T22:00:00.000Z", until: "2027-01-02T22:00:00.000Z" });
    expect(previous).toMatchObject({ from: "2026-12-19T22:00:00.000Z", observedUntil: "2026-12-26T09:00:00.000Z" });
    const [leap] = operationalPeriods({ ...selection, period: "custom", from: "2024-02-29", to: "2024-03-01",
      compare: false }, new Date("2024-03-02T12:00:00Z"))!;
    expect(leap).toMatchObject({ from: "2024-02-28T22:00:00.000Z", until: "2024-03-01T22:00:00.000Z" });
  });

  it.each([["2026-03-29", "2026-03-28T22:00:00.000Z", "2026-03-29T21:00:00.000Z"],
    ["2026-10-25", "2026-10-24T21:00:00.000Z", "2026-10-25T22:00:00.000Z"]] as const)(
    "preserves the Bucharest midnight boundaries for DST day %s", (day, from, until) => {
      const selection = { ...filters, view: "report", period: "custom", from: day, to: day, compare: true } as const;
      const [complete, priorComplete] = operationalPeriods(selection, new Date(until))!;
      expect(complete).toMatchObject({ from, until });
      expect(equivalentOperationalPeriods(complete!, priorComplete!)).toBe(true);
      const [partial, prior] = operationalPeriods(selection, new Date(Date.parse(from) + 6 * 3_600_000))!;
      expect(Date.parse(partial!.observedUntil!) - Date.parse(from)).toBe(Date.parse(prior!.observedUntil!) - Date.parse(prior!.from));
      expect(equivalentOperationalPeriods(partial!, prior!)).toBe(true);
      if (day === "2026-10-25") {
        const [long, short] = operationalPeriods(selection, new Date("2026-10-25T21:30:00Z"))!;
        expect(equivalentOperationalPeriods(long!, short!)).toBe(false);
      }
    });

  it("separates overdue from blocked, equality and legacy missing values", () => {
    const now = Date.parse("2026-12-10T00:00:00Z");
    const flags = (status: TaskDto["status"], dueAt?: string) => taskOperationalFlags({ status, dueAt }, now);
    expect(flags("ASSIGNED", "2026-12-09T00:00:00Z")).toMatchObject({ overdue: true, unacknowledged: true });
    expect(flags("BLOCKED", "2026-12-09T00:00:00Z")).toMatchObject({ pastDeadline: true, overdue: false, outstanding: true, blocked: true });
    expect(flags("IN_PROGRESS", "2026-12-10T00:00:00Z")).toMatchObject({ overdue: false, upcoming: true });
    expect(flags("ACKNOWLEDGED")).toMatchObject({ overdue: false, upcoming: false });
  });
});
