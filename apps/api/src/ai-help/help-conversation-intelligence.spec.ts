import { randomUUID } from "node:crypto";
import { aiHelpCatalogSchema, aiHelpQuestionSchema, aiHelpReplySchema, aiHelpRevalidationSchema, splitAiHelpFormat,
  type AiHelpQuestion, type AiHelpReply, type AiOperationalFilters, type AuthPrincipal, type TaskDto } from "@barrels/contracts";
import { describe, expect, it, vi } from "vitest";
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
import { availableGuides, selectGuides } from "./help-guides";
import { HelpQuestions } from "./help-questions";
import { AiHelpService } from "./help.service";
import { OperationalData } from "./operational-data";
import { OperationalQuestions } from "./operational-questions";

const tests = [
  "Bună! Cu ce mă poți ajuta astăzi?",
  "Ce situații necesită atenția mea în acest moment?",
  "Analizează situația operațională actuală din toate locațiile la care am acces și spune-mi ce necesită atenție prioritară: taskuri întârziate, blocaje, taskuri nepreluate și cereri care așteaptă o decizie.",
  "Care dintre cele trei taskuri este cel mai urgent și de ce?",
  "Nu te-am întrebat despre toate cele 38 de taskuri. Mă refeream la cele trei taskuri cu termenul depășit pe care le-ai identificat anterior: două la Locația A și unul la Locația B. Compară-le și spune-mi ce ar trebui să prioritizez și de ce.",
  "Arată-mi toate taskurile active cu termenul depășit din locațiile la care am acces, ordonate după durata întârzierii.",
] as const;

const profile = configuredHelpProfile({})!;
const routedTasks: AiOperationalFilters = { view: "tasks", state: null, withinState: null, period: null,
  from: null, to: null, location: null, division: null, assignee: null, requestKind: null, subject: null,
  group: null, compare: null, reportDomain: null, compareWith: null, reset: false };
const fact = (reply: AiHelpReply, id: string) => reply.result?.facts.find(item => item.id === id)?.value;
const rowIds = (reply: AiHelpReply) => reply.result?.tables.flatMap(table => table.rows.map(row => row.destination?.id)) ?? [];

