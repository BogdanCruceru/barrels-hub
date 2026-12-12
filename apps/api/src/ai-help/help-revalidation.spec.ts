import { randomUUID } from "node:crypto";
import { aiHelpRevalidationSchema, aiHelpReplySchema, type AiHelpReply, type AuthPrincipal, type TaskDto } from "@barrels/contracts";
import { expect, it, vi } from "vitest";
import type { AttachmentsConfig } from "../attachments/attachments.config";
import type { AuthService } from "../auth/auth.service";
import { AuthorizationService } from "../authorization/authorization.service";
import type { DatabaseService } from "../database/database.service";
import type { AttentionOverviewService } from "../work-requests/attention-overview.service";
import type { TaskAttentionService } from "../work-requests/task-attention.service";
import type { WorkRequestsRepository } from "../work-requests/work-requests.repository";
import type { WorkRequestsService } from "../work-requests/work-requests.service";
import type { OperationalTransport } from "./help-bridge";
import type { HelpBudget } from "./help-budget";
import { configuredHelpProfile } from "./help-provider";
import type { HelpQuestions } from "./help-questions";
import { AiHelpService } from "./help.service";
import { OperationalData } from "./operational-data";
import { OperationalQuestions } from "./operational-questions";

const profile = configuredHelpProfile({})!;
const location = { id: randomUUID(), name: "Laborator Nord" };
const actor: AuthPrincipal = { userId: randomUUID(), displayName: "Sintetic", roles: ["STAFF"], locationIds: [location.id] };
const attentionRoute = { view: "attention", state: null, withinState: null, period: null, from: null, to: null,
  location: null, division: null, assignee: null, requestKind: null, subject: null, group: null, compare: null,
  reportDomain: null, compareWith: null, reset: true };

async function setup(principal = actor, locations = [location], divisions: Array<{ id: string; name: string }> = []) {
  const task = { id: randomUUID(), code: "QA-007", title: "Revizie pompă sintetică", status: "BLOCKED", createdAt: "2026-12-01T10:00:00.000Z",
    locationId: location.id, assigneeId: actor.userId, assigneeName: "Andrei sintetic",
    dueAt: new Date(Date.now() - 49 * 3_600_000).toISOString() } as TaskDto;
  const taskRead = vi.fn<() => Promise<TaskDto[]>>().mockResolvedValue([task]);
  const repository = { listTaskFilterCatalog: async () => ({ locations, divisions }), listReadableTasks: taskRead };
  const requests = { list: vi.fn(async () => []) };
  const inbox = { overview: vi.fn(async () => ({ actionCount: 0, entries: [], taskActions: [] })) };
  const data = new OperationalData(repository as unknown as WorkRequestsRepository, requests as unknown as WorkRequestsService,
    {} as TaskAttentionService, inbox as unknown as AttentionOverviewService);
  const transport: OperationalTransport = {
    routingOnly: true,
    countOperational: vi.fn<OperationalTransport["countOperational"]>(async (_payload, _synthesis, guard) => {
      await guard();
      return { http: 200, body: { input_tokens: 300 } };
    }),
    operational: vi.fn<OperationalTransport["operational"]>(async (_payload, _synthesis, _timeout, guard) => {
      await guard();
      return { http: 200, body: { model: profile.model, service_tier: "default", status: "completed",
        usage: { input_tokens: 300, output_tokens: 54, total_tokens: 354 },
        output: [{ type: "function_call", name: "read_operational", call_id: "call_fixture", arguments: JSON.stringify(attentionRoute) }] } };
    }),
  };
  const budget = {
    phase: 3, enabled: async () => true, reserve: vi.fn(async () => "reserved"),
    admitDispatch: async (_id: string, _user: string, _profile: unknown, _step: unknown, allowed: () => Promise<boolean>) =>
      await allowed() ? "admitted" : "access_changed",
    claimOperationalStep: async () => true, settleOperational: vi.fn(async () => undefined), recordOperationalStep: async () => undefined,
  };
  const verify = vi.fn<() => Promise<AuthPrincipal | null>>().mockResolvedValue(principal);
  const db = { enabled: true, supportsAttachmentDocuments: false, query: async () => ({ rows: [{ revision: "synthetic" }] }) };
  const engine = new OperationalQuestions(budget as unknown as HelpBudget, transport, data);
  const service = new AiHelpService({ verify } as unknown as AuthService, new AuthorizationService(),
    db as unknown as DatabaseService, { enabled: false } as AttachmentsConfig, budget as unknown as HelpBudget,
    {} as HelpQuestions, engine);
  vi.spyOn(service as unknown as { profile: () => typeof profile }, "profile").mockReturnValue(profile);
  const catalog = await service.catalog(principal, "home", true, true);
  const ask = async (question = "Ce necesită atenția mea astăzi?", previous?: AiHelpReply) =>
    aiHelpReplySchema.parse(await service.ask({
      requestId: randomUUID(), contextVersion: catalog.contextVersion, screen: "home", question,
      operational: true, revalidation: true, ...(previous?.result ? { operationalContext: previous.result.filters } : {}),
    }, principal, "synthetic"));
  const revalidate = (...replies: AiHelpReply[]) => service.revalidate(aiHelpRevalidationSchema.parse(JSON.parse(JSON.stringify({
    contextVersion: catalog.contextVersion, results: replies.map(reply => ({ id: reply.requestId, filters: reply.result?.filters,
      asOf: reply.result?.asOf, periodAsOf: reply.result?.periodAsOf, proof: reply.operationalProof })),
  }))), principal, "synthetic");
  return { task, taskRead, transport, verify, budget, requests, inbox, data, ask, revalidate };
}

