import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { ConfigService } from "@nestjs/config";
import type { QueryResultRow } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { DatabaseService } from "../database/database.service";
import {
  demoUsersEnabled,
  IdentityService,
  InvalidDemoUsersConfigurationError,
} from "./identity.service";

const locationId = "80d56d4a-2165-4c0e-a0e9-d0bf50d69a01";
const dataDir = mkdtempSync(join(tmpdir(), "barrels-auth-lockout-"));
let database: DatabaseService;
let pglite: PGlite;
const demoUsersDisabled = new ConfigService({ DEMO_USERS_ENABLED: "false", NODE_ENV: "test" });

function isolatedConfig(values: Record<string, unknown>): ConfigService {
  return {
    get: (name: string) => values[name],
  } as unknown as ConfigService;
}

interface LockoutRow extends QueryResultRow {
  failed_login_attempts: number;
  locked_until: Date | string | null;
}

describe("IdentityService demo-user activation", () => {
  it("defaults to disabled and accepts explicit false", async () => {
    const missing = new IdentityService(isolatedConfig({ NODE_ENV: "test" }));
    const disabled = new IdentityService(
      new ConfigService({ DEMO_USERS_ENABLED: "false", NODE_ENV: "test" }),
    );

    await expect(missing.listAdminUsers()).resolves.toEqual([]);
    await expect(disabled.listAdminUsers()).resolves.toEqual([]);
  });

  it.each(["development", "test"])("allows explicit enablement in %s", async (environment) => {
    const identity = new IdentityService(
      new ConfigService({ DEMO_USERS_ENABLED: "true", NODE_ENV: environment }),
    );
    await expect(identity.listAdminUsers()).resolves.toHaveLength(6);
  });

  it.each([undefined, "production", "staging"])(
    "rejects explicit enablement outside classified development/test (%s)",
    (environment) => {
      expect(() =>
        demoUsersEnabled(isolatedConfig({ DEMO_USERS_ENABLED: "true", NODE_ENV: environment })),
      ).toThrow(InvalidDemoUsersConfigurationError);
    },
  );

  it.each(["", "TRUE", "yes", "0", false, null])(
    "rejects invalid activation value %s",
    (configured) => {
      expect(() =>
        demoUsersEnabled(new ConfigService({ DEMO_USERS_ENABLED: configured, NODE_ENV: "test" })),
      ).toThrow(InvalidDemoUsersConfigurationError);
    },
  );

  it("performs no persistent query while disabled", async () => {
    const query = vi.fn();
    const disabledDatabase = { enabled: true, query } as unknown as DatabaseService;
    const identity = new IdentityService(
      new ConfigService({ DEMO_USERS_ENABLED: "false", NODE_ENV: "production" }),
      disabledDatabase,
    );

    await identity.onModuleInit();

    expect(query).not.toHaveBeenCalled();
  });

  it.each(["LEGACY", "CLEAN_BASELINE"])(
    "preserves LEGACY seeding but rejects CLEAN seeding before writes (%s)",
    async (origin) => {
      const query = vi.fn().mockResolvedValue({ rows: [] });
      const schemaState = vi.fn().mockResolvedValue({ origin });
      const target = { enabled: true, query, schemaState } as unknown as DatabaseService;
      const identity = new IdentityService(
        new ConfigService({ DEMO_USERS_ENABLED: "true", NODE_ENV: "test" }),
        target,
      );
      if (origin === "CLEAN_BASELINE") {
        await expect(identity.onModuleInit()).rejects.toThrow("clean_origin_demo_seeding_forbidden");
        expect(query).not.toHaveBeenCalled();
      } else {
        await identity.onModuleInit();
        expect(query).toHaveBeenCalledTimes(6);
      }
      expect(schemaState).toHaveBeenCalledOnce();
    },
  );
});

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
    const firstIdentity = new IdentityService(demoUsersDisabled, database);
    const created = await firstIdentity.createUser({
      active: true,
      displayName: "Persistent lockout",
      employeeCode: "persistent.lockout",
      locationIds: [locationId],
      roles: ["STAFF"],
      secret: "4826",
    });

    for (let attempt = 0; attempt < 4; attempt += 1) {
      expect(await firstIdentity.authenticate("persistent.lockout", "0000")).toBeNull();
    }
    const beforeRestart = await database.query<LockoutRow>(
      "SELECT failed_login_attempts, locked_until FROM users WHERE id = $1",
      [created.id],
    );
    expect(beforeRestart.rows[0]).toMatchObject({ failed_login_attempts: 4, locked_until: null });

    const secondIdentity = new IdentityService(demoUsersDisabled, database);

    expect(await secondIdentity.authenticate("persistent.lockout", "0000")).toBeNull();
    const afterRestart = await database.query<LockoutRow>(
      "SELECT failed_login_attempts, locked_until FROM users WHERE id = $1",
      [created.id],
    );
    expect(afterRestart.rows[0]?.failed_login_attempts).toBe(5);
    expect(afterRestart.rows[0]?.locked_until).not.toBeNull();
    expect(await secondIdentity.authenticate("persistent.lockout", "4826")).toBeNull();
  });

  it("atomically reaches the lock threshold under concurrent failed requests", async () => {
    const identity = new IdentityService(demoUsersDisabled, database);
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
        identity.authenticate("concurrent.lockout", "0000"),
      ),
    );
    const result = await database.query<LockoutRow>(
      "SELECT failed_login_attempts, locked_until FROM users WHERE id = $1",
      [created.id],
    );

    expect(result.rows[0]?.failed_login_attempts).toBe(5);
    expect(result.rows[0]?.locked_until).not.toBeNull();
    expect(await identity.authenticate("concurrent.lockout", "4826")).toBeNull();
  });

  it("clears the persisted lockout fields when the administrator resets the PIN", async () => {
    const identity = new IdentityService(demoUsersDisabled, database);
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
        await identity.authenticate("reset.persistent.lockout", "0000"),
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
      await identity.authenticate("reset.persistent.lockout", "5937"),
    ).not.toBeNull();
  });
});