async function fixture(roles: AuthPrincipal["roles"] = ["EXECUTIVE_MANAGER"]) {
  const a = { id: randomUUID(), name: "Locația A" };
  const b = { id: randomUUID(), name: "Locația B" };
  const c = { id: randomUUID(), name: "Locația Privată" };
  const principal: AuthPrincipal = { userId: randomUUID(), displayName: "Sintetic", roles, locationIds: [a.id, b.id] };
  const now = Date.now();
  const time = (hours: number) => new Date(now + hours * 3_600_000).toISOString();
  const task = (n: number, status: TaskDto["status"], due: number, location = a.id) => ({
    id: randomUUID(), code: "QA-" + n, title: "Lucrare sintetică " + n, status, locationId: location,
    assigneeId: principal.userId, assigneeName: "Executant sintetic", dueAt: time(due), createdAt: time(-n),
  } as TaskDto);
  const late = [task(3, "IN_PROGRESS", -72), task(2, "ASSIGNED", -48), task(1, "ACKNOWLEDGED", -24, b.id)];
  const blockage = task(4, "BLOCKED", 19, b.id);
  const tasks = [...late, blockage, task(5, "ASSIGNED", 20),
    ...Array.from({ length: 11 }, (_, i) => task(i + 6, "IN_PROGRESS", 90, b.id)),
    ...Array.from({ length: 22 }, (_, i) => task(i + 17, i % 2 ? "RESOLVED" : "ADMIN_CLOSED", -100)),
    task(99, "ASSIGNED", -240, c.id)];
  const unseen = new Set<string>();
  const readTasks = vi.fn<WorkRequestsRepository["listReadableTasks"]>(async (actor, _transaction, limit, window, ids) =>
    tasks.filter(item => actor.locationIds.includes(item.locationId) && !unseen.has(item.id) &&
      (!window || window.locations.includes(item.locationId)) && (!ids || ids.includes(item.id)) &&
      (!window?.statuses || window.statuses.includes(item.status)) && (!window?.assignee || item.assigneeId === window.assignee) &&
      (!window?.dueBefore || item.dueAt! < window.dueBefore)).slice(0, limit));
  const repository = { listReadableTasks: readTasks, listTaskFilterCatalog: async () => ({ locations: [a, b, c], divisions: [] }) };
  const decision = { id: randomUUID(), kind: "decision", action: true, read: false };
  const informationId = randomUUID();
  const overview = vi.fn(async () => ({ entries: [decision, decision, { ...decision, id: informationId, action: false }],
    taskActions: [], actionCount: 1 }));
  const item = { task: blockage, reasons: ["Blocaj"] };
  const workload = vi.fn(async () => [item, item]);
  const data = new OperationalData(repository as unknown as WorkRequestsRepository, { list: async () => [] } as unknown as WorkRequestsService,
    { workload } as unknown as TaskAttentionService, { overview } as unknown as AttentionOverviewService);
  const reserve = vi.fn<HelpBudget["reserve"]>().mockResolvedValue("reserved");
  const budget = { phase: 3, enabled: async () => true, reserve, claimOperationalStep: async () => true,
    admitDispatch: vi.fn<HelpBudget["admitDispatch"]>(async (_id, _user, _profile, _step, allowed) =>
      await allowed() ? "admitted" : "access_changed"),
    recordOperationalStep: vi.fn(), settleOperational: vi.fn(), cancelUndispatched: vi.fn() } as unknown as HelpBudget;
  const count = vi.fn<OperationalTransport["countOperational"]>(async (_payload, _synthesis, guard) => {
    await guard();
    return { http: 200, body: { input_tokens: 300 } };
  });
  const route = vi.fn<OperationalTransport["operational"]>(async (_payload, _synthesis, _timeout, guard) => {
    await guard();
    return { http: 200, body: { model: profile.model, service_tier: "default", status: "completed",
      usage: { input_tokens: 300, output_tokens: 60, total_tokens: 360 },
      output: [{ type: "function_call", name: "read_operational", call_id: "call_laborator", arguments: JSON.stringify(routedTasks) }] } };
  });
  const guideTransport = { count: vi.fn(), generate: vi.fn() };
  const verify = vi.fn<() => Promise<AuthPrincipal | null>>().mockResolvedValue(principal);
  const db = { enabled: true, supportsAttachmentDocuments: false, query: async () => ({ rows: [{ revision: "synthetic" }] }) };
  const service = new AiHelpService({ verify } as unknown as AuthService, new AuthorizationService(), db as unknown as DatabaseService,
    { enabled: false } as AttachmentsConfig, budget, new HelpQuestions(budget, guideTransport),
    new OperationalQuestions(budget, { routingOnly: true, countOperational: count, operational: route }, data));
  vi.spyOn(service as unknown as { profile: () => typeof profile }, "profile").mockReturnValue(profile);
  const catalog = aiHelpCatalogSchema.parse(await service.catalog(principal, "tasks", true, true, true, true, true));
  const ask = async (question: string, last?: AiHelpReply, older?: AiHelpReply, extra: Partial<AiHelpQuestion> = {}, actor = principal) => {
    const ownCatalog = actor === principal ? catalog : await service.catalog(actor, "tasks", true, true, true, true, true);
    return aiHelpReplySchema.parse(await service.ask(aiHelpQuestionSchema.parse({
      requestId: randomUUID(), contextVersion: ownCatalog.contextVersion, screen: "tasks", question, operational: true, revalidation: true,
      operationalSelections: { current: last?.operationalSelections ?? [], previous: older?.operationalSelections ?? [] },
      ...(last?.result ? { operationalContext: last.result.filters, operationalObjective: last.operationalObjective } : {}), ...extra,
    }), actor, "synthetic"));
  };
  const revalidate = (reply: AiHelpReply, selection = reply.operationalSelection) => service.revalidate(aiHelpRevalidationSchema.parse({
    contextVersion: catalog.contextVersion, results: [{ id: reply.requestId, filters: reply.result?.filters, asOf: reply.result?.asOf,
      periodAsOf: reply.result?.periodAsOf, proof: reply.operationalProof, selection }],
  }), principal, "synthetic");
  return { a, b, c, late, blockage, tasks, time, principal, ask, revalidate, service, catalog, count, route,
    guideTransport, workload, overview, unseen, verify, readTasks, reserve };
}

