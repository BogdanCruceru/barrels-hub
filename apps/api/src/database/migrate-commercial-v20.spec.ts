import { describe, expect, it, vi } from "vitest";
import type { SchemaExecutor } from "./schema-contract";

const mocks = vi.hoisted(() => ({ classify: vi.fn(), v19: vi.fn(), v20: vi.fn() }));
vi.mock("./database-initialization", () => ({ classifySchema: mocks.classify }));
vi.mock("./schema-v19", () => ({ applySchemaMigrationV19: mocks.v19 }));
vi.mock("./schema-v20", () => ({ applySchemaMigrationV20: mocks.v20 }));
import { migrateCommercialSchema, runCommercialMigration, validateCommercialCa } from "./migrate-commercial-v20";

function connection(commitFails = false, rollbackFails = false): SchemaExecutor {
  return {
    query: vi.fn().mockImplementation(async (sql: string) => ({ rows: sql.includes("current_database") ? [{ name: "postgres", version: 170006 }] : [] })),
    exec: vi.fn().mockImplementation(async (sql: string) => {
      if (commitFails && sql === "COMMIT") throw new Error("synthetic connection failure");
      if (rollbackFails && sql === "ROLLBACK") throw new Error("synthetic connection failure");
    }),
  } as unknown as SchemaExecutor;
}

describe("Commercial migration failure gates", () => {
  it("refuses execution before opening a connection without explicit approval", async () => {
    await expect(runCommercialMigration([], {})).rejects.toThrow("EXPLICIT_APPROVAL_REQUIRED");
    expect(() => validateCommercialCa(Buffer.from("synthetic"), "a".repeat(64))).toThrow("CA_FINGERPRINT_MISMATCH");
  });
  it("reports an uncertain COMMIT and never issues a misleading rollback", async () => {
    mocks.classify.mockReset().mockResolvedValueOnce({ origin: "LEGACY", version: 18 })
      .mockResolvedValueOnce({ origin: "LEGACY", version: 19 }).mockResolvedValueOnce({ origin: "LEGACY", version: 20 });
    mocks.v19.mockReset().mockResolvedValue(undefined); mocks.v20.mockReset().mockResolvedValue(undefined);
    const db = connection(true);
    await expect(migrateCommercialSchema(db, "postgres")).rejects.toThrow("COMMIT_OUTCOME_UNKNOWN");
    expect(db.exec).not.toHaveBeenCalledWith("ROLLBACK");
  });
  it("reports loss of connection when rollback cannot be confirmed", async () => {
    mocks.classify.mockReset().mockResolvedValueOnce({ origin: "LEGACY", version: 18 });
    mocks.v19.mockReset().mockRejectedValue(new Error("synthetic failure"));
    const db = connection(false, true);
    await expect(migrateCommercialSchema(db, "postgres")).rejects.toThrow("CONNECTION_LOST_STATE_CHECK_REQUIRED");
  });
});
