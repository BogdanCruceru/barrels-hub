import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import type { QueryResultRow } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DatabaseService } from "../database/database.service";
import { IdentityService } from "./identity.service";

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const dataDir = mkdtempSync(join(tmpdir(), "barrels-auth-lockout-"));
let database: DatabaseService;
let pglite: PGlite;

interface LockoutRow extends QueryResultRow {
  failed_login_attempts: number;
  locked_until: Date | string | null;
}

beforeAll(async () => {
  pglite = new PGlite(dataDir);
  await pglite.waitReady;
  await pglite.exec(`
    CREATE TABLE users (
      id uuid PRIMARY KEY,
      display_name text NOT NULL,
      email text,
      employee_code text,
      secret_hash text NOT NULL,
      active boolean NOT NULL DEFAULT true,
      roles jsonb NOT NULL,
      location_ids jsonb NOT NULL,
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL,
      failed_login_attempts integer NOT NULL DEFAULT 0,
      locked_until timestamptz NULL
    );
    CREATE UNIQUE INDEX users_employee_code_unique
      ON users (lower(employee_code)) WHERE employee_code IS NOT NULL;
  `);
  database = {
    enabled: true,
    query: (text: string, values: readonly unknown[] = []) =>
      pglite.query(text, [...values] as never[]) as never,
  } as unknown as DatabaseService;
}, 30_000);

afterAll(async () => {
  await pglite.close();
  rmSync(dataDir, { force: true, recursive: true });
});

describe("IdentityService persistent lockout", () => {
  it("persists failed attempts across IdentityService instances and locks on the fifth failure", async () => {
    const firstIdentity = new IdentityService(database);
    const created = await firstIdentity.createUser({
      active: true,
      displayName: "Persistent lockout",
      employeeCode: "persistent.lockout",
      locationIds: [locationId],
      roles: ["STAFF"],
      secret: "4826",
    });

    for (let attempt = 0; attempt < 4; attempt += 1) {
      expect(await firstIdentity.authenticate("persistent.lockout", "PIN", "0000")).toBeNull();
    }
    const beforeRestart = await database.query<LockoutRow>(
      "SELECT failed_login_attempts, locked_until FROM users WHERE id = $1",
      [created.id],
    );
    expect(beforeRestart.rows[0]).toMatchObject({ failed_login_attempts: 4, locked_until: null });

    const secondIdentity = new IdentityService(database);

    expect(await secondIdentity.authenticate("persistent.lockout", "PIN", "0000")).toBeNull();
    const afterRestart = await database.query<LockoutRow>(
      "SELECT failed_login_attempts, locked_until FROM users WHERE id = $1",
      [created.id],
    );
    expect(afterRestart.rows[0]?.failed_login_attempts).toBe(5);
    expect(afterRestart.rows[0]?.locked_until).not.toBeNull();
    expect(await secondIdentity.authenticate("persistent.lockout", "PIN", "4826")).toBeNull();
  });

  it("atomically reaches the lock threshold under concurrent failed requests", async () => {
    const identity = new IdentityService(database);
    const created = await identity.createUser({
      active: true,
      displayName: "Concurrent lockout",
      employeeCode: "concurrent.lockout",
      locationIds: [locationId],
      roles: ["TECHNICAL"],
      secret: "4826",
    });

    await Promise.all(
      Array.from({ length: 5 }, () =>
        identity.authenticate("concurrent.lockout", "PIN", "0000"),
      ),
    );
    const result = await database.query<LockoutRow>(
      "SELECT failed_login_attempts, locked_until FROM users WHERE id = $1",
      [created.id],
    );

    expect(result.rows[0]?.failed_login_attempts).toBe(5);
    expect(result.rows[0]?.locked_until).not.toBeNull();
    expect(await identity.authenticate("concurrent.lockout", "PIN", "4826")).toBeNull();
  });

  it("clears the persisted lockout fields when the administrator resets the PIN", async () => {
    const identity = new IdentityService(database);
    const created = await identity.createUser({
      active: true,
      displayName: "Reset persistent lockout",
      employeeCode: "reset.persistent.lockout",
      locationIds: [locationId],
      roles: ["STAFF"],
      secret: "4826",
    });

    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(
        await identity.authenticate("reset.persistent.lockout", "PIN", "0000"),
      ).toBeNull();
    }

    const locked = await database.query<LockoutRow>(
      "SELECT failed_login_attempts, locked_until FROM users WHERE id = $1",
      [created.id],
    );
    expect(locked.rows[0]?.failed_login_attempts).toBe(5);
    expect(locked.rows[0]?.locked_until).not.toBeNull();

    await identity.updateUser(created.id, {
      active: created.active,
      displayName: created.displayName,
      employeeCode: created.employeeCode,
      locationIds: created.locationIds,
      roles: created.roles,
      secret: "5937",
    });

    const unlocked = await database.query<LockoutRow>(
      "SELECT failed_login_attempts, locked_until FROM users WHERE id = $1",
      [created.id],
    );
    expect(unlocked.rows[0]).toMatchObject({ failed_login_attempts: 0, locked_until: null });
    expect(
      await identity.authenticate("reset.persistent.lockout", "PIN", "5937"),
    ).not.toBeNull();
  });
});