describe("AI v1.2A · utilizare sintetică", () => {
  it("reproduce cele șase întrebări și trece fără apeluri GPT", async () => {
    const f = await fixture();
    const guide = await f.ask(tests[0]);
    expect(guide).toMatchObject({ status: "guide", text: expect.stringContaining("taskuri au termenul depășit") });
    expect(guide.sources.length).toBeGreaterThan(0);
    expect(f.reserve).not.toHaveBeenCalled();
    expect((await f.ask(tests[1])).status).toBe("answered");
    const attention = await f.ask(tests[2]);
    expect(attention.status).toBe("answered");
    expect(attention.result?.filters).toMatchObject({ view: "attention", location: null, group: null });
    expect(["overdue", "blocked", "unacknowledged", "request_actions", "attention_tasks", "workload_actions"]
      .map(id => fact(attention, id))).toEqual([3, 1, 2, 1, 5, 1]);
    expect(attention.result?.sources).toEqual(["tasks", "inbox", "workload"]);
    expect(attention.text).toMatch(/3 taskuri.*1 task blocat.*2 taskuri nepreluate.*1 cerere/);
    expect(JSON.stringify(attention)).not.toContain(f.c.name);
    const urgent = await f.ask(tests[3], attention);
    expect(rowIds(urgent)).toEqual(f.late.map(task => task.id));
    expect(urgent.text).toContain(f.late[0]!.title);
    expect(urgent.result?.presentation?.conclusions.join(" ")).toMatch(/impact și de dependențe/);
    await expect(f.revalidate(urgent)).resolves.toEqual({ visible: [urgent.requestId] });
    const correction = await f.ask(tests[4], urgent, attention);
    expect(correction.status, correction.text).toBe("answered");
    expect(rowIds(correction)).toEqual(rowIds(urgent));
    const ordered = await f.ask(tests[5], correction, attention);
    expect(ordered.result?.filters).toMatchObject({ view: "tasks", activePastDeadline: true, taskOrder: "deadline" });
    expect(fact(ordered, "total")).toBe(3);
    expect(rowIds(ordered)).toEqual(f.late.map(task => task.id));
    expect(f.route).not.toHaveBeenCalled();
    expect(f.count).not.toHaveBeenCalled();
    expect(f.guideTransport.count).not.toHaveBeenCalled();
  });

  it("AI-INT-01 protejează reformatarea contextuală din Web de rutarea spre ghiduri", async () => {
    const f = await fixture();
    const attention = await f.ask(tests[1]);
    const urgent = await f.ask("Care dintre taskurile întârziate este cel mai urgent și de ce?", attention);
    expect(urgent.status, urgent.text).toBe("answered");
    const question = "Prezintă-mi aceleași informații pe scurt.";
    const guides = availableGuides(["general", "location", "reports", "workload"], true, true);
    for (const form of [question, splitAiHelpFormat(question).question]) {
      expect(selectGuides(guides, "tasks", form)[0]?.id).toBe("product-overview");
    }
    const summary = await f.ask(question, urgent, attention);
    expect(summary).toMatchObject({ status: "clarify", sources: [], text: expect.stringContaining("reformulez") });
    await expect(f.revalidate(urgent)).resolves.toEqual({ visible: [urgent.requestId] });
    expect(f.guideTransport.count).not.toHaveBeenCalled();
  });

  it("verifică durata curentă numai pentru un task identificat și refuză selecții retrase sau invalide", async () => {
    const f = await fixture();
    const question = "De cât timp este întârziat taskul despre care am discutat?";
    const multiple = await f.ask(tests[5]);
    expect(rowIds(multiple)).toHaveLength(3);
    await expect(f.ask(question, multiple)).resolves.toMatchObject({ status: "clarify", text: expect.stringContaining("un singur task") });

    const task = f.late[1]!;
    for (const other of f.tasks.filter(item => item.id !== task.id)) f.unseen.add(other.id);
    const single = await f.ask(tests[5]);
    expect(rowIds(single)).toEqual([task.id]);
    const receipt = single.operationalSelections![0]!;
    const changed = receipt.slice(0, -1) + (receipt.endsWith("a") ? "b" : "a");
    await expect(f.ask(question, single, multiple, { operationalSelections: { current: [changed], previous: [receipt] } }))
      .resolves.toMatchObject({ status: "clarify", text: expect.stringContaining("Nu mai pot verifica integral") });
    await expect(f.ask(question, single, multiple, {
      operationalSelections: { current: [receipt, multiple.operationalSelections![0]!], previous: [] },
    })).resolves.toMatchObject({ status: "clarify", text: expect.stringContaining("un singur task") });
    const answer = await f.ask(question, single);
    expect(rowIds(answer)).toEqual([task.id]);
    expect(answer.text).toContain("are o întârziere de");
    f.unseen.add(task.id);
    const denied = await f.ask(question, single);
    expect(denied).toMatchObject({ status: "clarify", text: expect.stringContaining("Nu mai pot verifica integral") });
    expect(denied.result).toBeUndefined();
    expect(denied.text).not.toContain(task.title);
    expect(f.route).not.toHaveBeenCalled();
    expect(f.guideTransport.count).not.toHaveBeenCalled();
  });

  it("recomandă o singură acțiune pentru același task întârziat și nepreluat", async () => {
    const f = await fixture();
    const task = f.late[1]!;
    for (const other of f.tasks.filter(item => item.id !== task.id)) f.unseen.add(other.id);
    const answer = await f.ask(tests[1]);
    expect(answer.text).toContain("Un singur task are termenul depășit și așteaptă preluarea.");
    expect(["attention_tasks", "overdue", "unacknowledged"].map(id => fact(answer, id))).toEqual([1, 1, 1]);
    const taskActions = answer.result?.presentation?.recommendations.filter(item => item.reference?.destination.route === "tasks");
    expect(taskActions).toHaveLength(1);
    expect(taskActions?.[0]?.reference?.destination.id).toBe(task.id);
    expect(f.route).not.toHaveBeenCalled();
  });

  it("păstrează ghidul și subiectul nou când utilizatorul le solicită explicit", async () => {
    const f = await fixture();
    const previous = await f.ask(tests[5]);
    const guide = await f.ask("Altă întrebare: Cum folosesc aplicația ca să trimit o cerere?", previous);
    expect(guide.result).toBeUndefined();
    expect(guide.sources.map(item => item.id)).toContain("request-task-flow");
    const fresh = await f.ask("Schimbă subiectul. Ce situații necesită atenția mea în acest moment?", previous);
    expect(fresh.result?.filters.view).toBe("attention");
    expect(fresh.operationalSelection).toBeUndefined();
    expect(f.route).not.toHaveBeenCalled();
  });

  it("regăsește lista numită după o schimbare explicită și păstrează proiecția minimizată", async () => {
    const f = await fixture();
    const attention = await f.ask(tests[2]);
    const broad = await f.ask("Altă întrebare: Arată-mi toate taskurile.", attention);
    expect(fact(broad, "total")).toBe(38);
    expect(broad.result?.limits.join(" ")).toContain("primele 10");
    const correction = await f.ask(tests[4], broad, attention);
    expect(correction.status, correction.text).toBe("answered");
    expect(rowIds(correction)).toEqual(f.late.map(task => task.id));
    const previous = await f.ask("Nu la acestea mă refeream, ci la rezultatele anterioare.", broad, attention);
    expect(rowIds(previous)).toEqual(rowIds(correction));
    expect(f.route).toHaveBeenCalledOnce();
    expect(f.count).toHaveBeenCalledOnce();
    const wire = JSON.stringify([f.count.mock.calls[0]?.[0], f.route.mock.calls[0]?.[0]]);
    for (const value of [tests[2], f.a.name, f.a.id, f.late[0]!.title, f.late[0]!.id, attention.operationalSelections?.[0]]) {
      expect(value).toBeTruthy();
      expect(wire).not.toContain(value!);
    }
  });

  it("înțelege parafraze, convergența termenului și intervenția în roluri eligibile", async () => {
    const f = await fixture(["LOCATION_MANAGER"]);
    expect((await f.ask("Salut! Ce poți face aici?")).status).toBe("guide");
    expect(fact(await f.ask("Pe ce ar trebui să intervin în momentul de față?"), "overdue")).toBe(3);
    const attention = await f.ask("Vreau o sinteză a activității operaționale în locațiile autorizate, cu lucrările întârziate, blocajele, sarcinile fără confirmarea preluării și deciziile din Inbox.");
    expect(attention.status, attention.text).toBe("answered");
    expect(["overdue", "blocked", "unacknowledged", "request_actions"].map(id => fact(attention, id))).toEqual([3, 1, 2, 1]);
    const correction = await f.ask("Dintre acestea, care merită verificat mai întâi?", attention);
    expect(rowIds(correction)).toEqual(f.late.map(task => task.id));
    for (const question of ["De ce?", "Compară-le.", "Ce îmi recomanzi să fac?"]) {
      expect(rowIds(await f.ask(question, correction, attention))).toEqual(rowIds(correction));
    }
    f.blockage.dueAt = f.time(-200);
    const order = await f.ask("Listează sarcinile deschise din locațiile autorizate, în ordinea duratei întârzierii.");
    expect(rowIds(order)).toEqual([f.blockage.id, ...f.late.map(task => task.id)]);
    expect(fact(order, "total")).toBe(4);
    expect(fact(order, "overdue")).toBe(3);
    expect(f.route).not.toHaveBeenCalled();
    expect((await f.ask("Compară activitatea locațiilor.")).status).toBe("clarify");
  });

  it("evaluează un criteriu pe selecția păstrată și cere precizări pentru două liste la fel de plauzibile", async () => {
    const f = await fixture();
    const initial = await f.ask(tests[2]);
    const urgent = await f.ask(tests[3], initial);
    const blocks = await f.ask("Care dintre acestea sunt blocate?", urgent, initial);
    expect(blocks.text).toContain("0 taskuri blocate");
    expect(rowIds(blocks)).toEqual(rowIds(urgent));
    expect(blocks.result?.presentation?.recommendations).toEqual([]);
    for (const task of f.late) f.unseen.add(task.id);
    const newlyLate = f.tasks.filter(task => task.status === "IN_PROGRESS" && Date.parse(task.dueAt!) > Date.now()).slice(0, 3);
    for (const task of newlyLate) task.dueAt = f.time(-2);
    const next = await f.ask(tests[2]);
    f.unseen.clear();
    const ambiguous = await f.ask(tests[3], next, initial);
    expect(ambiguous).toMatchObject({ status: "clarify", text: expect.stringContaining("La ce listă") });
    expect(ambiguous.result).toBeUndefined();
    expect(f.route).not.toHaveBeenCalled();
  });

  it("distinge zero de citirile indisponibile și clarifică o arie necunoscută", async () => {
    const f = await fixture(["STAFF"]);
    f.overview.mockRejectedValue(new Error("synthetic read interruption"));
    for (const task of f.tasks) f.unseen.add(task.id);
    const partial = await f.ask(tests[2]);
    expect(partial.text).toMatch(/0 taskuri cu termenul depășit.*nu am putut verifica.*Inbox/is);
    expect(fact(partial, "request_actions")).toBeNull();
    expect(f.workload).not.toHaveBeenCalled();
    const unknown = await f.ask("Ce taskuri au termenul depășit în Locația Privată?");
    expect(unknown).toMatchObject({ status: "clarify", text: expect.stringContaining("Ce locație sau divizie") });
    expect(JSON.stringify(unknown)).not.toContain(f.c.name);
    expect(f.route).not.toHaveBeenCalled();
  });

  it("nu folosește o listă veche în locul celei curente și reverifică ACL la continuare și afișare", async () => {
    const f = await fixture();
    const attention = await f.ask(tests[2]);
    const answer = await f.ask(tests[3], attention);
    const receipt = answer.operationalSelection!;
    const changed = receipt.slice(0, -1) + (receipt.endsWith("a") ? "b" : "a");
    const bad = await f.ask("De ce?", answer, attention, { operationalSelections: { current: [changed], previous: attention.operationalSelections! } });
    expect(bad).toMatchObject({ status: "clarify", text: expect.stringContaining("La ce listă") });
    expect(bad.result).toBeUndefined();
    await expect(f.revalidate(answer, changed)).resolves.toEqual({ visible: [] });
    const other = { ...f.principal, userId: randomUUID() };
    f.verify.mockResolvedValue(other);
    expect((await f.ask("De ce?", answer, undefined, {}, other)).status).toBe("clarify");
    f.verify.mockResolvedValue(f.principal);
    f.unseen.add(f.late[0]!.id);
    await expect(f.revalidate(answer)).resolves.toEqual({ visible: [] });
    const revoked = await f.ask("Compară-le.", answer);
    expect(revoked).toMatchObject({ status: "clarify", text: expect.stringContaining("Nu mai pot verifica integral") });
    expect(revoked.result).toBeUndefined();
    f.verify.mockResolvedValue({ ...f.principal, locationIds: [f.a.id] });
    expect((await f.ask("Compară-le.", answer)).status).toBe("access_changed");
    expect(f.route).not.toHaveBeenCalled();
  });

  it("păstrează contractul pentru un Web anterior și limitează listele lungi", async () => {
    const f = await fixture();
    const legacy = await f.service.catalog(f.principal, "tasks", true, true, true, true);
    expect(legacy.operationalSelections).toBeUndefined();
    const old = await f.ask("Ce necesită atenția mea astăzi?", undefined, undefined, { operationalSelections: undefined });
    expect(old.status).toBe("answered");
    expect(old.operationalSelections).toBeUndefined();
    expect(old.result?.filters.attentionFacets).toBeUndefined();
    f.tasks.filter(task => task.status === "IN_PROGRESS").forEach(task => { task.dueAt = f.time(-8); });
    const listed = await f.ask(tests[5]);
    expect(fact(listed, "total")).toBeGreaterThan(10);
    expect(rowIds(listed)).toHaveLength(10);
    expect(listed.result?.limits.join(" ")).toMatch(/primele 10/);
    await expect(f.revalidate(listed)).resolves.toEqual({ visible: [listed.requestId] });
  });
});
