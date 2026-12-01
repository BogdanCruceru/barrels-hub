import { randomUUID } from "node:crypto";
import type { AuthPrincipal, TaskDto, TaskConversationDto, WorkRequestDto } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { AuthService } from "../auth/auth.service";
import { AuditService, OutboxService } from "../audit/audit.service";
import { IdentityService } from "../auth/identity.service";
import { AuthorizationService } from "../authorization/authorization.service";
import { OrganizationService } from "../organization/organization.service";
import { PushDeliveryConfig } from "../push/push-delivery.config";
import { PushDeliveryRepository } from "../push/push-delivery.repository";
import { PushDeliveryService } from "../push/push-delivery.service";
import { personalTaskPushEventTypes, type DerivedTaskPushEventPayload, type PushSender } from "../push/push-delivery.types";
import { PushRecipientResolver } from "../push/push-recipient-resolver";
import { ReleaseState } from "../release/release-state";
import { DatabaseService } from "../database/database.service";
import { migrateLegacyDevTestSchema } from "../database/migrate-devtest-v19";
import { AttentionOverviewService } from "./attention-overview.service";
import { TaskAttentionController } from "./task-attention.controller";
import { TaskAttentionService } from "./task-attention.service";
import { TaskConversationService } from "./task-conversation.service";
import { TaskJustificationsService } from "./task-justifications.service";
import { WorkRequestsController } from "./work-requests.controller";
import { WorkRequestsRepository } from "./work-requests.repository";
import { WorkRequestsService } from "./work-requests.service";

const harness = new PostgresTestHarness({
  allowRemote: false, prefixRoot: "bh103_chat", sourceConnectionString: process.env.BH103_V14_POSTGRES_URL,
});