it("keeps a signed attention response after the canonical JSON round-trip", async () => {
  const fixture = await setup();
  const reply = await fixture.ask();
  expect(reply).toMatchObject({ status: "answered", result: { facts: expect.arrayContaining([expect.objectContaining({ id: "blocked", value: 1 })]) } });
  expect(fixture.taskRead).toHaveBeenCalledTimes(2);
  expect(fixture.transport.countOperational).not.toHaveBeenCalled();
  expect(fixture.transport.operational).not.toHaveBeenCalled();
  expect(fixture.budget.reserve).toHaveBeenCalledWith(actor.userId, reply.requestId, profile, true);
  expect(fixture.budget.settleOperational).toHaveBeenCalledWith(reply.requestId, "answered", expect.any(Number), false);
  fixture.taskRead.mockClear();
  const result = await fixture.revalidate(reply);
  expect(fixture.taskRead).toHaveBeenCalledOnce();
  expect(result).toEqual({ visible: [reply.requestId] });
});

it("answers a bare follow-up with new authorized task detail in the existing selection, without a provider call", async () => {
  const fixture = await setup();
  fixture.taskRead.mockResolvedValue([
    fixture.task,
    { ...fixture.task, id: randomUUID(), assigneeId: randomUUID(), title: "Taskul altui executant" },
    { ...fixture.task, id: randomUUID(), locationId: randomUUID(), title: "Taskul altei locații" },
  ]);
  const initial = await fixture.ask();
  expect(initial.result?.tables).toEqual([]);
  expect(initial.result?.presentation?.recommendations).toEqual([
    expect.objectContaining({ text: expect.stringContaining("Clarifică cu Andrei sintetic"),
      reference: expect.objectContaining({ destination: { route: "tasks", id: fixture.task.id } }) }),
  ]);

  const detailed = await fixture.ask("Poți detalia?", initial);
  expect(detailed.status).toBe("answered");
  expect(detailed.text).toContain("Revizie pompă sintetică");
  expect(detailed.text).not.toBe(initial.text);
  expect(detailed.result?.filters).toEqual(initial.result?.filters);
  expect(detailed.result?.tables[0]).toMatchObject({
    columns: ["Cod", "Titlu", "Stare", "Locație", "Divizie", "Termen", "Executant", "Întârziere"],
    rows: [{ cells: ["QA-007", "Revizie pompă sintetică", "BLOCKED", "Laborator Nord", "Neatribuită",
      expect.stringMatching(/\d{2}\/\d{2}\/\d{4}|\d{2}\.\d{2}\.\d{4}/), "Andrei sintetic", "2 z 1 h"],
      destination: { route: "tasks", id: fixture.task.id } }],
  });
  expect(detailed.result?.presentation?.recommendations).toEqual([]);
  expect(JSON.stringify(detailed)).not.toMatch(/altui executant|altei locații/);
  expect(fixture.transport.countOperational).not.toHaveBeenCalled();
  expect(fixture.transport.operational).not.toHaveBeenCalled();
  await expect(fixture.revalidate(initial, detailed)).resolves.toEqual({ visible: [initial.requestId, detailed.requestId] });

  // Details are part of the proof, even when counts and permissions stay the same.
  fixture.taskRead.mockResolvedValue([{ ...fixture.task, title: "Verificare suplimentară" }]);
  await expect(fixture.revalidate(detailed)).resolves.toEqual({ visible: [] });
});

