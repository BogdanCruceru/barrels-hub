import { describe, expect, it, vi } from "vitest";
import type { DatabaseService } from "../database/database.service";
import { OutboxService } from "./audit.service";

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