describe.skipIf(!harness.target.allowed)("Task conversation on isolated PostgreSQL and the existing HTTP routes", () => {
  let created: CreatedPostgresTestDatabase;
  let db: DatabaseService;
  let tasks: WorkRequestsRepository;
  let config: ConfigService;
  let chat: TaskConversationService;
  let app: Awaited<ReturnType<typeof NestFactory.create>>;
  let base: string;
  const identities = new Map<string, AuthPrincipal>();

  async function fixture(status: TaskDto["status"] = "ASSIGNED", nativeAssignment = false, assigneeAsReporter = false) {
    const locationId = randomUUID(), divisionId = randomUUID(), otherDivisionId = randomUUID();
    const stamp = new Date().toISOString();
    await db.query("INSERT INTO locations(id,code,name) VALUES($1,$2,'Local fixture')", [locationId, `L_${locationId.replaceAll("-", "").toUpperCase()}`]);
    for (const id of [divisionId, otherDivisionId]) {
      await db.query("INSERT INTO divisions(id,code,name) VALUES($1,$2,'Local fixture')", [id, `D_${id.replaceAll("-", "").toUpperCase()}`]);
      await db.query("INSERT INTO location_divisions(id,location_id,division_id) VALUES($1,$2,$3)", [randomUUID(), locationId, id]);
    }
    async function user(roles: AuthPrincipal["roles"], name: string, hasLocation = true) {
      const userId = randomUUID();
      const locationIds = hasLocation ? [locationId] : [];
      await db.query(`
        INSERT INTO users(id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at)
        VALUES($1,$2,$3,'fixture',true,$4::jsonb,$5::jsonb,$6,$6)`,
      [userId, name, userId, JSON.stringify(roles), JSON.stringify(locationIds), stamp]);
      const principal = { userId, roles, displayName: name, locationIds };
      identities.set(userId, principal);
      return principal;
    }
    const assignee = await user(["STAFF"], "Executant");
    const other = await user(["STAFF"], "Alt executant");
    const reporter = await user(["STAFF"], "Raportor");
    const executive = await user(["EXECUTIVE_MANAGER", "DIVISION_MANAGER"], "Executive");
    const outside = await user(["EXECUTIVE_MANAGER"], "Fără locație", false);
    const locationManager = await user(["LOCATION_MANAGER"], "Manager locație");
    const divisionManager = await user(["DIVISION_MANAGER"], "Manager divizie");
    const unrelatedManager = await user(["DIVISION_MANAGER"], "Manager altă divizie");
    for (const [actor, division] of [[executive, divisionId], [locationManager, null], [divisionManager, divisionId], [unrelatedManager, otherDivisionId]] as const) {
      await db.query("INSERT INTO user_management_scopes(id,user_id,location_id,division_id) VALUES($1,$2,$3,$4)",
        [randomUUID(), actor.userId, locationId, division]);
    }
    await db.query("INSERT INTO user_location_divisions(id,user_id,location_id,division_id) VALUES($1,$2,$3,$4)",
      [randomUUID(), other.userId, locationId, divisionId]);
    const request: WorkRequestDto = {
      id: randomUUID(), code: `R-${randomUUID()}`, reporterId: assigneeAsReporter ? assignee.userId : reporter.userId, locationId, kind: "PROBLEM_REPORT",
      status: "ASSIGNED", title: "Task conversație", description: "Date sintetice", createdAt: stamp, updatedAt: stamp,
    };
    const task: TaskDto = {
      id: randomUUID(), code: `T-${randomUUID()}`, sourceRequestId: request.id, sourceRequestCode: request.code,
      locationId, responsibleDivisionId: divisionId, assigneeId: assignee.userId, assigneeName: assignee.displayName,
      status, title: request.title, description: request.description, dueAt: nativeAssignment ? new Date(Date.now() + 3_600_000).toISOString() : stamp, blockedReviewAt: null,
      createdAt: stamp, updatedAt: stamp,
    };
    await tasks.save({ ...request, assignedTaskId: task.id }, randomUUID());
    await tasks.saveTask(task, undefined, nativeAssignment ? executive.userId : undefined);
    return { task, assignee, other, reporter, executive, outside, locationManager, divisionManager, unrelatedManager };
  }

  async function http(path: string, actor?: AuthPrincipal, input?: unknown) {
    return fetch(`${base}${path}`, {
      headers: { ...(actor ? { Authorization: `Bearer ${actor.userId}` } : {}), "Content-Type": "application/json" },
      ...(input !== undefined ? { method: "POST", body: JSON.stringify(input) } : {}),
    });
  }

  function conversationPath(task: TaskDto): string {
    return `/requests/tasks/${task.id}/conversation`;
  }

  beforeAll(async () => {
    await harness.ensureDisposableClusterRoles();
    created = await harness.createDatabase("bh103_chat_upgrade");
    config = new ConfigService({
      DATA_STORE: "postgres", API_SCHEMA_POLICY: "verify", DATABASE_URL: created.connectionString,
      TASK_CONVERSATION_ENABLED: "true",
    });
    db = new DatabaseService(config);
    const bootstrap = db as unknown as {
      connect(): Promise<void>;
      runLegacyMigrations(): Promise<void>;
      runSchemaMigrationV17(): Promise<void>;
      runSchemaMigrationV18(): Promise<void>;
      runSchemaMigrationV19(): Promise<void>;
      runSchemaMigrationV20(): Promise<void>;
    };
    await bootstrap.connect();
    await bootstrap.runLegacyMigrations();
    await bootstrap.runSchemaMigrationV17();
    await bootstrap.runSchemaMigrationV18();
    await bootstrap.runSchemaMigrationV19();
    await bootstrap.runSchemaMigrationV20();
    const before = (await db.query("SELECT * FROM schema_migrations ORDER BY version")).rows;
    expect(before.at(-1)?.version).toBe(20);
    const client = new Client({ connectionString: created.connectionString });
    await client.connect();
    try {
      for (const version of [21, 22, 23] as const) {
        await migrateLegacyDevTestSchema({
          query: (sql, values) => client.query(sql, values ? [...values] : undefined),
          exec: async sql => { await client.query(sql); },
        }, version, created.databaseName);
      }
    } finally { await client.end(); }
    expect((await db.query("SELECT * FROM schema_migrations WHERE version<21 ORDER BY version")).rows).toEqual(before);
    await db.onApplicationShutdown();
    db = new DatabaseService(config);
    await db.onModuleInit();
    expect(await db.readiness()).toBe(true);
    tasks = new WorkRequestsRepository(db);
    chat = new TaskConversationService(db, tasks, config);

    const requests = {
      listManagerNotifications: async () => [], listInbox: async () => [],
      listTasks: (actor: AuthPrincipal) => tasks.listReadableTasks(actor),
    } as unknown as WorkRequestsService;
    const attention = { states: async () => [], inbox: async () => [] } as unknown as TaskAttentionService;
    const justifications = { inbox: async () => [] } as unknown as TaskJustificationsService;
    const overview = new AttentionOverviewService(attention, justifications, requests, tasks, db, chat);
    @Module({
      controllers: [TaskAttentionController, WorkRequestsController],
      providers: [
        { provide: AuthService, useValue: { verify: async (token: string) => identities.get(token) ?? null } },
        { provide: WorkRequestsService, useValue: requests },
        { provide: TaskAttentionService, useValue: attention },
        { provide: TaskConversationService, useValue: chat },
        { provide: AttentionOverviewService, useValue: overview },
      ],
    })
    class ConversationFixture {}
    app = await NestFactory.create(ConversationFixture, { logger: false, abortOnError: false });
    app.setGlobalPrefix("api/v1");
    await app.listen(0, "127.0.0.1");
    base = `http://127.0.0.1:${app.getHttpServer().address().port}/api/v1`;
  }, 90_000);

  beforeEach(() => {
    vi.stubEnv("WEB_PUSH_DELIVERY_ENABLED", "false");
    vi.stubEnv("TASK_ASSIGNMENT_NOTIFICATIONS_ENABLED", "false");
    vi.stubEnv("PUSH_TTL_SECONDS", "300");
  });

  afterEach(() => { vi.unstubAllEnvs(); });

  afterAll(async () => {
    await app?.close();
    if (created) await harness.closeAndDrop(created, [db]);
  });

  function requestsService() {
    return new WorkRequestsService(
      new AuditService(db), new AuthorizationService(), new OrganizationService(),
      new OutboxService(db), tasks, new IdentityService(new ConfigService({ NODE_ENV: "test" }), db),
    );
  }

  async function subscribe(actor: AuthPrincipal) {
    const id = randomUUID();
    await db.query(`INSERT INTO push_subscriptions(id,endpoint,user_id,payload,created_at,updated_at)
      VALUES($1,$2,$3,$4::jsonb,now(),now())`, [
      id, `https://synthetic.invalid/${id}`, actor.userId,
      JSON.stringify({ keys: { auth: "synthetic", p256dh: "synthetic" } }),
    ]);
    return id;
  }

  function worker(send: PushSender["send"], conversationEnabled = true) {
    const repository = new PushDeliveryRepository(db);
    const authorization = new AuthorizationService();
    const service = new PushDeliveryService(
      authorization, new PushDeliveryConfig(new ConfigService({
        WEB_PUSH_DELIVERY_ENABLED: "true", PUSH_DELIVERY_BATCH_SIZE: "500",
        TASK_CONVERSATION_ENABLED: String(conversationEnabled),
      })),
      new PushRecipientResolver(authorization, repository), repository,
      { assertConfigured() {}, send }, () => 0.5,
    );
    service.attachRelease(new ReleaseState());
    return service;
  }

  async function intents(taskId: string) {
    return (await db.query<{ id: string; payload: DerivedTaskPushEventPayload }>(
      `SELECT id,payload FROM outbox_events WHERE aggregate_id=$1 AND event_type=ANY($2::text[]) ORDER BY id`,
      [taskId, Object.values(personalTaskPushEventTypes)],
    )).rows;
  }

  it("authorizes the actual assignee before ACK and exactly the current eligible managers", async () => {
    const f = await fixture();
    const path = conversationPath(f.task);
    expect((await http(path)).status).toBe(401);
    for (const actor of [f.other, f.reporter, f.outside, f.unrelatedManager]) {
      expect((await http(path, actor)).status).toBe(404);
      expect((await http(path, actor, { clientMessageId: randomUUID(), text: "Refuzat" })).status).toBe(404);
    }
    expect(await tasks.canReadTask(f.reporter, f.task)).toBe(true);
    for (const actor of [f.assignee, f.executive, f.locationManager, f.divisionManager]) {
      expect((await http(path, actor)).status).toBe(200);
    }
    const result = await http(path, f.assignee, { clientMessageId: randomUUID(), text: "Mesaj înainte de preluare" });
    expect(result.status).toBe(201);
    expect(result.headers.get("cache-control")).toBe("no-store");
    const latest = await (await http(path, f.executive)).json() as TaskConversationDto;
    expect(latest.messages[0]?.text).toBe("Mesaj înainte de preluare");
    expect(latest.unreadCount).toBe(1);
    expect(await chat.inbox(f.assignee)).toEqual([]);
    const deliveries = await db.query<{ recipient: string }>(
      "SELECT payload->>'recipientUserId' AS recipient FROM manager_notifications WHERE task_id=$1", [f.task.id],
    );
    expect(deliveries.rows.map(row => row.recipient).sort()).toEqual(
      [f.executive.userId, f.locationManager.userId, f.divisionManager.userId].sort(),
    );
    expect((await db.query("SELECT 1 FROM outbox_events WHERE aggregate_id=$1", [f.task.id])).rows).toEqual([]);
    expect((await tasks.findTaskById(f.task.id))?.status).toBe("ASSIGNED");
  });

  it("uses personal Inbox receipts, rejects marking another person's notice, and hides notices after revocation", async () => {
    const f = await fixture();
    const path = conversationPath(f.task);
    await chat.send(f.task.id, f.assignee, { clientMessageId: randomUUID(), text: "Prima informare" });
    const [notice] = await chat.inbox(f.divisionManager);
    expect(notice?.kind).toBe("conversation");
    const oldOverview = await (await http("/attention-overview", f.divisionManager)).json();
    const newOverview = await (await http("/attention-overview?includeConversation=1", f.divisionManager)).json();
    expect(oldOverview.entries).toEqual([]);
    expect(newOverview.entries).toEqual([notice]);
    expect(newOverview.actionCount).toBe(oldOverview.actionCount);
    const selection = { items: [{ id: notice!.id, kind: "conversation" }] };
    const mark = async (actor: AuthPrincipal) => (await (await http("/information-read", actor, selection)).json()).results[0].status;
    expect(await mark(f.executive)).toBe("skipped");
    expect(await mark(f.divisionManager)).toBe("read");
    expect(await mark(f.divisionManager)).toBe("read");
    expect((await chat.read(f.task.id, f.divisionManager, false)).unreadCount).toBe(0);
    expect((await chat.read(f.task.id, f.executive, false)).unreadCount).toBe(1);
    await db.query("UPDATE user_management_scopes SET active=false WHERE user_id=$1", [f.divisionManager.userId]);
    expect((await http(path, f.divisionManager)).status).toBe(404);
    expect(await chat.inbox(f.divisionManager)).toEqual([]);
    expect(await mark(f.divisionManager)).toBe("skipped");
  });

  it("preserves one message and one fan-out for concurrent retries, including on a closed Task", async () => {
    const f = await fixture("ADMIN_CLOSED");
    const before = await tasks.findTaskById(f.task.id);
    const input = { clientMessageId: randomUUID(), text: "Mesaj după închidere" };
    const path = conversationPath(f.task);
    const [a, b] = await Promise.all([http(path, f.executive, input), http(path, f.executive, input)]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(await a.json()).toEqual(await b.json());
    expect((await http(path, f.executive, { ...input, text: "Alt text" })).status).toBe(409);
    expect((await chat.read(f.task.id, f.assignee, true)).messages).toHaveLength(1);
    expect((await chat.inbox(f.assignee))).toHaveLength(1);
    expect(await tasks.findTaskById(f.task.id)).toEqual(before);
  });

  it.each(["ACKNOWLEDGED", "IN_PROGRESS", "BLOCKED", "RESOLVED"] as const)(
    "allows the current assignee to send in %s without transitioning the Task",
    async status => {
      const f = await fixture(status);
      await chat.send(f.task.id, f.assignee, { clientMessageId: randomUUID(), text: "Mesaj în starea curentă" });
      expect((await tasks.findTaskById(f.task.id))?.status).toBe(status);
      expect((await chat.read(f.task.id, f.assignee, true)).messages).toHaveLength(1);
    },
  );

  it("transfers access at reassignment without sending historical notices", async () => {
    const f = await fixture();
    const first = await chat.send(f.task.id, f.locationManager, { clientMessageId: randomUUID(), text: "Istoric" });
    expect(await chat.inbox(f.assignee)).toHaveLength(1);
    await db.query(`UPDATE tasks SET assignee_id=$2::uuid, payload=payload ||
      jsonb_build_object('assigneeId',$2::uuid,'assigneeName',$3::text), updated_at=clock_timestamp()
      WHERE id=$1`, [f.task.id, f.other.userId, f.other.displayName]);
    const history = await chat.read(f.task.id, f.other, true);
    expect(history.messages).toEqual([first]);
    expect(history.unreadCount).toBe(0);
    expect(await chat.inbox(f.other)).toEqual([]);
    expect(await chat.inbox(f.assignee)).toEqual([]);
    expect((await http(conversationPath(f.task), f.assignee)).status).toBe(404);
    await chat.send(f.task.id, f.divisionManager, { clientMessageId: randomUUID(), text: "Notificare nouă" });
    expect(await chat.inbox(f.other)).toHaveLength(1);
    expect(await chat.inbox(f.assignee)).toEqual([]);
  });

  it("pages the full history and can restart with chat disabled, preserving messages", async () => {
    const f = await fixture();
    for (let n = 0; n < 32; n++) {
      await chat.send(f.task.id, f.assignee, { clientMessageId: randomUUID(), text: `Mesaj ${n}` });
    }
    const recent = await chat.read(f.task.id, f.assignee, true);
    expect(recent.messages).toHaveLength(30);
    expect(recent.messages[0]?.text).toBe("Mesaj 2");
    const prior = await chat.read(f.task.id, f.assignee, true, recent.nextBefore!);
    expect(prior.messages.map(message => message.text)).toEqual(["Mesaj 0", "Mesaj 1"]);
    expect(prior.nextBefore).toBeNull();
    const fallbackConfig = new ConfigService({
      DATA_STORE: "postgres", API_SCHEMA_POLICY: "verify", DATABASE_URL: created.connectionString,
      TASK_CONVERSATION_ENABLED: "false",
    });
    const fallback = new DatabaseService(fallbackConfig);
    try {
      await fallback.onModuleInit();
      expect(await fallback.readiness()).toBe(true);
      const repository = new WorkRequestsRepository(fallback);
      const disabled = new TaskConversationService(fallback, repository, fallbackConfig);
      expect(await repository.findTaskById(f.task.id)).toEqual(await tasks.findTaskById(f.task.id));
      await expect(disabled.read(f.task.id, f.assignee, true)).rejects.toMatchObject({ status: 404 });
      expect(await disabled.inbox(f.executive)).toEqual([]);
      expect((await fallback.query("SELECT 1 FROM task_conversation_messages WHERE task_id=$1", [f.task.id])).rows).toHaveLength(32);
      expect((await chat.read(f.task.id, f.assignee, true)).messages).toEqual(recent.messages);
    } finally { await fallback.onApplicationShutdown(); }
  });

  it("delivers fresh ACK, START and chat notices once per intended subscription with no historical backfill", async () => {
    vi.stubEnv("TASK_ASSIGNMENT_NOTIFICATIONS_ENABLED", "true");
    const historicalTask = await fixture("ASSIGNED", true);
    const requests = requestsService();
    await requests.transitionTask(historicalTask.task.id, { action: "ACKNOWLEDGE" }, historicalTask.assignee);
    await requests.transitionTask(historicalTask.task.id, { action: "START" }, historicalTask.assignee);
    expect(await intents(historicalTask.task.id)).toEqual([]);
    await subscribe(historicalTask.executive);
    const f = await fixture("ASSIGNED", true);
    const historical = await chat.send(f.task.id, f.assignee, { clientMessageId: randomUUID(), text: "Istoric" });
    expect(await intents(f.task.id)).toEqual([]);
    const subscribed = await Promise.all([
      f.assignee, f.other, f.reporter, f.executive, f.outside, f.locationManager, f.divisionManager, f.unrelatedManager,
    ].map(subscribe));
    const secondDivisionDevice = await subscribe(f.divisionManager);

    vi.stubEnv("WEB_PUSH_DELIVERY_ENABLED", "true");
    await expect(requests.transitionTask(f.task.id, { action: "START" }, f.assignee)).rejects.toMatchObject({ status: 409 });
    await requests.transitionTask(f.task.id, { action: "MARK_SEEN" }, f.assignee);
    expect(await intents(f.task.id)).toEqual([]);
    for (const action of ["ACKNOWLEDGE", "START"] as const) {
      const results = await Promise.allSettled([
        requests.transitionTask(f.task.id, { action }, f.assignee),
        requests.transitionTask(f.task.id, { action }, f.assignee),
      ]);
      expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
      expect(results.find(result => result.status === "rejected")).toMatchObject({ reason: { status: 409 } });
    }
    const message = { clientMessageId: randomUUID(), text: "Conținut privat" };
    const [first, retry] = await Promise.all([chat.send(f.task.id, f.assignee, message), chat.send(f.task.id, f.assignee, message)]);
    expect(retry).toEqual(first);
    const fromManager = await chat.send(f.task.id, f.executive, { clientMessageId: randomUUID(), text: "Răspuns privat" });
    const queued = await intents(f.task.id);
    expect(queued).toHaveLength(10);

    const notices = (await db.query<{ id: string; type: string; recipient: string; message_id: string | null }>(
      `SELECT id,notification_type AS type,payload->>'recipientUserId' AS recipient,payload->>'messageId' AS message_id
       FROM manager_notifications WHERE task_id=$1`, [f.task.id],
    )).rows;
    const recipients = (type: string, messageId?: string) => queued
      .map(event => notices.find(notice => notice.id === event.payload.sourceEventId)!)
      .filter(notice => notice.type === type && (!messageId || notice.message_id === messageId))
      .map(notice => notice.recipient).sort();
    expect(recipients("TASK_ACKNOWLEDGED")).toEqual([f.executive.userId]);
    expect(recipients("TASK_STARTED")).toEqual([f.executive.userId, f.locationManager.userId, f.divisionManager.userId].sort());
    expect(recipients("TASK_CONVERSATION_MESSAGE", first.id)).toEqual([f.executive.userId, f.locationManager.userId, f.divisionManager.userId].sort());
    expect(recipients("TASK_CONVERSATION_MESSAGE", fromManager.id)).toEqual([f.assignee.userId, f.locationManager.userId, f.divisionManager.userId].sort());
    expect(recipients("TASK_CONVERSATION_MESSAGE", historical.id)).toEqual([]);

    const historicalNotice = notices.find(n => n.message_id === historical.id && n.recipient === f.divisionManager.userId)!;
    await chat.markRead([historicalNotice.id], f.divisionManager);
    const send = vi.fn<PushSender["send"]>(async () => ({ statusCode: 201 }));
    const service = worker(send);
    const otherWorker = worker(send);
    await Promise.all([service.runOnce(), otherWorker.runOnce()]);
    await service.runOnce();
    await otherWorker.runOnce();
    const calls = send.mock.calls.filter(([, payload]) => queued.some(event => event.id === payload.eventId));
    expect(calls).toHaveLength(13);
    const keys = calls.map(([subscription, payload]) => `${payload.eventId}:${subscription.id}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const [subscription, payload, ttl, timeout] of calls) {
      const event = queued.find(event => event.id === payload.eventId)!;
      expect(subscription.userId).toBe(event.payload.recipientUserId);
      expect(payload).toEqual({
        eventId: event.id, taskId: f.task.id, type: event.payload.type, v: 1,
        url: `/tasks?taskId=${f.task.id}${event.payload.type === "TASK_CONVERSATION_MESSAGE" ? "&conversation=1" : ""}`,
      });
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(300);
      expect(timeout).toBe(10_000);
    }
    expect(new Set(calls.map(([subscription]) => subscription.id))).toEqual(
      new Set([subscribed[0], subscribed[3], subscribed[5], subscribed[6], secondDivisionDevice]),
    );
    expect((await chat.inbox(f.divisionManager)).find(notice => notice.id === historicalNotice.id)?.read).toBe(true);
    await service.runOnce();
    expect(send.mock.calls.filter(([, payload]) => queued.some(event => event.id === payload.eventId))).toEqual(calls);
    expect(await intents(f.task.id)).toEqual(queued);
    expect(await intents(historicalTask.task.id)).toEqual([]);
    expect(send.mock.calls.filter(([, payload]) =>
      "taskId" in payload && payload.taskId === historicalTask.task.id)).toEqual([]);
  });

  it("revalidates the assignment cycle, manager scope, location and actual conversation membership at delivery", async () => {
    vi.stubEnv("TASK_ASSIGNMENT_NOTIFICATIONS_ENABLED", "true");
    vi.stubEnv("WEB_PUSH_DELIVERY_ENABLED", "true");
    const f = await fixture("ASSIGNED", true, true);
    const requests = requestsService();
    await Promise.all([f.assignee, f.other, f.executive, f.divisionManager, f.locationManager].map(subscribe));
    await requests.transitionTask(f.task.id, { action: "ACKNOWLEDGE" }, f.assignee);
    await requests.transitionTask(f.task.id, { action: "START" }, f.assignee);
    await chat.send(f.task.id, f.assignee, { clientMessageId: randomUUID(), text: "Înainte" });
    await chat.send(f.task.id, f.executive, { clientMessageId: randomUUID(), text: "Înainte de reatribuire" });
    const queued = await intents(f.task.id);
    expect(queued).toHaveLength(10);

    await db.query("UPDATE user_management_scopes SET active=false WHERE user_id=$1", [f.divisionManager.userId]);
    await db.query("UPDATE users SET location_ids='[]'::jsonb WHERE id=$1", [f.locationManager.userId]);
    await db.query(`UPDATE tasks SET assignee_id=$2::uuid, payload=payload ||
      jsonb_build_object('assigneeId',$2::uuid,'assigneeName',$3::text), updated_at=clock_timestamp()
      WHERE id=$1`, [f.task.id, f.other.userId, f.other.displayName]);
    expect(await tasks.canReadTask(f.assignee, (await tasks.findTaskById(f.task.id))!)).toBe(true);
    await expect(chat.read(f.task.id, f.assignee, true)).rejects.toMatchObject({ status: 404 });
    expect((await chat.read(f.task.id, f.other, true)).messages).toHaveLength(2);
    expect(await chat.inbox(f.other)).toEqual([]);
    const send = vi.fn<PushSender["send"]>(async () => ({ statusCode: 201 }));
    const service = worker(send);
    await service.runOnce();
    const ownCalls = send.mock.calls.filter(([, payload]) => queued.some(event => event.id === payload.eventId));
    expect(ownCalls.map(([subscription, payload]) => [subscription.userId, payload.type]).sort()).toEqual([
      [f.executive.userId, "TASK_STARTED"], [f.executive.userId, "TASK_CONVERSATION_MESSAGE"],
    ].sort());
    await chat.send(f.task.id, f.executive, { clientMessageId: randomUUID(), text: "După reatribuire" });
    await service.runOnce();
    const fresh = (await intents(f.task.id)).filter(event => !queued.some(prior => prior.id === event.id));
    expect(fresh).toHaveLength(1);
    expect(send.mock.calls.filter(([, payload]) => payload.eventId === fresh[0]!.id).map(([subscription]) => subscription.userId)).toEqual([f.other.userId]);
    expect(await chat.inbox(f.assignee)).toEqual([]);
  });

  it("suppresses ACK if the assigning actor loses Task read access before the send", async () => {
    vi.stubEnv("TASK_ASSIGNMENT_NOTIFICATIONS_ENABLED", "true");
    vi.stubEnv("WEB_PUSH_DELIVERY_ENABLED", "true");
    const f = await fixture("ASSIGNED", true);
    await subscribe(f.executive);
    await requestsService().transitionTask(f.task.id, { action: "ACKNOWLEDGE" }, f.assignee);
    expect(await intents(f.task.id)).toHaveLength(1);
    await db.query("UPDATE users SET roles='[\"STAFF\"]'::jsonb WHERE id=$1", [f.executive.userId]);
    const send = vi.fn<PushSender["send"]>(async () => ({ statusCode: 201 }));
    await worker(send).runOnce();
    expect(send.mock.calls.filter(([, payload]) => "taskId" in payload && payload.taskId === f.task.id)).toEqual([]);
  });

  it("expires both reserved and unmaterialized notices and preserves an uncertain dispatch across restart", async () => {
    vi.stubEnv("WEB_PUSH_DELIVERY_ENABLED", "true");
    const f = await fixture("ADMIN_CLOSED");
    const executiveDevice = await subscribe(f.executive);
    await subscribe(f.divisionManager);
    await chat.send(f.task.id, f.assignee, { clientMessageId: randomUUID(), text: "Expirat" });
    const stale = await intents(f.task.id);
    const reserved = stale.find(event => event.payload.recipientUserId === f.executive.userId)!;
    const repository = new PushDeliveryRepository(db);
    expect(await repository.materializeDeliveries(reserved.id, f.executive.userId)).toBe(1);
    await db.query(`UPDATE outbox_events SET payload=jsonb_set(payload,'{expected,expiresAt}',
      to_jsonb((clock_timestamp()-interval '1 minute')::text)) WHERE id=ANY($1::uuid[])`,
      [stale.map(event => event.id)]);
    const send = vi.fn<PushSender["send"]>(async () => ({ statusCode: 201 }));
    await worker(send).runOnce();
    expect(send.mock.calls.filter(([, payload]) => stale.some(event => event.id === payload.eventId))).toEqual([]);
    expect((await db.query(`SELECT status,cancellation_reason_code FROM push_deliveries WHERE outbox_event_id=$1`, [reserved.id])).rows)
      .toEqual([{ status: "CANCELLED", cancellation_reason_code: "TASK_NOTICE_EXPIRED" }]);
    expect((await db.query("SELECT id FROM outbox_events WHERE id=ANY($1::uuid[]) AND published_at IS NOT NULL", [stale.map(event => event.id)])).rows)
      .toHaveLength(3);

    await db.query("UPDATE push_subscriptions SET active=false WHERE user_id=$1", [f.divisionManager.userId]);
    await chat.send(f.task.id, f.assignee, { clientMessageId: randomUUID(), text: "Răspuns de rețea pierdut" });
    const uncertain = (await intents(f.task.id)).find(event =>
      event.payload.recipientUserId === f.executive.userId && !stale.some(prior => prior.id === event.id))!;
    const unknown = vi.fn<PushSender["send"]>(async () => { throw new Error("Synthetic unknown provider outcome"); });
    await worker(unknown).runOnce();
    expect(unknown.mock.calls.map(([, payload]) => payload.eventId)).toEqual([uncertain.id]);
    const delivery = (await db.query<{ id: string; status: string; last_error_code: string }>(
      "SELECT id,status,last_error_code FROM push_deliveries WHERE outbox_event_id=$1 AND subscription_id=$2", [uncertain.id, executiveDevice],
    )).rows[0]!;
    expect(delivery).toMatchObject({ status: "PROCESSING", last_error_code: "ASSIGNMENT_DISPATCH_STARTED" });
    await db.query("UPDATE push_deliveries SET lease_expires_at=now()-interval '1 minute' WHERE id=$1", [delivery.id]);
    const resumed = worker(send);
    await resumed.runOnce();
    expect(send.mock.calls.filter(([, payload]) => payload.eventId === uncertain.id)).toEqual([]);
    await chat.send(f.task.id, f.assignee, { clientMessageId: randomUUID(), text: "Un mesaj nou" });
    await resumed.runOnce();
    const ownCalls = send.mock.calls.filter(([, payload]) => "taskId" in payload && payload.taskId === f.task.id);
    expect(ownCalls).toHaveLength(1);
    expect(ownCalls[0]![0].id).toBe(executiveDevice);
    expect(ownCalls[0]![1].eventId).not.toBe(uncertain.id);
  });

  it("cancels queued conversation Push when the conversation switch is disabled", async () => {
    vi.stubEnv("WEB_PUSH_DELIVERY_ENABLED", "true");
    const f = await fixture("ADMIN_CLOSED");
    await subscribe(f.executive);
    await chat.send(f.task.id, f.assignee, { clientMessageId: randomUUID(), text: "Mesaj înainte de dezactivare" });
    const event = (await intents(f.task.id)).find(e => e.payload.recipientUserId === f.executive.userId)!;
    const send = vi.fn<PushSender["send"]>(async () => ({ statusCode: 201 }));
    await worker(send, false).runOnce();
    expect(send.mock.calls.filter(([, payload]) => payload.eventId === event.id)).toEqual([]);
    expect((await db.query("SELECT status,cancellation_reason_code FROM push_deliveries WHERE outbox_event_id=$1", [event.id])).rows)
      .toEqual([{ status: "CANCELLED", cancellation_reason_code: "TASK_CONVERSATION_DISABLED" }]);
    await worker(send).runOnce();
    expect(send.mock.calls.filter(([, payload]) => payload.eventId === event.id)).toEqual([]);
    expect(await chat.inbox(f.executive)).toHaveLength(1);
  });

  it("serializes dispatch with current Management Scope changes", async () => {
    vi.stubEnv("WEB_PUSH_DELIVERY_ENABLED", "true");
    const f = await fixture("ADMIN_CLOSED");
    await subscribe(f.divisionManager);
    await chat.send(f.task.id, f.assignee, { clientMessageId: randomUUID(), text: "Mesaj" });
    let enter!: () => void, release!: () => void;
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    const send = vi.fn<PushSender["send"]>(async () => {
      enter();
      await gate;
      return { statusCode: 201 };
    });
    const delivery = worker(send).runOnce();
    await Promise.race([entered, delivery.then(() => { throw new Error("Expected guarded send"); })]);
    let revoked = false;
    const revoke = db.transaction(async tx => {
      await tx.query("/* synthetic_scope_push_lock */ SELECT id FROM users WHERE id=$1 FOR UPDATE", [f.divisionManager.userId]);
      await tx.query("UPDATE user_management_scopes SET active=false WHERE user_id=$1", [f.divisionManager.userId]);
    }).then(() => { revoked = true; });
    try {
      let waiting = false;
      for (let i = 0; i < 100; i++) {
        waiting = (await db.query(`SELECT 1 FROM pg_stat_activity
          WHERE query LIKE '/* synthetic_scope_push_lock */%' AND wait_event_type='Lock'`)).rows.length > 0;
        if (waiting) break;
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      expect(waiting).toBe(true);
      expect(revoked).toBe(false);
    } finally { release(); }
    await delivery;
    await revoke;
    expect(send).toHaveBeenCalledTimes(1);
    expect(await chat.inbox(f.divisionManager)).toEqual([]);
    await chat.send(f.task.id, f.assignee, { clientMessageId: randomUUID(), text: "După revocare" });
    await worker(send).runOnce();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("verifies v21 privileges and rejects direct reads by exposed roles", async () => {
    await expect(db.transaction(async tx => {
      await tx.query("SET LOCAL ROLE anon");
      await tx.query("SELECT body FROM public.task_conversation_messages");
    })).rejects.toMatchObject({ code: "42501" });
  });
});
