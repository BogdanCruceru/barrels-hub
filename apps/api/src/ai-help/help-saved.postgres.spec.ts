import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { aiHelpCatalogSchema, aiHelpReplySchema, aiHelpSavedOpenSchema, aiHelpSavedSummarySchema, type AiHelpPreferences,
  type AiHelpQuestion, type AiHelpReply, type AuthPrincipal, type TaskDto, type WorkRequestDto } from "@barrels/contracts";
import { Module, type INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AttachmentsConfig } from "../attachments/attachments.config";
import { JwtAuthGuard } from "../auth/auth.guard";
import { AuthService } from "../auth/auth.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { DatabaseService } from "../database/database.service";
import { applySchemaMigrationV24 } from "../database/schema-v24";
import type { AttentionOverviewService } from "../work-requests/attention-overview.service";
import { TaskAttentionService } from "../work-requests/task-attention.service";
import { WorkRequestsRepository } from "../work-requests/work-requests.repository";
import type { WorkRequestsService } from "../work-requests/work-requests.service";
import type { OperationalTransport } from "./help-bridge";
import type { HelpBudget } from "./help-budget";
import { configuredHelpProfile } from "./help-provider";
import { HelpQuestions } from "./help-questions";
import { AiHelpController } from "./help.controller";
import { AiHelpPreferencesStore, assistantPreferencesConfig } from "./help-preferences-store";
import { AiHelpQuality } from "./help-quality";
import { AiHelpSavedController } from "./help-saved.controller";
import { AiHelpSavedStore, savedConversationConfig } from "./help-saved-store";
import { AiHelpService } from "./help.service";
import { OperationalData } from "./operational-data";
import { OperationalQuestions } from "./operational-questions";

const target = process.env.BH_AI_V12B_PG_URL;
const container = process.env.BH_AI_V12B_PG_CONTAINER;
const sourceName = "aih_v12b_source_test";
const restoredName = "aih_v12b_restored_test";
const instance = "aih-v12b-synthetic-fixture";
const migration = "aih_v12b_migration";
const runtime = "aih_v12b_runtime";
const operator = "aih_v12b_operator";
const localPassword = randomBytes(32).toString("hex");
const key = randomBytes(32);
const profile = configuredHelpProfile({})!;
const taskQuestion = "Arată-mi toate taskurile active cu termenul depășit din locațiile la care am acces, ordonate după durata întârzierii.";
const taskTitle = "TITLU_PROTEJAT_SINTETIC";
const analysisId = randomUUID();
const otherId = randomUUID();
const locationId = randomUUID();
const owner = randomUUID();
const executive = randomUUID();
const noDispatch = vi.fn(async () => { throw new Error("Provider must stay offline in Saved Conversations tests"); });

