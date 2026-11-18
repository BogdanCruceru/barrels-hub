import { randomUUID } from "node:crypto";
import type { AuthPrincipal, TaskDto, TaskConversationDto, WorkRequestDto } from "@barrels/contracts";
import { ConfigService } from "@nestjs/config";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresTestHarness, type CreatedPostgresTestDatabase } from "../../test/postgres-test-harness";
import { AuthService } from "../auth/auth.service";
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

  async function fixture(status: TaskDto["status"] = "ASSIGNED") {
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
      id: randomUUID(), code: `R-${randomUUID()}`, reporterId: reporter.userId, locationId, kind: "PROBLEM_REPORT",
      status: "ASSIGNED", title: "Task conversație", description: "Date sintetice", createdAt: stamp, updatedAt: stamp,
    };
    const task: TaskDto = {
      id: randomUUID(), code: `T-${randomUUID()}`, sourceRequestId: request.id, sourceRequestCode: request.code,
      locationId, responsibleDivisionId: divisionId, assigneeId: assignee.userId, assigneeName: assignee.displayName,
      status, title: request.title, description: request.description, dueAt: stamp, blockedReviewAt: null,
      createdAt: stamp, updatedAt: stamp,
    };
    await tasks.save({ ...request, assignedTaskId: task.id }, randomUUID());
    await tasks.saveTask(task);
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
      await migrateLegacyDevTestSchema({
        query: (sql, values) => client.query(sql, values ? [...values] : undefined),
        exec: async sql => { await client.query(sql); },
      }, 21, created.databaseName);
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

  afterAll(async () => {
    await app?.close();
    if (created) await harness.closeAndDrop(created, [db]);
  });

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

  it("pages the full history and can restart on v21 with chat disabled, preserving messages", async () => {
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

  it("verifies v21 privileges and rejects direct reads by exposed roles", async () => {
    await expect(db.transaction(async tx => {
      await tx.query("SET LOCAL ROLE anon");
      await tx.query("SELECT body FROM public.task_conversation_messages");
    })).rejects.toMatchObject({ code: "42501" });
  });
});
