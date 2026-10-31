import { randomUUID } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { ConfigService } from "@nestjs/config";
import { afterEach, describe, expect, it } from "vitest";
import { WorkRequestsRepository } from "../work-requests/work-requests.repository";
import {
  TaskOperationalEventsRepository,
  type TaskOperationalEvent,
} from "../work-requests/task-operational-events.repository";
import { DatabaseService } from "./database.service";

interface Internals {
  runSchemaMigrationV18(): Promise<void>;
  runSchemaMigrationV19(): Promise<void>;
  runSchemaMigrationV20(): Promise<void>;
}

const internal = (db: DatabaseService) => db as unknown as Internals;
const ledger = async (db: DatabaseService) =>
  (await db.query<{ version: number }>("SELECT version FROM schema_migrations ORDER BY version")).rows
    .map((row) => row.version);
const expectedV17 = Array.from({ length: 17 }, (_, index) => index + 1);
const expectedV18 = Array.from({ length: 18 }, (_, index) => index + 1);

async function fixture(version: 17 | 18 = 18) {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), "barrels-v18-test-")));
  const db = new DatabaseService(new ConfigService({ DATA_STORE: "pglite", PGLITE_DATA_DIR: directory }));
  const migrate = internal(db).runSchemaMigrationV18.bind(db);
  // This suite deliberately exercises the historical v17/v18 boundaries.
  internal(db).runSchemaMigrationV19 = async () => undefined;
  internal(db).runSchemaMigrationV20 = async () => undefined;
  if (version === 17) internal(db).runSchemaMigrationV18 = async () => undefined;
  try {
    await db.onModuleInit();
  } finally {
    internal(db).runSchemaMigrationV18 = migrate;
  }
  return {
    db,
    cleanup: async () => {
      await db.onApplicationShutdown();
      const exact = realpathSync(directory);
      if (!exact.startsWith(realpathSync(tmpdir()) + sep + "barrels-v18-test-")) throw new Error("unsafe_test_cleanup");
      rmSync(exact, { recursive: true, force: true });
    },
  };
}

async function seedUser(db: DatabaseService, id = randomUUID()) {
  await db.query(`INSERT INTO users
    (id,display_name,employee_code,secret_hash,active,roles,location_ids,created_at,updated_at)
    VALUES ($1::uuid,'Slice 18 manager',$2::text,'fixture-hash',true,'["EXECUTIVE_MANAGER"]'::jsonb,'[]'::jsonb,now(),now())`, [id, id]);
  return id;
}

async function seedRequest(db: DatabaseService, reporterId: string, id = randomUUID()) {
  await db.query(`INSERT INTO work_requests (id,reporter_id,idempotency_key,payload,created_at,updated_at)
    VALUES ($1::uuid,$2::uuid,$3::text,'{"kind":"PROBLEM_REPORT","status":"ASSIGNED"}'::jsonb,now(),now())`, [id, reporterId, id]);
  return id;
}

async function seedTask(
  db: DatabaseService,
  requestId: string,
  assigneeId: string,
  predecessorTaskId: string | null = null,
  id = randomUUID(),
) {
  const payload = JSON.stringify({ id, sourceRequestId: requestId, assigneeId, status: "ASSIGNED" });
  const hasPredecessor = (await db.query(`SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='tasks' AND column_name='predecessor_task_id'`)).rows.length === 1;
  if (hasPredecessor) {
    await db.query(`INSERT INTO tasks
      (id,source_request_id,assignee_id,location_id,responsible_division_id,predecessor_task_id,payload,created_at,updated_at)
      VALUES ($1,$2,$3,$3,NULL,$4,$5::jsonb,now(),now())`, [id, requestId, assigneeId, predecessorTaskId, payload]);
  } else {
    if (predecessorTaskId !== null) throw new Error("v17_fixture_cannot_have_predecessor");
    await db.query(`INSERT INTO tasks
      (id,source_request_id,assignee_id,location_id,responsible_division_id,payload,created_at,updated_at)
      VALUES ($1,$2,$3,$3,NULL,$4::jsonb,now(),now())`, [id, requestId, assigneeId, payload]);
  }
  return id;
}