it.each([
  ["Care locație necesită cea mai mare atenție și de ce?", "location"],
  ["Ce divizie necesită intervenție managerială?", "division"],
  ["Care este locația care ar trebui tratată cu prioritate?", "location"],
] as const)("ranks concrete authorized signals and retains M1 for %s", async (question, group) => {
  const high = { id: randomUUID(), name: "Arie cu întârziere" };
  const busy = { id: randomUUID(), name: "Arie cu volum" };
  const idle = { id: randomUUID(), name: "Arie fără activitate" };
  const hidden = { id: randomUUID(), name: "Arie neautorizată" };
  const lateDivision = { id: randomUUID(), name: "Divizie cu întârziere" };
  const busyDivision = { id: randomUUID(), name: "Divizie cu volum" };
  const principal: AuthPrincipal = { ...actor, roles: ["LOCATION_MANAGER"], locationIds: [high.id, busy.id, idle.id] };
  const fixture = await setup(principal, [high, busy, idle, hidden], [lateDivision, busyDivision]);
  const late = { ...fixture.task, locationId: high.id, responsibleDivisionId: lateDivision.id };
  const manyOnTrack = Array.from({ length: 12 }, () => ({ ...late, id: randomUUID(), locationId: busy.id,
    responsibleDivisionId: busyDivision.id, dueAt: new Date(Date.now() + 72 * 3_600_000).toISOString(), status: "IN_PROGRESS" as const }));
  fixture.taskRead.mockResolvedValue([late, ...manyOnTrack, { ...late, id: randomUUID(), locationId: hidden.id, title: "PRIVAT_ASCUNS" }]);
  const reply = await fixture.ask(question);
  expect(reply).toMatchObject({
    status: "answered", text: expect.stringContaining((group === "location" ? high : lateDivision).name),
    result: { filters: { view: "attention", group }, sources: ["tasks"], tables: [{ title: "Semnale de atenție" }],
      presentation: { recommendations: [{ reference: { destination: { id: late.id, route: "tasks" } } }] } },
  });
  expect(reply.text).toContain("1 task cu termen trecut");
  expect(JSON.stringify(reply)).not.toMatch(/PRIVAT_ASCUNS|Arie neautorizată|fără activitate.*bun/);
  expect(fixture.requests.list).not.toHaveBeenCalled();
  expect(fixture.inbox.overview).not.toHaveBeenCalled();
  expect(fixture.transport.countOperational).toHaveBeenCalledOnce();
  expect(fixture.transport.operational).toHaveBeenCalledOnce();
  for (const transport of [fixture.transport.countOperational, fixture.transport.operational]) {
    const payload = JSON.stringify(vi.mocked(transport).mock.calls[0]![0]);
    for (const value of [question, late.id, high.name, lateDivision.name, late.title, late.assigneeName]) expect(payload).not.toContain(value);
  }
  await expect(fixture.revalidate(reply)).resolves.toEqual({ visible: [reply.requestId] });
  fixture.taskRead.mockResolvedValue([{ ...late, status: "IN_PROGRESS", dueAt: manyOnTrack[0]!.dueAt }, ...manyOnTrack]);
  await expect(fixture.revalidate(reply)).resolves.toEqual({ visible: [] });
});

it("accepts a recommendation purpose as a continuation and still rejects an unresolved location", async () => {
  const { data } = await setup();
  await expect(data.selectLocal(actor, "Ce recomandări ai pentru îmbunătățirea activității?", true)).resolves.toMatchObject({
    needsClarification: false, location: null, division: null, subject: null,
  });
  await expect(data.selectLocal(actor, "Ce recomandări ai pentru locația Inventată?", true)).resolves.toMatchObject({
    needsClarification: true,
  });
});