describe.skipIf(!target || !container)("Saved Conversations — PostgreSQL 17 integrat, exclusiv date sintetice", () => {
  let appDb: DatabaseService;
  let source: Client;
  let config: NonNullable<ReturnType<typeof savedConversationConfig>>;
  let preferenceConfig: NonNullable<ReturnType<typeof assistantPreferencesConfig>>;
  let connection: (database: string, user?: string, password?: string) => string;
  type Device = Awaited<ReturnType<typeof device>>;
  const running = new Set<Device>();
  let primary: Device;

  async function identity(token: string): Promise<AuthPrincipal | null> {
    const id = token === "executive" ? executive : ["owner", "new-device"].includes(token) ? owner : "";
    if (!id) return null;
    const { rows: [user] } = await appDb.query<{ roles: AuthPrincipal["roles"]; location_ids: string[] }>(
      "SELECT roles,location_ids FROM users WHERE id=$1 AND active", [id]);
    return user ? { userId: id, roles: user.roles, locationIds: user.location_ids, displayName: "Sintetic" } : null;
  }

  async function device(configured: typeof config | null = config,
    personalized: typeof preferenceConfig | null = configured === config ? preferenceConfig : null) {
    const store = new AiHelpSavedStore(configured);
    const preferences = new AiHelpPreferencesStore(personalized);
    const auth = { verify: identity } as unknown as AuthService;
    const repository = new WorkRequestsRepository(appDb);
    const data = new OperationalData(repository, { list: async () => [] } as unknown as WorkRequestsService,
      new TaskAttentionService(appDb, repository),
      { overview: async () => ({ entries: [], actionCount: 0, taskActions: [] }) } as unknown as AttentionOverviewService);
    const budget = { phase: 3, enabled: async () => true, reserve: async () => "reserved",
      settleOperational: async () => undefined } as unknown as HelpBudget;
    const transport = { routingOnly: true, countOperational: noDispatch, operational: noDispatch } as unknown as OperationalTransport;
    const help = new AiHelpService(auth, new AuthorizationService(), appDb,
      { enabled: false } as AttachmentsConfig, budget, new HelpQuestions(budget, { count: noDispatch, generate: noDispatch }),
      new OperationalQuestions(budget, transport, data), store, preferences);
    vi.spyOn(help as unknown as { profile: () => typeof profile }, "profile").mockReturnValue(profile);
    @Module({ controllers: [AiHelpSavedController, AiHelpController], providers: [
      JwtAuthGuard, { provide: AuthService, useValue: auth }, { provide: AiHelpSavedStore, useValue: store },
      { provide: AiHelpPreferencesStore, useValue: preferences }, { provide: AiHelpQuality, useValue: new AiHelpQuality(null) },
      { provide: AiHelpService, useValue: help },
    ] })
    class LocalSavedApi {}
    const app: INestApplication = await NestFactory.create(LocalSavedApi, { logger: false });
    app.setGlobalPrefix("api/v1");
    await app.listen(0, "127.0.0.1");
    const send = async (path: string, method = "GET", data?: object, token = "owner") => {
      const response = await fetch((await app.getUrl()) + "/api/v1/help" + path, {
        method, headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        ...(data ? { body: JSON.stringify(data) } : {}),
      });
      return { status: response.status, cache: response.headers.get("cache-control"),
        data: response.status === 204 ? undefined : await response.json() };
    };
    const http = (path = "", method = "GET", data?: object, token = "owner") => send("/saved" + path, method, data, token);
    const ask = async (question: string, previous?: AiHelpReply, token = "owner") => {
      const principal = (await identity(token))!;
      const catalog = await help.catalog(principal, "tasks", true, true, true, true, true, true);
      const input: AiHelpQuestion = {
        requestId: randomUUID(), screen: "tasks", contextVersion: catalog.contextVersion, question, operational: true,
        revalidation: true, operationalObjective: previous?.operationalObjective ?? null,
        operationalSelections: { current: previous?.operationalSelections ?? [], previous: [] },
        operationalContext: previous?.result?.filters,
        ...(catalog.savedConversations ? { savedConversations: true } : {}),
      };
      return aiHelpReplySchema.parse(await help.ask(input, principal, token));
    };
    const services = { app, store, help, http, ask, send };
    running.add(services);
    return services;
  }

  const psql = (database: string, file: string, binding = instance) => {
    execFileSync("docker", ["exec", "-i", container!, "psql", "-X", "-U", "aih_v12b_admin", "-d", database,
      "-v", "target_db=" + database, "-v", "instance_binding=" + binding, "-v", "migration_role=" + migration,
      "-v", "runtime_role=" + runtime, "-v", "operator_role=" + operator], {
      input: readFileSync(resolve("src/ai-help", file)), stdio: ["pipe", "ignore", "pipe"],
    });
  };

  beforeAll(async () => {
    const url = new URL(target!);
    if (!/^barrels-ai-v12b-test-[a-f0-9]{32}$/.test(container!) || url.hostname !== "127.0.0.1" ||
        url.username !== "aih_v12b_admin" || url.pathname !== "/aih_v12b_bootstrap_test" || url.search || url.hash) {
      throw new Error("Saved test target is not the disposable Docker laboratory.");
    }
    const label = execFileSync("docker", ["inspect", "--format", '{{index .Config.Labels "barrels.ai-v12b.disposable"}}', container!],
      { encoding: "utf8" }).trim();
    const port = execFileSync("docker", ["port", container!, "5432/tcp"], { encoding: "utf8" }).trim();
    if (label !== "true" || port !== "127.0.0.1:" + url.port) throw new Error("Saved laboratory binding mismatch.");
    connection = (database, user, password) => {
      const copy = new URL(url);
      copy.pathname = "/" + database;
      if (user && password) { copy.username = user; copy.password = password; }
      return copy.toString();
    };
    const admin = new Client({ connectionString: target, connectionTimeoutMillis: 2500 });
    await admin.connect();
    try {
      const { rows: [verified] } = await admin.query("SELECT current_setting('bh103.disposable_cluster',true) AS lab," +
        "current_setting('server_version_num') AS version");
      if (verified?.lab !== "on" || !/^17\d{4}$/.test(verified.version)) throw new Error("Expected disposable PostgreSQL 17.");
      await admin.query("CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN");
      await admin.query("CREATE ROLE " + migration + " NOLOGIN; CREATE ROLE " + operator + " NOLOGIN");
      await admin.query("CREATE ROLE " + runtime + " LOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT PASSWORD '" + localPassword + "'");
      await admin.query("CREATE DATABASE " + sourceName);
      await admin.query("CREATE DATABASE " + restoredName);
    } finally { await admin.end(); }
    const sourceUrl = connection(sourceName);
    source = new Client({ connectionString: sourceUrl });
    await source.connect();
    await source.query("GRANT CREATE ON DATABASE " + sourceName + " TO " + migration);
    appDb = new DatabaseService(new ConfigService({ DATA_STORE: "postgres", DATABASE_URL: sourceUrl, API_SCHEMA_POLICY: "apply" }));
    await appDb.onModuleInit();
    await appDb.transaction(tx => applySchemaMigrationV24({ query: tx.query.bind(tx), exec: async sql => { await tx.query(sql); } }, true));
    psql(sourceName, "hosted-schema-v1.sql");
    expect(() => psql(sourceName, "hosted-saved-v12b.sql", "wrong-instance-fixture")).toThrow();
    expect((await source.query("SELECT to_regclass('ai_help.saved_conversations') AS table_name")).rows[0]?.table_name).toBeNull();
    psql(sourceName, "hosted-saved-v12b.sql");
    expect(() => psql(sourceName, "hosted-preferences-v2.sql", "wrong-instance-fixture")).toThrow();
    expect((await source.query("SELECT to_regclass('ai_help.assistant_preferences') AS table_name")).rows[0]?.table_name).toBeNull();
    psql(sourceName, "hosted-preferences-v2.sql");
    const { rows: [table] } = await source.query("SELECT 'ai_help.saved_conversations'::regclass::oid::text AS oid");
    config = savedConversationConfig({
      AI_HELP_SAVED_CONVERSATIONS_ENABLED: "true", AI_HELP_SAVED_TABLE_OID: table.oid, AI_HELP_SAVED_KEY: key.toString("hex"),
      AI_HELP_LOCAL_DEVTEST: "true", AI_HELP_SAVED_LAB_INSTANCE: instance,
      AI_HELP_SAVED_LAB_DATABASE_URL: connection(sourceName, runtime, localPassword), DATA_STORE: "postgres", DATABASE_URL: sourceUrl,
    }, null)!;
    expect(config?.lab).toBe(true);
    preferenceConfig = assistantPreferencesConfig({
      AI_HELP_PERSONALIZATION_ENABLED: "true", AI_HELP_LOCAL_DEVTEST: "true", AI_HELP_SAVED_LAB_INSTANCE: instance,
      AI_HELP_SAVED_LAB_DATABASE_URL: config.ledgerUrl, DATA_STORE: "postgres", DATABASE_URL: sourceUrl,
    }, null)!;
    expect(preferenceConfig?.lab).toBe(true);
    await source.query("INSERT INTO locations(id, code, name) VALUES($1,'V12B','Atelier sintetic')", [locationId]);
    for (const [id, role, employee] of [[owner, "STAFF", "v12b-staff"], [executive, "EXECUTIVE_MANAGER", "v12b-exec"]]) {
      await source.query("INSERT INTO users(id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at) " +
        "VALUES($1,'Sintetic',$2,'synthetic-only',true,$3::jsonb,$4::jsonb,now(),now())", [id, employee, JSON.stringify([role]), JSON.stringify([locationId])]);
    }
    const createdAt = new Date(Date.now() - 3 * 86_400_000).toISOString();
    const request: WorkRequestDto = { id: randomUUID(), code: "QA-001", title: "Cerere sintetică", description: "Fixture",
      kind: "PROBLEM_REPORT", status: "ASSIGNED", reporterId: owner, locationId, createdAt, updatedAt: createdAt };
    const repository = new WorkRequestsRepository(appDb);
    await repository.save(request, randomUUID());
    const task: TaskDto = { id: analysisId, code: "QA-002", title: taskTitle, description: "Fixture",
      status: "IN_PROGRESS", assigneeId: owner, assigneeName: "Sintetic", blockedReviewAt: null, locationId,
      sourceRequestId: request.id, sourceRequestCode: request.code, createdAt, updatedAt: createdAt, dueAt: createdAt };
    await repository.saveTask(task);
    primary = await device();
  }, 60_000);

  afterAll(async () => {
    await Promise.all([...running].map(item => item.app.close()));
    await appDb?.onApplicationShutdown();
    await source?.end();
  });

  async function make(item: Device, id = randomUUID(), title = "Analiză") {
    const answer = await item.ask(taskQuestion);
    expect(answer).toMatchObject({ status: "answered", savedCapsule: expect.any(String) });
    const data = { revision: 0, title, capsules: [answer.savedCapsule!] };
    const written = await item.http("/" + id, "PUT", data);
    expect(written.status, JSON.stringify(written.data)).toBe(200);
    expect(written.cache).toBe("private, no-store");
    return { answer, data, saved: aiHelpSavedSummarySchema.parse(written.data) };
  }


  const preferenceCatalog = "/catalog?screen=tasks&operational=1&proof=1&objectives=1&basis=1&selections=1&saved=1";
  const personal = preferenceCatalog + "&personalization=1";
  const shortProfile: AiHelpPreferences = {
    detail: "short", style: "managerial", practicalRecommendations: false, adaptedSuggestions: true,
  };
  const detailedProfile: AiHelpPreferences = {
    detail: "detailed", style: "structured", practicalRecommendations: true, adaptedSuggestions: false,
  };

  it("persists one private preference row across writes, devices and an API restart, then resets it", async () => {
    const initial = await primary.send(personal);
    expect(initial.status).toBe(200);
    expect(initial.cache).toBe("private, no-store");
    const catalog = aiHelpCatalogSchema.parse(initial.data);
    expect(catalog.personalization).toMatchObject({ preferences: null, suggestions: ["Ce taskuri au termenul depășit?", ...catalog.operational!.suggestions!] });
    const legacy = aiHelpCatalogSchema.parse((await primary.send(preferenceCatalog)).data);
    expect(legacy).toEqual({ ...catalog, personalization: undefined });
    expect((await primary.send("/preferences", "PUT", { ownerId: executive, preferences: shortProfile })).status).toBe(400);
    expect((await primary.send("/preferences", "PUT", { preferences: { ...shortProfile, detail: "free text" } })).status).toBe(400);

    const saved = await primary.send("/preferences", "PUT", { preferences: shortProfile });
    expect(saved).toEqual({ status: 200, cache: "private, no-store", data: { preferences: shortProfile } });
    expect((await primary.send(personal, "GET", undefined, "executive")).data.personalization.preferences).toBeNull();
    expect((await primary.send("/preferences", "PUT", { preferences: detailedProfile }, "executive")).status).toBe(200);
    expect((await primary.send("/preferences", "PUT", { preferences: { ...shortProfile, style: "structured" } })).status).toBe(200);
    expect((await primary.send("/preferences", "PUT", { preferences: { ...shortProfile, style: "structured" } })).status).toBe(200);
    expect((await source.query("SELECT count(*)::int AS count FROM ai_help.assistant_preferences GROUP BY owner_id ORDER BY owner_id")).rows)
      .toEqual([{ count: 1 }, { count: 1 }]);

    await primary.app.close();
    running.delete(primary);
    primary = await device();
    expect((await primary.send(personal, "GET", undefined, "new-device")).data.personalization.preferences)
      .toEqual({ ...shortProfile, style: "structured" });
    expect((await primary.send(personal, "GET", undefined, "executive")).data.personalization.preferences).toEqual(detailedProfile);

    const role = new Client({ connectionString: config.ledgerUrl });
    await role.connect();
    try {
      expect((await role.query("SELECT owner_id FROM ai_help.assistant_preferences")).rows).toEqual([]);
      await role.query("BEGIN");
      await role.query("SELECT set_config('ai_help.preferences_owner',$1,true)", [owner]);
      expect((await role.query("SELECT owner_id FROM ai_help.assistant_preferences")).rows).toEqual([{ owner_id: owner }]);
      expect((await role.query("DELETE FROM ai_help.assistant_preferences WHERE owner_id=$1", [executive])).rowCount).toBe(0);
    } finally { await role.end(); }
    const acl = await source.query("SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') " +
      "AND has_table_privilege(oid,'ai_help.assistant_preferences','SELECT,INSERT,UPDATE,DELETE')");
    expect(acl.rows).toEqual([]);

    expect((await primary.send("/preferences", "PUT", { preferences: null }, "new-device")).data).toEqual({ preferences: null });
    expect((await primary.send("/preferences", "PUT", { preferences: null }, "new-device")).status).toBe(200);
    expect((await primary.send(personal)).data.personalization.preferences).toBeNull();
    expect((await primary.send(personal, "GET", undefined, "executive")).data.personalization.preferences).toEqual(detailedProfile);
  });

  it("changes suggestions with canonical scope and keeps AI and saved conversations available on preference storage failure", async () => {
    await primary.send("/preferences", "PUT", { preferences: shortProfile });
    try {
      const scoped = aiHelpCatalogSchema.parse((await primary.send(personal)).data);
      expect(scoped.personalization?.suggestions[0]).toBe("Ce taskuri au termenul depășit?");
      expect(scoped.operational?.reports).toBe(false);
      const executiveCatalog = aiHelpCatalogSchema.parse((await primary.send(personal.replace("screen=tasks", "screen=reports"), "GET", undefined, "executive")).data);
      expect(executiveCatalog.personalization?.suggestions[0]).toBe("Generează un raport de activitate.");
      await source.query("UPDATE users SET roles='[\"STAFF\"]'::jsonb WHERE id=$1", [executive]);
      const demoted = aiHelpCatalogSchema.parse((await primary.send(personal.replace("screen=tasks", "screen=reports"), "GET", undefined, "executive")).data);
      expect(demoted.contextVersion).not.toBe(executiveCatalog.contextVersion);
      expect(demoted.operational?.reports).toBe(false);
      expect(demoted.personalization?.preferences).toEqual(executiveCatalog.personalization?.preferences);
      expect(demoted.personalization?.suggestions).not.toContain("Generează un raport de activitate.");
      await source.query("UPDATE users SET location_ids='[]'::jsonb WHERE id=$1", [owner]);
      const revoked = aiHelpCatalogSchema.parse((await primary.send(personal)).data);
      expect(revoked.contextVersion).not.toBe(scoped.contextVersion);
      expect(revoked.personalization?.preferences).toEqual(shortProfile);
      expect(revoked.personalization?.suggestions).toEqual(revoked.suggestions.map(guide => guide.title));
      await source.query("UPDATE users SET active=false WHERE id=$1", [owner]);
      expect((await primary.send(personal)).status).toBe(401);
      expect((await primary.send("/preferences", "PUT", { preferences: shortProfile })).status).toBe(401);
      expect((await primary.send("/preferences", "PUT", { preferences: null })).status).toBe(401);
    } finally {
      await source.query("UPDATE users SET active=true,location_ids=$2::jsonb WHERE id=$1", [owner, JSON.stringify([locationId])]);
      await source.query("UPDATE users SET roles='[\"EXECUTIVE_MANAGER\"]'::jsonb WHERE id=$1", [executive]);
    }
    const failed = await device(config, { ...preferenceConfig, instance: "wrong-local-fixture-binding" });
    const disabled = await device(config, null);
    for (const [subject, status] of [[failed, 503], [disabled, 404]] as const) {
      expect(aiHelpCatalogSchema.parse((await subject.send(personal)).data)).toMatchObject({ generationEnabled: true, savedConversations: true });
      expect((await subject.send(personal)).data).not.toHaveProperty("personalization");
      expect((await subject.send("/preferences", "PUT", { preferences: null })).status).toBe(status);
      expect(await subject.ask(taskQuestion)).toMatchObject({ status: "answered", savedCapsule: expect.any(String) });
    }
    expect((await primary.send(personal)).data.personalization.preferences).toEqual(shortProfile);
  });

  it("accepts explicit formats without changing facts, saved settings, authorization or provider calls", async () => {
    await primary.send("/preferences", "PUT", { preferences: shortProfile });
    const catalog = aiHelpCatalogSchema.parse((await primary.send(personal)).data);
    const attempt = async (question: string) => {
      const sent: AiHelpQuestion = {
        requestId: randomUUID(), screen: "tasks", contextVersion: catalog.contextVersion, question, operational: true,
        revalidation: true, operationalObjective: null, operationalSelections: { current: [], previous: [] },
      };
      const reply = await primary.send("/questions?personalization=1", "POST", sent);
      expect(reply.status).toBe(200);
      return aiHelpReplySchema.parse(reply.data);
    };
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const baseline = await attempt(taskQuestion);
      const formatted = await attempt("Răspunde în format structurat și în detaliu: " + taskQuestion);
      expect(baseline.status).toBe("answered");
      expect(formatted.status).toBe("answered");
      expect(formatted.text).toBe(baseline.text);
      expect(formatted.result).toEqual(baseline.result);
      expect(formatted.result?.tables[0]?.rows[0]?.destination?.id).toBe(analysisId);
      expect((await attempt("Răspunde ca sinteză managerială: Generează un raport de activitate.")).result).toBeUndefined();
      expect(await attempt("Răspunde pe scurt: afișează taskurile persoanei demo@example.test")).toMatchObject({ status: "guide" });
      expect(await attempt("Răspunde structurat: Creează o cerere nouă")).toMatchObject({ status: "guide" });
      expect((await primary.send(personal)).data.personalization.preferences).toEqual(shortProfile);
      expect((await attempt("Cu ce mă poți ajuta?")).text).toContain("Ce taskuri au termenul depășit?");
      const neutral = { ...shortProfile, adaptedSuggestions: false };
      expect((await primary.send("/preferences", "PUT", { preferences: neutral })).status).toBe(200);
      expect((await attempt("Cu ce mă poți ajuta?")).text).not.toContain("De exemplu");
      expect((await primary.send(personal)).data.personalization.preferences).toEqual(neutral);
    } finally { vi.useRealTimers(); }
    expect(noDispatch).not.toHaveBeenCalled();
  });

  it("salvează voluntar, păstrează două salvări distincte și recitește după restart de pe alt dispozitiv", async () => {
    expect(await primary.store.available()).toBe(true);
    expect((await primary.http()).data).toEqual([]);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() - 2 * 3_600_000);
    let first: Awaited<ReturnType<typeof make>>;
    try {
      const unsaved = await primary.ask(taskQuestion);
      expect(unsaved.savedCapsule).toBeTruthy();
      expect((await primary.http()).data).toEqual([]);
      first = await make(primary, otherId, "Analiză 1");
      expect((await primary.http("/" + otherId, "PUT", first.data)).data).toEqual(first.saved);
      const slotTwo = await make(primary, randomUUID(), "Priorități 2");
      expect(slotTwo.saved.id).not.toBe(first.saved.id);
      expect((await primary.http()).data).toHaveLength(2);
      const encrypted = (await source.query("SELECT capsules FROM ai_help.saved_conversations WHERE owner_id=$1", [owner])).rows;
      expect(encrypted).toHaveLength(2);
      expect(JSON.stringify(encrypted)).not.toContain(taskTitle);
      expect(JSON.stringify(encrypted)).not.toContain(taskQuestion);
    } finally { vi.useRealTimers(); }
    await primary.app.close();
    running.delete(primary);
    primary = await device();
    const reopened = await primary.http("/" + first.saved.id, "GET", undefined, "new-device");
    expect(reopened.status).toBe(200);
    const session = aiHelpSavedOpenSchema.parse(reopened.data);
    const turn = session.turns[0]!;
    expect(turn.question).toBe("Taskuri și termene");
    expect(JSON.stringify(session)).not.toContain(taskQuestion);
    expect(turn.reply.result?.asOf).toBe(first.answer.result?.asOf);
    expect(Date.parse(turn.reply.operationalCheckedAt!) - Date.parse(turn.reply.result!.asOf)).toBeGreaterThan(3_600_000);
    const principal = (await identity("owner"))!;
    const catalog = await primary.help.catalog(principal, "tasks", true, true, true, true, true, true);
    expect(await primary.help.revalidate({
      contextVersion: catalog.contextVersion, results: [{ id: turn.reply.requestId, filters: turn.reply.result!.filters,
        asOf: turn.reply.result!.asOf, checkedAt: turn.reply.operationalCheckedAt, proof: turn.reply.operationalProof! }],
    }, principal, "new-device")).toEqual({ visible: [turn.reply.requestId] });
    const next = await primary.ask("De ce?", turn.reply, "new-device");
    expect(next.result?.tables[0]?.rows[0]?.destination?.id).toBe(analysisId);
    expect(next.text).toContain(taskTitle);
    const continued = await primary.http("/" + first.saved.id, "PUT", {
      revision: 1, title: first.saved.title, capsules: [turn.reply.savedCapsule, next.savedCapsule],
    }, "new-device");
    expect(continued).toMatchObject({ status: 200, data: { revision: 2 } });
    expect((await primary.http("/" + first.saved.id)).data.turns).toHaveLength(2);
    expect(noDispatch).not.toHaveBeenCalled();
  });

  it("AI-INT-02 continuă dintr-o selecție redeschisă cu trei dintre cinci schimburi", async () => {
    const questions = [
      "Ce situații necesită atenția mea în acest moment?",
      taskQuestion,
      "Bună! Cu ce mă poți ajuta astăzi?",
      taskQuestion,
      "De ce?",
    ];
    const id = randomUUID();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() - 2 * 3_600_000);
    try {
      const turns: AiHelpReply[] = [];
      for (const question of questions) turns.push(await primary.ask(question, turns.at(-1)));
      const capsules = [turns[0]!, turns[1]!, turns[4]!].map(reply => reply.savedCapsule);
      expect(capsules.every(Boolean)).toBe(true);
      const written = await primary.http("/" + id, "PUT", { revision: 0, title: "Analiză 21", capsules });
      expect(written.status, JSON.stringify(written.data)).toBe(200);
    } finally { vi.useRealTimers(); }
    const anotherDevice = await device();
    const reopened = await anotherDevice.http("/" + id, "GET", undefined, "new-device");
    expect(reopened.status).toBe(200);
    const session = aiHelpSavedOpenSchema.parse(reopened.data);
    expect(session.turns).toHaveLength(3);
    const last = session.turns.at(-1)!.reply;
    expect(last.operationalSelections?.length).toBeGreaterThan(0);
    const reply = await anotherDevice.ask("De cât timp este întârziat taskul despre care am discutat?", last, "new-device");
    expect(Date.parse(reply.result!.asOf) - Date.parse(last.result!.asOf)).toBeGreaterThan(3_600_000);
    const delay = reply.result?.tables[0]?.rows[0]?.cells.at(-1);
    expect(delay).toMatch(/^3 z 0 h$/);
    expect(reply.text).toContain("întârziere de " + delay);
    expect(reply.status).toBe("answered");
    expect(reply.result?.tables[0]?.rows[0]?.destination?.id).toBe(analysisId);
    expect(noDispatch).not.toHaveBeenCalled();
  });

  it("respinge accesul între conturi, contul dezactivat și conținutul fără proveniență", async () => {
    const { answer, saved } = await make(primary, randomUUID(), "Urmărire 3");
    expect((await primary.http("", "GET", undefined, "executive")).data).toEqual([]);
    expect((await primary.http("/" + saved.id, "GET", undefined, "executive")).status).toBe(404);
    expect((await primary.http("/" + saved.id, "PUT", { revision: 1, title: "Analiză 5" }, "executive")).status).toBe(404);
    expect((await primary.http("/" + saved.id + "?revision=1", "DELETE", undefined, "executive")).status).toBe(204);
    expect((await primary.http("/" + saved.id)).data.turns).toHaveLength(1);
    const differentKey = await device({ ...config, key: randomBytes(32) });
    expect((await differentKey.http("/" + saved.id)).data).toMatchObject({ turns: [], withheld: { unverified: 1 } });
    expect((await primary.http("/" + randomUUID(), "PUT", { revision: 0, title: "Analiză", capsules: [answer.savedCapsule] }, "executive")).status).toBe(409);
    expect((await primary.http("/" + randomUUID(), "PUT", { revision: 0, title: taskTitle, capsules: [answer.savedCapsule] })).status).toBe(400);
    expect((await primary.http("/" + randomUUID(), "PUT", { revision: 0, title: "Analiză",
      capsules: [answer.savedCapsule!.replace(/^v1\../, match => match === "v1.a" ? "v1.b" : "v1.a")] })).status).toBe(409);
    await source.query("UPDATE users SET active=false WHERE id=$1", [owner]);
    try {
      expect((await primary.http()).status).toBe(401);
      expect((await primary.http("/" + saved.id)).status).toBe(401);
      expect((await primary.http("/" + saved.id + "?revision=1", "DELETE")).status).toBe(401);
    } finally { await source.query("UPDATE users SET active=true WHERE id=$1", [owner]); }
  });

  it("ascunde transcriptul la schimbarea datelor și la revocarea accesului, cu motive distincte", async () => {
    const { saved, answer } = await make(primary, randomUUID(), "Conversație 4");
    const { rows: [row] } = await source.query("SELECT due_at FROM tasks WHERE id=$1", [analysisId]);
    await source.query("UPDATE tasks SET due_at=due_at+interval '1 hour' WHERE id=$1", [analysisId]);
    try {
      const changed = await primary.http("/" + saved.id);
      expect(changed.data).toMatchObject({ turns: [], withheld: { access: 0, changed: 1, unverified: 0 } });
      expect(JSON.stringify(changed.data)).not.toContain(taskTitle);
      expect((await primary.http("/" + saved.id, "PUT", {
        revision: 1, title: "Conversație 4", capsules: [answer.savedCapsule],
      })).status).toBe(409);
    } finally { await source.query("UPDATE tasks SET due_at=$2 WHERE id=$1", [analysisId, row.due_at]); }
    await source.query("UPDATE users SET location_ids='[]' WHERE id=$1", [owner]);
    try {
      const hidden = await primary.http("/" + saved.id);
      expect(hidden.data).toMatchObject({ turns: [], withheld: { access: 1, changed: 0, unverified: 0 } });
      expect(JSON.stringify(hidden.data)).not.toContain(taskTitle);
    } finally { await source.query("UPDATE users SET location_ids=$2::jsonb WHERE id=$1", [owner, JSON.stringify([locationId])]); }
  });

  it("serializează actualizările concurente și ascunde salvările expirate", async () => {
    const { saved } = await make(primary, randomUUID(), "Conversație 6");
    const second = await device();
    const candidates = await Promise.all([primary.ask(taskQuestion), second.ask(taskQuestion, undefined, "new-device")]);
    const responses = await Promise.all([
      primary.http("/" + saved.id, "PUT", { revision: 1, title: "Analiză 7", capsules: [candidates[0].savedCapsule] }),
      second.http("/" + saved.id, "PUT", { revision: 1, title: "Urmărire 8", capsules: [candidates[1].savedCapsule] }, "new-device"),
    ]);
    expect(responses.map(item => item.status).sort()).toEqual([200, 409]);
    const winner = candidates[responses.findIndex(item => item.status === 200)];
    expect((await primary.http("/" + saved.id)).data).toMatchObject({
      item: { revision: 2 }, turns: [{ reply: { requestId: winner?.requestId, status: "answered" } }],
    });
    await source.query("UPDATE ai_help.saved_conversations SET expires_at=now()-interval '1 second' WHERE id=$1", [saved.id]);
    expect((await primary.http("/" + saved.id)).status).toBe(410);
    expect((await primary.http()).data).toContainEqual(expect.objectContaining({ id: saved.id, expired: true }));
    const purged = await source.query("DELETE FROM ai_help.saved_conversations WHERE id=$1 AND expires_at<=statement_timestamp()", [saved.id]);
    expect(purged.rowCount).toBe(1);
    expect((await primary.http("/" + saved.id)).status).toBe(404);
  });

  it("aplică limita de 30 în aceeași tranzacție cu salvări concurente de pe două dispozitive", async () => {
    const answer = await primary.ask(taskQuestion, undefined, "executive");
    expect(answer.savedCapsule).toBeTruthy();
    await source.query("INSERT INTO ai_help.saved_conversations(owner_id,id,title,capsules) " +
      "SELECT $1,gen_random_uuid(),\x27Analiză\x27,$2::jsonb FROM generate_series(1,29)", [executive, JSON.stringify([answer.savedCapsule])]);
    const second = await device();
    const body = { revision: 0, title: "Analiză 30", capsules: [answer.savedCapsule] };
    const replies = await Promise.all([
      primary.http("/" + randomUUID(), "PUT", body, "executive"),
      second.http("/" + randomUUID(), "PUT", body, "executive"),
    ]);
    expect(replies.map(result => result.status).sort()).toEqual([200, 409]);
    expect((await primary.http("", "GET", undefined, "executive")).data).toHaveLength(30);
    expect((await source.query("SELECT count(*)::int AS count FROM ai_help.saved_conversations WHERE owner_id=$1", [executive])).rows)
      .toEqual([{ count: 30 }]);
  });

  it("șterge conținutul, respinge retry-ul întârziat și blochează obiectele restaurate cu OID nou", async () => {
    const { saved, data } = await make(primary, randomUUID(), "Analiză 9");
    execFileSync("docker", ["exec", container!, "pg_dump", "--schema=ai_help", "--format=custom", "--file=/tmp/aih-v12b.dump",
      "-U", "aih_v12b_admin", "-d", sourceName], { stdio: ["ignore", "ignore", "pipe"] });
    expect((await primary.http("/" + saved.id + "?revision=1", "DELETE")).status).toBe(204);
    expect((await primary.http("/" + saved.id + "?revision=1", "DELETE")).status).toBe(204);
    expect((await primary.http("/" + saved.id, "PUT", data)).status).toBe(404);
    expect((await primary.http("/" + saved.id)).status).toBe(404);
    expect((await source.query("SELECT capsules,title,deleted_at IS NOT NULL AS deleted FROM ai_help.saved_conversations " +
      "WHERE owner_id=$1 AND id=$2", [owner, saved.id])).rows).toEqual([{ capsules: null, title: null, deleted: true }]);
    execFileSync("docker", ["exec", container!, "pg_restore", "--exit-on-error", "-U", "aih_v12b_admin",
      "-d", restoredName, "/tmp/aih-v12b.dump"], { stdio: ["ignore", "ignore", "pipe"] });
    const afterRestore = new Client({ connectionString: connection(restoredName) });
    await afterRestore.connect();
    try {
      expect((await afterRestore.query("SELECT version FROM ai_help.schema_revision")).rows).toEqual([{ version: 1 }]);
      const { rows: [row] } = await afterRestore.query("SELECT 'ai_help.saved_conversations'::regclass::oid::text AS oid,"
        + " (SELECT count(*)::int FROM ai_help.saved_conversations WHERE id=$1 AND deleted_at IS NULL) AS count", [saved.id]);
      expect(row.count).toBe(1);
      expect(row.oid).not.toBe(config.tableOid);
      const restored = await device({ ...config, database: restoredName, ledgerUrl: connection(restoredName, runtime, localPassword) });
      expect(await restored.store.available()).toBe(false);
      expect((await restored.http("/" + saved.id)).status).toBe(503);
      const old = await device(null);
      expect((await old.http()).status).toBe(503);
      const unextended = await old.ask(taskQuestion);
      expect(unextended.status).toBe("answered");
      expect(unextended.savedCapsule).toBeUndefined();
      expect(unextended.operationalSelections?.length).toBeGreaterThan(0);
    } finally { await afterRestore.end(); }
    const role = new Client({ connectionString: config.ledgerUrl });
    await role.connect();
    try {
      expect((await role.query("SELECT count(*)::int AS count FROM ai_help.saved_conversations")).rows).toEqual([{ count: 0 }]);
      expect((await role.query("SELECT version FROM ai_help.schema_revision")).rows).toEqual([{ version: 1 }]);
    } finally { await role.end(); }
  }, 25_000);
});