describe("v18 Task follow-up persistence foundation", () => {
  let current: Awaited<ReturnType<typeof fixture>> | undefined;
  afterEach(async () => { await current?.cleanup(); current = undefined; }, 60_000);

  it("fresh legacy initialization reaches v18 with the append-only objects", async () => {
    current = await fixture();
    expect(await ledger(current.db)).toEqual(expectedV18);
    expect((await current.db.query(`SELECT column_name FROM information_schema.columns
      WHERE table_name='tasks' AND column_name='predecessor_task_id'`)).rows).toHaveLength(1);
    expect((await current.db.query("SELECT to_regclass('public.task_operational_events') AS relation")).rows)
      .toEqual([{ relation: "task_operational_events" }]);
  }, 60_000);

  it("upgrades v17 without changing representative Tasks and retains NULL predecessors", async () => {
    current = await fixture(17);
    const actorId = await seedUser(current.db);
    const requestId = await seedRequest(current.db, actorId);
    const taskId = await seedTask(current.db, requestId, actorId);
    const before = await current.db.query("SELECT id,source_request_id,payload FROM tasks WHERE id=$1", [taskId]);
    expect(await ledger(current.db)).toEqual(expectedV17);

    await current.db.onModuleInit();

    expect(await ledger(current.db)).toEqual(expectedV18);
    expect(await current.db.query("SELECT id,source_request_id,payload FROM tasks WHERE id=$1", [taskId])).toEqual(before);
    expect((await current.db.query("SELECT predecessor_task_id FROM tasks WHERE id=$1", [taskId])).rows)
      .toEqual([{ predecessor_task_id: null }]);
  }, 60_000);

  it("enforces same-Request, non-self and one-direct-child predecessor rules with indexed lookup", async () => {
    current = await fixture();
    const actorId = await seedUser(current.db);
    const sourceRequestId = await seedRequest(current.db, actorId);
    const otherRequestId = await seedRequest(current.db, actorId);
    const parentId = await seedTask(current.db, sourceRequestId, actorId);
    const otherParentId = await seedTask(current.db, sourceRequestId, actorId);
    const childId = await seedTask(current.db, sourceRequestId, actorId, parentId);
    const repository = new WorkRequestsRepository(current.db);

    expect((await repository.listTaskFollowUps(parentId)).map((task) => task.id)).toEqual([childId]);
    await expect(current.db.query("UPDATE tasks SET predecessor_task_id=id WHERE id=$1", [parentId]))
      .rejects.toMatchObject({ code: "23514" });
    await expect(seedTask(current.db, otherRequestId, actorId, otherParentId)).rejects.toMatchObject({ code: "23503" });
    await expect(seedTask(current.db, sourceRequestId, actorId, parentId)).rejects.toMatchObject({ code: "23505" });
  }, 60_000);

  it("persists typed operational events with actor, direct follow-up and idempotency invariants", async () => {
    current = await fixture();
    const actorId = await seedUser(current.db);
    const requestId = await seedRequest(current.db, actorId);
    const parentId = await seedTask(current.db, requestId, actorId);
    const childId = await seedTask(current.db, requestId, actorId, parentId);
    const events = new TaskOperationalEventsRepository(current.db);
    const clarification: TaskOperationalEvent = {
      id: randomUUID(), taskId: parentId, actorId, eventType: "BLOCKED_CLARIFICATION",
      instructionText: "Clarifică blocajul cu echipa de mentenanță.", followUpTaskId: null,
      idempotencyKey: "clarify-1", payloadFingerprint: "clarify-fingerprint-1", createdAt: "2026-10-01T10:00:00.000Z",
    };
    const followUp: TaskOperationalEvent = {
      ...clarification, id: randomUUID(), eventType: "FOLLOW_UP_CREATED", followUpTaskId: childId,
      idempotencyKey: "follow-up-1", payloadFingerprint: "follow-up-fingerprint-1",
    };

    await expect(events.append(clarification)).resolves.toMatchObject({ taskId: parentId, actorId });
    await expect(events.append(followUp)).resolves.toMatchObject({ followUpTaskId: childId });
    expect((await events.listForTask(parentId)).map((event) => event.id).sort())
      .toEqual([clarification.id, followUp.id].sort());
    await expect(events.append({ ...clarification, id: randomUUID() })).rejects.toMatchObject({ code: "23505" });
    await expect(events.findByIdempotency(actorId, parentId, "BLOCKED_CLARIFICATION", "clarify-1"))
      .resolves.toMatchObject({ id: clarification.id, payloadFingerprint: clarification.payloadFingerprint });
    await expect(events.append({ ...followUp, id: randomUUID(), followUpTaskId: parentId,
      idempotencyKey: "invalid-follow-up-1", payloadFingerprint: "invalid-follow-up-fingerprint-1" }))
      .rejects.toMatchObject({ code: "23503" });
  }, 60_000);

  it("rolls back v18 DDL and ledger if the migration fails before verification", async () => {
    current = await fixture(17);
    await current.db.query("CREATE TABLE task_operational_events (id uuid PRIMARY KEY)");

    await expect(current.db.onModuleInit()).rejects.toBeDefined();

    expect(await ledger(current.db)).toEqual(expectedV17);
    expect((await current.db.query(`SELECT column_name FROM information_schema.columns
      WHERE table_name='tasks' AND column_name='predecessor_task_id'`)).rows).toEqual([]);
  }, 60_000);
});