it("keeps all tied groups and gives no priority when there are no actionable signals", async () => {
  const second = { id: randomUUID(), name: "Laborator Sud" };
  const fixture = await setup({ ...actor, locationIds: [location.id, second.id] }, [location, second]);
  fixture.taskRead.mockResolvedValue([fixture.task, { ...fixture.task, id: randomUUID(), locationId: second.id }]);
  const question = "Ce locații necesită atenție?";
  const tied = await fixture.ask(question);
  expect(tied.text).toContain("aceeași prioritate");
  expect(tied.text).toContain(location.name);
  expect(tied.text).toContain(second.name);
  expect(tied.result?.presentation?.recommendations).toEqual([]);

  fixture.taskRead.mockResolvedValue([]);
  const empty = await fixture.ask(question);
  expect(empty).toMatchObject({ status: "answered", text: expect.stringContaining("nu apar termene trecute"), result: { tables: [] } });
});

it("mentions the same actionable task once when it is overdue and unacknowledged", async () => {
  const fixture = await setup();
  fixture.taskRead.mockResolvedValue([{ ...fixture.task, status: "ASSIGNED" }]);
  const reply = await fixture.ask();
  expect(reply.result?.presentation?.recommendations).toEqual([
    expect.objectContaining({ text: expect.stringContaining("Confirmă cu Andrei sintetic"),
      reference: expect.objectContaining({ destination: { route: "tasks", id: fixture.task.id } }) }),
  ]);
});

it("withdraws a signed answer when the source or session is no longer authorized", async () => {
  const fixture = await setup();
  const reply = await fixture.ask();
  fixture.taskRead.mockResolvedValueOnce([]);
  await expect(fixture.revalidate(reply)).resolves.toEqual({ visible: [] });
  fixture.verify.mockResolvedValueOnce(null);
  await expect(fixture.revalidate(reply)).resolves.toEqual({ visible: [] });
});

it("binds the signature to the filters echoed by the client", async () => {
  const fixture = await setup();
  const reply = await fixture.ask();
  fixture.taskRead.mockClear();
  await expect(fixture.revalidate({ ...reply, result: { ...reply.result!,
    filters: { ...reply.result!.filters, period: "any" },
  } })).resolves.toEqual({ visible: [] });
  expect(fixture.taskRead).not.toHaveBeenCalled();
});

it("distinguishes a temporary read failure from a response that has lost access", async () => {
  const fixture = await setup();
  const reply = await fixture.ask();
  fixture.taskRead.mockRejectedValueOnce(new Error("synthetic read interruption"));
  await expect(fixture.revalidate(reply)).rejects.toMatchObject({
    status: 503, response: { error: "ai_help_revalidation_unavailable" },
  });
  fixture.verify.mockRejectedValueOnce(new Error("synthetic identity interruption"));
  await expect(fixture.revalidate(reply)).rejects.toMatchObject({ status: 503 });
  await expect(fixture.revalidate(reply)).resolves.toEqual({ visible: [reply.requestId] });
});

it("keeps a full batch on a healthy check and returns no definitive verdict when its time budget elapses", async () => {
  const fixture = await setup();
  const replies: AiHelpReply[] = [];
  for (let index = 0; index < 12; index++) replies.push(await fixture.ask());
  await expect(fixture.revalidate(...replies)).resolves.toEqual({ visible: replies.map(reply => reply.requestId) });

  const began = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(began);
  try {
    fixture.taskRead.mockImplementationOnce(async () => { clock.mockReturnValue(began + 4_001); return []; });
    await expect(fixture.revalidate(...replies)).rejects.toMatchObject({ status: 503 });
  } finally { clock.mockRestore(); }
  await expect(fixture.revalidate(...replies)).resolves.toEqual({ visible: replies.map(reply => reply.requestId) });
});

it("rechecks the local response after settlement and preserves the reservation gate", async () => {
  const fixture = await setup();
  fixture.budget.reserve.mockResolvedValueOnce("disabled");
  await expect(fixture.ask()).resolves.toMatchObject({ status: "disabled" });
  expect(fixture.taskRead).not.toHaveBeenCalled();
  fixture.budget.settleOperational.mockImplementationOnce(async () => { fixture.taskRead.mockResolvedValue([]); });
  await expect(fixture.ask()).resolves.toMatchObject({ status: "access_changed" });
  expect(fixture.transport.operational).not.toHaveBeenCalled();
});
