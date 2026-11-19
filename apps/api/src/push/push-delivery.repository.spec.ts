import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import type { QueryResult } from "pg";
import { describe, expect, it, vi } from "vitest";
import type { DatabaseService, DatabaseTransaction } from "../database/database.service";
import { PushDeliveryRepository } from "./push-delivery.repository";
import type { DerivedPushEventPayload } from "./push-delivery.types";

function queryResult<Row>(
  rows: Row[],
  rowCount = rows.length,
): QueryResult<Row & Record<string, unknown>> {
  return { command: "SELECT", fields: [], oid: 0, rowCount, rows } as never;
}

function databaseWith(query = vi.fn()) {
  const transaction = vi.fn(async (work: (transaction: DatabaseTransaction) => Promise<unknown>) =>
    work({ query } as DatabaseTransaction),
  );
  return {
    database: { enabled: true, query, transaction } as unknown as DatabaseService,
    query,
    transaction,
  };
}

const cutover = {
  id: "11111111-1111-4111-8111-111111111111",
  occurredAt: "2026-08-17T10:00:00.000Z",
};
const taskIdForQuery = "67838862-429b-4c0c-a4c2-f6767fc57b82";

describe("PushDeliveryRepository", () => {
  it("creates one stable cutover marker idempotently with database time", async () => {
    const markerRow = { id: cutover.id, occurred_at: cutover.occurredAt };
    const { database, query } = databaseWith(
      vi
        .fn()
        .mockResolvedValueOnce(queryResult([markerRow]))
        .mockResolvedValueOnce(queryResult([]))
        .mockResolvedValueOnce(queryResult([markerRow])),
    );
    const repository = new PushDeliveryRepository(database);

    await expect(repository.ensureCutoverMarker()).resolves.toEqual(cutover);
    await expect(repository.ensureCutoverMarker()).resolves.toEqual(cutover);

    const insertSql = query.mock.calls[0]?.[0] as string;
    expect(insertSql).toContain("VALUES ($1, $1, 'push.cutover', now()");
    expect(insertSql).toContain("'push.cutover.v1'");
    expect(insertSql).toContain(
      "ON CONFLICT (deduplication_key) WHERE deduplication_key IS NOT NULL DO NOTHING",
    );
    expect(query.mock.calls[2]?.[0]).toContain("deduplication_key = 'push.cutover.v1'");
  });

  it("selects only supported, unpublished lifecycle events strictly after cutover", async () => {
    const row = {
      aggregate_id: "67838862-429b-4c0c-a4c2-f6767fc57b82",
      event_type: "task.assigned",
      id: "cb0a820a-1f83-4ef2-9749-fb1f6088e9ec",
      occurred_at: "2026-08-17T10:00:01.000Z",
      payload: { assigneeId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106" },
    };
    const { database, query } = databaseWith(vi.fn().mockResolvedValue(queryResult([row])));
    const repository = new PushDeliveryRepository(database);

    await expect(repository.listLifecycleEventsAfterCutover(cutover, 50)).resolves.toHaveLength(1);
    const sql = query.mock.calls[0]?.[0] as string;
    expect(sql).toContain("published_at IS NULL");
    expect(sql).toContain("occurred_at > $1");
    expect(sql).toContain("event_type = ANY($2::text[])");
    expect(sql).toContain(
      "payload->>'kind' IN ('APPROVAL_REQUEST', 'PROBLEM_REPORT', 'SUGGESTION')",
    );
    expect(query.mock.calls[0]?.[1]?.[0]).toBe(cutover.occurredAt);
    expect(query.mock.calls[0]?.[1]?.[1]).toContain("request.created");
    expect(query.mock.calls[0]?.[1]?.[1]).toContain("request.review_decided");
    expect(sql).toContain("payload->>'reporterNotificationVersion' = '1'");
  });

  it("ignores all 86 historical lifecycle rows before cutover in a real local query", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-push-cutover-"));
    const pglite = new PGlite(dataDir);
    try {
      await pglite.waitReady;
      await pglite.exec(`
        CREATE TABLE outbox_events (
          id uuid PRIMARY KEY,
          aggregate_id uuid NOT NULL,
          event_type text NOT NULL,
          occurred_at timestamptz NOT NULL,
          payload jsonb NOT NULL,
          published_at timestamptz NULL,
          deduplication_key text NULL
        );
        CREATE UNIQUE INDEX outbox_events_deduplication_key_unique
          ON outbox_events (deduplication_key)
          WHERE deduplication_key IS NOT NULL;
      `);
      const historicalValues = Array.from({ length: 86 }, (_, index) => {
        const id = `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`;
        return `('${id}', '${taskIdForQuery}', 'task.assigned', '2026-08-17T09:59:59Z', '{}')`;
      }).join(",");
      await pglite.exec(`
        INSERT INTO outbox_events (id, aggregate_id, event_type, occurred_at, payload)
        VALUES ${historicalValues},
          ('99999999-9999-4999-8999-999999999999', '${taskIdForQuery}',
           'task.assigned', '2026-08-17T10:00:01Z', '{}');
      `);
      const database = {
        enabled: true,
        query: (text: string, values: readonly unknown[] = []) =>
          pglite.query(text, [...values] as never[]) as never,
      } as unknown as DatabaseService;
      const repository = new PushDeliveryRepository(database);

      const events = await repository.listLifecycleEventsAfterCutover(cutover, 100);
      expect(events).toHaveLength(1);
      expect(events[0]?.id).toBe("99999999-9999-4999-8999-999999999999");
      const firstMarker = await repository.ensureCutoverMarker();
      const secondMarker = await repository.ensureCutoverMarker();
      expect(secondMarker).toEqual(firstMarker);
    } finally {
      await pglite.close();
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 30_000);

  it("does not claim or publish attachment cleanup events", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-push-ignore-attachment-cleanup-"));
    const pglite = new PGlite(dataDir);
    const eventId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    try {
      await pglite.waitReady;
      await pglite.exec(`
        CREATE TABLE outbox_events (
          id uuid PRIMARY KEY,
          aggregate_id uuid NOT NULL,
          event_type text NOT NULL,
          occurred_at timestamptz NOT NULL,
          payload jsonb NOT NULL,
          published_at timestamptz NULL,
          deduplication_key text NULL
        );
        CREATE TABLE push_deliveries (
          outbox_event_id uuid NOT NULL,
          status text NOT NULL
        );
        INSERT INTO outbox_events
          (id, aggregate_id, event_type, occurred_at, payload, deduplication_key)
        VALUES
          ('${eventId}', '${taskIdForQuery}', 'attachment.staging_cleanup_requested',
           '2026-08-17T10:00:01Z', '{"v":1}', 'attachment.staging_cleanup:test');
      `);
      const database = {
        enabled: true,
        query: (text: string, values: readonly unknown[] = []) =>
          pglite.query(text, [...values] as never[]) as never,
      } as unknown as DatabaseService;
      const repository = new PushDeliveryRepository(database);

      await expect(repository.listLifecycleEventsAfterCutover(cutover, 10)).resolves.toEqual([]);
      await expect(repository.listPushEventsToMaterialize(10)).resolves.toEqual([]);
      await repository.markLifecycleEventProcessed(eventId, cutover);
      await expect(repository.markPushEventPublishedIfTerminal(eventId)).resolves.toBe(false);
      const state = await pglite.query<{ published_at: string | null }>(
        "SELECT published_at FROM outbox_events WHERE id = $1",
        [eventId],
      );
      expect(state.rows[0]?.published_at).toBeNull();
    } finally {
      await pglite.close();
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 30_000);

  it("uses a stable per-source/per-recipient lifecycle deduplication key", async () => {
    const { database, query } = databaseWith(vi.fn().mockResolvedValue(queryResult([])));
    const repository = new PushDeliveryRepository(database);
    const sourceEvent = {
      aggregateId: taskIdForQuery,
      id: "cb0a820a-1f83-4ef2-9749-fb1f6088e9ec",
      occurredAt: "2026-08-17T10:00:01.000Z",
      payload: {},
      type: "task.assigned" as const,
    };
    const payload = { v: 1 } as unknown as DerivedPushEventPayload;

    await repository.insertDerivedEvent(
      sourceEvent,
      "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106",
      "push.task.assigned",
      payload,
    );

    expect(query.mock.calls[0]?.[1]?.[4]).toBe(
      "push:task.assigned:cb0a820a-1f83-4ef2-9749-fb1f6088e9ec:4b7574ee-13a4-44a8-8ec0-d5a1da3e4106",
    );
    expect(query.mock.calls[0]?.[0]).toContain(
      "ON CONFLICT (deduplication_key) WHERE deduplication_key IS NOT NULL DO NOTHING",
    );
  });

  it("does not duplicate a request Push event when the producer retries", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "barrels-request-push-dedup-"));
    const pglite = new PGlite(dataDir);
    try {
      await pglite.waitReady;
      await pglite.exec(`
        CREATE TABLE outbox_events (
          id uuid PRIMARY KEY,
          aggregate_id uuid NOT NULL,
          event_type text NOT NULL,
          occurred_at timestamptz NOT NULL,
          payload jsonb NOT NULL,
          published_at timestamptz NULL,
          deduplication_key text NULL
        );
        CREATE UNIQUE INDEX outbox_events_deduplication_key_unique
          ON outbox_events (deduplication_key)
          WHERE deduplication_key IS NOT NULL;
      `);
      const database = {
        enabled: true,
        query: (text: string, values: readonly unknown[] = []) =>
          pglite.query(text, [...values] as never[]) as never,
      } as unknown as DatabaseService;
      const repository = new PushDeliveryRepository(database);
      const source = {
        aggregateId: "84f652d3-12c0-4e31-8373-1a4785fb58ef",
        id: "cb0a820a-1f83-4ef2-9749-fb1f6088e9ec",
        occurredAt: "2026-08-17T10:00:01.000Z",
        payload: { kind: "PROBLEM_REPORT", locationId: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01" },
        type: "request.created" as const,
      };
      const recipientId = "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106";
      const payload = { v: 1 } as unknown as DerivedPushEventPayload;

      await repository.insertDerivedEvent(
        source,
        recipientId,
        "push.request.problem_submitted",
        payload,
      );
      await repository.insertDerivedEvent(
        source,
        recipientId,
        "push.request.problem_submitted",
        payload,
      );

      const result = await pglite.query<{ count: number }>(
        "SELECT count(*)::int AS count FROM outbox_events",
      );
      expect(result.rows[0]?.count).toBe(1);
    } finally {
      await pglite.close();
      rmSync(dataDir, { force: true, recursive: true });
    }
  }, 30_000);

  it("reconstructs dueAt only from tasks.due_at and never from payload", async () => {
    const taskPayload = {
      assigneeId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106",
      assigneeName: "Executant",
      code: "BT-001",
      createdAt: "2026-08-17T08:00:00.000Z",
      description: "Test",
      dueAt: "2099-01-01T00:00:00.000Z",
      id: taskIdForQuery,
      locationId: "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01",
      sourceRequestCode: "BH-001",
      sourceRequestId: "84f652d3-12c0-4e31-8373-1a4785fb58ef",
      status: "ASSIGNED",
      title: "Task",
      updatedAt: "2026-08-17T09:00:00.000Z",
    } as const;
    const query = vi
      .fn()
      .mockResolvedValueOnce(
        queryResult([{ due_at: null, payload: taskPayload, updated_at: taskPayload.updatedAt }]),
      )
      .mockResolvedValueOnce(
        queryResult([
          {
            due_at: "2026-08-18T08:00:00.000Z",
            payload: taskPayload,
            updated_at: taskPayload.updatedAt,
          },
        ]),
      );
    const { database } = databaseWith(query);
    const repository = new PushDeliveryRepository(database);

    await expect(repository.findTask(taskIdForQuery)).resolves.not.toHaveProperty("task.dueAt");
    await expect(repository.findTask(taskIdForQuery)).resolves.toMatchObject({
      dueAt: "2026-08-18T08:00:00.000Z",
      task: { dueAt: "2026-08-18T08:00:00.000Z" },
    });
  });

  it("scans only post-cutover active overdue deadlines with a stable deduplication key", async () => {
    const dueAt = "2026-08-17T10:05:00.000Z";
    const revisedDueAt = "2026-08-18T10:05:00.000Z";
    const taskRow = {
      assignee_id: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106",
      due_at: dueAt,
      id: "67838862-429b-4c0c-a4c2-f6767fc57b82",
      payload: {},
      updated_at: dueAt,
    };
    const query = vi
      .fn()
      .mockResolvedValueOnce(queryResult([taskRow]))
      .mockResolvedValueOnce(queryResult([{ id: "created" }], 1))
      .mockResolvedValueOnce(queryResult([taskRow]))
      .mockResolvedValueOnce(queryResult([], 0))
      .mockResolvedValueOnce(queryResult([{ ...taskRow, due_at: revisedDueAt }]))
      .mockResolvedValueOnce(queryResult([{ id: "revised-created" }], 1));
    const { database } = databaseWith(query);
    const repository = new PushDeliveryRepository(database);

    await expect(repository.scanDeadlineSources(cutover)).resolves.toBe(1);
    await expect(repository.scanDeadlineSources(cutover)).resolves.toBe(0);
    await expect(repository.scanDeadlineSources(cutover)).resolves.toBe(1);

    const scanSql = query.mock.calls[0]?.[0] as string;
    expect(scanSql).toContain("due_at >= $1");
    expect(scanSql).toContain("due_at IS NOT NULL");
    expect(scanSql).toContain("due_at < now()");
    expect(scanSql).toContain("'ASSIGNED', 'ACKNOWLEDGED', 'IN_PROGRESS'");
    expect(scanSql).not.toContain("'BLOCKED'");
    expect(query.mock.calls[1]?.[1]?.[3]).toBe(`task.deadline_overdue:${taskRow.id}:${dueAt}`);
    expect(query.mock.calls[3]?.[1]?.[3]).toBe(`task.deadline_overdue:${taskRow.id}:${dueAt}`);
    expect(query.mock.calls[5]?.[1]?.[3]).toBe(
      `task.deadline_overdue:${taskRow.id}:${revisedDueAt}`,
    );
  });

  it("materializes one delivery per active device and remains duplicate-safe", async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce(queryResult([{ id: "one" }, { id: "two" }], 2))
      .mockResolvedValueOnce(queryResult([], 0));
    const { database } = databaseWith(query);
    const repository = new PushDeliveryRepository(database);

    await expect(repository.materializeDeliveries("event", "user")).resolves.toBe(2);
    await expect(repository.materializeDeliveries("event", "user")).resolves.toBe(0);
    const sql = query.mock.calls[0]?.[0] as string;
    expect(sql).toContain("app_user.active = true");
    expect(sql).toContain("subscription.active = true");
    expect(sql).toContain("subscription.expiration_time > now()");
    expect(sql).toContain("ON CONFLICT (outbox_event_id, subscription_id) DO NOTHING");
  });

  it("claims transactionally with SKIP LOCKED and recovers only expired leases", async () => {
    const payload = { v: 1 } as unknown as DerivedPushEventPayload;
    const query = vi
      .fn()
      .mockResolvedValueOnce(
        queryResult([
          {
            attempt_count: 2,
            delivery_id: "delivery",
            outbox_event_id: "event",
            payload,
            subscription_id: "subscription",
          },
        ]),
      )
      .mockResolvedValueOnce(queryResult([]));
    const { database, transaction } = databaseWith(query);
    const repository = new PushDeliveryRepository(database);

    await expect(repository.claimDeliveries("worker-a", 10, 90)).resolves.toHaveLength(1);
    await expect(repository.claimDeliveries("worker-b", 10, 90)).resolves.toEqual([]);

    const sql = query.mock.calls[0]?.[0] as string;
    expect(transaction).toHaveBeenCalledTimes(2);
    expect(sql).toContain("FOR UPDATE SKIP LOCKED");
    expect(sql).toContain("supported.event_type = ANY($4::text[])");
    expect(query.mock.calls[0]?.[1]?.[3]).toContain("push.task.assigned");
    expect(sql).toContain("delivery.lease_expires_at <= now()");
    expect(sql).toContain("attempt_count = delivery.attempt_count + 1");
    expect(sql).toContain("lease_owner = $2");
  });

  it("publishes a derived event only when every delivery is terminal", async () => {
    const { database, query } = databaseWith(
      vi.fn().mockResolvedValue(queryResult([{ value: true }])),
    );
    const repository = new PushDeliveryRepository(database);

    await expect(repository.markPushEventPublishedIfTerminal("event")).resolves.toBe(true);
    const sql = query.mock.calls[0]?.[0] as string;
    expect(sql).toContain("delivery.status NOT IN ('SENT', 'CANCELLED', 'PERMANENT_FAILURE')");
    expect(sql).toContain("event.event_type = ANY($2::text[])");
  });
});
