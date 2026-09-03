import { describe, expect, it, vi } from "vitest";
import type { DatabaseService, DatabaseTransaction } from "../database/database.service";
import { AuditService, OutboxService } from "./audit.service";

const auditInput = {
  action: "location.created",
  actorId: "10000000-0000-4000-8000-000000000001",
  metadata: { code: "HQ" },
  resourceId: "20000000-0000-4000-8000-000000000001",
  resourceType: "location",
};

describe("AuditService transaction support", () => {
  it("uses the supplied transaction without calling the global database executor", async () => {
    const databaseQuery = vi.fn();
    const transactionQuery = vi.fn(async () => ({ rows: [] }) as never);
    const database = { enabled: true, query: databaseQuery } as unknown as DatabaseService;
    const transaction = { query: transactionQuery } as unknown as DatabaseTransaction;

    await new AuditService(database).record(auditInput, transaction);

    expect(transactionQuery).toHaveBeenCalledOnce();
    expect(databaseQuery).not.toHaveBeenCalled();
  });

  it("preserves the existing database-backed caller behaviour", async () => {
    const databaseQuery = vi.fn(async () => ({ rows: [] }) as never);
    const database = { enabled: true, query: databaseQuery } as unknown as DatabaseService;

    await new AuditService(database).record(auditInput);

    expect(databaseQuery).toHaveBeenCalledOnce();
  });
});

describe("OutboxService database timestamps", () => {
  it("uses database now() and returns the persisted occurred_at", async () => {
    const occurredAt = "2026-08-17T10:00:00.123Z";
    const query = vi.fn(
      async (_text: string, _values: readonly unknown[] = []) =>
        ({ rows: [{ occurred_at: occurredAt }] }) as never,
    );
    const database = { enabled: true, query } as unknown as DatabaseService;
    const outbox = new OutboxService(database);

    const saved = await outbox.append({
      aggregateId: "67838862-429b-4c0c-a4c2-f6767fc57b82",
      payload: { assigneeId: "4b7574ee-13a4-44a8-8ec0-d5a1da3e4106" },
      type: "task.assigned",
    });

    expect(saved.occurredAt).toBe(occurredAt);
    expect(query.mock.calls[0]?.[0]).toContain("VALUES ($1, $2, $3, now(), $4::jsonb)");
    expect(query.mock.calls[0]?.[0]).toContain("RETURNING occurred_at");
    expect(query.mock.calls[0]?.[1]).toHaveLength(4);
  });
});
